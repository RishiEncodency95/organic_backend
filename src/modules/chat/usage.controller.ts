import { Request, Response } from "express";
import Chat from "../../models/chat/Chat.model";
import ChatUsage from "../../models/chat/ChatUsage.model";
import { usdToInr } from "../../services/currency";
import asyncHandler from "../../utils/asyncHandler";
import { ApiResponse } from "../../utils/ApiResponse";
import { buildChatFilter } from "./chat.controller";
import { alertsThisMonth, budgetState } from "./chat.budget";

/*
 * Chatbot Usage (admin → AI Chatbot): how much the website chatbot was used and what it cost — visitors, chats,
 * messages, time spent chatting, voice calls on the website, and the AI and voice services' cost (OpenAI, speech-to-text,
 * her voice) in rupees, for the period and chat by chat. Phone calls with the AI Calling agents are not in it.
 */

const PAGE_SIZE = 20;
// A pause longer than this (the visitor went away) counts only this long towards the time spent chatting
const MAX_GAP_MS = 5 * 60 * 1000;

const dayOf = (d: Date) => d.toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
const round = (n: number, digits = 4) => Math.round(n * 10 ** digits) / 10 ** digits;

/** The time spent chatting: the gaps between messages, a long pause counting as five minutes */
const activeSeconds = (messages: { createdAt?: Date }[]) => {
  const times = messages
    .map((m) => (m.createdAt ? new Date(m.createdAt).getTime() : 0))
    .filter(Boolean)
    .sort((a, b) => a - b);
  let ms = 0;
  for (let i = 1; i < times.length; i++) ms += Math.min(MAX_GAP_MS, times[i] - times[i - 1]);
  return Math.round(ms / 1000);
};

const USAGE_SUMS = {
  costUsd: { $sum: "$costUsd" },
  llmUsd: { $sum: "$llmUsd" },
  sttUsd: { $sum: "$sttUsd" },
  ttsUsd: { $sum: "$ttsUsd" },
  llmIn: { $sum: "$llmIn" },
  llmOut: { $sum: "$llmOut" },
  sttSeconds: { $sum: "$sttSeconds" },
  ttsChars: { $sum: "$ttsChars" },
  calls: { $sum: "$calls" },
  callSeconds: { $sum: "$callSeconds" },
};

// GET /api/admin/chats/usage?from&to&search&page — Chatbot Usage
export const getChatUsage = asyncHandler(async (req: Request, res: Response) => {
  const page = Math.max(1, Number(req.query.page) || 1);
  // The website chatbot's chats only (no phone calls, no enquiries added by hand)
  const filter = buildChatFilter({ ...req.query, source: undefined, empty: "1" });
  const chats = await Chat.find(filter)
    .sort({ createdAt: -1 })
    .select({ sessionId: 1, visitorName: 1, "lead.name": 1, "lead.phone": 1, "visitor.ip": 1, pageUrl: 1, language: 1, createdAt: 1, updatedAt: 1, "messages.role": 1, "messages.createdAt": 1 })
    .lean<any[]>();

  // What each chat used and cost (all its days)
  const perChat = chats.length
    ? await ChatUsage.aggregate([{ $match: { sessionId: { $in: chats.map((c) => c.sessionId) } } }, { $group: { _id: "$sessionId", ...USAGE_SUMS } }])
    : [];
  const usageOf = new Map(perChat.map((u) => [u._id as string, u]));

  // The period's cost: every day's usage in it, also what wasn't tied to one chat (replies read out, voice messages)
  const from = req.query.from ? new Date(String(req.query.from)) : null;
  const to = req.query.to ? new Date(String(req.query.to)) : null;
  const days: Record<string, string> = {};
  if (from && !Number.isNaN(from.getTime())) days.$gte = dayOf(from);
  if (to && !Number.isNaN(to.getTime())) days.$lte = dayOf(to);
  const [period, unattached, first, rate] = await Promise.all([
    ChatUsage.aggregate([{ $match: { source: "chat", ...(Object.keys(days).length ? { day: days } : {}) } }, { $group: { _id: null, ...USAGE_SUMS } }]),
    ChatUsage.aggregate([
      { $match: { source: "chat", sessionId: "", ...(Object.keys(days).length ? { day: days } : {}) } },
      { $group: { _id: null, costUsd: { $sum: "$costUsd" } } },
    ]),
    ChatUsage.findOne().sort({ createdAt: 1 }).select({ createdAt: 1 }).lean<{ createdAt?: Date } | null>(),
    usdToInr(),
  ]);
  const p = period[0] || {};

  const rows = chats.map((c) => {
    const messages = (c.messages || []) as { role: string; createdAt?: Date }[];
    const u = usageOf.get(c.sessionId);
    const last = messages.reduce((at, m) => Math.max(at, m.createdAt ? new Date(m.createdAt).getTime() : 0), 0);
    return {
      _id: String(c._id),
      sessionId: c.sessionId,
      name: c.lead?.name && c.lead.name !== "Visitor" ? c.lead.name : c.visitorName || null,
      phone: c.lead?.phone || null,
      ip: c.visitor?.ip || null,
      pageUrl: c.pageUrl || null,
      createdAt: c.createdAt,
      lastAt: last ? new Date(last) : c.updatedAt,
      messages: messages.length,
      visitorMessages: messages.filter((m) => m.role === "user").length,
      chatSeconds: activeSeconds(messages),
      calls: u?.calls || 0,
      callSeconds: u?.callSeconds || 0,
      tracked: Boolean(u),
      cost: u ? { usd: round(u.costUsd), inr: round(u.costUsd * rate, 2), llmUsd: round(u.llmUsd), sttUsd: round(u.sttUsd), ttsUsd: round(u.ttsUsd) } : null,
    };
  });

  const visitors = new Set(chats.map((c) => c.visitor?.ip).filter(Boolean)).size;
  const tracked = rows.filter((r) => r.tracked);
  const costUsd = p.costUsd || 0;
  // This month against the budget (Organic Mitra's Module 31: the website and AI Calling together), and the alerts sent
  const [state, alerts] = await Promise.all([budgetState().catch(() => null), alertsThisMonth().catch(() => [])]);
  const budget = state ? { ...state, spentInr: round(state.spentInr, 2), ordinaryShare: round(state.ordinaryShare, 3), alerts } : null;
  res.status(200).json(
    ApiResponse.ok("Chatbot usage", {
      totals: {
        chats: rows.length,
        visitors,
        messages: rows.reduce((n, r) => n + r.messages, 0),
        visitorMessages: rows.reduce((n, r) => n + r.visitorMessages, 0),
        chatSeconds: rows.reduce((n, r) => n + r.chatSeconds, 0),
        calls: p.calls || 0,
        callSeconds: Math.round(p.callSeconds || 0),
        cost: {
          usd: round(costUsd),
          inr: round(costUsd * rate, 2),
          llmInr: round((p.llmUsd || 0) * rate, 2),
          sttInr: round((p.sttUsd || 0) * rate, 2),
          ttsInr: round((p.ttsUsd || 0) * rate, 2),
          // Not tied to one chat: replies read out, voice messages, Hindi written for the voice
          unattachedInr: round((unattached[0]?.costUsd || 0) * rate, 2),
          perChatInr: tracked.length ? round((tracked.reduce((n, r) => n + (r.cost?.usd || 0), 0) * rate) / tracked.length, 2) : 0,
        },
        tokens: { in: p.llmIn || 0, out: p.llmOut || 0 },
        sttMinutes: round((p.sttSeconds || 0) / 60, 1),
        ttsChars: p.ttsChars || 0,
        rate,
        trackedSince: first?.createdAt || null,
      },
      budget,
      chats: rows.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE),
      total: rows.length,
      page,
      pages: Math.max(1, Math.ceil(rows.length / PAGE_SIZE)),
    })
  );
});

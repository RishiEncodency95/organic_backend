import { Request, Response } from "express";
import asyncHandler from "../../utils/asyncHandler";
import { ApiError } from "../../utils/ApiError";
import { ApiResponse } from "../../utils/ApiResponse";
import { logger } from "../../utils/logger";
import Chat from "../../models/chat/Chat.model";
import PhoneCall from "../../models/calling/PhoneCall.model";
import ChatUsage from "../../models/chat/ChatUsage.model";
import { inr, usdToInr } from "../../services/currency";
import { adminName } from "../chat/inbox.controller";
import { markRemoved } from "../chat/chat.removed";
import { deleteCallRecording } from "./calling.settings";

/*
 * AI Calling → Callers: everyone Organic Mitra has talked with on the phone, one row per number (as Chat Visitors is for the
 * website chat): their name, their calls in and out, the last one, and what Organic Mitra remembers of them. The team can make
 * her forget a caller (their phone chats are closed: on the next call she asks their name again, while the call logs,
 * recordings and conversations stay for the team), or delete everything of theirs (calls, recordings — from Plivo too —
 * and conversations).
 */

const keyOf = (customer: string) => `phone-${customer}`;
const digitsOf = (value: unknown) => String(value || "").replace(/\D/g, "").slice(-15);
const startOfToday = () => {
  const ist = new Date(Date.now() + 5.5 * 60 * 60 * 1000);
  ist.setUTCHours(0, 0, 0, 0);
  return new Date(ist.getTime() - 5.5 * 60 * 60 * 1000);
};

type CallerRow = {
  customer: string;
  name: string | null;
  calls: number;
  inbound: number;
  outbound: number;
  answered: number;
  seconds: number;
  recordings: number;
  transfers: number;
  firstAt: Date;
  lastAt: Date;
  lastDirection: "inbound" | "outbound";
  lastStatus: string;
  // Organic Mitra knows them (an open phone chat with their name / memory): she greets them by name next time
  known: boolean;
  summary: string;
  callback: string | null;
};

/** Every caller, with their calls summed up and what Organic Mitra remembers of them */
// (`period`: only their calls in it — Caller History's Today / Yesterday / Last 7 days… 28 Nov 2026)
const allCallers = async (period: { from?: Date; to?: Date } = {}): Promise<CallerRow[]> => {
  const when = { ...(period.from ? { $gte: period.from } : {}), ...(period.to ? { $lte: period.to } : {}) };
  const grouped = await PhoneCall.aggregate([
    { $match: { customer: { $nin: [null, ""] }, ...(Object.keys(when).length ? { createdAt: when } : {}) } },
    { $sort: { createdAt: 1 } },
    {
      $group: {
        _id: "$customer",
        calls: { $sum: 1 },
        inbound: { $sum: { $cond: [{ $eq: ["$direction", "inbound"] }, 1, 0] } },
        outbound: { $sum: { $cond: [{ $eq: ["$direction", "outbound"] }, 1, 0] } },
        answered: { $sum: { $cond: [{ $gt: ["$durationSec", 0] }, 1, 0] } },
        seconds: { $sum: { $ifNull: ["$durationSec", 0] } },
        recordings: { $sum: { $cond: [{ $gt: [{ $strLenCP: { $ifNull: ["$recording.url", ""] } }, 0] }, 1, 0] } },
        transfers: { $sum: { $cond: [{ $ifNull: ["$transfer.to", false] }, 1, 0] } },
        firstAt: { $first: "$createdAt" },
        lastAt: { $last: "$createdAt" },
        lastDirection: { $last: "$direction" },
        lastStatus: { $last: "$status" },
      },
    },
  ]);
  const customers = grouped.map((g) => String(g._id));
  const chats = customers.length
    ? await Chat.find({ source: "phone", "visitor.ip": { $in: customers.map(keyOf) } })
        .sort({ updatedAt: -1 })
        .select({ "visitor.ip": 1, "lead.name": 1, visitorName: 1, closed: 1, "memory.summary": 1, "memory.need": 1, "callback.status": 1 })
        .lean<any[]>()
    : [];
  // The latest chat of each number (its name, memory, callback); "known" = one still open
  const latest = new Map<string, any>();
  const open = new Set<string>();
  for (const c of chats) {
    const customer = String(c.visitor?.ip || "").replace(/^phone-/, "");
    if (!latest.has(customer)) latest.set(customer, c);
    if (!c.closed) open.add(customer);
  }
  return grouped
    .map((g) => {
      const customer = String(g._id);
      const c = latest.get(customer);
      const name = c?.lead?.name && c.lead.name !== "Visitor" ? String(c.lead.name) : null;
      return {
        customer,
        name,
        calls: g.calls,
        inbound: g.inbound,
        outbound: g.outbound,
        answered: g.answered,
        seconds: g.seconds,
        recordings: g.recordings,
        transfers: g.transfers,
        firstAt: g.firstAt,
        lastAt: g.lastAt,
        lastDirection: g.lastDirection,
        lastStatus: g.lastStatus,
        known: open.has(customer),
        summary: String(c?.memory?.summary || c?.memory?.need || ""),
        callback: c?.callback?.status || null,
      } as CallerRow;
    })
    .sort((a, b) => +new Date(b.lastAt) - +new Date(a.lastAt));
};

export type CallerFilter = "all" | "inbound" | "outbound" | "known" | "today";

// GET /api/admin/calling/callers?search&filter — everyone Organic Mitra has talked with on the phone
export const listCallers = asyncHandler(async (req: Request, res: Response) => {
  // A period (from / to, ISO): the callers with a call in it, their calls in it
  const at = (v: unknown) => {
    const d = typeof v === "string" && v ? new Date(v) : null;
    return d && !isNaN(d.getTime()) ? d : undefined;
  };
  const from = at(req.query.from);
  const to = at(req.query.to);
  const rows = await allCallers({ from, to });
  const today = startOfToday();
  // New in the period: their first call ever was in it (one before it makes them a caller who came back)
  const firstEver = from
    ? new Map(
        (
          await PhoneCall.aggregate([
            { $match: { customer: { $in: rows.map((r) => r.customer) } } },
            { $group: { _id: "$customer", first: { $min: "$createdAt" } } },
          ])
        ).map((r: { _id: string; first: Date }) => [String(r._id), r.first])
      )
    : null;
  const counts = {
    all: rows.length,
    inbound: rows.filter((r) => r.inbound > 0).length,
    outbound: rows.filter((r) => r.outbound > 0).length,
    known: rows.filter((r) => r.known).length,
    today: rows.filter((r) => new Date(r.lastAt) >= today).length,
    leads: rows.filter((r) => r.callback).length,
    newCallers: rows.filter((r) => !firstEver || new Date(firstEver.get(r.customer) || r.firstAt) >= from!).length,
  };
  const filter = String(req.query.filter || "all") as CallerFilter;
  const search = String(req.query.search || "").trim().toLowerCase();
  const digits = digitsOf(search);
  const callers = rows.filter((r) => {
    if (filter === "inbound" && !r.inbound) return false;
    if (filter === "outbound" && !r.outbound) return false;
    if (filter === "known" && !r.known) return false;
    if (filter === "today" && new Date(r.lastAt) < today) return false;
    if (!search) return true;
    return (digits.length >= 3 && r.customer.includes(digits)) || (r.name || "").toLowerCase().includes(search) || r.summary.toLowerCase().includes(search);
  });
  res.status(200).json(ApiResponse.ok("Callers", { callers, counts }));
});

const customerParam = (req: Request) => {
  const customer = digitsOf(req.params.customer);
  if (customer.length < 6) throw ApiError.badRequest("Invalid number");
  return customer;
};

// GET /api/admin/calling/callers/:customer — one caller: their calls (each with its cost), what they cost in all (the
// phone line and Organic Mitra's AI), and their conversations with Organic Mitra
export const getCaller = asyncHandler(async (req: Request, res: Response) => {
  const customer = customerParam(req);
  const [calls, chats, rate] = await Promise.all([
    PhoneCall.find({ customer })
      .sort({ createdAt: -1 })
      .limit(200)
      .select({
        direction: 1,
        status: 1,
        createdAt: 1,
        durationSec: 1,
        "recording.url": 1,
        "recording.durationSec": 1,
        "transfer.status": 1,
        "transfer.to": 1,
        hangupCause: 1,
        purpose: 1,
        cost: 1,
        sessionId: 1,
      })
      .lean<any[]>(),
    Chat.find({ source: "phone", "visitor.ip": keyOf(customer) })
      .sort({ createdAt: -1 })
      .limit(20)
      .select({ sessionId: 1, createdAt: 1, updatedAt: 1, closed: 1, closedBy: 1, "lead.name": 1, "memory.summary": 1, messages: { $slice: -200 } })
      .lean<any[]>(),
    usdToInr(),
  ]);
  // Organic Mitra's AI for their calls (OpenAI, Deepgram, Sarvam, ElevenLabs), kept per conversation (chat.usage)
  const sessions = [...new Set([...calls.map((c) => c.sessionId), ...chats.map((c) => c.sessionId)].filter(Boolean).map(String))];
  const [ai] = sessions.length
    ? await ChatUsage.aggregate([
        { $match: { sessionId: { $in: sessions } } },
        {
          $group: {
            _id: null,
            usd: { $sum: "$costUsd" },
            llmUsd: { $sum: "$llmUsd" },
            sttUsd: { $sum: "$sttUsd" },
            ttsUsd: { $sum: "$ttsUsd" },
            tokens: { $sum: { $add: [{ $ifNull: ["$llmIn", 0] }, { $ifNull: ["$llmOut", 0] }] } },
            sttSeconds: { $sum: "$sttSeconds" },
            ttsChars: { $sum: "$ttsChars" },
          },
        },
      ])
    : [];
  // The phone line (Plivo): each call's own cost, in ₹ at its day's rate when kept, else today's
  const lineInr = (c: any) => (c.cost?.inr ?? (c.cost?.amount ? inr(c.cost.amount, rate) : 0)) || 0;
  const plivoInr = calls.reduce((n, c) => n + lineInr(c), 0);
  const aiInr = inr(ai?.usd || 0, rate);
  const seconds = calls.reduce((n, c) => n + (c.durationSec || 0), 0);
  const answered = calls.filter((c) => (c.durationSec || 0) > 0).length;
  res.status(200).json(
    ApiResponse.ok("Caller", {
      customer,
      totals: {
        calls: calls.length,
        inbound: calls.filter((c) => c.direction === "inbound").length,
        outbound: calls.filter((c) => c.direction === "outbound").length,
        answered,
        missed: calls.length - answered,
        seconds,
        averageSeconds: answered ? Math.round(seconds / answered) : 0,
        recordings: calls.filter((c) => c.recording?.url).length,
        recordedSeconds: calls.reduce((n, c) => n + (c.recording?.url ? c.recording.durationSec || c.durationSec || 0 : 0), 0),
        transfers: calls.filter((c) => c.transfer?.to).length,
        transfersAnswered: calls.filter((c) => c.transfer?.status === "answered").length,
        firstAt: calls.length ? calls[calls.length - 1].createdAt : null,
        lastAt: calls.length ? calls[0].createdAt : null,
        cost: {
          plivoInr: Math.round(plivoInr * 100) / 100,
          aiInr,
          totalInr: Math.round((plivoInr + aiInr) * 100) / 100,
          aiParts: { replyInr: inr(ai?.llmUsd || 0, rate), hearingInr: inr(ai?.sttUsd || 0, rate), voiceInr: inr(ai?.ttsUsd || 0, rate) },
          perMinuteInr: seconds ? Math.round(((plivoInr + aiInr) / (seconds / 60)) * 100) / 100 : 0,
          rate,
        },
        usage: { tokens: ai?.tokens || 0, hearingMinutes: Math.round(((ai?.sttSeconds || 0) / 60) * 10) / 10, voiceChars: ai?.ttsChars || 0 },
      },
      calls: calls.map((c) => ({
        _id: String(c._id),
        direction: c.direction,
        status: c.status,
        at: c.createdAt,
        seconds: c.durationSec || 0,
        recorded: Boolean(c.recording?.url),
        transfer: c.transfer?.to ? c.transfer.status || "connecting" : null,
        purpose: c.purpose || "",
        hangupCause: c.hangupCause || "",
        costInr: Math.round(lineInr(c) * 100) / 100,
      })),
      chats: chats.map((c) => ({
        _id: String(c._id),
        createdAt: c.createdAt,
        closed: Boolean(c.closed),
        closedBy: c.closedBy || null,
        summary: c.memory?.summary || "",
        messages: ((c.messages || []) as { role: string; content?: string }[])
          .filter((m) => (m.role === "user" || m.role === "assistant") && m.content)
          .map((m) => ({ role: m.role, content: String(m.content) })),
      })),
    })
  );
});

// POST /api/admin/calling/callers/:customer/forget — Organic Mitra forgets them: on their next call she asks their name again
export const forgetCaller = asyncHandler(async (req: Request, res: Response) => {
  const customer = customerParam(req);
  const by = await adminName(req);
  const open = await Chat.find({ source: "phone", "visitor.ip": keyOf(customer), closed: { $ne: true } }).select("sessionId").lean<any[]>();
  markRemoved(open.map((c) => c.sessionId));
  const result = await Chat.updateMany(
    { source: "phone", "visitor.ip": keyOf(customer), closed: { $ne: true } },
    { $set: { closed: true, closedAt: new Date(), closedBy: by } }
  );
  logger.info(`AI Calling: caller XXXXXX${customer.slice(-4)} forgotten by ${by} (${result.modifiedCount} chat(s) closed)`);
  res.status(200).json(ApiResponse.ok("Caller forgotten", { closed: result.modifiedCount }));
});

// DELETE /api/admin/calling/callers/:customer?recordings=keep — everything of theirs: calls, recordings (from Plivo too),
// conversations. recordings=keep: the calls that have a recording stay, with it (Call Recordings); the rest goes
export const deleteCaller = asyncHandler(async (req: Request, res: Response) => {
  const done = await removeCaller(customerParam(req), req.query.recordings === "keep", await adminName(req));
  res.status(200).json(ApiResponse.ok("Caller deleted", done));
});

// POST /api/admin/calling/callers/delete { customers, recordings: "keep" | "delete" } — the callers ticked in the list,
// one after another (25 Nov 2026)
export const deleteCallers = asyncHandler(async (req: Request, res: Response) => {
  const customers = [...new Set((Array.isArray(req.body?.customers) ? req.body.customers : []).map((c: unknown) => digitsOf(c)))].filter(
    (c): c is string => typeof c === "string" && c.length >= 6
  );
  if (!customers.length) throw ApiError.badRequest("No callers chosen");
  if (customers.length > 200) throw ApiError.badRequest("At most 200 callers at a time");
  const keepRecordings = req.body?.recordings === "keep";
  const by = await adminName(req);
  const total = { callers: 0, calls: 0, chats: 0, recordingsKept: 0 };
  for (const customer of customers) {
    const done = await removeCaller(customer, keepRecordings, by);
    total.callers += 1;
    total.calls += done.calls;
    total.chats += done.chats;
    total.recordingsKept += done.recordingsKept;
  }
  res.status(200).json(ApiResponse.ok("Callers deleted", total));
});

/** Everything of one caller: calls, recordings (from Plivo too, unless kept) and conversations */
const removeCaller = async (customer: string, keepRecordings: boolean, by: string) => {
  const calls = await PhoneCall.find({ customer }).select({ _id: 1, "recording.url": 1 }).lean<any[]>();
  let recordingsKept = 0;
  for (const call of calls) {
    if (!call.recording?.url || keepRecordings) continue;
    await deleteCallRecording(String(call._id)).catch((error: any) => {
      recordingsKept += 1;
      logger.warn(`AI Calling: a recording of XXXXXX${customer.slice(-4)} couldn't be deleted from Plivo: ${error?.message}`);
    });
  }
  const chats = await Chat.find({ source: "phone", "visitor.ip": keyOf(customer) }).select("sessionId").lean<any[]>();
  markRemoved(chats.map((c) => c.sessionId));
  // (recordings kept: only the calls without one go; a deleted recording has no url any more, so its call goes too)
  const calls$ = keepRecordings ? { customer, "recording.url": { $in: [null, ""] } } : { customer };
  const [removedCalls, removedChats] = await Promise.all([PhoneCall.deleteMany(calls$), Chat.deleteMany({ source: "phone", "visitor.ip": keyOf(customer) })]);
  logger.info(
    `AI Calling: caller XXXXXX${customer.slice(-4)} deleted by ${by}: ${removedCalls.deletedCount} call(s), ${removedChats.deletedCount} chat(s)${keepRecordings ? " (calls with a recording kept)" : recordingsKept ? `, ${recordingsKept} recording(s) left on Plivo` : ""}`
  );
  return { calls: removedCalls.deletedCount, chats: removedChats.deletedCount, recordingsKept };
};

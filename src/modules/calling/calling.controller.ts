import { languageAsked, translateTexts } from "../chat/chat.translate";
import { adminName } from "../chat/inbox.controller";
import { traceStep } from "../chat/chat.trace";
import { Request, Response } from "express";
import mongoose from "mongoose";
import asyncHandler from "../../utils/asyncHandler";
import { ApiError } from "../../utils/ApiError";
import { ApiResponse } from "../../utils/ApiResponse";
import { logger } from "../../utils/logger";
import { env } from "../../config/env";
import Chat from "../../models/chat/Chat.model";
import PhoneCall from "../../models/calling/PhoneCall.model";
import { CallNumber, TelephonyConfig } from "../../models/calling/Telephony.model";
import { VoiceAgent } from "../../models/calling/VoiceAgent.model";
import { callAvailable, pipelineAvailable } from "../chat/chat.call";
import * as agents from "./calling.agents";
import { callTranscript, notEnglish, previewAfterCall, resendAfterCall, teamMemberOf } from "./calling.aftercall";
import { createHash } from "crypto";
import { awaitLine } from "./calling.bridge";
import * as campaigns from "./calling.campaigns";
import { conferenceAnswer, conferenceStatus, teamAccept, teamAnswer, teamCallEnded } from "./calling.conference";
import { inr, usdToInr } from "../../services/currency";
import { costOfSessions, costsBySession, inRupees } from "../chat/chat.usage";
import { afterTransferXml, envPlivo, fetchRecording, fromPlivo, plivoNumber, publicUrl, teamConfirmXml } from "./calling.plivo";
import { unseal } from "./calling.secrets";
import { answerCall, callEnded, placeOutboundCall, recordingReady } from "./calling.service";
import { DEFAULT_NOTICE, callingSettings, deleteCallRecording, inCallingHours, saveCallingSettings } from "./calling.settings";
import { chainNumber, chainPerson, holdLineXml, holdMusicInfo, ringAgainXml } from "./calling.holdmusic";
import { firstTransferNumber, transferReady } from "./calling.team";
import { runCallTool } from "../chat/chat.controller";
import { seedPresetAgents } from "./calling.presets";
import { testAgentChat } from "./calling.test";
import * as telephony from "./calling.telephony";

const byOf = (req: Request) => {
  const user = req.user as { id?: string; email?: string; name?: string } | undefined;
  return String(user?.email || user?.name || user?.id || "Admin");
};

/* ── Plivo webhooks (signed with the account's auth token) ── */

const paramsOf = (req: Request) => (req.body && typeof req.body === "object" ? req.body : {}) as Record<string, any>;

/** The tokens a webhook may be signed with: its configuration's (?cfg=…), else the server's and every saved Plivo account's */
const plivoTokens = async (req: Request) => {
  const cfg = typeof req.query.cfg === "string" && mongoose.isValidObjectId(req.query.cfg) ? req.query.cfg : null;
  const configs = await TelephonyConfig.find({ provider: "plivo", active: true, ...(cfg ? { _id: cfg } : {}) }).lean<any[]>();
  const tokens = configs.map((c) => unseal(String(c.secrets?.authToken || "")));
  const fromEnv = envPlivo();
  if (!cfg && fromEnv) tokens.unshift(fromEnv.authToken);
  return tokens.filter(Boolean);
};

const signed = async (req: Request) => {
  const tokens = await plivoTokens(req);
  const ok = tokens.some((token) => fromPlivo(req.originalUrl, paramsOf(req), req.headers, token));
  if (!ok) logger.warn(`AI Calling: ${req.originalUrl.split("?")[0]} without a valid Plivo signature (${req.ip})`);
  return ok;
};

const query = (req: Request, key: string) => (typeof req.query[key] === "string" ? (req.query[key] as string) : undefined);

// POST /api/calling/plivo/answer — a call is answered: Organic Mitra (as its agent) takes it
export const plivoAnswer = asyncHandler(async (req: Request, res: Response) => {
  if (!(await signed(req))) {
    res.status(403).type("text/plain").send("Forbidden");
    return;
  }
  const p = paramsOf(req);
  traceStep(`call-${String(p.CallUUID || "")}`, "phone", "plivo", `${String(p.Direction || "").toLowerCase() === "outbound" ? "outgoing" : "incoming"} call answered`);
  const result = await answerCall({
    callUuid: String(p.CallUUID || ""),
    direction: String(p.Direction || "").toLowerCase() === "outbound" ? "outbound" : "inbound",
    from: String(p.From || ""),
    to: String(p.To || ""),
    placedCallId: query(req, "call"),
    configId: query(req, "cfg"),
  });
  if (result.token && result.line) awaitLine(result.token, result.line);
  res.status(200).type("application/xml").send(result.xml);
});

// POST /api/calling/plivo/hangup — the call ended
export const plivoHangup = asyncHandler(async (req: Request, res: Response) => {
  if (await signed(req)) await callEnded(paramsOf(req), query(req, "call"));
  res.status(200).type("text/plain").send("OK");
});

// POST /api/calling/plivo/conference?call&cfg — a transfer the agent stays on: the caller joins a 3-way call
export const plivoConference = asyncHandler(async (req: Request, res: Response) => {
  if (!(await signed(req))) {
    res.status(403).type("text/plain").send("Forbidden");
    return;
  }
  res.status(200).type("application/xml").send(await conferenceAnswer(String(query(req, "call") || ""), query(req, "cfg")));
});

// POST /api/calling/plivo/team-answer?call&cfg&try — the team member picked up their own call: it joins the 3-way call
export const plivoTeamAnswer = asyncHandler(async (req: Request, res: Response) => {
  if (!(await signed(req))) {
    res.status(403).type("text/plain").send("Forbidden");
    return;
  }
  res.status(200).type("application/xml").send(await teamAnswer(String(query(req, "call") || ""), query(req, "cfg"), Number(query(req, "try")) || undefined));
});

// POST /api/calling/plivo/team-accept?call&cfg&try — what the team member pressed after picking up: 1 joins the 3-way call
export const plivoTeamAccept = asyncHandler(async (req: Request, res: Response) => {
  if (!(await signed(req))) {
    res.status(403).type("text/plain").send("Forbidden");
    return;
  }
  res
    .status(200)
    .type("application/xml")
    .send(await teamAccept(String(query(req, "call") || ""), String(paramsOf(req).Digits || ""), query(req, "cfg"), Number(query(req, "try")) || undefined));
});

// POST /api/calling/plivo/team-confirm — the line a team member hears on picking up a plain transfer (press 1: <Dial
// confirmSound>). Only words, so not signed: Plivo's fetch of it may not be.
export const plivoTeamConfirm = (_req: Request, res: Response) => {
  res.status(200).type("application/xml").send(teamConfirmXml());
};

// POST /api/calling/plivo/team-hangup?call&cfg&try — the team member's own call ended (not picked up: the next one)
export const plivoTeamHangup = asyncHandler(async (req: Request, res: Response) => {
  if (await signed(req)) await teamCallEnded(String(query(req, "call") || ""), paramsOf(req), query(req, "cfg"), Number(query(req, "try")) || undefined);
  res.status(200).type("text/plain").send("OK");
});

// POST /api/calling/plivo/mpc-status?call&cfg — what happens in that 3-way call (the team member joined, left…)
export const plivoConferenceStatus = asyncHandler(async (req: Request, res: Response) => {
  if (await signed(req)) await conferenceStatus(String(query(req, "call") || ""), paramsOf(req), query(req, "cfg"), Number(query(req, "try")) || undefined);
  res.status(200).type("text/plain").send("OK");
});

// POST /api/calling/plivo/recording — the call's recording is ready
export const plivoRecording = asyncHandler(async (req: Request, res: Response) => {
  if (await signed(req)) await recordingReady(paramsOf(req));
  res.status(200).type("text/plain").send("OK");
});

type CallLevelKey = "tier1" | "tier2" | "tier3" | "hod" | "super_hod" | "admin" | "super_admin";

// POST /api/calling/plivo/ring-team?call&cfg — a plain transfer's first ring: the first one on its Transfer Team list
// (her stream is moved here when she hands the call over; how it went comes to transfer-done)
export const plivoRingTeam = asyncHandler(async (req: Request, res: Response) => {
  if (!(await signed(req))) {
    res.status(403).type("text/plain").send("Forbidden");
    return;
  }
  const id = query(req, "call");
  const call = id && mongoose.isValidObjectId(id) ? await PhoneCall.findById(id).select({ transfer: 1, direction: 1, to: 1, from: 1, configId: 1 }).lean<any>() : null;
  const number = call ? chainNumber(call, 1) || String(call.transfer?.to || "") || (await firstTransferNumber()) : "";
  if (!call || !number) {
    res.status(200).type("application/xml").send(afterTransferXml(false));
    return;
  }
  res
    .status(200)
    .type("application/xml")
    .send(
      await ringAgainXml({
        callId: String(call._id),
        configId: query(req, "cfg") || (call.configId ? String(call.configId) : undefined),
        attempt: 1,
        number: plivoNumber(number),
        callerId: plivoNumber(call.direction === "inbound" ? call.to : call.from),
        first: true,
        ringSeconds: (await callingSettings()).ringSeconds[(chainPerson(call, 1)?.level || "tier1") as CallLevelKey],
        confirm: (await callingSettings()).teamPressToJoin,
      })
    );
});

// POST /api/calling/plivo/transfer-done?call&cfg — how the handover went (the <Dial> after her stream in the answer XML:
// her transfer, or her line lost); not answered: the team calls them back
export const plivoTransferDone = asyncHandler(async (req: Request, res: Response) => {
  if (!(await signed(req))) {
    res.status(403).type("text/plain").send("Forbidden");
    return;
  }
  const p = paramsOf(req);
  const status = String(p.DialStatus || "").toLowerCase();
  const seconds = Number(p.DialBLegDuration || p.DialBLegBillDuration || 0) || 0;
  const answered = status === "completed" || seconds > 0;
  const id = query(req, "call");
  // Which ring this was (the senior rung again while the caller waits on hold)
  const attempt = Math.max(1, Number(query(req, "try")) || 1);
  const call =
    id && mongoose.isValidObjectId(id) ? await PhoneCall.findById(id).select({ sessionId: 1, customer: 1, transfer: 1, direction: 1, to: 1, from: 1, configId: 1 }).lean<any>() : null;
  const settings = await callingSettings();
  /* Not picked up (busy, or rang out): the caller isn't let go — on hold with the music and her lines, the senior rung
     again — until Calling Settings' hold time is over (24 Nov 2026). They may hang up any time (a call back is noted). */
  const heldMs = call?.transfer?.at ? Date.now() - new Date(call.transfer.at).getTime() : 0;
  const callerGone = /completed|hangup/i.test(String(p.CallStatus || "")) || /^(?:originator|caller)/i.test(String(p.DialHangupCause || ""));
  if (call && !answered && !callerGone && settings.holdMinutes > 0 && heldMs < settings.holdMinutes * 60_000 && (call.transfer?.status || "connecting") === "connecting") {
    // The next one on the Transfer Team's list (Tier 1 → … → Admin), else the same number again
    const next = chainNumber(call, attempt + 1);
    const to = next ? `+${next}` : call.transfer?.to || settings.transferNumber;
    if (to) {
      // (Her line lost, the call went to the team by itself: the hold is timed from now)
      await PhoneCall.updateOne(
        { _id: call._id },
        { $set: { "transfer.to": to, "transfer.status": "connecting", "transfer.attempt": attempt + 1, ...(call.transfer?.at ? {} : { "transfer.at": new Date() }) } }
      );
      logger.info(`AI Calling: the team didn't pick up call ${call._id} (${status || "no status"}, ring ${attempt}): the caller is on hold, ringing again`);
      res
        .status(200)
        .type("application/xml")
        .send(
          await ringAgainXml({
            callId: String(call._id),
            configId: query(req, "cfg") || (call.configId ? String(call.configId) : undefined),
            attempt: attempt + 1,
            number: plivoNumber(to),
            callerId: plivoNumber(call.direction === "inbound" ? call.to : call.from),
            // Transfer Settings: how long this one's phone rings, and the pause before it
            ringSeconds: settings.ringSeconds[(chainPerson(call, attempt + 1)?.level || "tier1") as keyof typeof settings.ringSeconds],
            gapSeconds: settings.ringGapSeconds,
            confirm: settings.teamPressToJoin,
          })
        );
      return;
    }
  }
  let said = "";
  if (call) {
    // Not handed over by her: her line was lost and the call went on to the team by itself
    const lineLost = !call.transfer?.to;
    if (lineLost) logger.warn(`AI Calling: the line with the agent was lost on call ${call._id}; it went to the team (${status || "no status"})`);
    // Noted once: here, or by the hangup if the caller left while on hold (calling.service holdLeft)
    const settled = await PhoneCall.findOneAndUpdate(
      { _id: call._id, "transfer.status": { $nin: ["answered", "no-answer", "busy", "failed"] } },
      {
        $set: {
          ...(lineLost ? { "transfer.to": `+${await firstTransferNumber()}` } : {}),
          "transfer.status": answered ? "answered" : status === "busy" ? "busy" : status === "failed" ? "failed" : "no-answer",
          "transfer.seconds": seconds,
        },
      }
    ).lean<any>();
    if (!answered && call.sessionId) said = await holdLineXml("end", String(call._id)).catch(() => "");
    if (!answered && settled && call.sessionId)
      await runCallTool(
        call.sessionId,
        "request_callback",
        { preferred_time: "As soon as possible (the call was handed to the team, who didn't pick up)" },
        { ip: `phone-${call.customer || "unknown"}`, userAgent: "Phone call (Plivo, transfer)" }
      ).catch((error) => logger.warn(`AI Calling: callback after an unanswered transfer failed: ${error?.message}`));
  }
  res.status(200).type("application/xml").send(afterTransferXml(answered, said));
});

/* ── Admin: status, overview, calls ── */

// GET /api/admin/calling/status — whether calls can be taken and made
export const callingStatus = asyncHandler(async (_req: Request, res: Response) => {
  const [plivo, caller, agentCount, configCount] = await Promise.all([telephony.resolvePlivo(), telephony.callerNumber(), VoiceAgent.countDocuments({ active: true }), TelephonyConfig.countDocuments()]);
  res.status(200).json(
    ApiResponse.ok("AI Calling", {
      plivo: Boolean(plivo && publicUrl()),
      number: caller?.number || null,
      voicePipeline: pipelineAvailable(),
      available: callAvailable(),
      recording: (await callingSettings()).recordCalls,
      transfer: await transferReady(),
      agents: agentCount,
      configs: configCount,
      publicUrl: publicUrl() || null,
      urls: publicUrl() ? telephony.webhookUrls(plivo?.configId) : null,
    })
  );
});

const PAGE_SIZE = 25;

const filled = (path: string) => ({ $gt: [{ $strLenCP: { $ifNull: [path, ""] } }, 0] });

/** Totals of the calls that match: counts, talk time, transfers, WhatsApp sent and the cost (USD, and ₹) */
const callTotals = async (match: Record<string, any>) => {
  const rate = await usdToInr();
  const [t] = await PhoneCall.aggregate([
    { $match: match },
    {
      $group: {
        _id: null,
        calls: { $sum: 1 },
        inbound: { $sum: { $cond: [{ $eq: ["$direction", "inbound"] }, 1, 0] } },
        outbound: { $sum: { $cond: [{ $eq: ["$direction", "outbound"] }, 1, 0] } },
        answered: { $sum: { $cond: [{ $gt: ["$durationSec", 0] }, 1, 0] } },
        missed: { $sum: { $cond: [{ $in: ["$status", ["no-answer", "busy", "failed", "cancelled"]] }, 1, 0] } },
        seconds: { $sum: "$durationSec" },
        recorded: { $sum: { $cond: [filled("$recording.url"), 1, 0] } },
        recordedSeconds: { $sum: { $cond: [filled("$recording.url"), { $ifNull: ["$recording.durationSec", 0] }, 0] } },
        transferred: { $sum: { $cond: [filled("$transfer.to"), 1, 0] } },
        transferAnswered: { $sum: { $cond: [{ $eq: ["$transfer.status", "answered"] }, 1, 0] } },
        teamSeconds: { $sum: { $ifNull: ["$transfer.seconds", 0] } },
        usd: { $sum: { $ifNull: ["$cost.amount", 0] } },
        inr: { $sum: { $ifNull: ["$cost.inr", { $multiply: [{ $ifNull: ["$cost.amount", 0] }, rate] }] } },
        whatsappCustomer: { $sum: { $cond: [{ $eq: ["$whatsapp.customer.sent", true] }, 1, 0] } },
        whatsappTeam: { $sum: { $cond: [{ $eq: ["$whatsapp.team.sent", true] }, 1, 0] } },
      },
    },
  ]);
  const { _id, ...found } = t || {};
  void _id;
  const r = {
    calls: 0,
    inbound: 0,
    outbound: 0,
    answered: 0,
    missed: 0,
    seconds: 0,
    recorded: 0,
    recordedSeconds: 0,
    transferred: 0,
    transferAnswered: 0,
    teamSeconds: 0,
    usd: 0,
    inr: 0,
    whatsappCustomer: 0,
    whatsappTeam: 0,
    ...found,
  };
  return { ...r, usd: Math.round(r.usd * 10000) / 10000, inr: Math.round(r.inr * 100) / 100, rate };
};

/**
 * The calls' conversations: the caller's name and the case summary, from their chat (the call's own report first); the
 * agent's name; the team member a call was handed to; and the cost in rupees (at the call's day's rate, else today's)
 */
const withConversations = async (calls: any[]) => {
  const sessionIds = [...new Set(calls.map((c) => c.sessionId).filter(Boolean))];
  const agentIds = [...new Set(calls.map((c) => String(c.agentId || "")).filter((id) => mongoose.isValidObjectId(id)))];
  const transferNumbers = [...new Set(calls.map((c) => c.transfer?.to).filter(Boolean))] as string[];
  // (and what each call's AI cost — OpenAI, Deepgram, Sarvam, her voice — by its chat: 28 Nov 2026, the list showed only
  // the phone line's cost)
  const [rate, members, aiBySession] = await Promise.all([
    usdToInr(),
    Promise.all(transferNumbers.map(async (n) => [n, await teamMemberOf(n)] as const)),
    costsBySession(sessionIds).catch(() => new Map()),
  ]);
  const memberOf = new Map(members);
  const [chats, agentDocs] = await Promise.all([
    sessionIds.length
      ? Chat.find({ sessionId: { $in: sessionIds } })
          .select({ sessionId: 1, "lead.name": 1, "memory.need": 1, "memory.summary": 1, "callback.status": 1 })
          .lean<any[]>()
      : [],
    agentIds.length ? VoiceAgent.find({ _id: { $in: agentIds } }).select({ name: 1 }).lean<any[]>() : [],
  ]);
  const bySession = new Map(chats.map((c) => [c.sessionId, c]));
  const agentName = new Map(agentDocs.map((a) => [String(a._id), a.name]));
  const views = calls.map((call) => {
    const chat = bySession.get(call.sessionId);
    return {
      ...call,
      name: chat?.lead?.name || null,
      need: call.report?.need || chat?.memory?.need || null,
      summary: call.report?.summary || chat?.memory?.summary || null,
      callback: chat?.callback?.status || null,
      agentName: call.agentId ? agentName.get(String(call.agentId)) || null : null,
      recording: call.recording?.url ? { durationSec: call.recording.durationSec, at: call.recording.at } : null,
      cost: call.cost?.amount ? { ...call.cost, inr: call.cost.inr ?? inr(call.cost.amount, rate), rate: call.cost.rate ?? rate } : call.cost || null,
      aiCost: aiBySession.has(call.sessionId) ? inRupees(aiBySession.get(call.sessionId), rate) : null,
      transferName: call.transfer?.to ? memberOf.get(call.transfer.to) || null : null,
    };
  });
  return inEnglish(views);
};

/* A call's need and summary are shown in English (27 Nov 2026: "अंतिम यात्रा"): those written in Hindi before the report
   was kept in English, or taken from the chat's notes, are put into English (kept, so each is done once) */
const inEnglish = async <T extends { need?: string | null; summary?: string | null }>(views: T[]): Promise<T[]> => {
  const texts = [...new Set(views.flatMap((v) => [v.need, v.summary]).filter((t): t is string => notEnglish(t)))];
  if (!texts.length) return views;
  try {
    const { texts: out } = await translateTexts("English", texts, `calls-en:${createHash("sha1").update(texts.join("\n")).digest("hex")}`);
    const english = new Map(texts.map((t, i) => [t, out[i] || t]));
    return views.map((v) => ({ ...v, need: v.need ? english.get(v.need) ?? v.need : v.need, summary: v.summary ? english.get(v.summary) ?? v.summary : v.summary }));
  } catch {
    return views;
  }
};

const dateRange = (req: Request) => {
  const from = req.query.from ? new Date(String(req.query.from)) : null;
  const to = req.query.to ? new Date(String(req.query.to)) : null;
  const range: Record<string, Date> = {};
  if (from && !isNaN(from.getTime())) range.$gte = from;
  if (to && !isNaN(to.getTime())) range.$lte = to;
  return Object.keys(range).length ? { createdAt: range } : {};
};

/* What these calls' AI cost (27 Nov 2026, the cards on Inbound / Outbound Calls): their conversations' usage — OpenAI,
   Deepgram, Sarvam, ElevenLabs — on the days of the period asked for (a caller's chat goes on over their calls, so its
   other days are left out). Plivo's charge is on each call (callTotals). */
const indiaDay = (at: Date) => new Date(at.getTime() + 5.5 * 60 * 60 * 1000).toISOString().slice(0, 10);
const callsAiCost = async (filter: Record<string, any>, req: Request) => {
  const sessions = (await PhoneCall.distinct("sessionId", filter)).map(String);
  const range = dateRange(req).createdAt as { $gte?: Date; $lte?: Date } | undefined;
  return costOfSessions(sessions, { from: range?.$gte ? indiaDay(range.$gte) : undefined, to: range?.$lte ? indiaDay(range.$lte) : undefined });
};

// GET /api/admin/calling/calls?page&direction&status&q&from&to&recorded&agentId&campaignId — Call Logs
export const listCalls = asyncHandler(async (req: Request, res: Response) => {
  const page = Math.max(1, Number(req.query.page) || 1);
  const limit = Math.min(100, Math.max(1, Number(req.query.limit) || PAGE_SIZE));
  const filter: Record<string, any> = { ...dateRange(req) };
  if (req.query.direction === "inbound" || req.query.direction === "outbound") filter.direction = req.query.direction;
  if (typeof req.query.status === "string" && req.query.status) filter.status = req.query.status;
  if (req.query.recorded === "true") filter["recording.url"] = { $exists: true, $ne: "" };
  for (const key of ["agentId", "campaignId"]) {
    const id = query(req, key);
    if (id && mongoose.isValidObjectId(id)) filter[key] = new mongoose.Types.ObjectId(id);
  }
  const q = String(req.query.q || "").replace(/\D/g, "").slice(-10);
  if (q) filter.customer = { $regex: q };
  const [total, calls, totals, ai] = await Promise.all([
    PhoneCall.countDocuments(filter),
    PhoneCall.find(filter)
      .sort({ createdAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .lean<any[]>(),
    callTotals(filter),
    callsAiCost(filter, req),
  ]);
  res.status(200).json(
    ApiResponse.ok("Calls", { calls: await withConversations(calls), total, page, pages: Math.ceil(total / limit), totals: { ...totals, ai: inRupees(ai, totals.rate) } })
  );
});

// GET /api/admin/calling/calls/:id — one call: its details and what was said
export const getCall = asyncHandler(async (req: Request, res: Response) => {
  if (!mongoose.isValidObjectId(req.params.id)) throw ApiError.notFound("Call not found");
  const call = await PhoneCall.findById(req.params.id).lean<any>();
  if (!call) throw ApiError.notFound("Call not found");
  const chat = call.sessionId
    ? await Chat.findOne({ sessionId: call.sessionId }).select({ sessionId: 1, visitorName: 1, lead: 1, memory: 1, callback: 1, messages: 1 }).lean<any>()
    : null;
  // What was said in this call: the chat's messages from when it was answered until it ended
  const transcript = callTranscript(call, chat?.messages);
  const [view] = await withConversations([call]);
  res.status(200).json(ApiResponse.ok("Call", { call: view, transcript, lead: chat?.lead || null, memory: chat?.memory || null, callback: chat?.callback || null }));
});

/* POST /api/admin/calling/calls/:id/translate { language } → { language, texts }: what was said in the call, line by line, in
   the language the team picks — to read only (26 Nov 2026), as Chat Conversations' Translate */
export const translateCall = asyncHandler(async (req: Request, res: Response) => {
  if (!mongoose.isValidObjectId(req.params.id)) throw ApiError.notFound("Call not found");
  const language = languageAsked(req.body?.language);
  if (!language) throw ApiError.badRequest("Choose a language");
  const call = await PhoneCall.findById(req.params.id).lean<any>();
  if (!call) throw ApiError.notFound("Call not found");
  const chat = call.sessionId ? await Chat.findOne({ sessionId: call.sessionId }).select({ messages: 1 }).lean<any>() : null;
  const lines = callTranscript(call, chat?.messages);
  const key = `call:${call._id}:${language.toLowerCase()}:${lines.length}:${new Date(call.updatedAt || 0).getTime()}`;
  const { texts, cached } = await translateTexts(
    language,
    lines.map((l) => l.text),
    key
  );
  res.status(200).json(ApiResponse.ok("Translated", { language, texts, cached }));
});

// POST /api/admin/calling/calls/:id/after-call?send=false — the call's report and WhatsApp again (to the caller and the
// team); with send=false only the report is written (nothing is sent)
export const resendCallSummary = asyncHandler(async (req: Request, res: Response) => {
  if (!mongoose.isValidObjectId(req.params.id)) throw ApiError.notFound("Call not found");
  const id = String(req.params.id);
  const call = req.query.send === "false" ? await previewAfterCall(id).then(() => PhoneCall.findById(id).lean<any>()) : await resendAfterCall(id);
  if (!call) throw ApiError.notFound("Call not found");
  const [view] = await withConversations([call]);
  res.status(200).json(ApiResponse.ok("Sent", { call: view }));
});

// GET /api/admin/calling/calls/:id/recording — plays the recording (fetched from Plivo; never a public link)
export const playRecording = asyncHandler(async (req: Request, res: Response) => {
  if (!mongoose.isValidObjectId(req.params.id)) throw ApiError.notFound("Recording not found");
  const call = await PhoneCall.findById(req.params.id).select({ recording: 1, customer: 1, createdAt: 1, configId: 1 }).lean<any>();
  if (!call?.recording?.url) throw ApiError.notFound("Recording not found");
  const plivo = await telephony.resolvePlivo(call.configId ? String(call.configId) : undefined);
  if (!plivo) throw ApiError.notFound("The Plivo account of this recording isn't available");
  const { contentType, data } = await fetchRecording(plivo.account, call.recording.url);
  const day = new Date(call.createdAt).toISOString().slice(0, 10);
  res.setHeader("Content-Type", contentType);
  res.setHeader("Content-Length", String(data.length));
  res.setHeader("Cache-Control", "private, no-store");
  res.setHeader("Content-Disposition", `${req.query.download === "true" ? "attachment" : "inline"}; filename="call-${day}-${String(call.customer || "").slice(-4)}.mp3"`);
  res.status(200).send(data);
});

// DELETE /api/admin/calling/calls/:id/recording — the recording is deleted (from Plivo too)
export const removeRecording = asyncHandler(async (req: Request, res: Response) => {
  await deleteCallRecording(String(req.params.id));
  res.status(200).json(ApiResponse.ok("Recording deleted", null));
});

/* DELETE /api/admin/calling/calls/:id — one call taken out of the logs (27 Nov 2026, the calls' Action column), with its
   recording (from Plivo too). What was said stays in the caller's conversation (Caller History deletes that). A call still
   going on can't be deleted; one left "Ringing" for over an hour (its end never reported) can. */
const STUCK_AFTER_MS = 60 * 60 * 1000;
export const deleteCall = asyncHandler(async (req: Request, res: Response) => {
  const id = String(req.params.id);
  const call = mongoose.isValidObjectId(id) ? await PhoneCall.findById(id).select({ status: 1, customer: 1, createdAt: 1 }).lean<any>() : null;
  if (!call) throw ApiError.notFound("Call not found");
  if (["queued", "ringing", "in-progress"].includes(call.status) && Date.now() - new Date(call.createdAt).getTime() < STUCK_AFTER_MS)
    throw ApiError.badRequest("This call is still going on. Delete it once it has ended.");
  await deleteCallRecording(id);
  await PhoneCall.deleteOne({ _id: call._id });
  logger.info(`AI Calling: call ${id} (XXXXXX${String(call.customer || "").slice(-4)}) deleted by ${await adminName(req)}`);
  res.status(200).json(ApiResponse.ok("Call deleted", null));
});

// GET / PUT /api/admin/calling/settings — Calling Settings (transfer number, recording, calling hours)
export const getCallingSettings = asyncHandler(async (_req: Request, res: Response) => {
  res.status(200).json(
    ApiResponse.ok("Calling settings", { settings: await callingSettings(), defaults: { recordingNotice: DEFAULT_NOTICE }, inCallingHours: inCallingHours(), holdMusic: await holdMusicInfo() })
  );
});
export const putCallingSettings = asyncHandler(async (req: Request, res: Response) => {
  res.status(200).json(
    ApiResponse.ok("Saved", {
      settings: await saveCallingSettings(req.body || {}, byOf(req)),
      defaults: { recordingNotice: DEFAULT_NOTICE },
      inCallingHours: inCallingHours(),
      holdMusic: await holdMusicInfo(),
    })
  );
});

// POST /api/admin/calling/calls { to, purpose, agentId, numberId } — Organic Mitra calls this number now
export const makeCall = asyncHandler(async (req: Request, res: Response) => {
  const call = await placeOutboundCall({
    to: String(req.body.to || ""),
    purpose: req.body.purpose ? String(req.body.purpose) : undefined,
    agentId: req.body.agentId ? String(req.body.agentId) : undefined,
    numberId: req.body.numberId ? String(req.body.numberId) : undefined,
    name: req.body.name ? String(req.body.name) : undefined,
    context: req.body.context ? String(req.body.context) : undefined,
    testAs: req.body.testAs === "inbound" ? "inbound" : undefined,
    placedBy: byOf(req),
  });
  res.status(201).json(ApiResponse.ok("Calling", { call }));
});

// GET /api/admin/calling/overview?from&to — Calling Overview
export const callingOverview = asyncHandler(async (req: Request, res: Response) => {
  const match = dateRange(req);
  const t = await callTotals(match);
  const days = await PhoneCall.aggregate([
    { $match: match },
    {
      $group: {
        _id: { $dateToString: { format: "%Y-%m-%d", date: "$createdAt", timezone: "Asia/Kolkata" } },
        inbound: { $sum: { $cond: [{ $eq: ["$direction", "inbound"] }, 1, 0] } },
        outbound: { $sum: { $cond: [{ $eq: ["$direction", "outbound"] }, 1, 0] } },
        minutes: { $sum: { $divide: ["$durationSec", 60] } },
      },
    },
    { $sort: { _id: 1 } },
  ]);
  const outcomes = await PhoneCall.aggregate([{ $match: match }, { $group: { _id: "$status", count: { $sum: 1 } } }]);
  // Leads from calls: phone chats that asked for a call back in this period
  const sessionIds = await PhoneCall.distinct("sessionId", match);
  const leads = sessionIds.length ? await Chat.countDocuments({ sessionId: { $in: sessionIds }, "callback.status": { $exists: true } }) : 0;
  const live = await PhoneCall.countDocuments({ status: "in-progress", answeredAt: { $gte: new Date(Date.now() - 2 * 60 * 60 * 1000) } });
  res.status(200).json(
    ApiResponse.ok("Overview", {
      calls: t.calls,
      inbound: t.inbound,
      outbound: t.outbound,
      answered: t.answered,
      missed: t.missed,
      minutes: Math.round(t.seconds / 6) / 10,
      avgSeconds: t.answered ? Math.round(t.seconds / t.answered) : 0,
      cost: { amount: t.usd, currency: "USD", inr: t.inr, rate: t.rate },
      recorded: t.recorded,
      transferred: t.transferred,
      transferAnswered: t.transferAnswered,
      whatsappCustomer: t.whatsappCustomer,
      whatsappTeam: t.whatsappTeam,
      leads,
      live,
      days: days.map((d) => ({ date: d._id, inbound: d.inbound, outbound: d.outbound, minutes: Math.round(d.minutes * 10) / 10 })),
      outcomes: Object.fromEntries(outcomes.map((o) => [o._id, o.count])),
    })
  );
});

const escapeRegex = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

// GET /api/admin/calling/leads?page&q&callback&from&to — people Organic Mitra spoke to on the phone who gave their details or asked for a call back
export const listCallLeads = asyncHandler(async (req: Request, res: Response) => {
  const page = Math.max(1, Number(req.query.page) || 1);
  const limit = 25;
  const base: Record<string, any>[] = [
    { source: "phone" },
    { $or: [{ "callback.status": { $exists: true } }, { "lead.name": { $nin: [null, "", "Visitor"] } }, { "memory.need": { $nin: [null, ""] } }] },
  ];
  /* The period (27 Nov 2026): the leads on a call in it — a caller's conversation goes on over their calls, so a lead
     from last week who called today is today's too */
  const range = dateRange(req);
  const inPeriod = range.createdAt ? [{ sessionId: { $in: (await PhoneCall.distinct("sessionId", range)).map(String) } }] : [];
  const and: Record<string, any>[] = [...base, ...inPeriod];
  if (req.query.callback === "true") and.push({ "callback.status": { $exists: true } });
  const q = String(req.query.q || "").trim().slice(0, 60);
  if (q) {
    const digits = q.replace(/\D/g, "").slice(-10);
    and.push({ $or: [...(digits.length >= 3 ? [{ "lead.phone": { $regex: digits } }] : []), { "lead.name": { $regex: escapeRegex(q), $options: "i" } }] });
  }
  const filter = { $and: and };
  // The cards: the period's leads and their call backs; new today (in India) and all of them, whatever the period
  const todayStart = new Date(Date.now() + 5.5 * 60 * 60 * 1000);
  todayStart.setUTCHours(0, 0, 0, 0);
  todayStart.setTime(todayStart.getTime() - 5.5 * 60 * 60 * 1000);
  const statsOf = async () => {
    const [[t], all, today] = await Promise.all([
      Chat.aggregate([
        { $match: { $and: [...base, ...inPeriod] } },
        {
          $group: {
            _id: null,
            leads: { $sum: 1 },
            callbacks: { $sum: { $cond: [{ $ifNull: ["$callback.status", false] }, 1, 0] } },
            sentToTeam: { $sum: { $cond: [{ $eq: ["$callback.status", "done"] }, 1, 0] } },
            pending: { $sum: { $cond: [{ $in: ["$callback.status", ["otp", "details", "confirm"]] }, 1, 0] } },
            followedUp: { $sum: { $cond: [{ $in: ["$workflow.status", ["In Progress", "Follow-up", "Assigned", "Waiting for Visitor", "Resolved"]] }, 1, 0] } },
          },
        },
      ]),
      Chat.countDocuments({ $and: base }),
      Chat.countDocuments({ $and: [...base, { createdAt: { $gte: todayStart } }] }),
    ]);
    return { leads: t?.leads || 0, callbacks: t?.callbacks || 0, sentToTeam: t?.sentToTeam || 0, pending: t?.pending || 0, followedUp: t?.followedUp || 0, all, today };
  };
  const [total, stats, chats] = await Promise.all([
    Chat.countDocuments(filter),
    statsOf(),
    Chat.find(filter)
      .sort({ updatedAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .select({ sessionId: 1, lead: 1, "memory.need": 1, "memory.summary": 1, "memory.nextAction": 1, callback: 1, "workflow.status": 1, createdAt: 1, updatedAt: 1 })
      .lean<any[]>(),
  ]);
  const calls = await PhoneCall.aggregate([
    { $match: { sessionId: { $in: chats.map((c) => c.sessionId) } } },
    { $sort: { createdAt: -1 } },
    {
      $group: {
        _id: "$sessionId",
        calls: { $sum: 1 },
        seconds: { $sum: "$durationSec" },
        lastCallId: { $first: "$_id" },
        lastCallAt: { $first: "$createdAt" },
        lastDirection: { $first: "$direction" },
      },
    },
  ]);
  const bySession = new Map(calls.map((c) => [c._id, c]));
  const leads = chats.map((c) => {
    const call = bySession.get(c.sessionId);
    return {
      sessionId: c.sessionId,
      name: c.lead?.name && c.lead.name !== "Visitor" ? c.lead.name : null,
      phone: c.lead?.phone || null,
      need: c.memory?.need || null,
      summary: c.callback?.summary || c.memory?.summary || null,
      nextAction: c.memory?.nextAction || null,
      callback: c.callback?.status ? { status: c.callback.status, preferredTime: c.callback.preferredTime || null, language: c.callback.language || null, at: c.callback.requestedAt || null } : null,
      followUp: c.workflow?.status || null,
      calls: call?.calls || 0,
      seconds: call?.seconds || 0,
      lastCallId: call?.lastCallId ? String(call.lastCallId) : null,
      lastCallAt: call?.lastCallAt || c.updatedAt,
      lastDirection: call?.lastDirection || null,
    };
  });
  res.status(200).json(ApiResponse.ok("Leads", { leads, total, page, pages: Math.ceil(total / limit), stats }));
});

// GET /api/admin/calling/reports?from&to — calls by agent, by number, by hour of the day (IST) and by type
export const callingReports = asyncHandler(async (req: Request, res: Response) => {
  const match = dateRange(req);
  const rate = await usdToInr();
  const group = (key: unknown) =>
    PhoneCall.aggregate([
      { $match: match },
      {
        $group: {
          _id: key,
          calls: { $sum: 1 },
          answered: { $sum: { $cond: [{ $gt: ["$durationSec", 0] }, 1, 0] } },
          seconds: { $sum: "$durationSec" },
          cost: { $sum: { $ifNull: ["$cost.amount", 0] } },
          costInr: { $sum: { $ifNull: ["$cost.inr", { $multiply: [{ $ifNull: ["$cost.amount", 0] }, rate] }] } },
        },
      },
      { $sort: { calls: -1 } },
    ]);
  const [byAgent, byNumber, byHour, byDirection] = await Promise.all([
    group("$agentId"),
    group("$numberId"),
    group({ $hour: { date: "$createdAt", timezone: "Asia/Kolkata" } }),
    group("$direction"),
  ]);
  const ids = (rows: any[]) => rows.map((r) => r._id).filter((id) => id && mongoose.isValidObjectId(String(id)));
  const [agentDocs, numberDocs] = await Promise.all([
    VoiceAgent.find({ _id: { $in: ids(byAgent) } }).select({ name: 1 }).lean<any[]>(),
    CallNumber.find({ _id: { $in: ids(byNumber) } }).select({ number: 1, label: 1 }).lean<any[]>(),
  ]);
  const agentName = new Map(agentDocs.map((a) => [String(a._id), a.name as string]));
  const numberName = new Map(numberDocs.map((n) => [String(n._id), `${n.number}${n.label ? ` · ${n.label}` : ""}`]));
  const row = (r: any, label: string) => ({
    id: r._id ? String(r._id) : null,
    label,
    calls: r.calls,
    answered: r.answered,
    minutes: Math.round(r.seconds / 6) / 10,
    cost: Math.round(r.cost * 10000) / 10000,
    costInr: Math.round(r.costInr * 100) / 100,
  });
  res.status(200).json(
    ApiResponse.ok("Reports", {
      byAgent: byAgent.map((r) => row(r, r._id ? agentName.get(String(r._id)) || "Deleted agent" : "Organic Mitra (no agent)")),
      byNumber: byNumber.map((r) => row(r, r._id ? numberName.get(String(r._id)) || "Removed number" : env.PLIVO_NUMBER ? `${env.PLIVO_NUMBER} (server number)` : "Server number")),
      byDirection: byDirection.map((r) => row(r, r._id === "inbound" ? "Incoming" : "Outgoing")),
      byHour: Array.from({ length: 24 }, (_, hour) => {
        const r = byHour.find((h) => h._id === hour);
        return { hour, calls: r?.calls || 0, answered: r?.answered || 0, minutes: r ? Math.round(r.seconds / 6) / 10 : 0 };
      }),
    })
  );
});

/* ── Admin: telephony ── */

export const telephonyProviders = asyncHandler(async (_req: Request, res: Response) => {
  res.status(200).json(ApiResponse.ok("Providers", { providers: telephony.providerList() }));
});
export const listTelephony = asyncHandler(async (_req: Request, res: Response) => {
  res.status(200).json(ApiResponse.ok("Configurations", await telephony.listConfigs()));
});
export const getTelephony = asyncHandler(async (req: Request, res: Response) => {
  res.status(200).json(ApiResponse.ok("Configuration", { config: await telephony.getConfig(String(req.params.id)) }));
});
export const saveTelephony = asyncHandler(async (req: Request, res: Response) => {
  const b = req.body || {};
  const config = await telephony.saveConfig(
    { id: req.params.id ? String(req.params.id) : undefined, name: b.name, provider: b.provider, values: b.values || {}, isDefault: Boolean(b.isDefault), active: b.active },
    byOf(req)
  );
  res.status(req.params.id ? 200 : 201).json(ApiResponse.ok("Saved", { config }));
});
export const deleteTelephony = asyncHandler(async (req: Request, res: Response) => {
  await telephony.deleteConfig(String(req.params.id));
  res.status(200).json(ApiResponse.ok("Deleted", null));
});
export const defaultTelephony = asyncHandler(async (req: Request, res: Response) => {
  await telephony.setDefaultConfig(String(req.params.id));
  res.status(200).json(ApiResponse.ok("Default set", { config: await telephony.getConfig(String(req.params.id)) }));
});
export const addTelephonyNumber = asyncHandler(async (req: Request, res: Response) => {
  res.status(201).json(ApiResponse.ok("Number added", { config: await telephony.addNumber(String(req.params.id), req.body || {}) }));
});
export const importTelephonyNumbers = asyncHandler(async (req: Request, res: Response) => {
  res.status(200).json(ApiResponse.ok("Numbers imported", { config: await telephony.importPlivoNumbers(String(req.params.id)) }));
});
export const updateTelephonyNumber = asyncHandler(async (req: Request, res: Response) => {
  res.status(200).json(ApiResponse.ok("Number saved", { config: await telephony.updateNumber(String(req.params.numberId), req.body || {}) }));
});
export const deleteTelephonyNumber = asyncHandler(async (req: Request, res: Response) => {
  res.status(200).json(ApiResponse.ok("Number removed", { config: await telephony.deleteNumber(String(req.params.numberId)) }));
});
export const connectTelephonyNumber = asyncHandler(async (req: Request, res: Response) => {
  res.status(200).json(ApiResponse.ok("Incoming calls set up", { config: await telephony.connectIncoming(String(req.params.numberId)) }));
});
export const listNumbers = asyncHandler(async (_req: Request, res: Response) => {
  res.status(200).json(ApiResponse.ok("Numbers", { numbers: await telephony.allNumbers() }));
});

/* ── Admin: voice agents and knowledge ── */

export const listAgents = asyncHandler(async (_req: Request, res: Response) => {
  const [list, counts] = await Promise.all([
    agents.listAgents(),
    PhoneCall.aggregate([{ $match: { agentId: { $exists: true }, createdAt: { $gte: new Date(Date.now() - 7 * 24 * 60 * 60 * 1000) } } }, { $group: { _id: "$agentId", n: { $sum: 1 } } }]),
  ]);
  const week = new Map(counts.map((c) => [String(c._id), c.n]));
  res.status(200).json(ApiResponse.ok("Agents", { agents: list.map((a) => ({ ...a, callsThisWeek: week.get(String(a._id)) || 0 })) }));
});
export const getAgent = asyncHandler(async (req: Request, res: Response) => {
  res.status(200).json(ApiResponse.ok("Agent", { agent: await agents.getAgent(String(req.params.id)) }));
});
export const saveAgent = asyncHandler(async (req: Request, res: Response) => {
  const agent = await agents.saveAgent(req.body || {}, byOf(req), req.params.id ? String(req.params.id) : undefined);
  res.status(req.params.id ? 200 : 201).json(ApiResponse.ok("Saved", { agent }));
});
export const deleteAgent = asyncHandler(async (req: Request, res: Response) => {
  await agents.deleteAgent(String(req.params.id));
  res.status(200).json(ApiResponse.ok("Deleted", null));
});
export const defaultAgent = asyncHandler(async (req: Request, res: Response) => {
  await agents.setDefaultAgent(String(req.params.id));
  res.status(200).json(ApiResponse.ok("Default set", null));
});

// POST /api/admin/calling/agents/test { agent, direction, purpose, context, message, history } — the agent's test chat
export const testAgent = asyncHandler(async (req: Request, res: Response) => {
  res.status(200).json(ApiResponse.ok("Test reply", await testAgentChat(req.body || {})));
});

// POST /api/admin/calling/agents/presets — adds the ready-made agents that aren't there
export const addPresetAgents = asyncHandler(async (req: Request, res: Response) => {
  const added = await seedPresetAgents(byOf(req));
  res.status(200).json(ApiResponse.ok(added ? `${added} agent(s) added` : "They are already there", { added }));
});

export const listKnowledge = asyncHandler(async (_req: Request, res: Response) => {
  res.status(200).json(ApiResponse.ok("Files", { documents: await agents.listDocs() }));
});
export const uploadKnowledge = asyncHandler(async (req: Request, res: Response) => {
  const file = (req as Request & { file?: { buffer: Buffer; mimetype: string; originalname: string; size: number } }).file;
  if (!file) throw ApiError.badRequest("Choose a file to upload");
  res.status(201).json(ApiResponse.ok("Uploaded", { document: await agents.addDoc(file, String(req.body?.title || ""), byOf(req)) }));
});
export const deleteKnowledge = asyncHandler(async (req: Request, res: Response) => {
  await agents.deleteDoc(String(req.params.id));
  res.status(200).json(ApiResponse.ok("Deleted", null));
});

/* ── Admin: bulk calling ── */

export const listCampaigns = asyncHandler(async (_req: Request, res: Response) => {
  res.status(200).json(ApiResponse.ok("Lists", { campaigns: await campaigns.listCampaigns() }));
});
export const createCampaign = asyncHandler(async (req: Request, res: Response) => {
  res.status(201).json(ApiResponse.ok("List created", await campaigns.createCampaign(req.body || {}, byOf(req))));
});
export const getCampaign = asyncHandler(async (req: Request, res: Response) => {
  res.status(200).json(ApiResponse.ok("List", await campaigns.getCampaign(String(req.params.id), { page: Number(req.query.page) || 1, status: query(req, "status") })));
});
export const campaignAction = asyncHandler(async (req: Request, res: Response) => {
  res.status(200).json(ApiResponse.ok("Updated", await campaigns.setCampaignStatus(String(req.params.id), String(req.params.action))));
});
export const deleteCampaign = asyncHandler(async (req: Request, res: Response) => {
  await campaigns.deleteCampaign(String(req.params.id));
  res.status(200).json(ApiResponse.ok("Deleted", null));
});
export const exportCampaign = asyncHandler(async (req: Request, res: Response) => {
  const { name, csv } = await campaigns.exportCampaign(String(req.params.id));
  res.setHeader("Content-Type", "text/csv; charset=utf-8");
  res.setHeader("Content-Disposition", `attachment; filename="${name.replace(/[^\w-]+/g, "-").slice(0, 60) || "calls"}.csv"`);
  res.status(200).send(`﻿${csv}`);
});

/* ── Admin: API keys, and the public API they open ── */

export const listApiKeys = asyncHandler(async (req: Request, res: Response) => {
  res.status(200).json(ApiResponse.ok("Keys", { keys: await campaigns.listApiKeys(req.query.archived === "true") }));
});
export const createApiKey = asyncHandler(async (req: Request, res: Response) => {
  res.status(201).json(ApiResponse.ok("Key created", await campaigns.createApiKey(String(req.body?.name || ""), byOf(req))));
});
export const archiveApiKey = asyncHandler(async (req: Request, res: Response) => {
  await campaigns.archiveApiKey(String(req.params.id));
  res.status(200).json(ApiResponse.ok("Key archived", null));
});

// POST /api/calling/v1/calls { to, purpose, agentId, numberId } (X-API-Key) — another system asks Organic Mitra to call someone
export const apiPlaceCall = asyncHandler(async (req: Request, res: Response) => {
  const key = (req as Request & { callingKey?: { name: string } }).callingKey;
  const call = await placeOutboundCall({
    to: String(req.body?.to || ""),
    purpose: req.body?.purpose ? String(req.body.purpose) : undefined,
    agentId: req.body?.agentId ? String(req.body.agentId) : undefined,
    numberId: req.body?.numberId ? String(req.body.numberId) : undefined,
    name: req.body?.name ? String(req.body.name) : undefined,
    context: req.body?.context ? String(req.body.context) : undefined,
    placedBy: `API key: ${key?.name || "unknown"}`,
  });
  res.status(201).json(ApiResponse.ok("Calling", { id: String(call?._id || ""), status: call?.status, to: call?.customer }));
});

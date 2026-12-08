/*
 * AI Calling → Bulk Calling, the whole of it in one place (5 Dec 2026): how far the lists have got (called, still to
 * call, how long a call takes, what it has cost, how long the rest will take), what each call came to (interested, a call
 * back, not interested…) and every bulk call with its recording — and how many calls can go out at once without Organic Mitra
 * slowing down (her voice service takes only so many sentences at a time).
 */
import { Request, Response } from "express";
import mongoose from "mongoose";
import asyncHandler from "../../utils/asyncHandler";
import { ApiResponse } from "../../utils/ApiResponse";
import PhoneCall from "../../models/calling/PhoneCall.model";
import ChatUsage from "../../models/chat/ChatUsage.model";
import { CallCampaign, CampaignContact } from "../../models/calling/VoiceAgent.model";
import { inr, usdToInr } from "../../services/currency";
import { voiceCapacity } from "../chat/chat.voice";
import { agentFor, agentVoice } from "./calling.agents";
import type { VoiceConfig } from "../chatbot/chatbot.runtime";

/* ── What a call came to ── */

/** What a bulk call came to: written by the after-call report (`report.disposition`), else read from it */
export const DISPOSITIONS = {
  booked: "Booked",
  interested: "Interested",
  callback: "Call back",
  "follow-up": "Follow-up",
  "not-interested": "Not interested",
  "wrong-number": "Wrong number",
  informed: "Information given",
  "no-answer": "No answer",
  busy: "Busy",
  failed: "Not connected",
  pending: "Still to call",
} as const;
export type Disposition = keyof typeof DISPOSITIONS;
/** The ones the model may choose (the rest come from the phone line) */
export const SPOKEN_DISPOSITIONS: Disposition[] = ["booked", "interested", "callback", "follow-up", "not-interested", "wrong-number", "informed"];

// Calls from before the report had its own field: read from its words
const FROM_WORDS: [RegExp, Disposition][] = [
  [/wrong\s*number|not\s+the\s+(?:right\s+)?person|galat\s*number/i, "wrong-number"],
  // ("No Booking Confirmed" is not a booking)
  [/(?<!no\s)(?<!not\s)booking\s+confirmed|confirmed\s+(?:a\s+)?booking|(?<!not\s)\bbooked\b/i, "booked"],
  [/not\s+interested|no\s+interest|declined|doesn'?t\s+want|does\s+not\s+want/i, "not-interested"],
  [/call\s*-?\s*back|callback/i, "callback"],
  [/follow[\s-]*up|will\s+(?:decide|think|talk\s+to)|send\s+(?:the\s+)?details|later/i, "follow-up"],
  [/interested|wants?\s+(?:to\s+)?(?:book|know|the\s+package)|enquir/i, "interested"],
];
export const dispositionOf = (call: { status?: string; durationSec?: number; report?: { disposition?: string; outcome?: string; status?: string; nextStep?: string; conclusion?: string } }): Disposition => {
  const said = call.report?.disposition;
  if (said && said in DISPOSITIONS) return said as Disposition;
  if (call.status === "no-answer") return "no-answer";
  if (call.status === "busy") return "busy";
  if (call.status === "failed" || call.status === "cancelled") return "failed";
  if (!call.durationSec) return call.status === "completed" ? "no-answer" : "failed";
  const words = [call.report?.outcome, call.report?.status, call.report?.nextStep, call.report?.conclusion].filter(Boolean).join(" ");
  for (const [re, d] of FROM_WORDS) if (re.test(words)) return d;
  return "informed";
};

/* ── How many at once ── */

// A call's length when there's none to go by yet (answered calls ~2 min, plus the ring of one that isn't picked up)
const DEFAULT_CALL_SECONDS = 120;
const RING_SECONDS = 35;

/** How many calls can go out at once without her slowing down: as many as her voice service speaks at a time */
export const bulkCapacity = (agentsVoice?: Partial<VoiceConfig>) => {
  // (`agentsVoice`: the voice the calls are made in, the outgoing calls' agent's own; none = the chatbot's)
  const voice = voiceCapacity(agentsVoice);
  // (Sarvam has no limit set here: 5 keeps the server, Deepgram and OpenAI comfortable)
  const recommended = Math.max(1, Math.min(10, voice.atOnce ?? 5));
  return { voice: voice.provider, voiceAtOnce: voice.atOnce, recommended, most: 10 };
};

/** How long `people` calls take, `parallel` at a time, at `callSeconds` each (with the rings of those not picked up) */
export const etaMinutes = (people: number, parallel: number, callSeconds: number, answerRate = 0.7) => {
  if (people <= 0) return 0;
  const perCall = callSeconds * answerRate + RING_SECONDS * (1 - answerRate) + 10; // (+10 s between calls)
  return Math.ceil((Math.ceil(people / Math.max(1, parallel)) * perCall) / 60);
};

/* ── The overview ── */

const idOf = (v: unknown) => (typeof v === "string" && mongoose.isValidObjectId(v) ? new mongoose.Types.ObjectId(v) : undefined);
const round = (n: number) => Math.round(n * 100) / 100;

// GET /api/admin/calling/bulk?campaignId= — every list (or one): progress, calls, cost, what the calls came to, time left
export const bulkOverview = asyncHandler(async (req: Request, res: Response) => {
  const campaignId = idOf(req.query.campaignId);
  const campaigns = await CallCampaign.find(campaignId ? { _id: campaignId } : {})
    .sort({ createdAt: -1 })
    .select({ name: 1, status: 1, total: 1, maxParallel: 1, retries: 1, windowStart: 1, windowEnd: 1, createdAt: 1, startedAt: 1, finishedAt: 1 })
    .lean<any[]>();
  const ids = campaigns.map((c) => c._id);
  const [contactCounts, calls, rate] = await Promise.all([
    CampaignContact.aggregate([{ $match: { campaignId: { $in: ids } } }, { $group: { _id: { campaignId: "$campaignId", status: "$status" }, n: { $sum: 1 } } }]),
    PhoneCall.find({ campaignId: { $in: ids } })
      .select({ campaignId: 1, status: 1, durationSec: 1, cost: 1, sessionId: 1, report: 1, recording: 1, createdAt: 1 })
      .lean<any[]>(),
    usdToInr(),
  ]);
  // Organic Mitra's AI on these calls (OpenAI, Deepgram, the voice), kept per conversation
  const sessions = [...new Set(calls.map((c) => c.sessionId).filter(Boolean).map(String))];
  const aiBySession = new Map<string, number>(
    sessions.length
      ? (await ChatUsage.aggregate([{ $match: { sessionId: { $in: sessions } } }, { $group: { _id: "$sessionId", usd: { $sum: "$costUsd" } } }])).map((r: any) => [String(r._id), Number(r.usd) || 0])
      : []
  );
  const lineInr = (c: any) => (c.cost?.inr ?? (c.cost?.amount ? inr(c.cost.amount, rate) : 0)) || 0;
  const costOf = (c: any) => lineInr(c) + inr(aiBySession.get(String(c.sessionId)) || 0, rate);

  const statuses = ["pending", "calling", "answered", "no-answer", "busy", "failed"] as const;
  const countsOf = (id?: string) => {
    const out: Record<(typeof statuses)[number], number> = { pending: 0, calling: 0, answered: 0, "no-answer": 0, busy: 0, failed: 0 };
    for (const r of contactCounts as any[]) if (!id || String(r._id.campaignId) === id) out[r._id.status as (typeof statuses)[number]] = (out[r._id.status as (typeof statuses)[number]] || 0) + r.n;
    return out;
  };
  const summaryOf = (list: any[], counts: ReturnType<typeof countsOf>, parallel: number) => {
    const answered = list.filter((c) => (c.durationSec || 0) > 0);
    const talkSeconds = answered.reduce((n, c) => n + (c.durationSec || 0), 0);
    const averageSeconds = answered.length ? Math.round(talkSeconds / answered.length) : 0;
    const people = Object.values(counts).reduce((a, b) => a + b, 0);
    const remaining = counts.pending + counts.calling;
    const answerRate = list.length ? answered.length / list.length : 0.7;
    return {
      people,
      called: people - counts.pending,
      remaining,
      contacts: counts,
      calls: list.length,
      answered: answered.length,
      notAnswered: list.length - answered.length,
      talkSeconds,
      averageSeconds,
      recordings: list.filter((c) => c.recording?.url).length,
      costInr: round(list.reduce((n, c) => n + costOf(c), 0)),
      averageCostInr: list.length ? round(list.reduce((n, c) => n + costOf(c), 0) / list.length) : 0,
      etaMinutes: etaMinutes(remaining, parallel, averageSeconds || DEFAULT_CALL_SECONDS, answerRate || 0.7),
    };
  };

  const outcomes: Record<string, number> = {};
  for (const c of calls) outcomes[dispositionOf(c)] = (outcomes[dispositionOf(c)] || 0) + 1;
  const all = countsOf();
  if (all.pending) outcomes.pending = all.pending;
  const running = campaigns.filter((c) => c.status === "running");
  const parallelNow = running.reduce((n, c) => n + (c.maxParallel || 1), 0) || campaigns[0]?.maxParallel || 2;

  res.status(200).json(
    ApiResponse.ok("Bulk calling", {
      lists: {
        total: campaigns.length,
        running: running.length,
        paused: campaigns.filter((c) => c.status === "paused").length,
        completed: campaigns.filter((c) => c.status === "completed").length,
        draft: campaigns.filter((c) => c.status === "draft").length,
      },
      totals: summaryOf(calls, all, parallelNow),
      outcomes: Object.entries(outcomes)
        .map(([key, count]) => ({ key, label: DISPOSITIONS[key as Disposition] || key, count }))
        .sort((a, b) => b.count - a.count),
      perList: campaigns.map((c) => ({
        _id: c._id,
        name: c.name,
        status: c.status,
        maxParallel: c.maxParallel,
        window: `${c.windowStart} – ${c.windowEnd}`,
        createdAt: c.createdAt,
        ...summaryOf(
          calls.filter((k) => String(k.campaignId) === String(c._id)),
          countsOf(String(c._id)),
          c.maxParallel || 1
        ),
      })),
      capacity: bulkCapacity(agentVoice(await agentFor("outbound").catch(() => null))),
      rate,
    })
  );
});

// GET /api/admin/calling/bulk/calls?campaignId=&outcome=&recorded=1&page= — every bulk call: who, which list, how long,
// what it cost, what it came to, Organic Mitra's summary, and its recording
export const bulkCalls = asyncHandler(async (req: Request, res: Response) => {
  const campaignId = idOf(req.query.campaignId);
  const outcome = String(req.query.outcome || "");
  const recorded = req.query.recorded === "1";
  const page = Math.max(1, Number(req.query.page) || 1);
  const perPage = 20;
  const match: Record<string, unknown> = { campaignId: campaignId ? campaignId : { $exists: true, $ne: null } };
  if (recorded) Object.assign(match, { "recording.url": { $exists: true, $ne: "" }, recordingDeletedAt: { $exists: false } });
  const [found, campaigns, rate] = await Promise.all([
    PhoneCall.find(match)
      .sort({ createdAt: -1 })
      .select({ campaignId: 1, contactId: 1, contactName: 1, customer: 1, to: 1, status: 1, durationSec: 1, cost: 1, sessionId: 1, report: 1, recording: 1, createdAt: 1, answeredAt: 1, endedAt: 1 })
      .lean<any[]>(),
    CallCampaign.find({}).select({ name: 1 }).lean<any[]>(),
    usdToInr(),
  ]);
  const names = new Map(campaigns.map((c) => [String(c._id), String(c.name)]));
  const withOutcome = found.map((c) => ({ ...c, disposition: dispositionOf(c) }));
  const filtered = outcome ? withOutcome.filter((c) => c.disposition === outcome) : withOutcome;
  const shown = filtered.slice((page - 1) * perPage, page * perPage);
  const sessions = shown.map((c) => c.sessionId).filter(Boolean).map(String);
  const aiBySession = new Map<string, number>(
    sessions.length
      ? (await ChatUsage.aggregate([{ $match: { sessionId: { $in: sessions } } }, { $group: { _id: "$sessionId", usd: { $sum: "$costUsd" } } }])).map((r: any) => [String(r._id), Number(r.usd) || 0])
      : []
  );
  res.status(200).json(
    ApiResponse.ok("Bulk calls", {
      calls: shown.map((c) => ({
        _id: c._id,
        at: c.createdAt,
        list: names.get(String(c.campaignId)) || "—",
        campaignId: c.campaignId,
        name: c.contactName || "",
        phone: c.customer || c.to || "",
        status: c.status,
        durationSec: c.durationSec || 0,
        costInr: round(((c.cost?.inr ?? (c.cost?.amount ? inr(c.cost.amount, rate) : 0)) || 0) + inr(aiBySession.get(String(c.sessionId)) || 0, rate)),
        disposition: c.disposition,
        outcome: DISPOSITIONS[c.disposition as Disposition],
        summary: c.report?.summary || "",
        nextStep: c.report?.nextStep || "",
        recording: Boolean(c.recording?.url),
        recordingSec: c.recording?.durationSec || 0,
      })),
      total: filtered.length,
      page,
      pages: Math.max(1, Math.ceil(filtered.length / perPage)),
      outcomes: Object.entries(DISPOSITIONS).map(([key, label]) => ({ key, label })),
    })
  );
});

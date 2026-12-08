/*
 * AI Calling — bulk calling (admin → AI Calling → Bulk Calling) and API keys.
 * A campaign is a list of people Organic Mitra calls, a few at a time, only between its calling hours (IST), trying again
 * later when someone doesn't answer. Only for people who asked Bharat Organic Expo for help or are customers (TRAI).
 */
import { createHash, randomBytes } from "crypto";
import type { NextFunction, Request, Response } from "express";
import mongoose from "mongoose";
import Chat from "../../models/chat/Chat.model";
import PhoneCall from "../../models/calling/PhoneCall.model";
import { CallCampaign, CallingApiKey, CampaignContact } from "../../models/calling/VoiceAgent.model";
import { ApiError } from "../../utils/ApiError";
import { logger } from "../../utils/logger";
import { placeOutboundCall, tenDigits } from "./calling.service";
import { callingSettings, inCallingHours } from "./calling.settings";

const MAX_CONTACTS = 5000;
const TICK_MS = 15000;
const STUCK_MS = 30 * 60 * 1000;
const LIVE: ("queued" | "ringing" | "in-progress")[] = ["queued", "ringing", "in-progress"];

const hhmm = (value: unknown, fallback: string) => (/^([01]\d|2[0-3]):[0-5]\d$/.test(String(value)) ? String(value) : fallback);
const minutesOf = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));
const nowIst = () => {
  const d = new Date(Date.now() + 5.5 * 60 * 60 * 1000);
  return d.getUTCHours() * 60 + d.getUTCMinutes();
};
const inWindow = (start: string, end: string) => {
  const now = nowIst();
  return minutesOf(start) <= now && now < minutesOf(end);
};

/* ── Campaigns ── */

export const createCampaign = async (
  o: {
    name?: string;
    agentId?: string;
    numberId?: string;
    purpose?: string;
    windowStart?: string;
    windowEnd?: string;
    maxParallel?: number;
    retries?: number;
    retryGapMinutes?: number;
    contacts?: { name?: string; phone?: string; notes?: string }[];
  },
  by: string
) => {
  const name = String(o.name || "").trim().slice(0, 100);
  if (!name) throw ApiError.badRequest("Give the list a name");
  const seen = new Set<string>();
  const contacts: { name: string; phone: string; notes: string }[] = [];
  let skipped = 0;
  for (const c of (o.contacts || []).slice(0, MAX_CONTACTS)) {
    const phone = tenDigits(String(c.phone || ""));
    if (!phone || seen.has(phone)) {
      skipped++;
      continue;
    }
    seen.add(phone);
    contacts.push({ name: String(c.name || "").trim().slice(0, 80), phone, notes: String(c.notes || "").trim().slice(0, 300) });
  }
  if (!contacts.length) throw ApiError.badRequest("No valid 10-digit Indian mobile numbers in the list");
  const windowStart = hhmm(o.windowStart, "09:00");
  const windowEnd = hhmm(o.windowEnd, "21:00");
  if (minutesOf(windowStart) >= minutesOf(windowEnd)) throw ApiError.badRequest("The calling hours must start before they end");
  const campaign = await CallCampaign.create({
    name,
    agentId: o.agentId && mongoose.isValidObjectId(o.agentId) ? o.agentId : undefined,
    numberId: o.numberId && mongoose.isValidObjectId(o.numberId) ? o.numberId : undefined,
    purpose: String(o.purpose || "").trim().slice(0, 300) || undefined,
    windowStart,
    windowEnd,
    maxParallel: Math.min(10, Math.max(1, Number(o.maxParallel) || 2)),
    retries: Math.min(3, Math.max(0, Number(o.retries ?? 1))),
    retryGapMinutes: Math.min(1440, Math.max(5, Number(o.retryGapMinutes) || 60)),
    total: contacts.length,
    createdBy: by,
  });
  await CampaignContact.insertMany(contacts.map((c) => ({ ...c, campaignId: campaign._id })));
  return { campaign: campaign.toObject(), added: contacts.length, skipped };
};

const countsFor = async (ids: mongoose.Types.ObjectId[]) => {
  const rows = await CampaignContact.aggregate([{ $match: { campaignId: { $in: ids } } }, { $group: { _id: { c: "$campaignId", s: "$status" }, n: { $sum: 1 } } }]);
  const counts = new Map<string, Record<string, number>>();
  for (const r of rows) {
    const key = String(r._id.c);
    counts.set(key, { ...(counts.get(key) || {}), [r._id.s]: r.n });
  }
  return counts;
};

export const listCampaigns = async () => {
  const campaigns = await CallCampaign.find().sort({ createdAt: -1 }).limit(200).lean<any[]>();
  const counts = await countsFor(campaigns.map((c) => c._id));
  return campaigns.map((c) => ({ ...c, counts: counts.get(String(c._id)) || {} }));
};

export const getCampaign = async (id: string, o: { page?: number; status?: string } = {}) => {
  const campaign = mongoose.isValidObjectId(id) ? await CallCampaign.findById(id).lean<any>() : null;
  if (!campaign) throw ApiError.notFound("List not found");
  const page = Math.max(1, Number(o.page) || 1);
  const filter: Record<string, unknown> = { campaignId: campaign._id, ...(o.status ? { status: o.status } : {}) };
  const [total, contacts, counts] = await Promise.all([
    CampaignContact.countDocuments(filter),
    CampaignContact.find(filter)
      .sort({ createdAt: 1 })
      .skip((page - 1) * 50)
      .limit(50)
      .lean<any[]>(),
    countsFor([campaign._id]),
  ]);
  return { campaign: { ...campaign, counts: counts.get(String(campaign._id)) || {} }, contacts, total, page, pages: Math.ceil(total / 50) };
};

export const setCampaignStatus = async (id: string, action: string) => {
  const campaign = mongoose.isValidObjectId(id) ? await CallCampaign.findById(id) : null;
  if (!campaign) throw ApiError.notFound("List not found");
  if (action === "start" || action === "resume") {
    if (!["draft", "paused"].includes(campaign.status)) throw ApiError.badRequest("Only a new or paused list can be started");
    campaign.status = "running";
    campaign.startedAt = campaign.startedAt || new Date();
  } else if (action === "pause") {
    if (campaign.status !== "running") throw ApiError.badRequest("Only a running list can be paused");
    campaign.status = "paused";
  } else if (action === "cancel") {
    if (["completed", "cancelled"].includes(campaign.status)) throw ApiError.badRequest("This list has already finished");
    campaign.status = "cancelled";
    campaign.finishedAt = new Date();
  } else throw ApiError.badRequest("Unknown action");
  await campaign.save();
  if (campaign.status === "running") void tick();
  return getCampaign(id);
};

export const deleteCampaign = async (id: string) => {
  const campaign = mongoose.isValidObjectId(id) ? await CallCampaign.findById(id).lean<any>() : null;
  if (!campaign) throw ApiError.notFound("List not found");
  if (campaign.status === "running") throw ApiError.badRequest("Pause or cancel the list first");
  await CampaignContact.deleteMany({ campaignId: campaign._id });
  await CallCampaign.deleteOne({ _id: campaign._id });
};

const csvCell = (value: unknown) => {
  const text = String(value ?? "");
  return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
};

/** The list's results as CSV: each person, how their call went, its length and Organic Mitra's summary */
export const exportCampaign = async (id: string) => {
  const campaign = mongoose.isValidObjectId(id) ? await CallCampaign.findById(id).lean<any>() : null;
  if (!campaign) throw ApiError.notFound("List not found");
  const contacts = await CampaignContact.find({ campaignId: campaign._id }).sort({ createdAt: 1 }).lean<any[]>();
  const calls = await PhoneCall.find({ _id: { $in: contacts.map((c) => c.lastCallId).filter(Boolean) } }).lean<any[]>();
  const callBy = new Map(calls.map((c) => [String(c._id), c]));
  const chats = await Chat.find({ sessionId: { $in: calls.map((c) => c.sessionId).filter(Boolean) } }).select({ sessionId: 1, "lead.name": 1, "memory.summary": 1, "callback.status": 1 }).lean<any[]>();
  const chatBy = new Map(chats.map((c) => [c.sessionId, c]));
  const rows = [["Name", "Mobile", "Status", "Attempts", "Last call", "Duration (s)", "Name given", "Callback", "Summary", "Notes"]];
  for (const c of contacts) {
    const call = c.lastCallId ? callBy.get(String(c.lastCallId)) : null;
    const chat = call?.sessionId ? chatBy.get(call.sessionId) : null;
    rows.push([
      c.name,
      c.phone,
      c.status,
      String(c.attempts || 0),
      call?.createdAt ? new Date(call.createdAt).toISOString() : "",
      String(call?.durationSec || 0),
      chat?.lead?.name || "",
      chat?.callback?.status || "",
      chat?.memory?.summary || "",
      c.notes || "",
    ]);
  }
  return { name: campaign.name as string, csv: rows.map((r) => r.map(csvCell).join(",")).join("\n") };
};

/* ── The worker: places the running lists' calls ── */

let ticking = false;

const tick = async () => {
  if (ticking) return;
  ticking = true;
  try {
    // Calling Settings: no outgoing calls outside 9 AM – 9 PM IST, whatever a list's own hours
    const hoursOk = !(await callingSettings()).outboundHoursOnly || inCallingHours();
    for (const c of hoursOk ? await CallCampaign.find({ status: "running" }).lean<any[]>() : []) {
      if (!inWindow(c.windowStart, c.windowEnd)) continue;
      const active = await PhoneCall.countDocuments({ campaignId: c._id, status: { $in: LIVE }, createdAt: { $gte: new Date(Date.now() - STUCK_MS) } });
      for (let slots = (c.maxParallel || 1) - active; slots > 0; slots--) {
        const now = new Date();
        const contact = await CampaignContact.findOneAndUpdate(
          { campaignId: c._id, status: "pending", $or: [{ nextAttemptAt: null }, { nextAttemptAt: { $exists: false } }, { nextAttemptAt: { $lte: now } }] },
          { $set: { status: "calling" }, $inc: { attempts: 1 } },
          { sort: { attempts: 1, createdAt: 1 }, returnDocument: "after" }
        ).lean<any>();
        if (!contact) break;
        try {
          const call = await placeOutboundCall({
            to: contact.phone,
            purpose: c.purpose,
            placedBy: `Bulk calling: ${c.name}`,
            agentId: c.agentId ? String(c.agentId) : undefined,
            numberId: c.numberId ? String(c.numberId) : undefined,
            campaignId: String(c._id),
            contactId: String(contact._id),
          });
          await CampaignContact.updateOne({ _id: contact._id }, { $set: { lastCallId: call?._id } });
        } catch (error: any) {
          if (error?.statusCode === 503) {
            // Calls can't go out right now (minutes used up, pipeline off): this contact waits, the list carries on later
            await CampaignContact.updateOne({ _id: contact._id }, { $set: { status: "pending" }, $inc: { attempts: -1 } });
            break;
          }
          await CampaignContact.updateOne({ _id: contact._id }, { $set: { status: "failed", lastResult: String(error?.message || "Call failed").slice(0, 200) } });
        }
      }
      const left = await CampaignContact.countDocuments({ campaignId: c._id, status: { $in: ["pending", "calling"] } });
      if (!left) await CallCampaign.updateOne({ _id: c._id, status: "running" }, { $set: { status: "completed", finishedAt: new Date() } });
    }
    // A call whose result never came back: counted as failed after half an hour
    await CampaignContact.updateMany({ status: "calling", updatedAt: { $lt: new Date(Date.now() - STUCK_MS) } }, { $set: { status: "failed", lastResult: "No result from the call" } });
  } catch (error: any) {
    logger.error(`AI Calling: bulk calling failed: ${error?.message}`);
  } finally {
    ticking = false;
  }
};

export const startCampaignWorker = () => setInterval(() => void tick(), TICK_MS);

/* ── API keys: other systems start calls with POST /api/calling/v1/calls ── */

const hashOf = (key: string) => createHash("sha256").update(key).digest("hex");

export const createApiKey = async (name: string, by: string) => {
  const label = String(name || "").trim().slice(0, 60);
  if (!label) throw ApiError.badRequest("Give the key a name");
  const key = `mvk_${randomBytes(24).toString("base64url")}`;
  const doc = await CallingApiKey.create({ name: label, prefix: key.slice(0, 10), hash: hashOf(key), createdBy: by });
  // The full key is shown once, now; only its hash is kept
  return { key, apiKey: { _id: String(doc._id), name: doc.name, prefix: doc.prefix, archived: false, createdAt: doc.createdAt } };
};

export const listApiKeys = (archived = false) =>
  CallingApiKey.find(archived ? {} : { archived: false })
    .select("-hash")
    .sort({ createdAt: -1 })
    .lean<any[]>();

export const archiveApiKey = async (id: string) => {
  if (!mongoose.isValidObjectId(id)) throw ApiError.notFound("Key not found");
  await CallingApiKey.updateOne({ _id: id }, { $set: { archived: true, archivedAt: new Date() } });
};

/** Checks the X-API-Key header (or Authorization: Bearer …) on the public calling API */
export const apiKeyAuth = async (req: Request, _res: Response, next: NextFunction) => {
  try {
    const raw = String(req.get("x-api-key") || String(req.get("authorization") || "").replace(/^Bearer\s+/i, "")).trim();
    if (!raw.startsWith("mvk_")) throw ApiError.unauthorized("A valid API key is required (X-API-Key)");
    const key = await CallingApiKey.findOneAndUpdate({ hash: hashOf(raw), archived: false }, { $set: { lastUsedAt: new Date() } }).lean<any>();
    if (!key) throw ApiError.unauthorized("This API key isn't valid");
    (req as Request & { callingKey?: { name: string } }).callingKey = { name: key.name };
    next();
  } catch (error) {
    next(error);
  }
};

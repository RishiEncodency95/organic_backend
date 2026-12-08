/*
 * AI Calling: answering a phone call with Organic Mitra (as the agent set for the number or the call), placing one, and
 * keeping each call's record (OrganicPhoneCall). What is said goes on the call's chat (OrganicChat, source "phone"),
 * one per caller number, so Organic Mitra remembers a caller on their next call and the team sees phone calls in Chat
 * Conversations and Leads like website chats.
 */
import { traceStep } from "../chat/chat.trace";
import { randomUUID } from "crypto";
import mongoose from "mongoose";
import Chat from "../../models/chat/Chat.model";
import PhoneCall from "../../models/calling/PhoneCall.model";
import { CallCampaign, CampaignContact } from "../../models/calling/VoiceAgent.model";
import { ApiError } from "../../utils/ApiError";
import { logger } from "../../utils/logger";
import type { VoiceConfig } from "../chatbot/chatbot.runtime";
import { callAvailable, pipelineAvailable, preparePipelineCall } from "../chat/chat.call";
import { callAllowedByBudget } from "../chat/chat.budget";
import { CALL_CHAT_FIELDS, callBrief, runCallTool } from "../chat/chat.controller";
import { CONTACT } from "../chat/chat.prompt";
import { loadWarnings } from "../chat/chat.training";
import { agentFor, agentRules, agentVoice, fillGreeting } from "./calling.agents";
import { scheduleAfterCall } from "./calling.aftercall";
import { costOf } from "../../services/currency";
import { callDetails, placeCall, plivoNumber, publicUrl, publicWsUrl, recordingsOfCall, streamXml, teamConfirmUrl, unavailableXml } from "./calling.plivo";
import { presetPurpose } from "./calling.presets";
import { askingToRecord, connectGreeting, outboundGreeting, phoneRules } from "./calling.prompt";
import { callingSettings, inCallingHours } from "./calling.settings";
import { callerNumber, numberFor, resolvePlivo, webhookUrls } from "./calling.telephony";
import { dialMusicUrl } from "./calling.holdmusic";
import { firstTransferNumber, teamsForTool } from "./calling.team";

export type PhoneVisitor = { ip: string; userAgent: string };
export type LineStart = {
  greeting: string;
  callUuid: string;
  visitor: PhoneVisitor;
  visitorName: string;
  configId?: string;
  // The agent's voice, knowledge files and whether it uses the AI Training too
  voice?: Partial<VoiceConfig>;
  docIds: string[];
  useAiTraining: boolean;
  // Calling Settings: record the call (once the caller allows it, when `askToRecord`); the number the agent may hand
  // the call to ("" = none)
  record: boolean;
  askToRecord?: boolean;
  transferTo: string;
  // The call's record (OrganicPhoneCall) and our number on the call (shown to the person a call is handed to)
  callId: string;
  ourNumber: string;
  // Calling Settings: she stays on the call after handing it over (a 3-way call with the team member)
  stayOnTransfer?: boolean;
  // This line is her part of such a 3-way call (she listens, and answers when called by name)
  conference?: boolean;
  // The Transfer Team's teams and what they take: she names the one a transfer is for
  transferTeams?: { name: string; about: string }[];
  // A call the visitor asked for in the website chat: after her greeting she hands it to the team at once
  connectNow?: { topic: string };
};

/** An Indian mobile as its 10 digits ("+91 98765 43210", "09876543210" → "9876543210"); "" for anything else */
export const tenDigits = (phone: string) => String(phone || "").replace(/\D/g, "").match(/^(?:91|0)?([6-9]\d{9})$/)?.[1] || "";

const helplineDigits = () => CONTACT.helpline.replace(/\D/g, "").slice(-10);

/** The caller's chat: their latest open phone chat (Organic Mitra carries on from it), or a new one */
const phoneChat = async (customer: string) => {
  const key = `phone-${customer || "unknown"}`;
  const chat = customer
    ? await Chat.findOne({ source: "phone", "visitor.ip": key, closed: { $ne: true } })
        .sort({ updatedAt: -1 })
        .select({ ...CALL_CHAT_FIELDS, sessionId: 1, visitorName: 1 })
        .lean<any>()
    : null;
  return { chat, key, sessionId: (chat?.sessionId as string) || `phone-${customer || "unknown"}-${randomUUID().slice(0, 8)}` };
};

/**
 * Plivo's answer webhook: the call is answered (an incoming call, or one Organic Mitra placed). Returns the XML that opens the
 * audio stream, with what the phone line needs once it connects (the pipeline's own claim token, the greeting…).
 */
export const answerCall = async (p: { callUuid: string; direction: "inbound" | "outbound"; from: string; to: string; placedCallId?: string; configId?: string }) => {
  const placed = p.placedCallId && mongoose.isValidObjectId(p.placedCallId) ? await PhoneCall.findById(p.placedCallId).lean<any>() : null;
  const direction: "inbound" | "outbound" = placed ? "outbound" : p.direction;
  const other = direction === "inbound" ? p.from : p.to;
  const mobile = tenDigits(other);
  const customer = mobile || String(other || "").replace(/\D/g, "");
  const number = direction === "inbound" ? await numberFor(p.to) : null;
  // A test call from an incoming-calls agent's page: she talks as if they had called the helpline
  const speakAs: "inbound" | "outbound" = placed?.testAs === "inbound" ? "inbound" : direction;
  const agent = await agentFor(speakAs, placed?.agentId ? String(placed.agentId) : null, number?.inboundAgentId ? String(number.inboundAgentId) : null);
  const configId = placed?.configId ? String(placed.configId) : number?.configId ? String(number.configId) : p.configId;
  const record = {
    callUuid: p.callUuid,
    direction,
    from: String(p.from || ""),
    to: String(p.to || ""),
    customer,
    ...(agent ? { agentId: agent._id } : {}),
    ...(configId && mongoose.isValidObjectId(configId) ? { configId } : {}),
    ...(number ? { numberId: number._id } : {}),
  };

  // (Organic Mitra's Module 31: once the whole monthly budget is used, the caller hears the helpline instead)
  if (!pipelineAvailable() || !callAvailable() || !(await callAllowedByBudget("phone"))) {
    logger.warn(`AI Calling: call ${p.callUuid} not taken (the voice pipeline is off, today's call minutes are used up or the month's budget is)`);
    await PhoneCall.updateOne(placed ? { _id: placed._id } : { callUuid: p.callUuid }, { $set: { ...record, status: "failed", hangupCause: "Organic Mitra unavailable" } }, { upsert: !placed }).catch(() => undefined);
    return { xml: unavailableXml(helplineDigits()) };
  }

  const found = await phoneChat(customer);
  const { key, sessionId } = found;
  // A bulk-calling contact, or a call about a website form: their name and what is known about them (the name only
  // when Organic Mitra doesn't know them yet)
  const contact = placed?.contactId ? await CampaignContact.findById(placed.contactId).select({ name: 1, notes: 1 }).lean<any>() : null;
  const listName = !found.chat?.lead?.name || found.chat.lead.name === "Visitor" ? String(placed?.contactName || contact?.name || "").trim() : "";
  // Organic Mitra's brief knows their number is theirs (it is saved on the chat just below), and the list's name
  const chat = { ...(found.chat || {}), lead: { ...(found.chat?.lead || {}), ...(listName ? { name: listName } : {}), ...(mobile ? { phone: mobile } : {}) } };
  const visitor: PhoneVisitor = { ip: key, userAgent: `Phone call (Plivo, ${direction})` };
  const visitorName = (chat?.visitorName as string) || listName || `Caller ${customer ? `XXXXXX${customer.slice(-4)}` : "(hidden number)"}`;
  // The number they call from is theirs: saved and confirmed, so a call back needs no OTP
  await Chat.updateOne(
    { sessionId },
    {
      $set: { visitor, source: "phone", ...(mobile ? { "lead.phone": mobile, phoneVerifiedAt: new Date() } : {}), ...(listName ? { "lead.name": listName } : {}) },
      $setOnInsert: { visitorName },
    },
    { upsert: true }
  );

  // The agent's own greeting if it has one (a repeat caller: its "welcome back"), else Organic Mitra's (an outgoing call opens
  // with why she is calling)
  const own = speakAs === "outbound" ? agent?.outboundGreeting : agent?.greeting;
  const again = speakAs === "inbound" ? agent?.greetingAgain : "";
  // Asked for in the website chat ("call me now"): she says she is connecting them (calling.bridge connectNow)
  const connect = placed?.fromChat ? { topic: String(placed.connectTopic || placed.purpose || "") } : null;
  const greeting = connect
    ? connectGreeting
    : own
    ? (called: string) => fillGreeting(called && again ? again : own, called, placed?.purpose || presetPurpose)
    : speakAs === "outbound"
      ? outboundGreeting(placed?.purpose)
      : undefined;
  const notes = String(placed?.context || contact?.notes || "").trim();
  // (and the team's warning lines, which the phone rules quote: AI Training → Warning messages)
  const [settings] = await Promise.all([callingSettings(), loadWarnings()]);
  // Who a transfer rings first (Transfer Team, else Calling Settings' number), with the country code
  const firstTeam = await firstTransferNumber().catch(() => "");
  const transferTo = firstTeam ? `+${firstTeam}` : "";
  const brief = await callBrief(chat, {
    extra: [
      phoneRules({
        direction: speakAs,
        number: mobile || undefined,
        purpose: placed?.purpose,
        transfer: Boolean(transferTo),
        stay: settings.stayOnTransfer,
        askToRecord: settings.recordCalls && settings.recordingConsent,
      }),
      notes ? `ABOUT THIS PERSON (what the Bharat Organic Expo team knows, e.g. the website form they filled; use it, don't read it out): ${notes}` : "",
      agentRules(agent),
    ]
      .filter(Boolean)
      .join("\n\n"),
    ...(greeting ? { greeting } : {}),
  });
  const { token } = preparePipelineCall({ sessionId, ip: visitor.ip, instructions: brief.instructions, name: brief.name });
  const saved = await PhoneCall.findOneAndUpdate(
    placed ? { _id: placed._id } : { callUuid: p.callUuid },
    { $set: { ...record, sessionId, status: "in-progress", answeredAt: new Date() } },
    { upsert: !placed, returnDocument: "after" }
  )
    .select({ _id: 1 })
    .lean<any>();
  // Recorded calls may say so after the greeting (Calling Settings), unless she asks their permission instead
  const notice = settings.recordCalls && settings.announceRecording && !settings.recordingConsent ? settings.recordingNotice : "";
  // Asking before recording: a caller she already knows (no name to ask for, so no question after it) is asked in her
  // greeting, in place of its closing question ("बताइए, आज मैं आपकी क्या सहायता कर सकती हूँ?")
  const askKnown = settings.recordCalls && settings.recordingConsent && speakAs === "inbound" && Boolean(brief.name);
  const line: LineStart = {
    greeting: askKnown ? askingToRecord(brief.greeting) : notice ? `${brief.greeting} ${notice}` : brief.greeting,
    callUuid: p.callUuid,
    visitor,
    visitorName,
    configId: configId || undefined,
    voice: agentVoice(agent),
    docIds: (agent?.documentIds || []).map(String),
    useAiTraining: agent ? agent.useAiTraining !== false : true,
    record: settings.recordCalls,
    askToRecord: settings.recordCalls && settings.recordingConsent,
    transferTo,
    stayOnTransfer: Boolean(transferTo) && settings.stayOnTransfer,
    ...(transferTo ? { transferTeams: await teamsForTool().catch(() => []) } : {}),
    ...(connect && transferTo ? { connectNow: connect } : {}),
    callId: saved?._id ? String(saved._id) : "",
    ourNumber: String(direction === "inbound" ? p.to : p.from || "").replace(/\D/g, ""),
  };
  // The team's number is in the answer itself: handing the call over needs no request back to us (a dropped tunnel or
  // network then can't drop the caller), and if her line is lost the caller is put through to the team
  const done = new URLSearchParams({ ...(line.callId ? { call: line.callId } : {}), ...(configId ? { cfg: configId } : {}) });
  // Music while connecting (Calling Settings): played to the caller instead of the ring
  const musicUrl = transferTo ? await dialMusicUrl(saved?._id ? String(saved._id) : "").catch(() => "") : "";
  const team = transferTo
    ? {
        number: plivoNumber(transferTo),
        callerId: plivoNumber(direction === "inbound" ? p.to : p.from),
        actionUrl: `${publicUrl()}/api/calling/plivo/transfer-done?${done}`,
        ...(musicUrl ? { musicUrl } : {}),
        // (they press 1 to take it: their voicemail never joins the call — Transfer Settings)
        ...(settings.teamPressToJoin ? { confirmUrl: teamConfirmUrl() } : {}),
      }
    : undefined;
  // Plivo's noise cancellation on the caller's audio (Calling Settings)
  const noise = settings.noiseCancellation ? { level: settings.noiseLevel } : undefined;
  return { xml: streamXml(`${publicWsUrl()}/api/calling/plivo/ws?token=${token}`, team, noise), token, line };
};

/** Organic Mitra calls someone: the call is placed with Plivo, which then asks the answer webhook (with this call's id) */
export const placeOutboundCall = async (o: {
  to: string;
  purpose?: string;
  /** Asked for in the website chat: handed to the team as soon as they pick up */
  connect?: { topic: string; fromChat: string };
  placedBy?: string;
  agentId?: string;
  numberId?: string;
  configId?: string;
  campaignId?: string;
  contactId?: string;
  /** The person's name, and what the agent should know about them (a website form they filled) */
  name?: string;
  context?: string;
  /** A test call: "inbound" = the agent talks as on an incoming call */
  testAs?: "inbound";
}) => {
  const mobile = tenDigits(o.to);
  if (!mobile) throw ApiError.badRequest("Enter a valid 10-digit Indian mobile number");
  if (!publicUrl()) throw new ApiError(503, "AI Calling isn't set up: CALLING_PUBLIC_URL is missing on the server");
  if (!pipelineAvailable() || !callAvailable()) throw new ApiError(503, "Organic Mitra can't make calls right now (the voice pipeline is off or today's call minutes are used up)");
  if (!(await callAllowedByBudget("phone"))) throw new ApiError(503, "Organic Mitra can't make calls right now: this month's chatbot budget is used up (admin → Chatbot Settings → Budget)");
  if (!o.connect && (await callingSettings()).outboundHoursOnly && !inCallingHours())
    throw ApiError.badRequest("Outgoing calls are allowed only between 9 AM and 9 PM (IST). Calling Settings can switch this check off for tests.");
  const caller = await callerNumber(o.configId, o.numberId);
  const plivo = await resolvePlivo(caller?.configId || o.configId);
  if (!plivo || !caller) throw new ApiError(503, "AI Calling isn't set up: add a Plivo configuration and a number in Telephony");
  const agent = await agentFor(o.testAs || "outbound", o.agentId);
  const call = await PhoneCall.create({
    direction: "outbound",
    from: caller.number.replace(/\D/g, ""),
    to: `91${mobile}`,
    customer: mobile,
    status: "queued",
    purpose: o.purpose?.trim().slice(0, 300) || undefined,
    placedBy: o.placedBy,
    ...(o.connect ? { fromChat: o.connect.fromChat, connectTopic: o.connect.topic.slice(0, 200) } : {}),
    ...(agent ? { agentId: agent._id } : {}),
    ...(plivo.configId ? { configId: plivo.configId } : {}),
    ...(caller.numberId ? { numberId: caller.numberId } : {}),
    ...(o.campaignId ? { campaignId: o.campaignId } : {}),
    ...(o.contactId ? { contactId: o.contactId } : {}),
    ...(o.name?.trim() ? { contactName: o.name.trim().slice(0, 80) } : {}),
    ...(o.context?.trim() ? { context: o.context.trim().slice(0, 1500) } : {}),
    ...(o.testAs ? { testAs: o.testAs } : {}),
  });
  const urls = webhookUrls(plivo.configId);
  const withCall = (url: string) => `${url}${url.includes("?") ? "&" : "?"}call=${call._id}`;
  try {
    const requestUuid = await placeCall(plivo.account, { from: caller.number, to: mobile, answerUrl: withCall(urls.answer), hangupUrl: withCall(urls.hangup) });
    // Plivo's request id is the call's CallUUID too
    await PhoneCall.updateOne({ _id: call._id }, { $set: { requestUuid, ...(requestUuid ? { callUuid: requestUuid } : {}), status: "ringing" } });
  } catch (error: any) {
    await PhoneCall.updateOne({ _id: call._id }, { $set: { status: "failed", hangupCause: String(error?.message || "Plivo error").slice(0, 200) } });
    throw new ApiError(502, String(error?.message || "The call couldn't be placed"));
  }
  return PhoneCall.findById(call._id).lean<any>();
};

const ENDED: Record<string, string> = {
  completed: "completed",
  "no-answer": "no-answer",
  timeout: "no-answer",
  busy: "busy",
  cancel: "cancelled",
  cancelled: "cancelled",
  failed: "failed",
  rejected: "failed",
};

/** A bulk-calling contact after its call: answered, or tried again later until its retries are used */
const contactAfterCall = async (call: any) => {
  if (!call?.contactId) return;
  const campaign = await CallCampaign.findById(call.campaignId).lean<any>();
  const contact = await CampaignContact.findById(call.contactId).lean<any>();
  if (!contact) return;
  const answered = Number(call.durationSec || 0) > 0;
  const result = answered ? "answered" : ["no-answer", "busy"].includes(call.status) ? call.status : "failed";
  const retry = !answered && campaign && contact.attempts <= (campaign.retries ?? 0);
  await CampaignContact.updateOne(
    { _id: contact._id },
    {
      $set: {
        status: retry ? "pending" : result,
        lastResult: result,
        ...(retry ? { nextAttemptAt: new Date(Date.now() + (campaign.retryGapMinutes || 60) * 60000) } : {}),
      },
    }
  );
};

/** Plivo's hangup webhook: how the call ended, how long it was and what it cost */
export const callEnded = async (p: Record<string, any>, placedCallId?: string) => {
  const callUuid = String(p.CallUUID || "");
  const duration = Number(p.Duration || 0);
  const filter = placedCallId && mongoose.isValidObjectId(placedCallId) ? { _id: placedCallId } : callUuid ? { callUuid } : null;
  if (!filter) return;
  const call = await PhoneCall.findOneAndUpdate(
    filter,
    {
      $set: {
        ...(callUuid ? { callUuid } : {}),
        status: duration > 0 ? "completed" : ENDED[String(p.CallStatus || "").toLowerCase()] || "failed",
        endedAt: new Date(),
        durationSec: duration,
        billedSec: Number(p.BillDuration || 0),
        hangupCause: String(p.HangupCauseName || p.HangupCause || ""),
        hangupSource: String(p.HangupSource || ""),
        ...(p.TotalCost ? { cost: await costOf(Number(p.TotalCost)) } : {}),
      },
    },
    { returnDocument: "after" }
  ).lean<any>();
  await contactAfterCall(call).catch((error) => logger.warn(`AI Calling: bulk contact update failed: ${error?.message}`));
  if (call?.transfer?.status === "connecting") await holdLeft(call).catch((error) => logger.warn(`AI Calling: call back after a hold failed: ${error?.message}`));
  // The call is over (also after a handover to the team): its report and WhatsApp
  if (call) traceStep(`call-${call._id}`, "phone", "hangup", `${call.status}${duration ? ` · ${duration}s` : ""}`);
  if (call?.status === "completed") scheduleAfterCall(String(call._id));
};

/** The caller hung up while waiting for the senior (ringing, or on hold): the team calls them back (noted once) */
const holdLeft = async (call: any) => {
  const settled = await PhoneCall.findOneAndUpdate({ _id: call._id, "transfer.status": "connecting" }, { $set: { "transfer.status": "no-answer" } }).lean<any>();
  if (!settled || !call.sessionId) return;
  logger.info(`AI Calling: the caller of ${call._id} hung up while waiting for the team: a call back is noted`);
  await runCallTool(
    call.sessionId,
    "request_callback",
    { preferred_time: "As soon as possible (they waited on the line for the team, then hung up)" },
    { ip: `phone-${call.customer || "unknown"}`, userAgent: "Phone call (Plivo, on hold)" }
  );
};

/** Plivo's recording webhook: the call's recording is ready */
export const recordingReady = async (body: Record<string, any>) => {
  /* The Record API's callback can bring its fields inside "response" (a JSON text): live sent only "cfg, response"
     (20 Nov 2026), so no recording was saved from it */
  let inner: Record<string, any> = {};
  try {
    const r = typeof body.response === "string" ? JSON.parse(body.response) : body.response;
    if (r && typeof r === "object") inner = r;
  } catch {
    // not JSON: the fields are at the top
  }
  const p = { ...inner, ...body };
  // The Record API's callback names its fields in snake_case (call_uuid, record_url…); the <Record> XML's in CamelCase
  const callUuid = String(p.call_uuid || p.CallUUID || "");
  const url = String(p.record_url || p.RecordUrl || p.recording_url || "");
  if (!callUuid || !url) {
    logger.warn(`AI Calling: a recording callback without a call or URL (fields: ${Object.keys(p).join(", ").slice(0, 200)})`);
    return;
  }
  const seconds =
    Number(p.recording_duration || p.RecordingDuration || 0) || Math.round(Number(p.recording_duration_ms || p.RecordingDurationMs || 0) / 1000);
  await PhoneCall.updateOne(
    { callUuid },
    { $set: { recording: { id: String(p.recording_id || p.RecordingID || ""), url, durationSec: seconds, format: "mp3", at: new Date() } } }
  );
};

/** A call's recording fetched from Plivo, when its callback didn't bring it (lost, or not yet set up) */
export const fetchCallRecording = async (callUuid: string, configId?: string) => {
  const call = await PhoneCall.findOne({ callUuid }).select({ recording: 1, configId: 1, recordingDeletedAt: 1 }).lean<any>();
  if (!call || call.recording?.url || call.recordingDeletedAt) return false;
  const plivo = await resolvePlivo(configId || (call.configId ? String(call.configId) : undefined));
  const [latest] = plivo ? await recordingsOfCall(plivo.account, callUuid) : [];
  if (!latest) return false;
  await PhoneCall.updateOne({ _id: call._id }, { $set: { recording: { id: latest.id, url: latest.url, durationSec: latest.seconds, format: latest.format, at: new Date() } } });
  return true;
};

/** After the line closes: the call's final details from Plivo (for incoming calls, whose hangup webhook may not be set) */
export const settleCall = (callUuid: string, configId?: string) => {
  if (!callUuid) return;
  setTimeout(async () => {
    try {
      const plivo = await resolvePlivo(configId);
      const d = plivo ? await callDetails(plivo.account, callUuid) : null;
      // The recording, if its callback hasn't brought it by now (Plivo makes it ready within seconds of the end)
      setTimeout(() => void fetchCallRecording(callUuid, configId).catch(() => undefined), 20000);
      if (!d) return;
      const duration = Number(d.call_duration || 0);
      await PhoneCall.updateOne(
        { callUuid },
        {
          $set: {
            ...(duration > 0 ? { status: "completed" } : {}),
            durationSec: duration,
            billedSec: Number(d.bill_duration || 0),
            ...(d.hangup_cause_name ? { hangupCause: String(d.hangup_cause_name) } : {}),
            ...(d.hangup_source ? { hangupSource: String(d.hangup_source) } : {}),
            ...(d.end_time ? { endedAt: new Date(d.end_time) } : {}),
            ...(d.total_amount ? { cost: await costOf(Number(d.total_amount)) } : {}),
          },
        }
      );
      // Over (not handed to the team and still going on): its report and WhatsApp
      if (d.end_time) {
        const ended = await PhoneCall.findOne({ callUuid }).select({ _id: 1 }).lean<{ _id: unknown } | null>();
        scheduleAfterCall(ended?._id ? String(ended._id) : null);
      }
    } catch (error: any) {
      logger.warn(`AI Calling: couldn't read call ${callUuid} from Plivo: ${error?.message}`);
    }
  }, 8000);
};

/*
 * "Call me now" from the website chat: the visitor asks to talk to the team, and Organic Mitra's phone line calls their mobile
 * at once — a number verified with the WhatsApp OTP only (in this chat already, or just now in the chat's form). When
 * they pick up she says she is connecting them, and the call is handed to the Transfer Team level by level, as an
 * incoming call's transfer is (calling.bridge connectNow). The chat follows the call (ringing, connected, missed).
 */
import { Request, Response } from "express";
import mongoose from "mongoose";
import asyncHandler from "../../utils/asyncHandler";
import { ApiResponse } from "../../utils/ApiResponse";
import { clientIp } from "../../utils/clientIp";
import { logger } from "../../utils/logger";
import Chat from "../../models/chat/Chat.model";
import ChatBlock from "../../models/chat/ChatBlock.model";
import Otp from "../../models/contact/otp.model";
import PhoneCall from "../../models/calling/PhoneCall.model";
import { placeOutboundCall } from "../calling/calling.service";
import { chainPerson } from "../calling/calling.holdmusic";
import { callingSettings, chatCallHoursNow } from "../calling/calling.settings";
import { transferReady } from "../calling/calling.team";
import { pipelineAvailable, callAvailable } from "./chat.call";
import { blockFor } from "./chat.abuse";
import { toTenDigitMobile } from "./chat.schema";
import { sendPhoneOtpService, verifyPhoneOtpService } from "../contact/verify.service";
import { CONTACT } from "./chat.prompt";
import { isFakeNumber, withDigits } from "./chat.turns";
import { isUrgent } from "./chat.callback";
import { sendWithinLimits, type OtpLimit } from "./chat.otpLimits";
import { callbackSettings } from "../chatbot/chatbot.runtime";

/** Must match CALL_OTP_PROFILE in the website's chat (its OTP form for this call) */
export const CHAT_CALL_OTP_PROFILE = "CHAT_CALL";
// (how long between two calls from one chat, and how many a day to one number: Calling Settings)

const fail = (res: Response, code: string, message: string) => res.status(200).json(ApiResponse.ok(message, { ok: false, code, message }));

/** Whether "call me now" can be offered in the chat now (someone to hand the call to, the phone line and its hours) —
    asked on every message, so kept for half a minute */
let available: { at: number; value: boolean } | null = null;
export const callNowAvailable = async () => {
  if (available && Date.now() - available.at < 30_000) return available.value;
  const settings = await callingSettings();
  let value = settings.callFromChat && pipelineAvailable() && callAvailable();
  // (its own hours: as outgoing calls, 24×7, or custom — Calling Settings)
  if (value && !chatCallHoursNow(settings)) value = false;
  if (value) value = await transferReady();
  available = { at: Date.now(), value };
  return value;
};

// POST /api/chat/call-me { sessionId, phone? } — the visitor's phone is called now and handed to the team
export const callMeNow = asyncHandler(async (req: Request, res: Response) => {
  const sessionId = String(req.body?.sessionId || "").trim().slice(0, 100);
  if (!/^[\w-]{8,100}$/.test(sessionId)) return fail(res, "SESSION", "This chat couldn't be found. Please reload the page.");
  if (blockFor(await ChatBlock.findOne({ ip: clientIp(req) }).lean<any>(), sessionId)) return fail(res, "BLOCKED", "This chat is blocked.");
  const chat = await Chat.findOne({ sessionId }).select({ lead: 1, phoneVerifiedAt: 1, memory: 1, callNow: 1, callback: 1, messages: { $slice: -12 } }).lean<any>();
  if (!chat) return fail(res, "SESSION", "Please start the chat first.");

  /* { ready: true }: the number Organic Mitra confirmed in the website's voice call (callNowFromVoice), called now that her
     line about it has been said and that call has ended */
  if (req.body?.ready === true) {
    const st = chat.callNow;
    if (st?.status !== "ready" || !st.phone || Date.now() - new Date(st.at || 0).getTime() > READY_MS) return fail(res, "VERIFY", "Please verify your mobile number first.");
    await Chat.updateOne({ sessionId }, { $unset: { callNow: 1 } }, { timestamps: false });
    const placed = await placeChatCall(sessionId, String(st.phone), chat);
    if (!placed.ok) return fail(res, placed.code, placed.message);
    await Chat.updateOne(
      { sessionId },
      {
        $set: { "lead.phone": st.phone, ...(st.verified ? { phoneVerifiedAt: new Date() } : {}) },
        ...(!st.verified && st.phone !== chat.lead?.phone ? { $unset: { phoneVerifiedAt: "" } } : {}),
      },
      { timestamps: false }
    ).catch(() => undefined);
    // (a call back being arranged isn't needed any more)
    if (chat.callback?.status && chat.callback.status !== "done") await Chat.updateOne({ sessionId }, { $unset: { callback: 1 } }).catch(() => undefined);
    return res.status(200).json(ApiResponse.ok("Calling", { ok: true, callId: placed.callId, last4: placed.last4 }));
  }

  // The number: one they verified just now in the chat's form, or the one this chat verified before
  const given = req.body?.phone ? toTenDigitMobile(String(req.body.phone)) : "";
  const saved = chat.lead?.phone && chat.phoneVerifiedAt ? String(chat.lead.phone) : "";
  const phone = /^[6-9]\d{9}$/.test(given) ? given : saved;
  if (!phone) return fail(res, "VERIFY", "Please verify your mobile number first.");
  if (phone !== saved) {
    const proof = await Otp.findOne({ phone, isVerified: true, profile: CHAT_CALL_OTP_PROFILE }).select({ _id: 1 }).lean();
    if (!proof) return fail(res, "VERIFY", "Please verify this number with the WhatsApp OTP first.");
  }

  const placed = await placeChatCall(sessionId, phone, chat);
  if (!placed.ok) return fail(res, placed.code, placed.message);
  // The number is theirs (WhatsApp OTP): saved on the chat, as the callback's is
  if (phone !== saved) {
    await Chat.updateOne({ sessionId }, { $set: { "lead.phone": phone, phoneVerifiedAt: new Date() } });
    await Otp.deleteMany({ phone, isVerified: true, profile: CHAT_CALL_OTP_PROFILE }).catch(() => undefined);
  }
  return res.status(200).json(ApiResponse.ok("Calling", { ok: true, callId: placed.callId, last4: placed.last4 }));
});

type Placed = { ok: true; callId: string; last4: string } | { ok: false; code: string; message: string };

/** Calls their (verified) phone now and hands the call to the team — after the limits (Calling Settings) */
export const placeChatCall = async (sessionId: string, phone: string, chat: any): Promise<Placed> => {
  const blocked = await callBlocked(sessionId, phone);
  if (blocked) return blocked;

  // What it is about (told to the senior): Organic Mitra's case notes, else their last words in the chat
  const lastAsked = [...(chat?.messages || [])].reverse().find((m: any) => m.role === "user")?.content || "";
  const topic = String(chat?.memory?.need || lastAsked || "Wants to talk to the team").replace(/\s+/g, " ").trim().slice(0, 200);
  const name = chat?.lead?.name && chat.lead.name !== "Visitor" ? String(chat.lead.name) : "";

  try {
    const call = await placeOutboundCall({
      to: phone,
      purpose: `They asked in the website chat to talk to the team: ${topic}`,
      placedBy: "Website chat (call me now)",
      ...(name ? { name } : {}),
      connect: { topic, fromChat: sessionId },
    });
    logger.info(`Chatbot: "call me now" from chat ${sessionId}: calling XXXXXX${phone.slice(-4)} (call ${call?._id})`);
    return { ok: true, callId: String(call?._id || ""), last4: phone.slice(-4) };
  } catch (error: any) {
    logger.warn(`Chatbot: "call me now" from chat ${sessionId} failed: ${error?.message}`);
    return { ok: false, code: "FAILED", message: "The call couldn't be placed right now. Please ask Organic Mitra for a call back instead." };
  }
};

/** Why a call to them can't be placed now (no one to take it, a call just placed, enough today), or null */
const callBlocked = async (sessionId: string, phone: string): Promise<{ ok: false; code: string; message: string } | null> => {
  if (!(await callNowAvailable())) return { ok: false, code: "UNAVAILABLE", message: "Our team can't take a call right now. Please ask Organic Mitra for a call back instead." };
  // Limits (Calling Settings): one call from a chat in so many minutes, so many a day to one number
  const { chatCallGapMinutes, chatCallsPerDay, chatCallsPerChat } = await callingSettings();
  const recent = await PhoneCall.findOne({ fromChat: sessionId, createdAt: { $gt: new Date(Date.now() - chatCallGapMinutes * 60_000) } })
    .select({ createdAt: 1 })
    .lean<any>();
  if (recent) {
    const left = Math.max(1, Math.ceil((new Date(recent.createdAt).getTime() + chatCallGapMinutes * 60_000 - Date.now()) / 60_000));
    return { ok: false, code: "WAIT", message: `A call to you was placed just now. You can ask for another in ${left} minute${left === 1 ? "" : "s"}.` };
  }
  const today = new Date(Date.now() - 24 * 60 * 60 * 1000);
  if ((await PhoneCall.countDocuments({ customer: phone, fromChat: { $exists: true }, createdAt: { $gt: today } })) >= chatCallsPerDay)
    return { ok: false, code: "LIMIT", message: "We have already called this number several times today. Please ask Organic Mitra for a call back instead." };
  // …and so many from one chat in a day (28 Nov 2026)
  if ((await PhoneCall.countDocuments({ fromChat: sessionId, createdAt: { $gt: today } })) >= chatCallsPerChat)
    return { ok: false, code: "CHAT_LIMIT", message: "Several calls were placed from this chat today. Please call our 24×7 helpline to talk right away." };
  return null;
};
/** Today's WhatsApp OTPs used up — for this chat, or for this number (chat.otpLimits): no code sent */
const otpLimited = (which: OtpLimit) =>
  ({ ok: false, code: "OTP_LIMIT", message: which === "chat" ? "this chat's WhatsApp OTPs for today are used up" : "this number's WhatsApp OTPs for today are used up" }) as const;

// A call made ready in the voice call waits this long for the website to ask for it (her line, then that call's end)
const READY_MS = 3 * 60_000;

/**
 * Asked for in the website's voice call ("abhi baat karwao", 24 Nov 2026), step by step by voice: the saved number
 * confirmed by its last four digits or a number asked for (`phone`, said back first), its WhatsApp OTP read out (`code`)
 * unless it is verified already (an urgent case too, 26 Nov 2026), then their phone is called and handed to the team.
 */
export type VoiceCallNow =
  | { ready: true; last4: string }
  | { ask: "confirm" | "number" | "otp" | "otp_wrong" | "otp_resent" | "otp_expired"; last4?: string }
  | { ok: false; code: string; message: string };
export const callNowFromVoice = async (sessionId: string, args: { phone?: string; use_saved?: boolean; code?: string; resend?: boolean }): Promise<VoiceCallNow> => {
  if (!(await callNowAvailable())) return { ok: false, code: "UNAVAILABLE", message: "no one in the team can take a call now" };
  const chat = await Chat.findOne({ sessionId })
    .select({ lead: 1, phoneVerifiedAt: 1, memory: 1, callback: 1, callNow: 1, messages: { $slice: -12 } })
    .lean<any>();
  const saved = chat?.lead?.phone ? String(chat.lead.phone) : "";
  const savedVerified = Boolean(saved && chat?.phoneVerifiedAt);
  const st = chat?.callNow?.status === "otp" && Date.now() - new Date(chat.callNow.at || 0).getTime() < STEP_MS ? chat.callNow : null;
  const name = chat?.lead?.name && chat.lead.name !== "Visitor" ? String(chat.lead.name) : undefined;
  const urgent = isUrgent(
    (chat?.messages || [])
      .filter((m: { role: string }) => m.role === "user")
      .map((m: { content: string }) => m.content)
      .join(" \n ")
  );
  const set = (step: Record<string, unknown> | null) =>
    Chat.updateOne({ sessionId }, step ? { $set: { callNow: { ...step, at: new Date() } } } : { $unset: { callNow: 1 } }, { timestamps: false });
  /* Ready: the call is placed only once her line about it has been said and the website call has ended (the website
     asks for it then: POST /chat/call-me { ready: true }). Placed at once, it rang before she had finished (24 Nov 2026) */
  const place = async (phone: string, verified: boolean): Promise<VoiceCallNow> => {
    const blocked = await callBlocked(sessionId, phone);
    if (blocked) {
      await set(null);
      return blocked;
    }
    await set({ status: "ready", phone, verified, urgent });
    return { ready: true, last4: phone.slice(-4) };
  };
  // (within the day's OTP limits of Calling Settings: true sent, false not sent, or the limit reached)
  const sendCode = (phone: string) =>
    sendWithinLimits(sessionId, phone, "call", () =>
      sendPhoneOtpService(phone, CHAT_CALL_OTP_PROFILE, name, "Bharat Organic Expo", { keepEarlier: true })
        .then((r) => Boolean(r.success))
        .catch(() => false)
    );

  // The OTP they read out (digits in any script: "९७९१८९", "૯૭૯૧૮૯")
  const code = withDigits(String(args.code || "")).replace(/\D/g, "");
  if (code && st) {
    const checked = code.length === 6 ? await verifyPhoneOtpService(st.phone, code).catch(() => null) : null;
    if (checked?.success) {
      await Otp.deleteMany({ phone: st.phone, isVerified: true, profile: CHAT_CALL_OTP_PROFILE }).catch(() => undefined);
      return place(st.phone, true);
    }
    /* The right code, past its 10 minutes: a new one is sent at once and they're told so — not "wrong" (28 Nov 2026,
       live: the code read out was turned down again and again) */
    if (checked && "expired" in checked && checked.expired && (st.otpSends || 1) < MAX_OTP_SENDS) {
      const sent = await sendCode(st.phone);
      if (sent === true) {
        await set({ status: "otp", phone: st.phone, urgent, otpSends: (st.otpSends || 1) + 1, otpAttempts: 0 });
        return { ask: "otp_expired", last4: String(st.phone).slice(-4) };
      }
      if (sent) {
        await set(null);
        return otpLimited(sent);
      }
    }
    const attempts = (st.otpAttempts || 0) + 1;
    // (why it didn't match, for the team: how many codes for this number are still good, and when the newest went — never a code)
    const live = await Otp.find({ phone: st.phone, isVerified: false, expiresAt: { $gt: new Date() } })
      .select({ createdAt: 1 })
      .sort({ createdAt: -1 })
      .lean<{ createdAt?: Date }[]>()
      .catch(() => []);
    const newest = live[0]?.createdAt ? `${Math.round((Date.now() - new Date(live[0].createdAt).getTime()) / 1000)} s ago` : "—";
    logger.warn(`Organic Mitra: call now OTP didn't match (…${String(st.phone).slice(-4)}, ${code.length} digits, try ${attempts}): ${live.length} code(s) still good, the newest sent ${newest} (${sessionId})`);
    if (attempts >= MAX_OTP_ATTEMPTS) {
      await set(null);
      return { ok: false, code: "NOT_VERIFIED", message: "the number couldn't be confirmed with the OTP" };
    }
    await set({ status: "otp", phone: st.phone, urgent, otpSends: st.otpSends || 1, otpAttempts: attempts });
    return { ask: "otp_wrong", last4: String(st.phone).slice(-4) };
  }
  if (args.resend && st) {
    if ((st.otpSends || 1) >= MAX_OTP_SENDS) return { ok: false, code: "NOT_VERIFIED", message: "no new OTP can be sent" };
    const sent = await sendCode(st.phone);
    if (sent !== true) {
      if (sent) {
        await set(null);
        return otpLimited(sent);
      }
      return { ok: false, code: "NOT_VERIFIED", message: "no new OTP can be sent" };
    }
    await set({ status: "otp", phone: st.phone, urgent, otpSends: (st.otpSends || 1) + 1, otpAttempts: 0 });
    return { ask: "otp_resent", last4: String(st.phone).slice(-4) };
  }
  // The number: one they said (and confirmed), or the saved one they said yes to
  const said = args.phone ? toTenDigitMobile(String(args.phone)) : "";
  const phone = /^[6-9]\d{9}$/.test(said) && !isFakeNumber(said) ? said : args.use_saved && saved ? saved : "";
  if (!phone) return saved ? { ask: "confirm", last4: saved.slice(-4) } : { ask: "number" };
  // (an urgent case too waits for the OTP: the team's choice, 26 Nov 2026)
  if (phone === saved && savedVerified) return place(phone, true);
  /* The WhatsApp OTP switched off (Chatbot Settings → Callback): the number they confirmed is called without one (30 Nov
     2026: switched off, yet "call me now" still asked for the OTP and, with none, couldn't connect) */
  if (!callbackSettings().otp) return place(phone, false);
  /* A code for this number sent a moment ago and still awaited: not another one (28 Nov 2026: call_me_now called again
     with the number sent a second code, and the one they read out was then "wrong"). A new one only when asked: resend */
  if (st && st.phone === phone) return { ask: "otp", last4: phone.slice(-4) };
  // A call that couldn't be placed anyway (no one on duty, one just placed, the day's calls used up): no OTP for it
  const blocked = await callBlocked(sessionId, phone);
  if (blocked) {
    await set(null);
    return blocked;
  }
  const sent = await sendCode(phone);
  if (sent !== true) {
    if (sent) {
      await set(null);
      return otpLimited(sent);
    }
    return { ok: false, code: "NOT_VERIFIED", message: "the OTP couldn't be sent" };
  }
  await set({ status: "otp", phone, urgent, otpSends: 1, otpAttempts: 0 });
  return { ask: "otp", last4: phone.slice(-4) };
};

// GET /api/chat/call-me/:id?session — how that call is going (only for the chat that asked for it)
export const callMeStatus = asyncHandler(async (req: Request, res: Response) => {
  const sessionId = String(req.query.session || "").trim().slice(0, 100);
  const id = String(req.params.id || "");
  const call = mongoose.isValidObjectId(id)
    ? await PhoneCall.findOne({ _id: id, fromChat: sessionId })
        .select({ status: 1, transfer: 1, durationSec: 1, createdAt: 1, hangupCause: 1, hangupSource: 1, "report.customerNote": 1, "whatsapp.customer.sent": 1 })
        .lean<any>()
    : null;
  res.set("Cache-Control", "no-store");
  if (!call) {
    res.status(200).json(ApiResponse.ok("Call", { status: "unknown" }));
    return;
  }
  // ringing their phone → talking with Organic Mitra → the team's phone ringing / on hold → with the team → over
  const transfer = call.transfer?.status || "";
  const status =
    call.status === "queued" || call.status === "ringing"
      ? "ringing"
      : call.status === "in-progress"
        ? transfer === "answered"
          ? "team"
          : transfer === "connecting"
            ? "connecting"
            : transfer
              ? "missed-team"
              : "answered"
        : call.status === "completed"
          ? transfer === "answered"
            ? "done-team"
            : "done"
          : "not-answered";
  // Who of the team is rung now, or picked up (the Transfer Team's list, the ring it is): named in the chat
  const who = transfer ? chainPerson(call, Number(call.transfer?.attempt) || 1) : null;
  const person = who?.name ? { name: String(who.name), ...(who.designation ? { designation: String(who.designation) } : {}) } : undefined;
  // Over: whether they cut it themselves (rejected it, or hung up), and in how long another may be asked for
  const over = ["done", "done-team", "not-answered"].includes(status);
  const cut = over && (/reject|busy|declin/i.test(String(call.hangupCause || "")) || /callee/i.test(String(call.hangupSource || "")));
  const { chatCallGapMinutes } = over ? await callingSettings() : { chatCallGapMinutes: 0 };
  const retrySeconds = over ? Math.max(0, Math.ceil((new Date(call.createdAt).getTime() + chatCallGapMinutes * 60_000 - Date.now()) / 1000)) : 0;
  res.status(200).json(
    ApiResponse.ok("Call", {
      status,
      seconds: call.durationSec || 0,
      ...(over ? { cut, retrySeconds } : {}),
      // How long they talked with the senior; after the call, what it was about (in their language) and whether it went on WhatsApp
      teamSeconds: call.transfer?.seconds || 0,
      ...(person ? { person } : {}),
      ...(call.report?.customerNote ? { summary: String(call.report.customerNote), whatsapp: Boolean(call.whatsapp?.customer?.sent) } : {}),
    })
  );
});

// ─── "Call me now" by typing ─────────────────────────────────────────────────

type Lang = "hi" | "hinglish" | "en";
export type CallNowReply = { words: string; offer?: { verified: boolean; last4: string; callId?: string; ready?: boolean } };

// Her words in each step, word for word (Hindi, Hinglish as typed in Roman letters, English)
const WORDS: Record<
  Lang,
  {
    confirm: (last4: string) => string;
    number: string;
    badNumber: string;
    otp: (last4: string) => string;
    otpWrong: string;
    otpResent: (last4: string) => string;
    /** the code was right but past its 10 minutes: a new one sent */
    otpExpired: (last4: string) => string;
    declined: string;
    /** their "no" to the OTP: the call needs it, said kindly (it keeps waiting for the code) */
    otpNeeded: string;
    /** the code wrong three times: a new one can be asked for */
    otpWrongMax: string;
    /** the OTP couldn't be sent to this number */
    notSent: string;
    /** they'd rather not have the call now ("baad mein", "rehne do", a call back instead) */
    cancelled: string;
    notVerified: string;
    placed: (last4: string) => string;
    busy: string;
    unavailable: string;
    /** today's calls from this chat, or OTPs from it or to this number, used up (Calling Settings) */
    limit: string;
  }
> = {
  hi: {
    confirm: (l) => `जी, मैं अभी फ़ोन पर आपकी बात हमारे सीनियर अधिकारी से करवाती हूँ। क्या आपके नंबर …${l} पर ही कॉल करूँ? "हाँ" लिखिए, या दूसरा नंबर लिख दीजिए।`,
    number: "जी, मैं अभी फ़ोन पर आपकी बात हमारे सीनियर अधिकारी से करवाती हूँ। कृपया अपना 10 अंकों का मोबाइल नंबर लिखिए — उसी पर 10–15 सेकंड में हमारी कॉल आएगी।",
    badNumber: "कृपया सही 10 अंकों का मोबाइल नंबर लिखिए, जिस पर हम अभी कॉल करें।",
    otp: (l) => `आपके WhatsApp (…${l}) पर एक 6 अंकों का OTP भेजा है, ताकि पक्का हो कि नंबर आपका ही है। कृपया वह यहाँ लिखिए — नंबर पक्का होते ही कॉल लगा दूँगी।`,
    otpWrong: "यह OTP मेल नहीं खाया। कृपया WhatsApp पर Bharat Organic Expo से आया OTP फिर से देखकर लिखिए।",
    otpResent: (l) => `आपके WhatsApp (…${l}) पर नया OTP भेज दिया है, कृपया वह यहाँ लिखिए।`,
    otpExpired: (l) => `वह OTP पुराना हो गया था (OTP 10 मिनट तक चलता है)। आपके WhatsApp (…${l}) पर नया OTP भेज दिया है, कृपया नया वाला यहाँ लिखिए।`,
    declined: "ठीक है। किसी दूसरे नंबर पर कॉल करूँ तो वह नंबर लिख दीजिए, या बताइए तो मैं आपका कॉल-बैक नोट कर दूँ।",
    otpNeeded: `मैं आपकी बात समझती हूँ। यह OTP सिर्फ़ यह पक्का करने के लिए है कि नंबर आपका ही है — आपकी सुरक्षा के लिए, इसकी पुष्टि के बिना मैं कॉल नहीं जोड़ पाऊँगी। जब आप तैयार हों, WhatsApp पर आया OTP यहाँ लिख दीजिए। अभी तुरंत बात करनी हो तो हमारी 24×7 हेल्पलाइन ${CONTACT.helpline} पर कॉल कर सकते हैं।`,
    otpWrongMax: `यह OTP मेल नहीं खाया। नया OTP चाहिए तो "OTP दोबारा भेजिए" लिखिए — नंबर की पुष्टि होते ही मैं कॉल लगा दूँगी।`,
    notSent: `माफ़ कीजिए, अभी इस नंबर पर WhatsApp OTP नहीं जा पाया, और नंबर की पुष्टि के बिना मैं कॉल नहीं जोड़ सकती। अगर आपका कोई और नंबर WhatsApp पर है तो वह लिख दीजिए, या तुरंत बात करने के लिए हमारी 24×7 हेल्पलाइन ${CONTACT.helpline} पर कॉल कीजिए।`,
    cancelled: `ठीक है, कोई बात नहीं। क्या मैं आपका कॉल-बैक नोट कर दूँ? तुरंत बात करनी हो तो हमारी 24×7 हेल्पलाइन ${CONTACT.helpline} पर कॉल कीजिए।`,
    notVerified: `माफ़ कीजिए, आपके नंबर की पुष्टि नहीं हो पाई, और पुष्टि के बिना मैं कॉल नहीं जोड़ सकती। तुरंत बात करनी हो तो हमारी 24×7 हेल्पलाइन ${CONTACT.helpline} पर कॉल कीजिए।`,
    placed: (l) => `जी, ठीक है — मैं आपकी कॉल लगवा रही हूँ। आपके फ़ोन (…${l}) पर दस-पंद्रह सेकंड में हमारी कॉल आएगी, कृपया उठाइए। वहीं मैं आपको हमारे सीनियर अधिकारी से जोड़ दूँगी।`,
    busy: "आपके नंबर पर अभी-अभी हमारी कॉल जा चुकी है, इसलिए दोबारा तुरंत कॉल नहीं लग सकती। क्या मैं आपका कॉल-बैक नोट कर दूँ?",
    unavailable: `माफ़ कीजिए, अभी हमारे सीनियर अधिकारी फ़ोन पर उपलब्ध नहीं हैं। क्या मैं आपका कॉल-बैक नोट कर दूँ? तुरंत बात करनी हो तो 24×7 हेल्पलाइन ${CONTACT.helpline} पर कॉल कीजिए।`,
    limit: `माफ़ कीजिए, आज के लिए यहाँ से कॉल और OTP की सीमा पूरी हो चुकी है, इसलिए अभी मैं कॉल नहीं जोड़ सकती। तुरंत बात करनी हो तो हमारी 24×7 हेल्पलाइन ${CONTACT.helpline} पर कॉल कीजिए।`,
  },
  hinglish: {
    confirm: (l) => `Ji, main abhi phone par aapki baat hamare senior adhikari se karwati hoon. Kya aapke number …${l} par hi call karoon? "Haan" likhiye, ya doosra number likh dijiye.`,
    number: "Ji, main abhi phone par aapki baat hamare senior adhikari se karwati hoon. Kripya apna 10 ankon ka mobile number likhiye — usi par 10–15 second mein hamari call aayegi.",
    badNumber: "Kripya sahi 10 ankon ka mobile number likhiye, jis par hum abhi call karein.",
    otp: (l) => `Aapke WhatsApp (…${l}) par ek 6 ankon ka OTP bheja hai, taaki pakka ho ki number aapka hi hai. Kripya woh yahan likhiye — number pakka hote hi call laga doongi.`,
    otpWrong: "Yeh OTP match nahi hua. Kripya WhatsApp par Bharat Organic Expo se aaya OTP dobara dekhkar likhiye.",
    otpResent: (l) => `Aapke WhatsApp (…${l}) par naya OTP bhej diya hai, kripya woh yahan likhiye.`,
    otpExpired: (l) => `Woh OTP purana ho gaya tha (OTP 10 minute tak chalta hai). Aapke WhatsApp (…${l}) par naya OTP bhej diya hai, kripya naya wala yahan likhiye.`,
    declined: "Theek hai. Kisi doosre number par call karoon to woh number likh dijiye, ya bataiye to main aapka callback note kar doon.",
    otpNeeded: `Main aapki baat samajhti hoon. Yeh OTP sirf yeh pakka karne ke liye hai ki number aapka hi hai — aapki suraksha ke liye, iski pushti ke bina main call nahi jod paungi. Jab aap taiyaar hon, WhatsApp par aaya OTP yahan likh dijiye. Abhi turant baat karni ho to hamari 24×7 helpline ${CONTACT.helpline} par call kar sakte hain.`,
    otpWrongMax: `Yeh OTP match nahi hua. Naya OTP chahiye to "OTP dobara bhejiye" likhiye — number ki pushti hote hi main call laga doongi.`,
    notSent: `Maaf kijiye, abhi is number par WhatsApp OTP nahi ja paya, aur number ki pushti ke bina main call nahi jod sakti. Agar aapka koi aur number WhatsApp par hai to woh likh dijiye, ya turant baat karne ke liye hamari 24×7 helpline ${CONTACT.helpline} par call kijiye.`,
    cancelled: `Theek hai, koi baat nahin. Kya main aapka callback note kar doon? Turant baat karni ho to hamari 24×7 helpline ${CONTACT.helpline} par call kijiye.`,
    notVerified: `Maaf kijiye, aapke number ki pushti nahi ho paayi, aur pushti ke bina main call nahi jod sakti. Turant baat karni ho to hamari 24×7 helpline ${CONTACT.helpline} par call kijiye.`,
    placed: (l) => `Ji, theek hai — main aapki call lagwa rahi hoon. Aapke phone (…${l}) par das-pandrah second mein hamari call aayegi, kripya uthaiye. Wahin main aapko hamare senior adhikari se jod doongi.`,
    busy: "Aapke number par abhi-abhi hamari call ja chuki hai, isliye dobara turant call nahi lag sakti. Kya main aapka callback note kar doon?",
    unavailable: `Maaf kijiye, abhi hamare senior adhikari phone par uplabdh nahin hain. Kya main aapka callback note kar doon? Turant baat karni ho to 24×7 helpline ${CONTACT.helpline} par call kijiye.`,
    limit: `Maaf kijiye, aaj ke liye yahan se call aur OTP ki seema poori ho chuki hai, isliye abhi main call nahi jod sakti. Turant baat karni ho to hamari 24×7 helpline ${CONTACT.helpline} par call kijiye.`,
  },
  en: {
    confirm: (l) => `Sure, I'll connect you with our senior officer on the phone right now. Shall I call you on your number ending …${l}? Type "yes", or type another number.`,
    number: "Sure, I'll connect you with our senior officer on the phone right now. Please type your 10-digit mobile number — our call will reach it in 10–15 seconds.",
    badNumber: "Please type a valid 10-digit mobile number for us to call now.",
    otp: (l) => `I've sent a 6-digit OTP on WhatsApp to …${l}, to make sure the number is yours. Please type it here — I'll place the call as soon as it's confirmed.`,
    otpWrong: "That OTP doesn't match. Please check the latest WhatsApp message from Bharat Organic Expo and type the code again.",
    otpResent: (l) => `I've sent a new OTP on WhatsApp to …${l}. Please type it here.`,
    otpExpired: (l) => `That OTP had expired (an OTP is good for 10 minutes). I've sent a new one on WhatsApp to …${l} — please type the new one here.`,
    declined: "Alright. Type another number if I should call that one, or tell me and I'll note a call back instead.",
    otpNeeded: `I understand. This OTP only confirms that the number is yours — for your safety, I can't connect the call without it. Whenever you're ready, type the OTP you received on WhatsApp here. To talk right away, you can call our 24×7 helpline ${CONTACT.helpline}.`,
    otpWrongMax: `That OTP doesn't match. Type "resend" for a new one — I'll place the call as soon as the number is confirmed.`,
    notSent: `Sorry, the WhatsApp OTP couldn't be sent to this number just now, and I can't connect the call without confirming the number. If you have another number on WhatsApp, type it here, or call our 24×7 helpline ${CONTACT.helpline} to talk right away.`,
    cancelled: `Alright, no problem. Shall I note a call back instead? To talk right away, call our 24×7 helpline ${CONTACT.helpline}.`,
    notVerified: `Sorry, your number couldn't be confirmed, and I can't connect the call without that. To talk right away, call our 24×7 helpline ${CONTACT.helpline}.`,
    placed: (l) => `Alright — I'm placing your call. Our call will reach your phone (…${l}) in ten to fifteen seconds; please pick it up. I'll connect you to our senior officer there.`,
    busy: "We called your number just now, so another call can't be placed right away. Shall I note a call back instead?",
    unavailable: `Sorry, our senior officers can't take a call right now. Shall I note a call back instead? To talk right away, call our 24×7 helpline ${CONTACT.helpline}.`,
    limit: `Sorry, today's limit for calls and OTPs from here has been reached, so I can't connect the call right now. To talk right away, call our 24×7 helpline ${CONTACT.helpline}.`,
  },
};

// How long a step waits for their answer; codes and the resends allowed
const STEP_MS = 15 * 60_000;
/** The typed chat's steps (a call made "ready" in the voice call is the website's to place) */
export const TYPED_STEPS: unknown[] = ["confirm", "number", "otp"];
const MAX_OTP_ATTEMPTS = 3;
const MAX_OTP_SENDS = 3;
// (also chat.controller: a yes to her Module 07 offer of a call now starts it)
export const YES = /^(?:haan|haa|han|ha|hn|ji|jee|yes|yeah|yep|yup|ok|okay|okk|theek|thik|sahi|isi|same|bilkul|zaroor|jaroor|jarur|kar\s*do|kardo|karo|हाँ|हां|हा|जी|ठीक|सही|इसी|बिल्कुल|बिलकुल|ज़रूर|जरूर|करो|कर\s*दो)(?![\p{L}\p{M}])/iu;
export const NO = /नहीं|नही|\bnahi\b|\bnahin\b|\bno\b|\bmat\b|\bमत\b|cancel|rehne\s*do|रहने\s*दो|baad\s*mein|बाद\s*में|later|call\s*-?back|कॉल-?\s*बैक/iu;
const OTHER_NUMBER = /dusr|doosr|other|another|alag|दूसर|अलग|और\s*नंबर/iu;
// At the OTP: not the call now at all ("baad mein", "rehne do", a call back instead) — not just a "no" to the code
const CANCEL = /cancel|rehne\s*do|रहने\s*दो|baad\s*mein|बाद\s*में|later|call\s*-?back|कॉल-?\s*बैक|abhi\s*(?:nahi|nahin|nhi)|अभी\s*नहीं|(?:call|कॉल)\s*(?:nahi|nahin|nhi|नहीं)/iu;
const RESEND = /resend|send\s*again|(?:nahi|nahin|nhi)\s*aay?a|not\s*(?:come|received|got)|didn.?t\s*(?:get|come)|dobara|phir\s*se|नहीं\s*आया|नही\s*आया|दोबारा|फिर\s*से/iu;
const codeIn = (said: string) => {
  const text = withDigits(said);
  const digits = text.replace(/\D/g, "");
  return text.length <= 40 && digits.length === 6 ? digits : "";
};

/**
 * "Call me now" by typing, step by step (24 Nov 2026): she confirms their saved number by its last four digits or asks
 * for one, a WhatsApp OTP confirms a number that isn't verified yet (an urgent case too: the team's choice, 26 Nov 2026), and their
 * phone is called and handed to the team; the chat's card then follows the call. `start`: they chose the call now in
 * this message. Returns her reply, word for word, or null when the chat goes on as usual (the model answers).
 */
export const callNowTurn = async (o: { sessionId: string; chat: any; message: string; lang: Lang; start: boolean; urgent: boolean; phone?: string }): Promise<CallNowReply | null> => {
  const st = TYPED_STEPS.includes(o.chat?.callNow?.status) && Date.now() - new Date(o.chat.callNow.at || 0).getTime() < STEP_MS ? o.chat.callNow : null;
  if (!st && !o.start) return null;
  const say = WORDS[o.lang];
  const set = (step: Record<string, unknown> | null) =>
    Chat.updateOne({ sessionId: o.sessionId }, step ? { $set: { callNow: { ...step, at: new Date() } } } : { $unset: { callNow: 1 } }, { timestamps: false });
  const urgent = Boolean(st?.urgent || o.urgent);
  const saved = o.chat?.lead?.phone ? String(o.chat.lead.phone) : "";
  const savedVerified = Boolean(saved && o.chat?.phoneVerifiedAt);
  const said = o.message.trim();
  const name = o.chat?.lead?.name && o.chat.lead.name !== "Visitor" ? String(o.chat.lead.name) : undefined;

  /* Their phone: made ready, and called by the website once her reply about it has been shown and said (POST
     /chat/call-me { ready: true }) — the call comes after her words, not with them (24 Nov 2026) */
  const place = async (phone: string, verified: boolean): Promise<CallNowReply> => {
    const blocked = await callBlocked(o.sessionId, phone);
    if (blocked) {
      await set(null);
      return { words: blockedWords(blocked.code) };
    }
    await set({ status: "ready", phone, verified, urgent });
    return { words: say.placed(phone.slice(-4)), offer: { verified: true, last4: phone.slice(-4), ready: true } };
  };
  const blockedWords = (code: string) => (code === "WAIT" || code === "LIMIT" ? say.busy : code === "CHAT_LIMIT" ? say.limit : say.unavailable);
  // (within the day's OTP limits of Calling Settings: true sent, false not sent, or the limit reached)
  const sendCode = (phone: string) =>
    sendWithinLimits(o.sessionId, phone, "call", () =>
      sendPhoneOtpService(phone, CHAT_CALL_OTP_PROFILE, name, "Bharat Organic Expo", { keepEarlier: true })
        .then((r) => Boolean(r.success))
        .catch(() => false)
    );
  // The number to call: verified is called at once, else its WhatsApp OTP first (an urgent case too, 26 Nov 2026)
  const callOn = async (phone: string): Promise<CallNowReply> => {
    if (phone === saved && savedVerified) return place(phone, true);
    // (the WhatsApp OTP switched off in Chatbot Settings → Callback: the number confirmed is called without one)
    if (!callbackSettings().otp) return place(phone, false);
    // A call that couldn't be placed anyway: no OTP for it
    const blocked = await callBlocked(o.sessionId, phone);
    if (blocked) {
      await set(null);
      return { words: blockedWords(blocked.code) };
    }
    const sent = await sendCode(phone);
    if (sent !== true) {
      if (sent) {
        await set(null);
        return { words: say.limit };
      }
      // No call without the number confirmed: another number (one on WhatsApp) typed in the next minutes is tried
      await set({ status: "number", urgent });
      return { words: say.notSent };
    }
    await set({ status: "otp", phone, urgent, otpSends: 1, otpAttempts: 0 });
    return { words: say.otp(phone.slice(-4)) };
  };

  // Starting: the number typed with it, the saved one (confirmed by its last four digits), or asked for
  if (!st) {
    if (!(await callNowAvailable())) return null;
    if (o.phone) return callOn(o.phone);
    if (saved) {
      await set({ status: "confirm", phone: saved, urgent });
      return { words: say.confirm(saved.slice(-4)) };
    }
    await set({ status: "number", urgent });
    return { words: say.number };
  }
  // A number typed at any step: that one
  if (o.phone && o.phone !== st.phone) return callOn(o.phone);
  if (st.status === "confirm") {
    if (OTHER_NUMBER.test(said)) {
      await set({ status: "number", urgent });
      return { words: say.number };
    }
    if (YES.test(said) && !NO.test(said)) return callOn(st.phone);
    if (NO.test(said) && said.length <= 40) {
      await set({ status: "number", urgent });
      return { words: say.declined };
    }
    // Something else: the chat goes on (a later "haan" must not call them)
    await set(null);
    return null;
  }
  if (st.status === "number") {
    if (NO.test(said)) {
      await set(null);
      return null;
    }
    // Digits that aren't a mobile number
    if (/\d{4,}/.test(withDigits(said).replace(/[\s-]/g, ""))) return { words: say.badNumber };
    // Anything else: answered as usual; a number typed in the next few minutes is still for this call
    return null;
  }
  /* Waiting for the OTP: the call is placed only once the number is confirmed (26 Nov 2026). A "no" to the code is
     answered kindly and it keeps waiting (the code typed in the next minutes still places the call) */
  const sends = st.otpSends || 1;
  const code = codeIn(said);
  if (code) {
    const checked = await verifyPhoneOtpService(st.phone, code).catch(() => null);
    if (checked?.success) {
      await Otp.deleteMany({ phone: st.phone, isVerified: true, profile: CHAT_CALL_OTP_PROFILE }).catch(() => undefined);
      return place(st.phone, true);
    }
    // The right code, past its 10 minutes: a new one at once, and they're told so — not "wrong" (28 Nov 2026)
    if (checked && "expired" in checked && checked.expired && sends < MAX_OTP_SENDS) {
      const sent = await sendCode(st.phone);
      if (sent === true) {
        await set({ status: "otp", phone: st.phone, urgent, otpSends: sends + 1, otpAttempts: 0 });
        return { words: say.otpExpired(String(st.phone).slice(-4)) };
      }
      if (sent) {
        await set(null);
        return { words: say.limit };
      }
    }
    const attempts = (st.otpAttempts || 0) + 1;
    if (attempts >= MAX_OTP_ATTEMPTS && sends >= MAX_OTP_SENDS) {
      await set(null);
      return { words: say.notVerified };
    }
    await set({ status: "otp", phone: st.phone, urgent, otpSends: sends, otpAttempts: attempts });
    return { words: attempts >= MAX_OTP_ATTEMPTS ? say.otpWrongMax : say.otpWrong };
  }
  if (RESEND.test(said)) {
    const sent = sends < MAX_OTP_SENDS ? await sendCode(st.phone) : false;
    if (sent === true) {
      await set({ status: "otp", phone: st.phone, urgent, otpSends: sends + 1, otpAttempts: 0 });
      return { words: say.otpResent(String(st.phone).slice(-4)) };
    }
    await set(null);
    return { words: sent ? say.limit : say.notVerified };
  }
  if (NO.test(said)) {
    if (CANCEL.test(said)) {
      await set(null);
      return { words: say.cancelled };
    }
    await set({ status: "otp", phone: st.phone, urgent, otpSends: sends, otpAttempts: st.otpAttempts || 0 });
    return { words: say.otpNeeded };
  }
  // Anything else: answered as usual; the code typed in the next few minutes still places the call
  return null;
};

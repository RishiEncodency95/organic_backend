import { Request, Response } from "express";
import ChatbotConfig from "../../models/chat/ChatbotConfig.model";
import asyncHandler from "../../utils/asyncHandler";
import { ApiError } from "../../utils/ApiError";
import { ApiResponse } from "../../utils/ApiResponse";
import { env } from "../../config/env";
import { logger } from "../../utils/logger";
import { BOT_NAME, BOT_NAME_HI, withBotName } from "../chat/chat.prompt";
import { clearVoiceCache, forVoice, tryVoice } from "../chat/chat.voice";
import { botNamesOf, clearLiveCache, getBotNames, getConfigDoc } from "./chatbot.service";
import { getSettings as getTrainingSettings } from "../chat/chat.training";
import { alertsThisMonth, budgetState } from "../chat/chat.budget";
import {
  DEFAULT_BUDGET,
  DEFAULT_CALL_LIMITS,
  DEFAULT_CALLBACK,
  DEFAULT_FAIR_USE,
  DEFAULT_GENERAL_LIMIT,
  DEFAULT_HOLD_MINUTES,
  DEFAULT_OFFTOPIC_ALERTS,
  DEFAULT_OFFTOPIC_BLOCK,
  budgetSettings,
  callLimits,
  callbackSettings,
  endpointingMs,
  separateVoicesOn,
  envVoice,
  generalLimit,
  holdMinutesOf,
  chatBackgroundOf,
  fairUseSettings,
  offTopicAlertSettings,
  offTopicBlockSettings,
  setSiteSettings,
  voiceConfig,
  type SiteSettings,
  type VoiceConfig,
} from "./chatbot.runtime";

/*
 * Admin → Chatbot Settings: the chatbot's name and avatar, its voice, how long it waits before answering in a call, the
 * call limits and the callback's OTP. Saved changes are live at once (no publish). The name and avatar are the Chatbot
 * Manager's identity (saved to its draft and published copy together); everything else is ChatbotConfig.site.
 */

/** Sarvam speakers for bulbul:v4-flash (female first: Avani is a woman); any other speaker name can be typed in the admin.
    Each one checked against the model's own list (28 Nov 2026). */
const SARVAM_SPEAKERS = [
  // Sanchita, Ritu, Roopa and Aarti (28 Nov 2026: the team's picks in Sarvam's playground). Sanchita's calm and low
  // "Advertisement" voice is Avani's default; her massy one is ads_informal, and Assistant & IVR is assistant. Ritu's
  // "Advertisement" voice (massy, high-energy) is one of her two ad styles; Roopa in every Hindi style (narration: low,
  // hushed and full)
  "sanchita_hi_ads_formal",
  "sanchita_hi_ads_informal",
  "sanchita_hi_assistant",
  // (Chaitra's "Customer support", warm and brisk: the team's pick, 28 Nov 2026)
  "chaitra_hi_customer",
  "ishita_hi_devotional",
  "ritu_hi_ads_informal",
  "ritu_hi_ads_formal",
  "roopa_hi_narration",
  "roopa_hi_conversational",
  "roopa_hi_recovery",
  "roopa_hi_companion",
  "roopa_hi_market",
  "aarti_hi_customer",
  "ritu_hi_conversation",
  "ritu_hi_customer_warm",
  "ritu_hi_customer",
  "ishita_hi_social",
  "ishita_hi_banking",
  "ishita_hi_edtech",
  "ishita_en_customer",
  "shalini_hi_companion",
  "shalini_hi_social",
  "shalini_enhi_companion",
  // (Simran's "Customer support", warm and low: the team's pick, 28 Nov 2026 — her Hindi-and-English customer voice)
  "simran_enhi_customer",
  // (…and her "Sales": engaging, low and brisk)
  "simran_hi_sales",
  "simran_hi_conversation",
  "simran_hi_assistant",
  "simran_enhi_companion",
  "simran_hi_narration",
  "simran_hi_recovery",
  "simran_hi_latenight",
  "sarika_hi_conversation",
  "shubh_hi_devotional",
];

const settingsView = (doc: any) => {
  const identity = (doc.published?.settings?.identity || doc.draft?.settings?.identity || {}) as { name?: string; avatar?: string };
  const site = (doc.site || {}) as SiteSettings;
  return {
    name: identity.name || BOT_NAME,
    // In Devanagari, for the Hindi lines ("मैं अवनी…", "अवनी से बात कीजिए")
    nameHi: botNamesOf({ identity }, site).hi,
    // "" = the built-in Avani picture
    avatar: /^https?:\/\//.test(identity.avatar || "") ? identity.avatar : "",
    holdMinutes: holdMinutesOf(site),
    voice: voiceConfig(),
    endpointingMs: endpointingMs(),
    separateVoices: separateVoicesOn(),
    calls: callLimits(),
    callback: callbackSettings(),
    // General questions (who the PM is, a recipe…) answered briefly per chat; then she checks whether anything about
    // Bharat Organic Expo remains and closes politely (Avani's Module 31)
    generalLimit: generalLimit(),
    // Off-topic messages a typed chat may have, then the next one closes it for this many minutes (0 = never)
    offTopicBlock: offTopicBlockSettings(),
    // Module 31: the monthly AI and voice budget with its protected reserve, and a visitor's day in the typed chat
    budget: budgetSettings(),
    fairUse: fairUseSettings(),
    // Developers: a WhatsApp alert once a chat has had more off-topic messages than `after` (Off-topic Alerts)
    offTopicAlerts: offTopicAlertSettings(),
    // The website chat window's background: "default" (the ghat artwork) or "white"
    background: chatBackgroundOf(site),
    // The chatbot on the website at all (its published settings' on / off, the Chatbot Manager's too)
    chatbotOn: doc.published?.settings?.enabled !== false,
    // What each setting is until it is saved (the .env, else built in), and what the server can use
    defaults: {
      name: BOT_NAME,
      nameHi: BOT_NAME_HI,
      holdMinutes: DEFAULT_HOLD_MINUTES,
      voice: envVoice(),
      endpointingMs: env.DEEPGRAM_ENDPOINTING_MS,
      separateVoices: false,
      calls: DEFAULT_CALL_LIMITS,
      callback: DEFAULT_CALLBACK,
      generalLimit: DEFAULT_GENERAL_LIMIT,
      background: "default",
      budget: DEFAULT_BUDGET,
      fairUse: DEFAULT_FAIR_USE,
      offTopicAlerts: DEFAULT_OFFTOPIC_ALERTS,
      offTopicBlock: DEFAULT_OFFTOPIC_BLOCK,
    },
    available: {
      elevenlabs: Boolean(env.ELEVENLABS_API_KEY),
      sarvam: Boolean(env.SARVAM_API_KEY),
      deepgram: Boolean(env.DEEPGRAM_API_KEY),
      cartesia: Boolean(env.CARTESIA_API_KEY),
    },
    sarvamSpeakers: SARVAM_SPEAKERS,
  };
};

/** The greeting the chatbot opens a call with (AI Training), in Hindi and English, in its own name: "Hear this voice" */
const samples = async () => {
  const [lines, names] = await Promise.all([getTrainingSettings().catch(() => null), getBotNames()]);
  return {
    hi: withBotName(lines?.greeting.hi.call || "नमो गंगे नमस्कार। मैं अवनी हूँ। भारत ऑर्गेनिक एक्सपो की ओर से आपका स्वागत करती हूँ। आपको किस नाम से बुलाऊँ?", names),
    en: withBotName(lines?.greeting.en.call || "Namo Gange Namaskar. I'm Avani. I welcome you on behalf of Bharat Organic Expo. What may I call you?", names),
  };
};

const fresh = async () => {
  const doc = await getConfigDoc();
  setSiteSettings(doc.site as SiteSettings);
  return doc;
};

/** Where this month's spend stands against the budget (Avani's Module 31), and the alerts already sent this month */
export const budgetStatus = async () => {
  const [state, alerts] = await Promise.all([budgetState(), alertsThisMonth().catch(() => [])]);
  const round = (n: number) => Math.round(n * 100) / 100;
  return { ...state, spentInr: round(state.spentInr), ordinaryShare: round(state.ordinaryShare), alerts };
};

// GET /api/admin/chatbot/settings
export const getChatbotSettings = asyncHandler(async (_req: Request, res: Response) => {
  const doc = await fresh();
  res.status(200).json(ApiResponse.ok("Chatbot settings", { ...settingsView(doc), samples: await samples(), budgetStatus: await budgetStatus().catch(() => null) }));
});

const bad = (message: string) => ApiError.badRequest(message);
/** Without the parts left empty (so they fall back to the .env) */
const defined = (o: Record<string, unknown>) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined));
const numberIn = (value: unknown, min: number, max: number, label: string) => {
  const n = Number(value);
  if (!Number.isFinite(n) || n < min || n > max) throw bad(`${label} must be between ${min} and ${max}.`);
  return n;
};

// PUT /api/admin/chatbot/settings { name, nameHi, avatar, holdMinutes, voice, endpointingMs, calls, callback }
/* The voice's settings as they are saved, each field on its own (what isn't sent stays as it is): Voice Studio, and
   Chatbot Settings from an admin not updated yet. `provider` is checked against the keys in use. */
const voiceSets = (v: Record<string, unknown>): Record<string, unknown> => {
  const out: Record<string, unknown> = {};
  if (v.provider !== undefined) {
    const provider = ["sarvam", "elevenlabs", "cartesia"].includes(String(v.provider)) ? String(v.provider) : null;
    if (!provider) throw bad("Choose ElevenLabs, Sarvam or Cartesia for the voice.");
    if (provider === "elevenlabs" && !env.ELEVENLABS_API_KEY) throw bad("ElevenLabs can't be used: add its key in Service Keys & Credits.");
    if (provider === "sarvam" && !env.SARVAM_API_KEY) throw bad("Sarvam can't be used: SARVAM_API_KEY is not set in the backend .env.");
    if (provider === "cartesia" && !env.CARTESIA_API_KEY) throw bad("Cartesia can't be used: add its key in Service Keys & Credits.");
    out["site.voice.provider"] = provider;
  }
  const text = (key: string, max = 80) => (v[key] === undefined ? undefined : String(v[key] ?? "").trim().slice(0, max));
  const voiceId = text("elevenVoiceId", 60);
  if (voiceId && !/^[A-Za-z0-9]{8,40}$/.test(voiceId)) throw bad("That doesn't look like an ElevenLabs voice ID.");
  // (Cartesia's voice ids: UUIDs)
  const cartesiaId = text("cartesiaVoiceId", 80);
  if (cartesiaId && !/^[A-Za-z0-9-]{6,64}$/.test(cartesiaId)) throw bad("That doesn't look like a Cartesia voice ID.");
  const speaker = text("sarvamSpeaker", 60);
  if (speaker && !/^[a-z0-9_]{2,60}$/i.test(speaker)) throw bad("That doesn't look like a Sarvam speaker name.");
  const emotion = text("cartesiaEmotion", 30);
  if (emotion && !/^[a-z_]{2,30}$/.test(emotion)) throw bad("That isn't one of Cartesia's emotions.");
  const fields: Record<string, unknown> = {
    elevenVoiceId: voiceId,
    elevenVoiceName: text("elevenVoiceName"),
    elevenSpeed: v.elevenSpeed !== undefined ? numberIn(v.elevenSpeed, 0.7, 1.2, "ElevenLabs speed") : undefined,
    elevenStability: v.elevenStability !== undefined ? numberIn(v.elevenStability, 0, 1, "ElevenLabs stability") : undefined,
    elevenSimilarity: v.elevenSimilarity !== undefined ? numberIn(v.elevenSimilarity, 0, 1, "ElevenLabs similarity") : undefined,
    sarvamSpeaker: speaker,
    sarvamPace: v.sarvamPace !== undefined ? numberIn(v.sarvamPace, 0.5, 2, "Sarvam pace") : undefined,
    sarvamPitch: v.sarvamPitch !== undefined ? numberIn(v.sarvamPitch, -1, 1, "Sarvam pitch") : undefined,
    sarvamLoudness: v.sarvamLoudness !== undefined ? numberIn(v.sarvamLoudness, 0.5, 2, "Sarvam loudness") : undefined,
    cartesiaVoiceId: cartesiaId,
    cartesiaVoiceName: text("cartesiaVoiceName"),
    cartesiaSpeed: v.cartesiaSpeed !== undefined ? numberIn(v.cartesiaSpeed, 0.6, 1.5, "Cartesia speed") : undefined,
    cartesiaVolume: v.cartesiaVolume !== undefined ? numberIn(v.cartesiaVolume, 0.5, 2, "Cartesia volume") : undefined,
    cartesiaEmotion: emotion,
  };
  // ("" clears a name or the emotion; an empty id or speaker keeps the one saved)
  for (const [key, value] of Object.entries(fields)) {
    if (value === undefined) continue;
    if (value === "" && !/Name$|Emotion$/.test(key)) continue;
    out[`site.voice.${key}`] = value;
  }
  return out;
};

export const saveChatbotSettings = asyncHandler(async (req: Request, res: Response) => {
  const body = (req.body || {}) as Record<string, any>;
  const name = String(body.name ?? "").trim().replace(/\s+/g, " ");
  const avatar = String(body.avatar ?? "").trim();
  if (!name || name.length > 40) throw bad("Enter the chatbot's name (up to 40 characters).");
  if (avatar && (!/^https:\/\//.test(avatar) || avatar.length > 500)) throw bad("The avatar must be an uploaded image.");
  const holdMinutes = Math.round(numberIn(body.holdMinutes, 1, 60, "Hold time"));

  // The Hindi name as typed, else written in Devanagari for them ("Priya" → "प्रिया")
  let nameHi = String(body.nameHi ?? "").trim().replace(/\s+/g, " ").slice(0, 40);
  if (!nameHi) nameHi = name === BOT_NAME ? BOT_NAME_HI : await forVoice(name).catch(() => name);
  if (!/[ऀ-ॿ]/.test(nameHi)) nameHi = name;

  const $set: Record<string, unknown> = {
    "draft.settings.identity.name": name,
    "published.settings.identity.name": name,
    "draft.settings.identity.avatar": avatar || null,
    "published.settings.identity.avatar": avatar || null,
    "site.holdMinutes": holdMinutes,
    "site.nameHi": nameHi.replace(/[.।]+$/u, "").trim(),
  };

  // Voice (an admin not updated yet still sends it here; Voice Studio saves it on its own: saveVoiceSettings)
  const before = voiceConfig();
  if (body.voice && typeof body.voice === "object") Object.assign($set, voiceSets(body.voice as Record<string, unknown>));
  if (body.endpointingMs !== undefined) $set["site.listen.endpointingMs"] = Math.round(numberIn(body.endpointingMs, 200, 2000, "Wait before answering"));
  if (body.separateVoices !== undefined) $set["site.listen.separateVoices"] = body.separateVoices === true;
  if (body.calls && typeof body.calls === "object") {
    const c = body.calls as Record<string, unknown>;
    $set["site.calls"] = {
      // 0 = unlimited
      maxCallMinutes: Math.round(numberIn(c.maxCallMinutes, 0, 600, "Call length")),
      dailyMinutes: Math.round(numberIn(c.dailyMinutes, 0, 100_000, "Daily call minutes")),
      idleSeconds: Math.round(numberIn(c.idleSeconds, 30, 1800, "Silence timeout")),
      // 0 = never on hold by itself; not sent (an older admin page): as it was
      holdAfterSeconds:
        c.holdAfterSeconds === undefined ? callLimits().holdAfterSeconds : Math.round(numberIn(c.holdAfterSeconds, 0, 600, "Hold after silence")),
    };
  }
  if (body.callback && typeof body.callback === "object") {
    const cb = body.callback as Record<string, unknown>;
    $set["site.callback"] = { otp: cb.otp !== false, idleMinutes: Math.round(numberIn(cb.idleMinutes, 2, 120, "Unfinished callback time")) };
  }

  if (body.generalLimit !== undefined) $set["site.chat.generalLimit"] = Math.round(numberIn(body.generalLimit, 0, 50, "General questions per chat"));
  // Off-topic messages allowed in a typed chat (0 = never closed for them), then closed for this many minutes
  if (body.offTopicBlock && typeof body.offTopicBlock === "object") {
    const o = body.offTopicBlock as Record<string, unknown>;
    $set["site.offTopicBlock"] = {
      after: Math.round(numberIn(o.after, 0, 50, "Off-topic messages before the chat is closed")),
      minutes: Math.round(numberIn(o.minutes, 5, 1440, "Off-topic block time")),
    };
  }
  if (body.background !== undefined) $set["site.look.background"] = body.background === "white" ? "white" : "default";
  // The chatbot on / off on the website, at once (draft and published alike: no Publish needed for it)
  if (body.chatbotOn !== undefined) {
    $set["draft.settings.enabled"] = body.chatbotOn !== false;
    $set["published.settings.enabled"] = body.chatbotOn !== false;
  }

  // Avani's Module 31: the monthly budget (0 = no limit) and its protected reserve, who is emailed, and a visitor's day
  if (body.budget && typeof body.budget === "object") {
    const b = body.budget as Record<string, unknown>;
    const monthlyInr = Math.round(numberIn(b.monthlyInr, 0, 10_000_000, "Monthly budget"));
    const reserveInr = Math.round(numberIn(b.reserveInr ?? 0, 0, 10_000_000, "Protected reserve"));
    if (monthlyInr && reserveInr >= monthlyInr) throw bad("The protected reserve must be less than the monthly budget.");
    const emails = (Array.isArray(b.alertEmails) ? b.alertEmails : String(b.alertEmails ?? "").split(/[\s,;]+/))
      .map((e) => String(e).trim().toLowerCase())
      .filter(Boolean);
    const wrong = emails.find((e) => !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(e) || e.length > 120);
    if (wrong) throw bad(`"${wrong}" isn't a valid email address.`);
    if (emails.length > 5) throw bad("Add up to 5 alert emails.");
    $set["site.budget"] = { monthlyInr, reserveInr: monthlyInr ? reserveInr : 0, alertEmails: [...new Set(emails)] };
  }
  if (body.fairUse && typeof body.fairUse === "object") {
    const f = body.fairUse as Record<string, unknown>;
    $set["site.fairUse"] = {
      repliesPerDay: Math.round(numberIn(f.repliesPerDay, 0, 1000, "Ordinary replies per visitor per day")),
      generalPerDay: Math.round(numberIn(f.generalPerDay, 0, 200, "General questions per visitor per day")),
    };
  }

  await getConfigDoc();
  await ChatbotConfig.updateOne({ key: "main" }, { $set });
  clearLiveCache();
  const doc = await fresh();
  // A new voice: lines made in the old one are not played again
  const after = voiceConfig();
  if (JSON.stringify({ ...before, elevenVoiceName: "" }) !== JSON.stringify({ ...after, elevenVoiceName: "" })) clearVoiceCache();
  res.status(200).json(ApiResponse.ok("Chatbot settings saved", { ...settingsView(doc), samples: await samples(), budgetStatus: await budgetStatus().catch(() => null) }));
});

/* PUT /api/admin/chatbot/settings/voice-provider { provider } — which service speaks (Service Keys & Credits' switches,
   27 Nov 2026): only that one; the rest of the voice settings stay. */
export const setVoiceProvider = asyncHandler(async (req: Request, res: Response) => {
  const provider = req.body?.provider;
  if (provider !== "elevenlabs" && provider !== "sarvam" && provider !== "cartesia") throw bad("Choose ElevenLabs, Sarvam or Cartesia.");
  if (provider === "elevenlabs" && !env.ELEVENLABS_API_KEY) throw bad("ElevenLabs has no key yet — add it here first.");
  if (provider === "sarvam" && !env.SARVAM_API_KEY) throw bad("Sarvam has no key yet — add it here first.");
  if (provider === "cartesia" && !env.CARTESIA_API_KEY) throw bad("Cartesia has no key yet — add it here first.");
  const $set: Record<string, unknown> = { "site.voice.provider": provider };
  // (Cartesia with no voice chosen yet: Sindhu, else its first Hindi woman's voice)
  if (provider === "cartesia" && !voiceConfig().cartesiaVoiceId) {
    const { voices } = await cartesiaVoices();
    const pick = voices.find((v) => /sindhu/i.test(v.name)) || voices.find((v) => v.category === "female") || voices[0];
    if (!pick) throw bad("Cartesia's voices couldn't be read — choose one in Voice Studio.");
    $set["site.voice.cartesiaVoiceId"] = pick.id;
    $set["site.voice.cartesiaVoiceName"] = pick.name;
  }
  await getConfigDoc();
  await ChatbotConfig.updateOne({ key: "main" }, { $set });
  clearLiveCache();
  await fresh();
  clearVoiceCache();
  const v = voiceConfig();
  const which = v.provider === "cartesia" ? v.cartesiaVoiceName || v.cartesiaVoiceId : "";
  logger.info(`Chatbot: her voice is now ${v.provider}${which ? ` (${which})` : ""}`);
  res.status(200).json(ApiResponse.ok("Voice service changed", { provider: v.provider, voice: v }));
});

/* PUT /api/admin/chatbot/settings/voice { …the voice's settings } — Voice Studio (27 Nov 2026): the voices and how each
   speaks, saved on their own (Chatbot Settings' other fields untouched). Which service speaks: setVoiceProvider. */
export const saveVoiceSettings = asyncHandler(async (req: Request, res: Response) => {
  const body = (req.body || {}) as Record<string, unknown>;
  const { provider: _provider, ...rest } = body;
  void _provider;
  const $set = voiceSets(rest);
  if (!Object.keys($set).length) throw bad("Nothing to save.");
  const before = voiceConfig();
  await getConfigDoc();
  await ChatbotConfig.updateOne({ key: "main" }, { $set });
  clearLiveCache();
  await fresh();
  const after = voiceConfig();
  if (JSON.stringify({ ...before, elevenVoiceName: "", cartesiaVoiceName: "" }) !== JSON.stringify({ ...after, elevenVoiceName: "", cartesiaVoiceName: "" }))
    clearVoiceCache();
  res.status(200).json(ApiResponse.ok("Voice saved", { voice: after }));
});

// ─── ElevenLabs voices (by name) and "Hear this voice" ───────────────────────

type ElevenVoice = { id: string; name: string; category?: string; labels?: string; preview?: string };
let voicesCache: { at: number; voices: ElevenVoice[] } | null = null;
let creditsCache: { at: number; credits: VoiceCredits } | null = null;
const CREDITS_CACHE_MS = 5 * 60_000;

/** ElevenLabs credits (characters) this month: used, the plan's limit, left, and when they reset */
type VoiceCredits =
  | { available: true; used: number; limit: number; left: number; resetAt: string | null; tier: string }
  | { available: false; reason: "no-key" | "permission" | "error"; message: string };

/** Another ElevenLabs key (admin → Service Keys): its account's voices and credits are read again at once, not after
    the 5 minutes they are kept */
export const forgetElevenAccount = () => {
  voicesCache = null;
  creditsCache = null;
  cartesiaCache = null;
};

const elevenFetch = (path: string) =>
  fetch(`https://api.elevenlabs.io${path}`, { headers: { "xi-api-key": env.ELEVENLABS_API_KEY || "" }, signal: AbortSignal.timeout(15_000) });

const toVoice = (v: any): ElevenVoice => ({
  id: String(v.voice_id),
  name: String(v.name || v.voice_id),
  category: v.category ? String(v.category) : undefined,
  labels: v.labels ? Object.values(v.labels as Record<string, string>).filter(Boolean).join(" · ") : undefined,
  preview: typeof v.preview_url === "string" ? v.preview_url : undefined,
});

// GET /api/admin/chatbot/settings/voices — the ElevenLabs account's voices, with the one in use first
// GET /api/admin/chatbot/voice-credits — ElevenLabs credits left this month (admin → Chatbot Overview)
export const getVoiceCredits = asyncHandler(async (_req: Request, res: Response) => {
  if (!creditsCache || Date.now() - creditsCache.at > CREDITS_CACHE_MS) {
    let credits: VoiceCredits;
    if (!env.ELEVENLABS_API_KEY) credits = { available: false, reason: "no-key", message: "ELEVENLABS_API_KEY is not set" };
    else {
      try {
        const r = await elevenFetch("/v1/user/subscription");
        const body = (await r.json().catch(() => ({}))) as Record<string, any>;
        if (r.ok) {
          const used = Number(body.character_count) || 0;
          const limit = Number(body.character_limit) || 0;
          const reset = Number(body.next_character_count_reset_unix) || 0;
          credits = { available: true, used, limit, left: Math.max(0, limit - used), resetAt: reset ? new Date(reset * 1000).toISOString() : null, tier: String(body.tier || "") };
        } else if (r.status === 401 && JSON.stringify(body).includes("missing_permissions")) {
          // The key can make her voice but not read the account: ElevenLabs → API Keys → the key → User: Read
          credits = { available: false, reason: "permission", message: "The ElevenLabs API key needs the \"User: Read\" permission" };
        } else credits = { available: false, reason: "error", message: `ElevenLabs answered ${r.status}` };
      } catch (error: any) {
        credits = { available: false, reason: "error", message: error?.message || "ElevenLabs could not be reached" };
      }
    }
    creditsCache = { at: Date.now(), credits };
  }
  res.status(200).json(ApiResponse.ok("Voice credits", creditsCache.credits));
});

/* Cartesia's voices (27 Nov 2026): the account's own (clones) first, then its Hindi ones (Sindhu…), kept 5 minutes; the
   library is large, so only those. Each with its sample. */
let cartesiaCache: { at: number; key: string; voices: ElevenVoice[] } | null = null;
const cartesiaVoices = async (): Promise<{ voices: ElevenVoice[]; error: string }> => {
  const key = env.CARTESIA_API_KEY || "";
  if (!key) return { voices: [], error: "No Cartesia key yet — add it in Service Keys & Credits" };
  if (cartesiaCache && cartesiaCache.key === key && Date.now() - cartesiaCache.at < 5 * 60_000) return { voices: cartesiaCache.voices, error: "" };
  const headers = { Authorization: `Bearer ${key}`, "Cartesia-Version": env.CARTESIA_VERSION };
  const page = async (query: string) => {
    const all: any[] = [];
    let after = "";
    for (let i = 0; i < 4; i++) {
      const r = await fetch(`${env.CARTESIA_BASE_URL}/voices?limit=100&expand[]=preview_file_url&${query}${after ? `&starting_after=${encodeURIComponent(after)}` : ""}`, {
        headers,
        signal: AbortSignal.timeout(15_000),
      });
      if (!r.ok) throw new Error(`Cartesia answered ${r.status}`);
      const body = (await r.json()) as { data?: any[]; has_more?: boolean; next_page?: string | null };
      all.push(...(body.data || []));
      if (!body.has_more || !body.next_page) break;
      after = body.next_page;
    }
    return all;
  };
  try {
    const [own, hindi] = await Promise.all([page("is_owner=true"), page("language=hi")]);
    const seen = new Set<string>();
    const voices = [...own, ...hindi]
      .filter((v) => v?.id && !seen.has(v.id) && seen.add(v.id))
      .map(
        (v): ElevenVoice => ({
          id: String(v.id),
          name: String(v.name || v.id),
          category: v.is_owner ? "yours" : v.gender === "feminine" ? "female" : v.gender === "masculine" ? "male" : undefined,
          labels: [String(v.language || "").toUpperCase(), String(v.tagline || v.description || "").split(/[.(]/)[0].trim()].filter(Boolean).join(" · ") || undefined,
          preview: typeof v.preview_file_url === "string" ? v.preview_file_url : undefined,
        })
      )
      // Theirs first, then women's voices, then by name
      .sort(
        (a, b) =>
          Number(a.category !== "yours") - Number(b.category !== "yours") ||
          Number(a.category !== "female") - Number(b.category !== "female") ||
          a.name.localeCompare(b.name)
      );
    cartesiaCache = { at: Date.now(), key, voices };
    return { voices, error: "" };
  } catch (e) {
    const error = `Could not read the voices from Cartesia: ${(e as Error).message}`;
    logger.warn(error);
    return { voices: [], error };
  }
};

export const listVoices = asyncHandler(async (_req: Request, res: Response) => {
  const cartesia = await cartesiaVoices();
  if (!env.ELEVENLABS_API_KEY) {
    res.status(200).json(
      ApiResponse.ok("Voices", {
        elevenlabs: [],
        error: "ELEVENLABS_API_KEY is not set in the backend .env",
        cartesia: cartesia.voices,
        cartesiaError: cartesia.error,
      })
    );
    return;
  }
  let error = "";
  if (!voicesCache || Date.now() - voicesCache.at > 5 * 60_000) {
    try {
      const r = await elevenFetch("/v1/voices");
      if (!r.ok) {
        const detail = (await r.text().catch(() => "")).toLowerCase();
        throw new Error(
          detail.includes("voices_read")
            ? "the ElevenLabs API key has no “Voices: Read” permission. Turn it on in ElevenLabs → Developers → API Keys (edit this key) to pick voices by name here. You can still paste a voice ID and give it a name."
            : `ElevenLabs answered ${r.status}`
        );
      }
      const data = (await r.json()) as { voices?: unknown[] };
      voicesCache = { at: Date.now(), voices: (data.voices || []).map(toVoice) };
    } catch (e) {
      error = `Could not read the voices from ElevenLabs: ${(e as Error).message}`;
      logger.warn(error);
    }
  }
  const voices = [...(voicesCache?.voices || [])];
  // The voice in use, even when it isn't in the account's list (a library voice used by its ID)
  const current = voiceConfig().elevenVoiceId;
  if (current && !voices.some((v) => v.id === current)) {
    try {
      const r = await elevenFetch(`/v1/voices/${encodeURIComponent(current)}`);
      if (r.ok) voices.unshift(toVoice(await r.json()));
      else voices.unshift({ id: current, name: `Voice ${current}` });
    } catch {
      voices.unshift({ id: current, name: `Voice ${current}` });
    }
  }
  // The voices added to the account (Tripti, Tia…) before ElevenLabs' own (premade) ones, each by name
  voices.sort((a, b) => Number(a.category === "premade") - Number(b.category === "premade") || a.name.localeCompare(b.name));
  res.status(200).json(ApiResponse.ok("Voices", { elevenlabs: voices, error, cartesia: cartesia.voices, cartesiaError: cartesia.error }));
});

// POST /api/admin/chatbot/settings/voice-test { voice, text? } — an MP3 of one line in that voice (saved or not)
export const testVoice = asyncHandler(async (req: Request, res: Response) => {
  const v = (req.body?.voice || {}) as Partial<VoiceConfig>;
  const voice = voiceConfig({
    provider: v.provider === "sarvam" ? "sarvam" : v.provider === "cartesia" ? "cartesia" : "elevenlabs",
    ...(typeof v.cartesiaVoiceId === "string" && v.cartesiaVoiceId.trim() ? { cartesiaVoiceId: v.cartesiaVoiceId.trim() } : {}),
    ...(v.cartesiaSpeed !== undefined ? { cartesiaSpeed: Number(v.cartesiaSpeed) } : {}),
    ...(v.cartesiaVolume !== undefined ? { cartesiaVolume: Number(v.cartesiaVolume) } : {}),
    ...(typeof v.cartesiaEmotion === "string" ? { cartesiaEmotion: v.cartesiaEmotion.trim() } : {}),
    ...(typeof v.elevenVoiceId === "string" && v.elevenVoiceId.trim() ? { elevenVoiceId: v.elevenVoiceId.trim() } : {}),
    ...(v.elevenSpeed !== undefined ? { elevenSpeed: Number(v.elevenSpeed) } : {}),
    ...(v.elevenStability !== undefined ? { elevenStability: Number(v.elevenStability) } : {}),
    ...(v.elevenSimilarity !== undefined ? { elevenSimilarity: Number(v.elevenSimilarity) } : {}),
    ...(typeof v.sarvamSpeaker === "string" && v.sarvamSpeaker.trim() ? { sarvamSpeaker: v.sarvamSpeaker.trim() } : {}),
    ...(v.sarvamPace !== undefined ? { sarvamPace: Number(v.sarvamPace) } : {}),
    ...(v.sarvamPitch !== undefined ? { sarvamPitch: Number(v.sarvamPitch) } : {}),
    ...(v.sarvamLoudness !== undefined ? { sarvamLoudness: Number(v.sarvamLoudness) } : {}),
  });
  const typed = String(req.body?.text || "").trim().slice(0, 300);
  const text = typed || withBotName("नमो गंगे नमस्कार। मैं अवनी हूँ। बताइए, किस तरह मदद कर सकती हूँ?", await getBotNames());
  try {
    const audio = await tryVoice(await forVoice(text), voice);
    // (an MP3, or a WAV)
    res.setHeader("Content-Type", audio.toString("ascii", 0, 4) === "RIFF" ? "audio/wav" : "audio/mpeg");
    res.setHeader("Cache-Control", "no-store");
    res.status(200).send(audio);
  } catch (e) {
    throw bad((e as Error).message || "Could not make the voice.");
  }
});

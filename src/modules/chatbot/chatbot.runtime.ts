import { loadServiceKeys } from "./serviceKeys";
import { loadCartesiaPool, watchCartesia } from "./cartesiaPool";
import { AsyncLocalStorage } from "async_hooks";
import ChatbotConfig from "../../models/chat/ChatbotConfig.model";
import { env } from "../../config/env";
import { logger } from "../../utils/logger";

/*
 * Admin → Chatbot Settings, as the running chatbot reads them: the voice, how long it waits before answering in a call,
 * the call limits and the callback's OTP. Saved in ChatbotConfig.site and kept here in memory (loaded at start, after a
 * save, and every minute), so the voice and call code can read them at once. Anything not saved in the admin yet comes
 * from the .env (or the built-in default), so nothing changes until someone saves a setting.
 */

export type VoiceProvider = "elevenlabs" | "sarvam" | "cartesia";

export type SiteSettings = {
  /** a call on hold ends after this many minutes */
  holdMinutes?: number;
  /** the chatbot's name in Devanagari */
  nameHi?: string;
  voice?: {
    provider?: VoiceProvider;
    elevenVoiceId?: string;
    /** the voice's name in ElevenLabs, shown in the admin */
    elevenVoiceName?: string;
    elevenSpeed?: number;
    elevenStability?: number;
    elevenSimilarity?: number;
    sarvamSpeaker?: string;
    sarvamPace?: number;
    /** Sarvam's pitch (-1–1, 0 = the voice's own) and loudness (0.5–2, 1 = its own) — 28 Nov 2026, as in its playground */
    sarvamPitch?: number;
    sarvamLoudness?: number;
    /** Cartesia's voice, its name, and how it speaks (speed 0.6–1.5, volume 0.5–2, an emotion or "" for its own) */
    cartesiaVoiceId?: string;
    cartesiaVoiceName?: string;
    cartesiaSpeed?: number;
    cartesiaVolume?: number;
    cartesiaEmotion?: string;
  };
  /** how long the visitor is quiet before she answers in a call (Deepgram endpointing) */
  listen?: {
    endpointingMs?: number;
    /** the website's voice call leaves out another voice in the room (chat.speakers); off unless switched on */
    separateVoices?: boolean;
  };
  /** minutes; 0 = unlimited */
  calls?: { maxCallMinutes?: number; dailyMinutes?: number; idleSeconds?: number; holdAfterSeconds?: number };
  callback?: { otp?: boolean; idleMinutes?: number };
  /** general questions (outside Bharat Organic Expo and its religious subjects) she answers in one chat */
  chat?: { generalLimit?: number };
  /** Organic Mitra's Module 31: the chatbot's monthly AI and voice budget (₹; 0 = no limit), the protected reserve inside it
      for genuine needs and emergencies (₹), and who is emailed as it is used up */
  budget?: { monthlyInr?: number; reserveInr?: number; alertEmails?: string[] };
  /** Module 31: what one visitor gets in a day in the typed chat — ordinary replies (not about our services) and general
      questions (0 = no daily limit). Never a limit on a death, an emergency, a complaint or a question about our services. */
  fairUse?: { repliesPerDay?: number; generalPerDay?: number };
  /** Developers (admin → AI Chatbot → Off-topic Alerts): a WhatsApp alert to these numbers once a chat has had more than
      `after` off-topic messages (coding, questions about the chatbot's own system, general questions, flirting, abuse) */
  offTopicAlerts?: { enabled?: boolean; numbers?: string[]; after?: number };
  /** The typed chat: after `after` off-topic messages in a chat (0 = never), the next off-topic one closes that chat for
      `minutes` (admin → Chatbot Settings → Other Questions; the team's wish, 26 Nov 2026) */
  offTopicBlock?: { after?: number; minutes?: number };
  /** the chat window on the website: "default" = the cream ghat artwork, "white" = a plain white background */
  look?: { background?: ChatBackground };
};

export type ChatBackground = "default" | "white";
export const chatBackgroundOf = (s?: SiteSettings): ChatBackground => (s?.look?.background === "white" ? "white" : "default");

let site: SiteSettings = {};
export const siteSettings = (): SiteSettings => site;
export const setSiteSettings = (next: SiteSettings | null | undefined) => {
  site = next && typeof next === "object" ? next : {};
};

export const loadSiteSettings = async () => {
  try {
    const doc = await ChatbotConfig.findOne({ key: "main" }).select("site").lean<{ site?: SiteSettings }>();
    setSiteSettings(doc?.site);
  } catch (error) {
    logger.warn(`Chatbot settings could not be read: ${(error as Error).message}`);
  }
};

let refreshTimer: NodeJS.Timeout | null = null;
/** Reads the settings now and every minute (another server may have saved them) */
export const startSiteSettingsRefresh = () => {
  void loadSiteSettings();
  // (and the service keys saved in the admin: Service Keys & Credits)
  void loadServiceKeys();
  // (and the Cartesia accounts lined up in Cartesia Keys; the one speaking checked for credits)
  void loadCartesiaPool();
  if (refreshTimer) return;
  refreshTimer = setInterval(() => {
    void loadSiteSettings();
    void loadServiceKeys();
    void loadCartesiaPool().then(watchCartesia);
  }, 60_000);
  refreshTimer.unref();
};

const num = (value: unknown, min: number, max: number): number | undefined => {
  const n = Number(value);
  return value !== undefined && value !== null && value !== "" && Number.isFinite(n) && n >= min && n <= max ? n : undefined;
};

// ─── Hold time ───────────────────────────────────────────────────────────────

export const DEFAULT_HOLD_MINUTES = 3;
export const holdMinutesOf = (s?: SiteSettings) => {
  const n = num(s?.holdMinutes, 1, 60);
  return n ? Math.round(n) : DEFAULT_HOLD_MINUTES;
};

// ─── Voice (what she sounds like) ────────────────────────────────────────────

export type VoiceConfig = {
  provider: VoiceProvider;
  elevenVoiceId: string;
  elevenVoiceName: string;
  elevenSpeed: number;
  elevenStability: number;
  elevenSimilarity: number;
  sarvamSpeaker: string;
  sarvamPace: number;
  sarvamPitch: number;
  sarvamLoudness: number;
  cartesiaVoiceId: string;
  cartesiaVoiceName: string;
  cartesiaSpeed: number;
  cartesiaVolume: number;
  cartesiaEmotion: string;
};

/** The .env values: what the voice is until the admin saves another */
export const envVoice = (): VoiceConfig => ({
  provider: env.TTS_PROVIDER,
  elevenVoiceId: env.ELEVENLABS_VOICE_ID,
  elevenVoiceName: "",
  elevenSpeed: env.ELEVENLABS_SPEED,
  elevenStability: env.ELEVENLABS_STABILITY,
  elevenSimilarity: env.ELEVENLABS_SIMILARITY,
  sarvamSpeaker: env.SARVAM_TTS_SPEAKER,
  sarvamPace: env.SARVAM_TTS_PACE,
  sarvamPitch: env.SARVAM_TTS_PITCH ?? 0,
  sarvamLoudness: env.SARVAM_TTS_LOUDNESS ?? 1,
  cartesiaVoiceId: env.CARTESIA_VOICE_ID,
  cartesiaVoiceName: "",
  cartesiaSpeed: env.CARTESIA_SPEED,
  cartesiaVolume: 1,
  cartesiaEmotion: "",
});

/**
 * A phone call's own voice (AI Calling: the agent's voice), for everything said within it. Set with voiceScope.run(…)
 * around the call; outside one (the website) the voice is the admin's, as before.
 */
export const voiceScope = new AsyncLocalStorage<Partial<VoiceConfig>>();

/** The voice in use: the admin's settings over the .env; `override` = unsaved settings being tried in the admin */
export const voiceConfig = (override?: Partial<VoiceConfig>): VoiceConfig => {
  const v = { ...(site.voice || {}), ...(voiceScope.getStore() || {}), ...(override || {}) };
  const base = envVoice();
  return {
    provider: v.provider === "elevenlabs" || v.provider === "sarvam" || v.provider === "cartesia" ? v.provider : base.provider,
    elevenVoiceId: (typeof v.elevenVoiceId === "string" && v.elevenVoiceId.trim()) || base.elevenVoiceId,
    elevenVoiceName: (typeof v.elevenVoiceName === "string" && v.elevenVoiceName.trim()) || "",
    elevenSpeed: num(v.elevenSpeed, 0.7, 1.2) ?? base.elevenSpeed,
    elevenStability: num(v.elevenStability, 0, 1) ?? base.elevenStability,
    elevenSimilarity: num(v.elevenSimilarity, 0, 1) ?? base.elevenSimilarity,
    sarvamSpeaker: (typeof v.sarvamSpeaker === "string" && v.sarvamSpeaker.trim()) || base.sarvamSpeaker,
    sarvamPace: num(v.sarvamPace, 0.5, 2) ?? base.sarvamPace,
    sarvamPitch: num(v.sarvamPitch, -1, 1) ?? base.sarvamPitch,
    sarvamLoudness: num(v.sarvamLoudness, 0.5, 2) ?? base.sarvamLoudness,
    cartesiaVoiceId: (typeof v.cartesiaVoiceId === "string" && v.cartesiaVoiceId.trim()) || base.cartesiaVoiceId,
    cartesiaVoiceName: (typeof v.cartesiaVoiceName === "string" && v.cartesiaVoiceName.trim()) || "",
    cartesiaSpeed: num(v.cartesiaSpeed, 0.6, 1.5) ?? base.cartesiaSpeed,
    cartesiaVolume: num(v.cartesiaVolume, 0.5, 2) ?? base.cartesiaVolume,
    cartesiaEmotion: typeof v.cartesiaEmotion === "string" ? v.cartesiaEmotion.trim() : base.cartesiaEmotion,
  };
};

// ─── Listening (when she starts to answer in a call) ─────────────────────────

export const endpointingMs = () => num(site.listen?.endpointingMs, 200, 2000) ?? env.DEEPGRAM_ENDPOINTING_MS;

/* Voice separation in the website's call: off until switched on in Chatbot Settings. On, Deepgram's diarizer at times
   took the visitor's own words for another voice and left them out (3 Dec 2026: their name, "वंश बोला है") */
export const separateVoicesOn = () => site.listen?.separateVoices === true;

// ─── Call limits ─────────────────────────────────────────────────────────────

/** Built in: a call lasts up to 20 minutes; 240 call minutes a day for the whole website; quiet for 2 minutes ends it;
    quiet for 30 seconds puts it on hold (holdAfterSeconds; 0 = never on hold by itself) */
export const DEFAULT_CALL_LIMITS = { maxCallMinutes: 20, dailyMinutes: 240, idleSeconds: 120, holdAfterSeconds: 30 };

const envMinutes = (name: string) => {
  const raw = process.env[name];
  return raw !== undefined && raw !== "" && Number.isFinite(Number(raw)) && Number(raw) >= 0 ? Number(raw) : undefined;
};

/** 0 = unlimited (maxCallMinutes, dailyMinutes) */
export const callLimits = () => ({
  maxCallMinutes: num(site.calls?.maxCallMinutes, 0, 600) ?? envMinutes("CHAT_CALL_MAX_MINUTES") ?? DEFAULT_CALL_LIMITS.maxCallMinutes,
  dailyMinutes: num(site.calls?.dailyMinutes, 0, 100_000) ?? envMinutes("CHAT_CALL_DAILY_MINUTES") ?? DEFAULT_CALL_LIMITS.dailyMinutes,
  idleSeconds: num(site.calls?.idleSeconds, 30, 1800) ?? DEFAULT_CALL_LIMITS.idleSeconds,
  holdAfterSeconds: num(site.calls?.holdAfterSeconds, 0, 600) ?? DEFAULT_CALL_LIMITS.holdAfterSeconds,
});

// ─── General questions ───────────────────────────────────────────────────────

/** Who the PM is, a recipe, a sum…: answered briefly up to this many times in one chat; after that she declines them and
    says the chat may be paused (chat.offtopic offTopicStep; 0 = never answered). 2 since 27 Nov 2026 (the team's wish). */
export const DEFAULT_GENERAL_LIMIT = 2;
export const generalLimit = () => {
  const n = num(site.chat?.generalLimit, 0, 50);
  return n === undefined ? DEFAULT_GENERAL_LIMIT : Math.round(n);
};

// ─── Budget and fair use (Organic Mitra's Module 31) ────────────────────────────────

/** Module 31's proposed pilot figures (24 Nov 2026): ₹30,000 a month, ₹6,000 of it kept for genuine needs and emergencies;
    a visitor's day in the typed chat: 25 ordinary replies, 10 general questions. The team changes them in the admin. */
export const DEFAULT_BUDGET = { monthlyInr: 30000, reserveInr: 6000, alertEmails: [] as string[] };
export const DEFAULT_FAIR_USE = { repliesPerDay: 25, generalPerDay: 10 };

const emailsOf = (value: unknown) =>
  (Array.isArray(value) ? value : [])
    .map((e) => String(e || "").trim().toLowerCase())
    .filter((e) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(e))
    .slice(0, 5);

/** 0 = no monthly limit; the reserve is always less than the budget */
export const budgetSettings = () => {
  const monthlyInr = Math.round(num(site.budget?.monthlyInr, 0, 10_000_000) ?? DEFAULT_BUDGET.monthlyInr);
  const reserveInr = Math.round(num(site.budget?.reserveInr, 0, 10_000_000) ?? DEFAULT_BUDGET.reserveInr);
  return { monthlyInr, reserveInr: monthlyInr ? Math.min(reserveInr, Math.max(0, monthlyInr - 1)) : 0, alertEmails: emailsOf(site.budget?.alertEmails) };
};

/** 0 = no daily limit */
export const fairUseSettings = () => ({
  repliesPerDay: Math.round(num(site.fairUse?.repliesPerDay, 0, 1000) ?? DEFAULT_FAIR_USE.repliesPerDay),
  generalPerDay: Math.round(num(site.fairUse?.generalPerDay, 0, 200) ?? DEFAULT_FAIR_USE.generalPerDay),
});

// ─── Off-topic alerts (developers) ─────────────────────────────────────────────

/** On, with no numbers until the team adds some (nothing is sent before); an alert once a chat passes 2 off-topic messages */
export const DEFAULT_OFFTOPIC_ALERTS = { enabled: true, numbers: [] as string[], after: 2 };

/** WhatsApp numbers as saved: digits only, 10 (India) to 15 (with a country code), at most 10 of them */
export const alertNumbersOf = (value: unknown) =>
  [
    ...new Set(
      (Array.isArray(value) ? value : [])
        .map((n) => String(n || "").replace(/\D/g, ""))
        .map((n) => (n.length === 11 && n.startsWith("0") ? n.slice(1) : n))
        .filter((n) => n.length >= 10 && n.length <= 15)
    ),
  ].slice(0, 10);

export const offTopicAlertSettings = () => ({
  enabled: site.offTopicAlerts?.enabled !== false,
  numbers: alertNumbersOf(site.offTopicAlerts?.numbers),
  after: Math.round(num(site.offTopicAlerts?.after, 1, 20) ?? DEFAULT_OFFTOPIC_ALERTS.after),
});

/** Off-topic messages a chat may have (abusive words are counted by their own warnings), then the next one closes the
    chat for a while: 5, then 30 minutes, until the team changes it (0 = never closed for off-topic) */
export const DEFAULT_OFFTOPIC_BLOCK = { after: 5, minutes: 30 };
export const offTopicBlockSettings = () => ({
  after: Math.round(num(site.offTopicBlock?.after, 0, 50) ?? DEFAULT_OFFTOPIC_BLOCK.after),
  minutes: Math.round(num(site.offTopicBlock?.minutes, 5, 1440) ?? DEFAULT_OFFTOPIC_BLOCK.minutes),
});

// ─── Callback ────────────────────────────────────────────────────────────────

/** otp: the callback number is confirmed with a WhatsApp OTP; idleMinutes: a callback left halfway goes to the team after */
export const DEFAULT_CALLBACK = { otp: true, idleMinutes: 10 };
export const callbackSettings = () => ({
  otp: site.callback?.otp !== false,
  idleMinutes: num(site.callback?.idleMinutes, 2, 120) ?? DEFAULT_CALLBACK.idleMinutes,
});

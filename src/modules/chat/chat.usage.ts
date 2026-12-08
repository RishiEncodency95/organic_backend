/*
 * What the chatbot's AI and voice services cost, chat by chat (admin → AI Chatbot → Chatbot Usage). Every paid call —
 * an OpenAI reply, speech-to-text, a voice line spoken — adds its tokens, seconds or characters to the chat's row for the
 * day (ChatUsage), with its cost at the providers' list prices below (US dollars; Sarvam bills rupees, turned into
 * dollars at the day's rate). They are estimates: a plan's own rates, free credits or discounts aren't known here.
 * Recording never throws and never slows the chat (it isn't awaited).
 */
import ChatUsage from "../../models/chat/ChatUsage.model";
import { usdToInr } from "../../services/currency";
import { logger } from "../../utils/logger";

/**
 * OpenAI, US dollars per million tokens: [input, cached input, output]; the longest matching name wins, and a model not
 * listed is counted at gpt-5.4-mini's prices (OPENAI_MODEL's default)
 */
const LLM_PRICES: Record<string, [number, number, number]> = {
  "gpt-5.4-mini": [0.75, 0.075, 4.5],
  "gpt-5-mini": [0.25, 0.025, 2],
  "gpt-5-nano": [0.05, 0.005, 0.4],
  "gpt-5": [1.25, 0.125, 10],
  "gpt-4.1-mini": [0.4, 0.1, 1.6],
  "gpt-4.1-nano": [0.1, 0.025, 0.4],
  "gpt-4.1": [2, 0.5, 8],
  "gpt-4o-mini": [0.15, 0.075, 0.6],
  "gpt-4o": [2.5, 1.25, 10],
};
const LLM_FALLBACK = LLM_PRICES["gpt-5.4-mini"];

/** Speech-to-text per minute (Sarvam in rupees) */
// (Sarvam: ₹29.40 an hour, its price list on 28 Nov 2026)
const STT_PER_MIN = { deepgram: { usd: 0.0058 }, sarvam: { inr: 29.4 / 60 }, openai: { usd: 0.003 } } as const;
/** Characters spoken, per million (Sarvam in rupees) */
// (Cartesia: 1 credit a character; its Pro plan, $5 a month for 100K credits. Sarvam: Bulbul v4 Flash, ₹20 for 10K
// characters — its price list on 28 Nov 2026; ₹15 was an older model's)
const TTS_PER_M_CHARS = { elevenlabs: { usd: 50 }, sarvam: { inr: 2000 }, openai: { usd: 15 }, cartesia: { usd: 50 } } as const;

export type SttProvider = keyof typeof STT_PER_MIN;
export type TtsProvider = keyof typeof TTS_PER_M_CHARS;

const llmPrice = (model?: string) => {
  const name = String(model || "").toLowerCase();
  const key = Object.keys(LLM_PRICES)
    .filter((k) => name.startsWith(k))
    .sort((a, b) => b.length - a.length)[0];
  return key ? LLM_PRICES[key] : LLM_FALLBACK;
};

const usdOf = (price: { usd: number } | { inr: number }, amount: number, rate: number) => ("usd" in price ? price.usd * amount : (price.inr * amount) / rate);

/** The list prices the costs are worked out at (admin → Cost Analytics shows them): OpenAI for `model`, per million tokens */
export const priceList = (model?: string) => {
  const [inPerM, cachedPerM, outPerM] = llmPrice(model);
  return {
    openai: { model: String(model || ""), inPerM, cachedPerM, outPerM, sttPerMin: STT_PER_MIN.openai.usd, ttsPerMChars: TTS_PER_M_CHARS.openai.usd },
    deepgram: { sttPerMin: STT_PER_MIN.deepgram.usd },
    sarvam: { sttPerMinInr: STT_PER_MIN.sarvam.inr, ttsPerMCharsInr: TTS_PER_M_CHARS.sarvam.inr },
    elevenlabs: { ttsPerMChars: TTS_PER_M_CHARS.elevenlabs.usd },
    cartesia: { ttsPerMChars: TTS_PER_M_CHARS.cartesia.usd },
  };
};

const today = () => new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });

/** OpenAI's usage as the Chat Completions API reports it (streamed with stream_options.include_usage, or not) */
export type CompletionUsage = { prompt_tokens?: number; completion_tokens?: number; prompt_tokens_details?: { cached_tokens?: number } | null } | null | undefined;
/** …and as the Responses API reports it */
export type ResponsesUsage = { input_tokens?: number; output_tokens?: number; input_tokens_details?: { cached_tokens?: number } | null } | null | undefined;

export type Usage = {
  /** OpenAI: the model, and tokens in (of which cached) and out */
  model?: string;
  llmIn?: number;
  llmCached?: number;
  llmOut?: number;
  /** Speech-to-text */
  sttSeconds?: number;
  sttProvider?: SttProvider;
  /** Text spoken in her voice */
  ttsChars?: number;
  ttsProvider?: TtsProvider;
  /** A voice call that ended, and how long it was */
  calls?: number;
  callSeconds?: number;
  /** Fair use (Module 31, typed chat): an ordinary reply, a general question answered */
  replies?: number;
  general?: number;
};

/* Told of every cost as it is recorded, so the monthly budget (chat.budget) sees it at once instead of at its next read
   of the month's usage */
let onCost: ((usd: number) => void) | null = null;
export const watchCosts = (fn: (usd: number) => void) => {
  onCost = fn;
};

export const fromCompletion = (model: string, u: CompletionUsage): Usage => ({
  model,
  llmIn: u?.prompt_tokens || 0,
  llmCached: u?.prompt_tokens_details?.cached_tokens || 0,
  llmOut: u?.completion_tokens || 0,
});

export const fromResponses = (model: string, u: ResponsesUsage): Usage => ({
  model,
  llmIn: u?.input_tokens || 0,
  llmCached: u?.input_tokens_details?.cached_tokens || 0,
  llmOut: u?.output_tokens || 0,
});

const save = async (sessionId: string, u: Usage) => {
  const rate = await usdToInr();
  const llmIn = Math.max(0, u.llmIn || 0);
  const llmCached = Math.min(llmIn, Math.max(0, u.llmCached || 0));
  const llmOut = Math.max(0, u.llmOut || 0);
  const [pIn, pCached, pOut] = llmPrice(u.model);
  const llmUsd = llmIn || llmOut ? ((llmIn - llmCached) * pIn + llmCached * pCached + llmOut * pOut) / 1e6 : 0;
  const sttSeconds = Math.max(0, u.sttSeconds || 0);
  const sttUsd = sttSeconds ? usdOf(STT_PER_MIN[u.sttProvider || "deepgram"], sttSeconds / 60, rate) : 0;
  const ttsChars = Math.max(0, u.ttsChars || 0);
  const ttsUsd = ttsChars ? usdOf(TTS_PER_M_CHARS[u.ttsProvider || "sarvam"], ttsChars / 1e6, rate) : 0;
  const inc: Record<string, number> = { llmIn, llmCached, llmOut, llmUsd, sttSeconds, sttUsd, ttsChars, ttsUsd, costUsd: llmUsd + sttUsd + ttsUsd };
  // …by service too, cost and amount (Chat Visitors and Cost Analytics), and each OpenAI reply counted
  if (sttUsd) inc[`sttUsdBy.${u.sttProvider || "deepgram"}`] = sttUsd;
  if (ttsUsd) inc[`ttsUsdBy.${u.ttsProvider || "sarvam"}`] = ttsUsd;
  if (sttSeconds) inc[`sttSecondsBy.${u.sttProvider || "deepgram"}`] = sttSeconds;
  if (ttsChars) inc[`ttsCharsBy.${u.ttsProvider || "sarvam"}`] = ttsChars;
  if (llmIn || llmOut) inc.llmCalls = 1;
  if (u.calls) inc.calls = u.calls;
  if (u.callSeconds) inc.callSeconds = Math.round(u.callSeconds);
  if (u.replies) inc.replies = u.replies;
  if (u.general) inc.general = u.general;
  if (inc.costUsd > 0) onCost?.(inc.costUsd);
  for (const key of Object.keys(inc)) if (!inc[key]) delete inc[key];
  if (!Object.keys(inc).length) return;
  const write = () =>
    ChatUsage.updateOne(
      { sessionId, day: today() },
      { $inc: inc, $setOnInsert: { source: sessionId.startsWith("phone-") ? "phone" : "chat" } },
      { upsert: true }
    );
  /* Two costs of a new chat (or a new day) at the same moment — a reply and its voice — both try to make its row, and
     the unique index refuses the second (E11000): it was lost. Made by then, the row takes it on a second try. */
  try {
    await write();
  } catch (error: any) {
    if (error?.code !== 11000) throw error;
    await write();
  }
};

/**
 * What chats cost, by service (admin → Chat Visitors, 26 Nov 2026), in US dollars at the list prices above: OpenAI (its
 * replies, and any speech-to-text or voice it stood in for), Deepgram (speech-to-text), Sarvam (speech-to-text and
 * voice), ElevenLabs (voice). `older`: speech-to-text and voice recorded before the cost was kept by service.
 */
export type CostSplit = { total: number; openai: number; deepgram: number; sarvam: number; elevenlabs: number; cartesia: number; older: number };
export const NO_COST: CostSplit = { total: 0, openai: 0, deepgram: 0, sarvam: 0, elevenlabs: 0, cartesia: 0, older: 0 };
export const addCosts = (a: CostSplit, b: CostSplit): CostSplit => ({
  total: a.total + b.total,
  openai: a.openai + b.openai,
  deepgram: a.deepgram + b.deepgram,
  sarvam: a.sarvam + b.sarvam,
  elevenlabs: a.elevenlabs + b.elevenlabs,
  cartesia: a.cartesia + b.cartesia,
  older: a.older + b.older,
});
// Usage rows summed up by service (US dollars), and the split made of them
const COST_SUMS = {
  costUsd: { $sum: "$costUsd" },
  llmUsd: { $sum: "$llmUsd" },
  sttUsd: { $sum: "$sttUsd" },
  ttsUsd: { $sum: "$ttsUsd" },
  sttDeepgram: { $sum: { $ifNull: ["$sttUsdBy.deepgram", 0] } },
  sttSarvam: { $sum: { $ifNull: ["$sttUsdBy.sarvam", 0] } },
  sttOpenai: { $sum: { $ifNull: ["$sttUsdBy.openai", 0] } },
  ttsElevenlabs: { $sum: { $ifNull: ["$ttsUsdBy.elevenlabs", 0] } },
  ttsSarvam: { $sum: { $ifNull: ["$ttsUsdBy.sarvam", 0] } },
  ttsOpenai: { $sum: { $ifNull: ["$ttsUsdBy.openai", 0] } },
  ttsCartesia: { $sum: { $ifNull: ["$ttsUsdBy.cartesia", 0] } },
};
const splitOfSums = (r: Record<string, number>): CostSplit => {
  const split = r.sttDeepgram + r.sttSarvam + r.sttOpenai + r.ttsElevenlabs + r.ttsSarvam + r.ttsOpenai + r.ttsCartesia;
  return {
    total: r.costUsd,
    openai: r.llmUsd + r.sttOpenai + r.ttsOpenai,
    deepgram: r.sttDeepgram,
    sarvam: r.sttSarvam + r.ttsSarvam,
    elevenlabs: r.ttsElevenlabs,
    cartesia: r.ttsCartesia,
    older: Math.max(0, r.sttUsd + r.ttsUsd - split),
  };
};

/** Each chat's cost by service (all its days), by its sessionId */
export const costsBySession = async (sessionIds: string[], days: { from?: string; to?: string } = {}): Promise<Map<string, CostSplit>> => {
  const ids = [...new Set(sessionIds.filter(Boolean))];
  if (!ids.length) return new Map();
  // (only the days from `from` to `to`, India's YYYY-MM-DD, when given: Chat Visitors' period, 28 Nov 2026)
  const day = { ...(days.from ? { $gte: days.from } : {}), ...(days.to ? { $lte: days.to } : {}) };
  const rows = await ChatUsage.aggregate([{ $match: { sessionId: { $in: ids }, ...(Object.keys(day).length ? { day } : {}) } }, { $group: { _id: "$sessionId", ...COST_SUMS } }]);
  return new Map(rows.map((r: Record<string, number> & { _id: string }) => [r._id, splitOfSums(r)]));
};

/** These chats' cost by service, all together (US dollars), on the days from `from` to `to` (India, YYYY-MM-DD; either
    left out: no limit that side) — the phone calls of a period (AI Calling's cards) */
export const costOfSessions = async (sessionIds: string[], days: { from?: string; to?: string } = {}): Promise<CostSplit> => {
  const ids = [...new Set(sessionIds.filter(Boolean))];
  if (!ids.length) return NO_COST;
  const day = { ...(days.from ? { $gte: days.from } : {}), ...(days.to ? { $lte: days.to } : {}) };
  const [r] = await ChatUsage.aggregate([{ $match: { sessionId: { $in: ids }, ...(Object.keys(day).length ? { day } : {}) } }, { $group: { _id: null, ...COST_SUMS } }]);
  return r ? splitOfSums(r) : NO_COST;
};
/** A cost in rupees (to the paisa) at the dollar's rate */
export const inRupees = (c: CostSplit, rate: number): CostSplit => {
  const inr = (usd: number) => Math.round(usd * rate * 100) / 100;
  return { total: inr(c.total), openai: inr(c.openai), deepgram: inr(c.deepgram), sarvam: inr(c.sarvam), elevenlabs: inr(c.elevenlabs), cartesia: inr(c.cartesia), older: inr(c.older) };
};

/** Adds what was used to the chat's row for today ("" or none: not tied to one chat). Never throws, never waits. */
export const recordUsage = (sessionId: string | null | undefined, u: Usage) => {
  save(String(sessionId || ""), u).catch((error) => logger.warn(`Chatbot usage not recorded: ${error?.message}`));
};

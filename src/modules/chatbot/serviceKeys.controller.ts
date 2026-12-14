/*
 * Admin → AI Chatbot → Service Keys & Credits: each voice / phone service's key in use and what is left of its credits,
 * and a new key for Deepgram, Sarvam or ElevenLabs saved from here (checked with the provider first) — no .env edit,
 * no redeploy. Plivo's keys stay in AI Calling → Telephony; OpenAI's in the .env (its spend is shown from Chatbot Usage).
 */
import { Request, Response } from "express";
import asyncHandler from "../../utils/asyncHandler";
import { ApiError } from "../../utils/ApiError";
import { ApiResponse } from "../../utils/ApiResponse";
import { env } from "../../config/env";
import { logger } from "../../utils/logger";
import ChatUsage from "../../models/chat/ChatUsage.model";
import { usdToInr } from "../../services/currency";
import { adminName } from "../chat/inbox.controller";
import { clearVoiceCache } from "../chat/chat.voice";
import { masked } from "../calling/calling.secrets";
import { resolvePlivo } from "../calling/calling.telephony";
import { checkAccount } from "../calling/calling.plivo";
import { PROVIDERS, keyInfo, keyOf, saveServiceKey, type KeyProvider } from "./serviceKeys";
import { voiceConfig } from "./chatbot.runtime";
import { forgetElevenAccount } from "./chatbot.settings.controller";
import { aiDownNow } from "../chat/chat.health";

type Credits = {
  state: "ok" | "low" | "empty" | "unknown" | "error";
  text: string;
  used?: number;
  limit?: number;
  left?: number;
  resetAt?: string | null;
  /** the provider refused the key itself */
  invalid?: boolean;
  /** what is left, in a few words (the page's summary line) */
  short?: string;
};

const signal = () => AbortSignal.timeout(15_000);

const elevenCheck = async (key: string): Promise<Credits> => {
  const r = await fetch("https://api.elevenlabs.io/v1/user/subscription", { headers: { "xi-api-key": key }, signal: signal() });
  const body = (await r.json().catch(() => ({}))) as Record<string, any>;
  if (r.ok) {
    const used = Number(body.character_count) || 0;
    const limit = Number(body.character_limit) || 0;
    const left = Math.max(0, limit - used);
    const reset = Number(body.next_character_count_reset_unix) || 0;
    return {
      state: left <= 0 ? "empty" : limit && left / limit < 0.2 ? "low" : "ok",
      text: `${left.toLocaleString("en-IN")} of ${limit.toLocaleString("en-IN")} credits left${body.tier ? ` · ${body.tier} plan` : ""}`,
      short: `${left.toLocaleString("en-IN")} of ${limit.toLocaleString("en-IN")} left`,
      used,
      limit,
      left,
      resetAt: reset ? new Date(reset * 1000).toISOString() : null,
    };
  }
  if (JSON.stringify(body).includes("missing_permissions")) {
    // The key can't read the account: one word, said the way the app speaks (its voice, its model), tells whether any
    // credits are left and whether the plan allows that voice (a cheaper probe said "has credits" when it couldn't)
    const voice = voiceConfig().elevenVoiceId || "21m00Tcm4TlvDq8ikWAM";
    const t = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(voice)}?output_format=mp3_22050_32`, {
      method: "POST",
      headers: { "xi-api-key": key, "Content-Type": "application/json" },
      body: JSON.stringify({ text: "नमस्ते", model_id: env.ELEVENLABS_MODEL }),
      signal: signal(),
    }).catch(() => null);
    const said = t ? await t.text().catch(() => "") : "";
    if (t && /quota_exceeded/.test(said)) return { state: "empty", text: "No credits left · recharge or upgrade in ElevenLabs (Subscription)", short: "0 left" };
    if (t && /paid_plan_required|library voices/i.test(said))
      return { state: "error", text: "This plan can't use the chosen voice through the API (free plan) · upgrade, or pick a default voice", short: "voice needs a paid plan" };
    if (t?.ok) return { state: "ok", text: "Working · has credits. To see how many: ElevenLabs → Developers → API Keys → edit this key → User: Read → Save (or a new key with it)", short: "has credits" };
    return { state: "unknown", text: "The key works · give it the “User: Read” permission in ElevenLabs to see its credits here" };
  }
  if (r.status === 401) return { state: "error", text: "ElevenLabs didn't accept this key", invalid: true };
  return { state: "error", text: `ElevenLabs answered ${r.status}` };
};

const deepgramCheck = async (key: string): Promise<Credits> => {
  const r = await fetch("https://api.deepgram.com/v1/projects", { headers: { Authorization: `Token ${key}` }, signal: signal() });
  if (r.status === 401 || r.status === 403) return { state: "error", text: "Deepgram didn't accept this key", invalid: true };
  if (!r.ok) return { state: "error", text: `Deepgram answered ${r.status}` };
  const project = ((await r.json().catch(() => ({}))) as { projects?: { project_id?: string; name?: string }[] }).projects?.[0];
  if (!project?.project_id) return { state: "unknown", text: "The key works · no Deepgram project found for it" };
  const b = await fetch(`https://api.deepgram.com/v1/projects/${project.project_id}/balances`, { headers: { Authorization: `Token ${key}` }, signal: signal() });
  const balances = b.ok ? ((await b.json().catch(() => ({}))) as { balances?: { amount?: number; units?: string }[] }).balances || [] : [];
  if (!balances.length) return { state: "unknown", text: "The key works · Deepgram shows no balance for it here (see console.deepgram.com → Billing)" };
  const left = balances.reduce((s, x) => s + (Number(x.amount) || 0), 0);
  const unit = String(balances[0].units || "usd").toUpperCase();
  const amount = `${unit === "USD" ? "$" : ""}${left.toFixed(2)}${unit === "USD" ? "" : ` ${unit}`}`;
  return { state: left <= 0 ? "empty" : left < 5 ? "low" : "ok", text: `${amount} left`, short: `${amount} left`, left };
};

/* Sarvam gives its balance only on its dashboard: a one-word request tells whether the key still has credits (costs
   a fraction of a paisa; checked at most every few minutes) */
const sarvamCheck = async (key: string): Promise<Credits> => {
  const r = await fetch("https://api.sarvam.ai/text-to-speech", {
    method: "POST",
    headers: { "api-subscription-key": key, "Content-Type": "application/json" },
    body: JSON.stringify({ text: "नमस्ते", target_language_code: "hi-IN" }),
    signal: signal(),
  });
  if (r.ok) return { state: "ok", text: "Working · has credits (Sarvam shows the exact balance only on its dashboard)", short: "has credits" };
  const body = await r.text().catch(() => "");
  if (r.status === 402 || /insufficient|no credits|quota/i.test(body)) return { state: "empty", text: "No credits left · recharge in the Sarvam dashboard (Billing)", short: "0 left" };
  if (r.status === 401 || r.status === 403) return { state: "error", text: "Sarvam didn't accept this key", invalid: true };
  return { state: "error", text: `Sarvam answered ${r.status}` };
};

/* Cartesia (27 Nov 2026): its API gives no balance, so the key is checked by listing one voice (free); the credits are on
   play.cartesia.ai → Usage */
export const cartesiaCheck = async (key: string): Promise<Credits> => {
  const r = await fetch(`${env.CARTESIA_BASE_URL}/voices?limit=1`, {
    headers: { Authorization: `Bearer ${key}`, "Cartesia-Version": env.CARTESIA_VERSION },
    signal: signal(),
  });
  if (r.ok) return { state: "ok", text: "The key works · Cartesia shows the credits left on its dashboard (play.cartesia.ai → Usage)", short: "key works" };
  if (r.status === 401 || r.status === 403) return { state: "error", text: "Cartesia didn't accept this key", invalid: true };
  if (r.status === 402) return { state: "empty", text: "No credits left · recharge on play.cartesia.ai (Subscription)", short: "0 left" };
  return { state: "error", text: `Cartesia answered ${r.status}` };
};

/* Cartesia's credits (27 Nov 2026): GET /balance — { remaining_credits, remaining_agent_cents, as_of }, the number on
   its Subscription page ("Model Credits Remaining"); not in its docs, but it answers an Admin key (sk_car_admin_…, kept
   apart and used for nothing else). Of the plan's credits a month (CARTESIA_MONTHLY_CREDITS), for the bar; they refresh
   on the 1st. Without the Admin key, the plan's credits less what this app itself had her say. */
const cartesiaLeft = (remaining: number, by: string): Credits => {
  const left = Math.max(0, Math.round(remaining));
  // (more left than the plan gives: a bigger plan than CARTESIA_MONTHLY_CREDITS says)
  const limit = Math.max(env.CARTESIA_MONTHLY_CREDITS, left);
  const n = (x: number) => x.toLocaleString("en-IN");
  const now = new Date();
  return {
    state: left <= 0 ? "empty" : left / limit < 0.2 ? "low" : "ok",
    text: `${n(left)} of ${n(limit)} credits left · ${n(limit - left)} used this month (${by}) · 1 credit a character`,
    short: `${by === "Cartesia's balance" ? "" : "≈ "}${n(left)} of ${n(limit)} left`,
    used: limit - left,
    limit,
    left,
    resetAt: new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1)).toISOString(),
  };
};
const cartesiaCredits = async (adminKey: string): Promise<Credits> => {
  const r = await fetch(`${env.CARTESIA_BASE_URL}/balance`, { headers: { Authorization: `Bearer ${adminKey}`, "Cartesia-Version": env.CARTESIA_VERSION }, signal: signal() });
  if (r.status === 401 || r.status === 403) return { state: "error", text: "Cartesia didn't accept this admin key (an Admin key starts sk_car_admin_)", invalid: true };
  if (!r.ok) return { state: "error", text: `Cartesia answered ${r.status}` };
  const body = (await r.json().catch(() => ({}))) as { remaining_credits?: unknown };
  const remaining = Number(body.remaining_credits);
  if (body.remaining_credits === undefined || !Number.isFinite(remaining)) {
    logger.warn(`Service keys: Cartesia's balance had no remaining_credits: ${JSON.stringify(body).slice(0, 300)}`);
    return { state: "error", text: "Cartesia's balance couldn't be read — see play.cartesia.ai → Subscription" };
  }
  return cartesiaLeft(remaining, "Cartesia's balance");
};
/** The key checked, and the characters this app had Cartesia say this month (India's month) */
const cartesiaByApp = async (key: string): Promise<Credits> => {
  const check = await cartesiaCheck(key);
  if (check.state !== "ok") return check;
  const month = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" }).slice(0, 7);
  const [row] = await ChatUsage.aggregate([{ $match: { day: { $regex: `^${month}` } } }, { $group: { _id: null, chars: { $sum: { $ifNull: ["$ttsCharsBy.cartesia", 0] } } } }]);
  return cartesiaLeft(env.CARTESIA_MONTHLY_CREDITS - (row?.chars || 0), "counted by this app");
};

const CHECKS: Record<KeyProvider, (key: string) => Promise<Credits>> = {
  deepgram: deepgramCheck,
  sarvam: sarvamCheck,
  elevenlabs: elevenCheck,
  cartesia: cartesiaCheck,
  cartesiaAdmin: cartesiaCredits,
};

const safely = async (work: () => Promise<Credits>): Promise<Credits> => {
  try {
    return await work();
  } catch (error: any) {
    return { state: "error", text: `Couldn't be checked: ${error?.message || "no answer"}` };
  }
};

const plivoCheck = async (): Promise<Credits & { account?: string }> => {
  const plivo = await resolvePlivo();
  if (!plivo) return { state: "unknown", text: "No Plivo account yet (AI Calling → Telephony)" };
  const a = await checkAccount(plivo.account);
  if (a.balance === undefined) return { state: "unknown", text: "Plivo didn't give the balance", account: a.name };
  // Plivo keeps the balance in US dollars (its "cash credits" carry no currency): shown in rupees too
  const rate = await usdToInr();
  const which = `${a.name ? `${a.name} · ` : ""}Auth ID …${String(plivo.account.authId).slice(-4)}`;
  return {
    state: a.balance <= 0 ? "empty" : a.balance < 2 ? "low" : "ok",
    text: `$${a.balance.toFixed(2)} left (≈ ₹ ${Math.round(a.balance * rate).toLocaleString("en-IN")}) · account: ${which}`,
    short: `$${a.balance.toFixed(2)} (≈ ₹ ${Math.round(a.balance * rate).toLocaleString("en-IN")})`,
    left: a.balance,
    account: a.name,
  };
};

// The credits are asked again at most every 3 minutes (Sarvam's check costs a word), unless "Check again"
const CACHE_MS = 3 * 60_000;
const cache = new Map<string, { at: number; credits: Credits }>();
const cached = async (id: string, fresh: boolean, work: () => Promise<Credits>) => {
  const hit = cache.get(id);
  if (!fresh && hit && Date.now() - hit.at < CACHE_MS) return hit.credits;
  const credits = await safely(work);
  cache.set(id, { at: Date.now(), credits });
  return credits;
};

/** What the app itself recorded this month (Chatbot Usage): OpenAI, listening (Deepgram + Sarvam), her voice */
const monthSpend = async () => {
  const month = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" }).slice(0, 7);
  const [row] = await ChatUsage.aggregate([
    { $match: { day: { $regex: `^${month}` } } },
    { $group: { _id: null, llm: { $sum: "$llmUsd" }, stt: { $sum: "$sttUsd" }, tts: { $sum: "$ttsUsd" } } },
  ]);
  const rate = await usdToInr();
  const openai = (row?.llm || 0) * rate;
  const listening = (row?.stt || 0) * rate;
  const voice = (row?.tts || 0) * rate;
  return { month, openai, listening, voice, total: openai + listening + voice };
};

const META: Record<KeyProvider, { name: string; use: string }> = {
  deepgram: { name: "Deepgram", use: "Hears the caller in voice and phone calls (speech → text)" },
  sarvam: { name: "Sarvam", use: "Writes the words down in clean Hindi, and speaks in Avani's Indian voice" },
  elevenlabs: { name: "ElevenLabs", use: "Speaks in Tripti's voice (when chosen in Chatbot Settings)" },
  cartesia: { name: "Cartesia", use: "Speaks in a Sonic voice — Sindhu and other Hindi voices (when switched on)" },
  cartesiaAdmin: { name: "Cartesia admin key", use: "Reads Cartesia's credits used (its usage takes only an Admin key)" },
};

// GET /api/admin/service-keys?fresh=1 — every service: its key in use and its credits
export const getServiceKeys = asyncHandler(async (req: Request, res: Response) => {
  const fresh = req.query.fresh === "1";
  const [services, plivo, spend] = await Promise.all([
    Promise.all(
      PROVIDERS.filter((p) => p !== "cartesiaAdmin").map(async (p) => {
        const key = keyOf(p);
        // (Cartesia: its credits by its Admin key, when one is saved; else as counted by this app)
        const admin = p === "cartesia" ? keyOf("cartesiaAdmin") : "";
        const credits = admin
          ? await cached(`cartesiaAdmin:${masked(admin)}`, fresh, () => CHECKS.cartesiaAdmin(admin))
          : key
            ? await cached(`${p}:${masked(key)}`, fresh, () => (p === "cartesia" ? cartesiaByApp(key) : CHECKS[p](key)))
            : { state: "unknown" as const, text: "No key yet" };
        return { id: p, ...META[p], key: keyInfo(p), credits, editable: true, ...(p === "cartesia" ? { extraKey: { id: "cartesiaAdmin", ...keyInfo("cartesiaAdmin") } } : {}) };
      })
    ),
    cached("plivo", fresh, plivoCheck),
    monthSpend().catch(() => null),
  ]);
  res.status(200).json(
    ApiResponse.ok("Service keys", {
      services: [
        ...services,
        { id: "plivo", name: "Plivo", use: "The phone line: calls to and from customers, and to the senior on a transfer", key: { source: "telephony", masked: "" }, credits: plivo, editable: false },
        {
          id: "openai",
          name: "OpenAI",
          use: `Thinks every reply (${env.OPENAI_MODEL})`,
          key: { source: env.OPENAI_API_KEY ? "env" : "none", masked: masked(env.OPENAI_API_KEY || "") },
          // (its replies failing for want of credits, or the key refused: shown as such — chat.health)
          credits: aiDownNow()
            ? { state: "empty", text: `${aiDownNow()!.reason} — Avani can't reply. Add credits: platform.openai.com → Settings → Billing`, short: "credits finished" }
            : {
                state: "unknown",
                text: spend ? `This month (recorded by the app): ₹ ${spend.openai.toFixed(2)} · see platform.openai.com → Usage for the balance` : "See platform.openai.com → Usage",
                short: "balance on platform.openai.com",
              },
          editable: false,
        },
      ],
      spend,
    })
  );
});

const providerOf = (req: Request): KeyProvider => {
  const p = String(req.params.provider || "") as KeyProvider;
  if (!PROVIDERS.includes(p)) throw ApiError.badRequest("Only the Deepgram, Sarvam, ElevenLabs and Cartesia keys are saved here.");
  return p;
};

// PUT /api/admin/service-keys/:provider { key } — a new key, checked with the provider, then used at once
export const saveServiceKeyHandler = asyncHandler(async (req: Request, res: Response) => {
  const p = providerOf(req);
  const key = String(req.body?.key || "").trim();
  if (key.length < 10 || key.length > 300 || /\s/.test(key)) throw ApiError.badRequest("That doesn't look like an API key. Paste it in full.");
  // (Cartesia's two keys, each in its own box)
  if (p === "cartesia" && key.startsWith("sk_car_admin_"))
    throw ApiError.badRequest("That's Cartesia's Admin key — paste it in the \"Credits: Cartesia's Admin key\" box below, not here.");
  if (p === "cartesiaAdmin" && !key.startsWith("sk_car_admin_"))
    throw ApiError.badRequest("That isn't an Admin key (it starts sk_car_admin_) — a standard key goes in the Cartesia API key box above.");
  const credits = await safely(() => CHECKS[p](key));
  if (credits.invalid) throw ApiError.badRequest(`${META[p].name} didn't accept this key. Check it was copied in full.`);
  await saveServiceKey(p, key, await adminName(req));
  cache.set(`${p}:${masked(key)}`, { at: Date.now(), credits });
  // Lines already made in the old account's voice aren't played again
  if (p !== "deepgram") clearVoiceCache();
  // (another ElevenLabs account: Chatbot Settings lists its voices at once)
  if (p === "elevenlabs" || p === "cartesia") forgetElevenAccount();
  res.status(200).json(ApiResponse.ok(`${META[p].name} key saved — in use now`, { id: p, key: keyInfo(p), credits }));
});

// DELETE /api/admin/service-keys/:provider — the key saved here removed: the .env's is used again
export const removeServiceKeyHandler = asyncHandler(async (req: Request, res: Response) => {
  const p = providerOf(req);
  await saveServiceKey(p, "", await adminName(req));
  if (p !== "deepgram") clearVoiceCache();
  if (p === "elevenlabs" || p === "cartesia") forgetElevenAccount();
  res.status(200).json(ApiResponse.ok(`${META[p].name}: the server's .env key is used again`, { id: p, key: keyInfo(p) }));
});

import { logger } from "../utils/logger";

/*
 * WhatsApp has two providers, always in this order and no other (the team's choice, 9 Dec 2026 — Opus first):
 *   1. Opus (OPUS_API_KEY): a plain-text message. Same API as the IHWE project (api.opustechnology.in).
 *   2. AiSensy (AISENSY_API_KEY): an approved template (campaign) with its values, used only when Opus cannot send:
 *      no OPUS_API_KEY, no plain-text wording for this message, or Opus rejected / could not be reached.
 */

const AISENSY_URL = "https://backend.aisensy.com/campaign/t1/api/v2";
const OPUS_URL = "https://api.opustechnology.in/wapp/v2/api/send";
const OPUS_TIMEOUT_MS = 20_000;

/** Indian 10-digit numbers get the 91 country code (a stray leading 0 is dropped first); anything else is sent as digits only. */
export const toWhatsAppNumber = (phone: string): string => {
  let digits = phone.replace(/\D/g, "");
  if (digits.length === 11 && digits.startsWith("0")) digits = digits.slice(1);
  return digits.length === 10 ? `91${digits}` : digits;
};

const aisensyKey = () => (process.env.AISENSY_API_KEY || "").trim();
const opusKey = () => (process.env.OPUS_API_KEY || "").trim();

/** True when Opus (the primary provider) is configured */
export const opusConfigured = () => !!opusKey();
/** Which way a WhatsApp with this campaign goes now (admin → WhatsApp Templates), as sendWhatsAppTemplate decides */
export const whatsappRoute = (campaignName: string): "aisensy" | "opus" | "none" =>
  opusConfigured() ? "opus" : aisensyKey() && campaignName.trim() ? "aisensy" : "none";

/**
 * Sends a plain-text WhatsApp through Opus. Returns { ok, error } instead of throwing.
 * The API key goes in the URL (that is how Opus takes it), so the URL is never logged.
 */
export const sendOpusText = async (opts: { phone: string; text: string; label: string }): Promise<{ ok: boolean; error?: string }> => {
  const apiKey = opusKey();
  if (!apiKey) return { ok: false, error: "OPUS_API_KEY is not set" };
  const mobile = toWhatsAppNumber(opts.phone);
  const url = `${OPUS_URL}?apikey=${encodeURIComponent(apiKey)}&mobile=${mobile}&msg=${encodeURIComponent(opts.text)}`;

  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(OPUS_TIMEOUT_MS) });
    const body = await res.text();
    let data: any = null;
    try {
      data = JSON.parse(body);
    } catch {
      return { ok: false, error: `Opus returned an unexpected answer (HTTP ${res.status}): ${body.slice(0, 120)}` };
    }
    // Opus answers with JSON; a status / success of false, failed, error or 0 means it did not send
    const status = String(data?.status ?? data?.Status ?? data?.success ?? "").toLowerCase();
    if (!res.ok || ["false", "failed", "fail", "error", "0"].includes(status)) {
      const reason = data?.message || data?.Message || data?.error || data?.Error || body.slice(0, 120);
      return { ok: false, error: `Opus did not send (HTTP ${res.status}): ${reason}` };
    }
    logger.info(`WhatsApp "${opts.label}" sent through Opus to ${mobile}`);
    return { ok: true };
  } catch (error: any) {
    return { ok: false, error: `Opus could not be reached: ${error?.message}` };
  }
};

/** Sends one AiSensy campaign; { ok, error } instead of throwing */
const sendAisensyTemplate = async (opts: {
  campaignName: string;
  phone: string;
  userName: string;
  templateParams: string[];
  source: string;
  otpButton?: string;
}): Promise<{ ok: boolean; error?: string }> => {
  try {
    const res = await fetch(AISENSY_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        apiKey: aisensyKey(),
        campaignName: opts.campaignName,
        destination: toWhatsAppNumber(opts.phone),
        userName: opts.userName || "User",
        templateParams: opts.templateParams,
        source: opts.source,
        // Authentication (OTP) templates: Meta drops the message unless the code is repeated in the copy-code button
        ...(opts.otpButton ? { buttons: [{ type: "button", sub_type: "url", index: 0, parameters: [{ type: "text", text: opts.otpButton }] }] } : {}),
      }),
    });
    const text = await res.text();
    let parsed: any = null;
    try {
      parsed = JSON.parse(text);
    } catch {
      // Non-JSON body — treated as a failure below.
    }
    // AiSensy reports success as the string "true".
    if (res.ok && String(parsed?.success) === "true") return { ok: true };
    return { ok: false, error: `AiSensy rejected campaign "${opts.campaignName}" (HTTP ${res.status}): ${text.slice(0, 200)}` };
  } catch (error: any) {
    return { ok: false, error: `AiSensy campaign "${opts.campaignName}" failed: ${error?.message}` };
  }
};

/**
 * Sends a WhatsApp message: `opusText` through Opus first; when Opus cannot send it (no OPUS_API_KEY, no plain-text
 * wording given, or rejected), the AiSensy campaign instead. Leave `opusText` out to try AiSensy only (e.g. the
 * admin's test of a campaign). Returns false instead of throwing, so a WhatsApp failure never breaks the caller.
 */
export const sendWhatsAppTemplate = async (opts: {
  /** the AiSensy campaign ("" when none is set: nothing left to try once Opus can't send it) */
  campaignName: string;
  phone: string;
  userName: string;
  templateParams: string[];
  source: string;
  /** the same message as plain text, for Opus (tried first) */
  opusText?: string;
  /** an Authentication (OTP) template: the code, repeated in AiSensy's copy-code button */
  otpButton?: string;
}): Promise<boolean> => {
  const label = opts.campaignName || opts.source;

  if (opts.opusText && opusConfigured()) {
    const opus = await sendOpusText({ phone: opts.phone, text: opts.opusText, label });
    if (opus.ok) return true;
    logger.warn(opus.error ?? `WhatsApp "${label}" not sent through Opus`);
  } else {
    logger.info(`WhatsApp "${label}": Opus skipped (${opts.opusText ? "OPUS_API_KEY is not set" : "no plain-text wording given"})`);
  }

  if (!aisensyKey() || !opts.campaignName) {
    logger.warn(`WhatsApp "${label}" not sent: Opus could not send it and ${aisensyKey() ? "no campaign name is set" : "AISENSY_API_KEY is not set"}`);
    return false;
  }
  const aisensy = await sendAisensyTemplate(opts);
  if (!aisensy.ok) logger.warn(aisensy.error ?? `WhatsApp "${label}" not sent through AiSensy either`);
  return aisensy.ok;
};

/**
 * Sends a WhatsApp OTP: Opus (plain text) first, then AiSensy's Authentication campaign when Opus cannot send it (no
 * OPUS_API_KEY, or it failed). Meta's Authentication templates need the same code repeated in their copy-code
 * button, so AiSensy gets it as `otp` too. Returns { accepted, error } instead of throwing — used by both OTP
 * services (chat and website forms) so the two never drift out of step on which provider goes first.
 */
export const sendOtpWhatsApp = async (opts: {
  phone: string;
  otp: string;
  name?: string;
  /** AiSensy's campaign (admin → Message Templates → WhatsApp → Mobile Verification Code); "" skips AiSensy */
  campaignName: string;
  /** the plain-text wording for Opus, with {{otp}} already filled in */
  opusText: string;
  source: string;
}): Promise<{ accepted: boolean; error: string | null }> => {
  if (opusConfigured()) {
    const opus = await sendOpusText({ phone: opts.phone, text: opts.opusText, label: "OTP" });
    if (opus.ok) return { accepted: true, error: null };
    logger.warn(`WhatsApp OTP: Opus could not send it (${opus.error}); trying AiSensy...`);
  }
  if (!aisensyKey() || !opts.campaignName) {
    return {
      accepted: false,
      error: opusConfigured() ? "Opus could not send the WhatsApp OTP, and no AiSensy campaign is set." : "WhatsApp is not configured (OPUS_API_KEY / AISENSY_API_KEY).",
    };
  }
  const aisensy = await sendAisensyTemplate({
    campaignName: opts.campaignName,
    phone: opts.phone,
    userName: opts.name || "User",
    templateParams: [opts.otp],
    source: opts.source,
    otpButton: opts.otp,
  });
  return { accepted: aisensy.ok, error: aisensy.ok ? null : (aisensy.error ?? "AiSensy could not send the WhatsApp OTP.") };
};

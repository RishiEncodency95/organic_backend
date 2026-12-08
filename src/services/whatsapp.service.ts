import { logger } from "../utils/logger";

/*
 * WhatsApp has two providers, always in this order and no other:
 *   1. AiSensy (AISENSY_API_KEY): an approved template (campaign) with its values.
 *   2. Opus (OPUS_API_KEY): a plain-text message, used only when AiSensy cannot send: no AiSensy key, no campaign set for
 *      the message, or AiSensy rejected / could not be reached. Same API as the IHWE project (api.opustechnology.in).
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

/** True when Opus can be used as the fallback (OPUS_API_KEY is set) */
export const opusConfigured = () => !!opusKey();
/** Which way a WhatsApp with this campaign goes now (admin → WhatsApp Templates), as sendWhatsAppTemplate decides */
export const whatsappRoute = (campaignName: string): "aisensy" | "opus" | "none" =>
  aisensyKey() && campaignName.trim() ? "aisensy" : opusConfigured() ? "opus" : "none";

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
 * Sends a WhatsApp message: the AiSensy campaign first; when AiSensy cannot send it (no AISENSY_API_KEY, no campaign name,
 * or rejected), `opusText` through Opus. Leave `opusText` out to try AiSensy only (e.g. the admin's test of a campaign).
 * Returns false instead of throwing, so a WhatsApp failure never breaks the caller.
 */
export const sendWhatsAppTemplate = async (opts: {
  /** the AiSensy campaign ("" when none is set: straight to Opus) */
  campaignName: string;
  phone: string;
  userName: string;
  templateParams: string[];
  source: string;
  /** the same message as plain text, for Opus */
  opusText?: string;
  /** an Authentication (OTP) template: the code, repeated in its copy-code button */
  otpButton?: string;
}): Promise<boolean> => {
  const label = opts.campaignName || opts.source;

  if (aisensyKey() && opts.campaignName) {
    const aisensy = await sendAisensyTemplate(opts);
    if (aisensy.ok) return true;
    logger.warn(aisensy.error ?? `WhatsApp "${label}" not sent through AiSensy`);
  } else {
    logger.info(`WhatsApp "${label}": AiSensy skipped (${aisensyKey() ? "no campaign name" : "AISENSY_API_KEY is not set"})`);
  }

  if (!opts.opusText) return false;
  if (!opusConfigured()) {
    logger.warn(`WhatsApp "${label}" not sent: AiSensy could not send it and OPUS_API_KEY is not set`);
    return false;
  }
  const opus = await sendOpusText({ phone: opts.phone, text: opts.opusText, label });
  if (!opus.ok) logger.warn(`WhatsApp "${label}" not sent through Opus either: ${opus.error}`);
  return opus.ok;
};

/*
 * When the AI itself can't answer — OpenAI out of credits, or its key refused (11 Dec 2026: OpenAI's credits ran out, and
 * every caller heard "नेटवर्क में थोड़ी दिक्कत आ गई" again and again, no one told). Known to the admin (Service Keys &
 * Credits, Rates & Costs) for a while after it last happened, and told to the admins on WhatsApp — at most once in half an
 * hour. A phone call is handed to the team meanwhile (chat.pipeline).
 */
import { logger } from "../../utils/logger";
import { sendWhatsAppTemplate } from "../../services/whatsapp.service";
import { offTopicAlertSettings } from "../chatbot/chatbot.runtime";

// Shown as down this long after the last failure (a reply that works clears it at once)
const DOWN_SHOWN_MS = 15 * 60_000;
const ALERT_EVERY_MS = 30 * 60_000;

let down: { at: number; reason: string } | null = null;
// The other services (Sarvam, Cartesia, ElevenLabs…) the same way, each on its own
const servicesDown = new Map<string, { at: number; reason: string }>();
const alertedAtFor = new Map<string, number>();
// What fixes each, in the admins' WhatsApp
const FIX: Record<string, string> = {
  OpenAI: "platform.openai.com → Settings → Billing → add credits.",
  Sarvam: "dashboard.sarvam.ai → Billing → recharge (or a new key in admin → Service Keys & Credits).",
  Cartesia: "admin → Cartesia Keys / Service Keys & Credits: a working key, or credits on play.cartesia.ai.",
  ElevenLabs: "elevenlabs.io → Subscription, or a new key in admin → Service Keys & Credits.",
  Deepgram: "console.deepgram.com → Billing, or a new key in admin → Service Keys & Credits.",
};

/** Why the AI can't answer at all, from OpenAI's error (out of credits, the key refused), else "" (a passing error) */
export const aiOutage = (error: any): string => {
  const status = Number(error?.status) || 0;
  const said = `${error?.code || ""} ${error?.error?.code || ""} ${error?.type || ""} ${error?.message || ""}`;
  if (status === 429 && /insufficient_quota|credit_balance|billing/i.test(said)) return "OpenAI has no credits left";
  if (status === 401 || /invalid_api_key|incorrect api key/i.test(said)) return "OpenAI refused the API key";
  return "";
};

/** The AI is down (see aiOutage): noted, and the admins told on WhatsApp (once in half an hour) */
export const noteAiDown = (reason: string) => {
  down = { at: Date.now(), reason };
  noteServiceDown("OpenAI", reason);
};

/** A service of hers can't be used — its key refused or its credits gone (her voice, her hearing): noted, and the admins
    told on WhatsApp, once in half an hour for each */
export const noteServiceDown = (service: string, reason: string) => {
  servicesDown.set(service, { at: Date.now(), reason });
  logger.error(`SERVICE DOWN: ${reason} — ${FIX[service] || "check its key and credits"}`);
  if (Date.now() - (alertedAtFor.get(service) || 0) < ALERT_EVERY_MS) return;
  alertedAtFor.set(service, Date.now());
  void alertAdmins(service, reason).catch((error) => logger.warn(`${service} down: the admins' WhatsApp failed: ${error?.message}`));
};

/** Her services down now (for the admin's pages): name → why */
export const servicesDownNow = () =>
  Object.fromEntries([...servicesDown].filter(([, d]) => Date.now() - d.at < DOWN_SHOWN_MS).map(([name, d]) => [name, d.reason])) as Record<string, string>;

/** A reply worked: the AI is up again */
export const noteAiUp = () => {
  down = null;
};

/** The AI's outage now (for the admin's pages), or null */
export const aiDownNow = () => (down && Date.now() - down.at < DOWN_SHOWN_MS ? down : null);

const alertAdmins = async (service: string, reason: string) => {
  // (the numbers that get the chatbot's alerts — admin → Chatbot Settings → Off-topic Alerts — and the admin's WhatsApp)
  const numbers = [
    ...new Set(
      [...(offTopicAlertSettings().numbers || []), ...String(process.env.ADMIN_WHATSAPP_NUMBER || "").split(",")]
        .map((n) => String(n).trim())
        .filter((n) => n.replace(/\D/g, "").length >= 10)
    ),
  ];
  if (!numbers.length) return;
  const text = [
    service === "OpenAI" ? "⚠️ *Bharat Organic Expo — Avani can't answer*" : `⚠️ *Bharat Organic Expo — Avani's ${service} isn't working*`,
    "",
    service === "OpenAI"
      ? `${reason}. Every phone call and chat reply fails until it is fixed (phone callers are being handed to the team).`
      : `${reason}. Her ${service === "Sarvam" ? "hearing and voice are" : "voice is"} slower or in another voice until it is fixed.`,
    "",
    `Fix: ${FIX[service] || "check its key and credits"}`,
  ].join("\n");
  const sent = await Promise.all(
    numbers.map((phone) => sendWhatsAppTemplate({ campaignName: "", phone, userName: "Team", templateParams: [], source: "ai-down-alert", opusText: text }).catch(() => false))
  );
  logger.info(`${service} down: WhatsApp to the admins ${sent.some(Boolean) ? "sent" : "not sent"} (${numbers.length} number(s))`);
};

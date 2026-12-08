/*
 * The WhatsApp OTPs Organic Mitra's chat sends (28 Nov 2026), within Calling Settings' limits ("Call me now"): so many from one
 * chat and so many to one number in a day, the call now's and the call back's together. Past them none is sent — each is
 * a paid WhatsApp message, and asking for the call again and again sent more (three a try, with no end to the tries).
 */
import { logger } from "../../utils/logger";
import { ChatOtpSend } from "../../models/chat/ChatOtpSend.model";
import { callingSettings } from "../calling/calling.settings";

/** Which limit stopped it: the chat's OTPs, or the number's in a day */
export type OtpLimit = "chat" | "day";

const DAY_MS = 24 * 60 * 60 * 1000;

/** The limit reached for one more OTP from this chat to this number, or null */
export const otpLimitReached = async (sessionId: string, phone: string): Promise<OtpLimit | null> => {
  const { chatOtpsPerChat, chatOtpsPerDay } = await callingSettings();
  const since = new Date(Date.now() - DAY_MS);
  const [fromChat, toNumber] = await Promise.all([
    ChatOtpSend.countDocuments({ sessionId, createdAt: { $gt: since } }),
    ChatOtpSend.countDocuments({ phone, createdAt: { $gt: since } }),
  ]);
  if (fromChat >= chatOtpsPerChat) return "chat";
  if (toNumber >= chatOtpsPerDay) return "day";
  return null;
};

/** One OTP sent by `send` when within the limits, and counted: true (sent), false (couldn't be sent), or the limit */
export const sendWithinLimits = async (sessionId: string, phone: string, kind: "call" | "callback" | "packages", send: () => Promise<boolean>): Promise<boolean | OtpLimit> => {
  const limit = await otpLimitReached(sessionId, phone);
  if (limit) {
    logger.warn(`Organic Mitra: no ${kind} OTP to …${phone.slice(-4)} — ${limit === "chat" ? "this chat's" : "this number's"} OTPs for the day are used up (${sessionId})`);
    return limit;
  }
  const sent = await send();
  if (sent) await ChatOtpSend.create({ sessionId, phone, kind }).catch(() => undefined);
  return sent;
};

import Otp from "../../models/contact/otp.model";
import { env } from "../../config/env";
import { sendOtpEmail } from "../../services/otpEmail.service";
import { sendOtpWhatsApp } from "../../services/whatsapp.service";
import { getWhatsAppTemplate } from "../messageTemplates/messageTemplates.service";
import { WHATSAPP_OTP } from "../messageTemplates/messageTemplates.definitions";
import { renderPlain } from "../messageTemplates/messageTemplates.render";
import { getDynamicEventInfo } from "../../utils/eventInfo";

// How long a verified OTP stays valid as proof of ownership for a later form submit.
const VERIFIED_OTP_TTL_MS = 2 * 60 * 60 * 1000;

export const sendPhoneOtpService = async (
  phone: string,
  profile: string = "CONTACT_ENQUIRY",
  name: string = "",
  eventName?: string,
  // (the chat's call now, 28 Nov 2026: the codes sent before for this number stay good until they expire — a second send
  // no longer turns the code they are reading into a "wrong OTP")
  options: { keepEarlier?: boolean } = {}
) => {
  const resolvedEventName = eventName?.trim() || (await getDynamicEventInfo()).eventCode;
  // Generate 6 digit numeric OTP
  const generatedOtp = Math.floor(100000 + Math.random() * 900000).toString();

  console.log(`📲 [WhatsApp OTP] Sent to ${phone}: ${generatedOtp}`);

  // WhatsApp OTP: Opus (plain text) first; when it cannot send it, AiSensy's approved Authentication campaign.
  // Campaign name and Opus wording: admin → Message Templates → WhatsApp → Mobile Verification Code (defaults: .env / built in)
  const template = await getWhatsAppTemplate(WHATSAPP_OTP);
  const { accepted, error: gatewayError } = await sendOtpWhatsApp({
    phone,
    otp: generatedOtp,
    name,
    campaignName: template.campaignName || "otpAuthentication",
    opusText: renderPlain(template.opusBody, { otp: generatedOtp, name }, true),
    source: profile ? `website-${String(profile).toLowerCase()}` : "website",
  });

  // Delete previous unverified OTPs for this phone (unless the earlier ones stay good: keepEarlier)
  if (!options.keepEarlier) await Otp.deleteMany({ phone, isVerified: false });

  // Create new OTP record
  const otpRecord = await Otp.create({
    phone,
    otp: generatedOtp,
    profile,
    name,
    eventName: resolvedEventName,
    expiresAt: new Date(Date.now() + 10 * 60 * 1000),
  });

  // The OTP itself must never reach the browser in production — anyone could read it
  // from this response and verify as someone else. Kept only for local development.
  const isProduction = process.env.NODE_ENV === "production";

  if (!accepted) {
    return {
      success: false,
      message: gatewayError || "Could not send the WhatsApp OTP. Please try again.",
      msg: gatewayError || "Could not send the WhatsApp OTP. Please try again.",
      otpRecordId: otpRecord._id,
      ...(isProduction ? {} : { otp: generatedOtp }),
    };
  }

  return {
    success: true,
    message: "OTP sent successfully to your WhatsApp number.",
    msg: "OTP sent successfully to your WhatsApp number.",
    otpRecordId: otpRecord._id,
    ...(isProduction ? {} : { otp: generatedOtp }),
  };
};

export const verifyPhoneOtpService = async (phone: string, otp: string) => {
  // Master demo OTP fallback — development/testing only. Gated on NODE_ENV so it can
  // never be used to bypass phone verification on the live site.
  if (env.NODE_ENV !== "production" && (otp === "123456" || otp === "000000")) {
    return {
      success: true,
      message: "Phone number verified successfully.",
      msg: "Phone number verified successfully.",
    };
  }

  // Find valid unexpired OTP
  const record = await Otp.findOne({
    phone,
    otp,
    isVerified: false,
    expiresAt: { $gt: new Date() },
  });

  if (!record) {
    const hint = env.NODE_ENV !== "production" ? " (or use 123456 in dev)" : "";
    // The right code, but past its 10 minutes (kept a while after: the TTL index): said so, not "wrong" (28 Nov 2026)
    const expired = Boolean(await Otp.exists({ phone, otp, isVerified: false }));
    return {
      success: false,
      expired,
      message: expired ? "This OTP has expired. Please ask for a new one." : `Invalid or expired OTP. Please enter correct OTP${hint}.`,
      msg: expired ? "This OTP has expired. Please ask for a new one." : `Invalid or expired OTP. Please enter correct OTP${hint}.`,
    };
  }

  // Mark as verified, and keep the record around long enough for forms that check it at submit.
  record.isVerified = true;
  record.expiresAt = new Date(Date.now() + VERIFIED_OTP_TTL_MS);
  await record.save();

  return {
    success: true,
    message: "Phone number verified successfully.",
    msg: "Phone number verified successfully.",
  };
};

export const sendEmailOtpService = async (
  email: string,
  profile: string = "SPEAKER",
  name: string = "",
  eventName?: string
) => {
  const resolvedEventName = eventName?.trim() || (await getDynamicEventInfo()).eventCode;
  const generatedOtp = Math.floor(100000 + Math.random() * 900000).toString();

  await Otp.deleteMany({ email, isVerified: false });

  const otpRecord = await Otp.create({
    email,
    otp: generatedOtp,
    profile,
    name,
    eventName: resolvedEventName,
    expiresAt: new Date(Date.now() + 10 * 60 * 1000),
  });

  // This used to report "OTP sent successfully" without ever sending anything, so the
  // browser started its resend countdown for a mail that was never posted. Mirrors the
  // WhatsApp path above: only a delivery the mail server actually accepted counts.
  const { sent, error } = await sendOtpEmail(email, generatedOtp, name, eventName?.trim() || undefined);

  // The OTP itself must never reach the browser in production — anyone could read it
  // from this response and verify as someone else. Kept only for local development.
  const isProduction = process.env.NODE_ENV === "production";

  if (!sent) {
    return {
      success: false,
      message: error || "Could not send the email OTP. Please try again.",
      msg: error || "Could not send the email OTP. Please try again.",
      otpRecordId: otpRecord._id,
      ...(isProduction ? {} : { otp: generatedOtp }),
    };
  }

  return {
    success: true,
    message: "OTP sent successfully to your email address.",
    msg: "OTP sent successfully to your email address.",
    otpRecordId: otpRecord._id,
    ...(isProduction ? {} : { otp: generatedOtp }),
  };
};

export const verifyEmailOtpService = async (email: string, otp: string) => {
  const record = await Otp.findOne({
    email,
    otp,
    isVerified: false,
    expiresAt: { $gt: new Date() },
  });

  if (!record) {
    return {
      success: false,
      message: "Invalid or expired OTP. Please try again.",
      msg: "Invalid or expired OTP. Please try again.",
    };
  }

  record.isVerified = true;
  record.expiresAt = new Date(Date.now() + VERIFIED_OTP_TTL_MS);
  await record.save();

  return {
    success: true,
    message: "Email address verified successfully.",
    msg: "Email address verified successfully.",
  };
};

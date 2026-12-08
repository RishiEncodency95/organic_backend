import mongoose, { Schema } from "mongoose";

/**
 * Each WhatsApp OTP Organic Mitra's chat sent (28 Nov 2026): for the call now or a call back, to which number, from which chat —
 * counted for the limits in Calling Settings ("Call me now": OTPs from one chat and to one number in a day). Kept two
 * days, then removed by itself.
 */
const chatOtpSendSchema = new Schema(
  {
    sessionId: { type: String, required: true, index: true },
    phone: { type: String, required: true, index: true },
    kind: { type: String, enum: ["call", "callback", "packages"], default: "call" },
    createdAt: { type: Date, default: Date.now, index: { expires: "2d" } },
  },
  { versionKey: false }
);

export const ChatOtpSend = mongoose.model("ChatOtpSend", chatOtpSendSchema);

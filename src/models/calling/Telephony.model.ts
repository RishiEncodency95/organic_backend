import mongoose, { Schema } from "mongoose";

/**
 * AI Calling — telephony (admin → AI Calling → Telephony): a provider account and its phone numbers.
 * Secrets (tokens, passwords) are stored encrypted (calling.secrets); `settings` holds the plain fields.
 */
export const TELEPHONY_PROVIDERS = ["plivo", "twilio", "exotel", "vonage", "telnyx", "asterisk_ari"] as const;
export type TelephonyProvider = (typeof TELEPHONY_PROVIDERS)[number];

const telephonyConfigSchema = new Schema(
  {
    name: { type: String, required: true, trim: true },
    provider: { type: String, enum: TELEPHONY_PROVIDERS, required: true },
    settings: { type: Schema.Types.Mixed, default: {} },
    secrets: { type: Schema.Types.Mixed, default: {} },
    // Used for outgoing calls when no configuration is chosen
    isDefault: { type: Boolean, default: false },
    active: { type: Boolean, default: true },
    createdBy: { type: String, trim: true },
    updatedBy: { type: String, trim: true },
  },
  { timestamps: true }
);

export const TelephonyConfig = mongoose.model("OrganicTelephonyConfig", telephonyConfigSchema);

const callNumberSchema = new Schema(
  {
    configId: { type: Schema.Types.ObjectId, ref: "OrganicTelephonyConfig", required: true, index: true },
    // E.164 ("+918031931931")
    number: { type: String, required: true, trim: true, unique: true },
    country: { type: String, trim: true, default: "IN" },
    label: { type: String, trim: true },
    // The agent that answers calls to this number (none: the default agent)
    inboundAgentId: { type: Schema.Types.ObjectId, ref: "OrganicVoiceAgent" },
    // Outgoing calls show this number (one per configuration)
    isDefaultCaller: { type: Boolean, default: false },
    active: { type: Boolean, default: true },
    // Plivo: the number is linked to this backend's Plivo application (incoming calls come here)
    linked: { type: Boolean, default: false },
  },
  { timestamps: true }
);

export const CallNumber = mongoose.model("OrganicCallNumber", callNumberSchema);

import mongoose, { Schema } from "mongoose";

/**
 * AI Calling — a voice agent (admin → AI Calling → Voice Agents). Every agent is built on Organic Mitra: her persona, the
 * chatbot's rules and tools, and (unless switched off) the AI Training knowledge; an agent adds its own greeting, its
 * instructions (what this agent is for, its script), its knowledge files and its voice.
 */
const voiceAgentSchema = new Schema(
  {
    name: { type: String, required: true, trim: true },
    description: { type: String, trim: true },
    direction: { type: String, enum: ["inbound", "outbound", "both"], default: "both" },
    // Her first line on an incoming call / an outgoing call ("{name}" is the caller's name when known). Empty: Organic Mitra's own.
    greeting: { type: String, trim: true },
    // An incoming call from someone whose name she already knows (a repeat caller); empty: `greeting`
    greetingAgain: { type: String, trim: true },
    // "{purpose}" in it is why she is calling (the call's purpose)
    outboundGreeting: { type: String, trim: true },
    // What this agent does, in plain words (the prompt): added to Organic Mitra's rules for its calls
    instructions: { type: String, default: "" },
    useAiTraining: { type: Boolean, default: true },
    documentIds: [{ type: Schema.Types.ObjectId, ref: "OrganicCallKnowledge" }],
    voice: {
      // "chatbot": the voice in Chatbot Settings
      provider: { type: String, enum: ["chatbot", "elevenlabs", "sarvam"], default: "chatbot" },
      voiceId: { type: String, trim: true },
      voiceName: { type: String, trim: true },
      speed: { type: Number },
    },
    active: { type: Boolean, default: true },
    // Answers incoming calls on numbers that have no agent of their own, and outgoing calls with none chosen
    isDefault: { type: Boolean, default: false },
    // A ready-made agent (calling.presets.ts): "helpline", "form-followup"
    preset: { type: String, trim: true },
    createdBy: { type: String, trim: true },
    updatedBy: { type: String, trim: true },
  },
  { timestamps: true }
);

export const VoiceAgent = mongoose.model("OrganicVoiceAgent", voiceAgentSchema);

/** A document the agents can look things up in (admin → AI Calling → Knowledge Base) */
const callKnowledgeSchema = new Schema(
  {
    title: { type: String, required: true, trim: true },
    fileName: { type: String, trim: true },
    mime: { type: String, trim: true },
    size: { type: Number },
    chars: { type: Number, default: 0 },
    status: { type: String, enum: ["processing", "ready", "failed"], default: "processing" },
    error: { type: String, trim: true },
    chunks: { type: [{ text: String, embedding: { type: [Number], default: [] } }], default: [], select: false },
    chunkCount: { type: Number, default: 0 },
    createdBy: { type: String, trim: true },
  },
  { timestamps: true }
);

export const CallKnowledge = mongoose.model("OrganicCallKnowledge", callKnowledgeSchema);

/** An API key for starting calls from another system (POST /api/calling/v1/calls) */
const callingApiKeySchema = new Schema(
  {
    name: { type: String, required: true, trim: true },
    prefix: { type: String, required: true },
    hash: { type: String, required: true, unique: true },
    lastUsedAt: { type: Date },
    archived: { type: Boolean, default: false },
    archivedAt: { type: Date },
    createdBy: { type: String, trim: true },
  },
  { timestamps: true }
);

export const CallingApiKey = mongoose.model("OrganicCallingApiKey", callingApiKeySchema);

/** Bulk calling: Organic Mitra calls a list of people (admin → AI Calling → Bulk Calling) */
const callCampaignSchema = new Schema(
  {
    name: { type: String, required: true, trim: true },
    agentId: { type: Schema.Types.ObjectId, ref: "OrganicVoiceAgent" },
    numberId: { type: Schema.Types.ObjectId, ref: "OrganicCallNumber" },
    purpose: { type: String, trim: true },
    status: { type: String, enum: ["draft", "running", "paused", "completed", "cancelled"], default: "draft", index: true },
    // Calls only between these times (IST, "HH:MM")
    windowStart: { type: String, default: "09:00" },
    windowEnd: { type: String, default: "21:00" },
    maxParallel: { type: Number, default: 2, min: 1, max: 10 },
    retries: { type: Number, default: 1, min: 0, max: 3 },
    retryGapMinutes: { type: Number, default: 60, min: 5, max: 1440 },
    total: { type: Number, default: 0 },
    startedAt: { type: Date },
    finishedAt: { type: Date },
    createdBy: { type: String, trim: true },
  },
  { timestamps: true }
);

export const CallCampaign = mongoose.model("OrganicCallCampaign", callCampaignSchema);

const campaignContactSchema = new Schema(
  {
    campaignId: { type: Schema.Types.ObjectId, ref: "OrganicCallCampaign", required: true, index: true },
    name: { type: String, trim: true },
    phone: { type: String, required: true, trim: true },
    notes: { type: String, trim: true },
    status: { type: String, enum: ["pending", "calling", "answered", "no-answer", "busy", "failed"], default: "pending", index: true },
    attempts: { type: Number, default: 0 },
    nextAttemptAt: { type: Date },
    lastCallId: { type: Schema.Types.ObjectId, ref: "OrganicPhoneCall" },
    lastResult: { type: String, trim: true },
  },
  { timestamps: true }
);
campaignContactSchema.index({ campaignId: 1, status: 1, nextAttemptAt: 1 });

export const CampaignContact = mongoose.model("OrganicCampaignContact", campaignContactSchema);

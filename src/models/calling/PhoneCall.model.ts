import mongoose, { Schema } from "mongoose";

/**
 * AI Calling — one phone call with Organic Mitra through Plivo (admin → AI Calling → Call Logs / Recordings).
 * What was said is kept on the call's chat (OrganicChat, `sessionId`), like a website call; this is the call itself:
 * who, when, how long, how it ended, its recording and its cost.
 */
const phoneCallSchema = new Schema(
  {
    // Plivo's CallUUID (outbound: known once the call is answered or ends; until then `requestUuid`)
    callUuid: { type: String, trim: true, index: true, sparse: true, unique: true },
    requestUuid: { type: String, trim: true, index: true },
    direction: { type: String, enum: ["inbound", "outbound"], required: true, index: true },
    // E.164 digits as Plivo gives them ("919876543210")
    from: { type: String, trim: true },
    to: { type: String, trim: true },
    // The other side of the call: the caller (inbound) or the person called (outbound), as a 10-digit mobile when Indian
    customer: { type: String, trim: true, index: true },
    // The conversation (OrganicChat.sessionId): transcript, name, callback, lead
    sessionId: { type: String, trim: true, index: true },
    status: {
      type: String,
      enum: ["queued", "ringing", "in-progress", "completed", "no-answer", "busy", "failed", "cancelled"],
      default: "queued",
      index: true,
    },
    // Outbound: why Organic Mitra is calling (shapes her opening), and who placed the call
    purpose: { type: String, trim: true },
    // Asked for in the website chat ("call me now"): that chat's session, and what it was about (handed to the team)
    fromChat: { type: String, trim: true, index: true },
    connectTopic: { type: String, trim: true },
    placedBy: { type: String, trim: true },
    // Outbound: the person's name and what the agent should know about them (e.g. the website form they filled)
    contactName: { type: String, trim: true },
    context: { type: String, trim: true },
    // A test call from an agent's page: "inbound" = she talks as on an incoming call
    testAs: { type: String, trim: true },
    // The agent that took / made the call, the telephony account and number, and the bulk-calling list it came from
    agentId: { type: Schema.Types.ObjectId, ref: "OrganicVoiceAgent", index: true },
    configId: { type: Schema.Types.ObjectId, ref: "OrganicTelephonyConfig" },
    numberId: { type: Schema.Types.ObjectId, ref: "OrganicCallNumber" },
    campaignId: { type: Schema.Types.ObjectId, ref: "OrganicCallCampaign", index: true },
    contactId: { type: Schema.Types.ObjectId, ref: "OrganicCampaignContact" },
    answeredAt: { type: Date },
    endedAt: { type: Date },
    durationSec: { type: Number, default: 0 },
    billedSec: { type: Number, default: 0 },
    hangupCause: { type: String, trim: true },
    hangupSource: { type: String, trim: true },
    // Plivo's charge (`amount` in `currency`, USD), and in rupees at that day's rate (`inr`, `rate` = ₹ per USD)
    cost: {
      amount: { type: Number },
      currency: { type: String, trim: true },
      inr: { type: Number },
      rate: { type: Number },
    },
    recording: {
      id: { type: String, trim: true },
      url: { type: String, trim: true },
      durationSec: { type: Number },
      format: { type: String, trim: true },
      at: { type: Date },
    },
    // The recording was deleted (by hand, or after the retention period in Calling Settings)
    recordingDeletedAt: { type: Date },
    // Asked before recording (Calling Settings): "granted" / "declined"; when the recording started
    recordingConsent: { type: String, trim: true },
    recordingStartedAt: { type: Date },
    // Handed to a person in the team during the call (the agent's transfer_to_team): to whom, and how it went
    transfer: {
      to: { type: String, trim: true },
      at: { type: Date },
      // "connecting" → "answered" / "no-answer" / "busy" / "failed" / "declined" (on hold, the caller asked not to connect)
      status: { type: String, trim: true },
      // The team member's phone being rung now (Plivo's request_uuid): let go of if the caller stops the transfer
      ringRequest: { type: String, trim: true },
      seconds: { type: Number },
      // What they wanted to talk to the senior about (the agent asks first)
      topic: { type: String, trim: true },
      // The agent stayed on the call with them (a 3-way call); when the team member joined it
      stay: { type: Boolean },
      joinedAt: { type: Date },
      // The senior didn't pick up: rung again while the caller waits on hold (Calling Settings); which ring this is
      attempt: { type: Number },
      // A team member's phone answered and asked to press 1 (Transfer Settings): which ring, since when
      screening: { type: Number },
      screeningAt: { type: Date },
      // Who it is handed to, level by level (Transfer Team): rung in turn, the next when one doesn't pick up
      chain: [{ _id: false, name: String, designation: String, phone: String, level: String, team: String }],
    },
    // After the call (calling.aftercall.ts), written by the model from what was said in this call: for the team (summary,
    // conclusion, need, next step) and for the caller in their language (`customerNote`, sent on WhatsApp)
    report: {
      summary: { type: String, trim: true },
      conclusion: { type: String, trim: true },
      need: { type: String, trim: true },
      nextStep: { type: String, trim: true },
      customerNote: { type: String, trim: true },
      language: { type: String, trim: true },
      // For the designed WhatsApp: the team's headline, status and steps (English), and the caller's sections (their language)
      title: { type: String, trim: true },
      outcome: { type: String, trim: true },
      // What the call came to, from a fixed list (Bulk Calling's outcomes: booked, interested, callback, follow-up,
      // not-interested, wrong-number, informed)
      disposition: { type: String, trim: true },
      status: { type: String, trim: true },
      actions: [{ _id: false, label: { type: String, trim: true }, text: { type: String, trim: true } }],
      customer: {
        condolence: { type: String, trim: true },
        enquiry: { type: String, trim: true },
        status: { type: String, trim: true },
        nextHeading: { type: String, trim: true },
        next: { type: String, trim: true },
      },
      at: { type: Date },
    },
    // The WhatsApp sent after the call: to the caller and to the team (whether it went, when, to which number)
    whatsapp: {
      customer: { sent: { type: Boolean }, to: { type: String, trim: true }, at: { type: Date }, note: { type: String, trim: true } },
      team: { sent: { type: Boolean }, to: { type: String, trim: true }, at: { type: Date }, note: { type: String, trim: true } },
    },
    // The after-call work (report and WhatsApp) has been started: it runs once per call
    afterCallAt: { type: Date },
  },
  { timestamps: true }
);

phoneCallSchema.index({ createdAt: -1 });

const PhoneCall = mongoose.model("OrganicPhoneCall", phoneCallSchema);
export default PhoneCall;

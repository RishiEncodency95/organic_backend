import mongoose, { Schema } from "mongoose";

/**
 * AI Calling — the settings of admin → AI Calling → Calling Settings (one document). Unset fields fall back to the
 * server's settings (CALLING_RECORD) or the defaults in calling.settings.ts.
 */
const callingSettingsSchema = new Schema(
  {
    key: { type: String, default: "calling", unique: true },
    // A person in the team the agent can hand a live call to ("" = no transfers)
    transferNumber: { type: String, trim: true, default: "" },
    recordCalls: { type: Boolean },
    // Recorded only once the caller allows it: she asks after their name (Organic Mitra's manual). Off by default: the team
    // records every call from the start
    recordingConsent: { type: Boolean },
    // Said after the greeting on recorded calls (when she doesn't ask)
    announceRecording: { type: Boolean, default: false },
    recordingNotice: { type: String, trim: true, default: "" },
    // Recordings older than this are deleted (from Plivo too); 0 = kept
    retentionDays: { type: Number, default: 0 },
    // Outgoing calls only between 9 AM and 9 PM IST (TRAI)
    outboundHoursOnly: { type: Boolean, default: true },
    // Plivo's noise cancellation on the caller's audio (a TV, traffic, people nearby), and how strong (60–100)
    noiseCancellation: { type: Boolean },
    noiseLevel: { type: Number },
    // After a transfer the agent stays on the call with the caller and the team member (a 3-way call): she listens
    // and answers when they say her name; off: she leaves once the team member's phone rings
    stayOnTransfer: { type: Boolean },
    // A team member's phone, when answered, asks them to press 1 before the caller is put through: voicemail (an
    // iPhone that declines answers with Live Voicemail) never joins the call, and the next one is rung (on by default)
    teamPressToJoin: { type: Boolean },
    // The senior doesn't pick up: the caller waits on hold (music) this many minutes while the senior is rung again,
    // and Organic Mitra asks them to stay on the line every holdWaitSeconds
    holdMinutes: { type: Number },
    holdWaitSeconds: { type: Number },
    // "Call me now" in the website chat: on or off, the gap between two calls from one chat (minutes), and the most
    // calls to one number in a day
    callFromChat: { type: Boolean },
    chatCallGapMinutes: { type: Number },
    chatCallsPerDay: { type: Number },
    // …in a day: calls from one chat, and WhatsApp OTPs from one chat and to one number (28 Nov 2026)
    chatCallsPerChat: { type: Number },
    chatOtpsPerChat: { type: Number },
    chatOtpsPerDay: { type: Number },
    // When "call me now" is offered: as outgoing calls ("outgoing": 9 AM – 9 PM when that is on), "always" (24×7), or
    // "custom" (chatCallFrom – chatCallTo, hours in IST)
    chatCallHours: { type: String },
    chatCallFrom: { type: Number },
    chatCallTo: { type: Number },
    // Transfer Team → Transfer Settings: how long each level's phone rings before the call goes to the next one
    // (seconds), and the pause before the next one is rung
    ringSeconds: {
      tier1: { type: Number },
      tier2: { type: Number },
      tier3: { type: Number },
      hod: { type: Number },
      super_hod: { type: Number },
      admin: { type: Number },
      super_admin: { type: Number },
    },
    ringGapSeconds: { type: Number },
    // The ready-made agents were added once (deleted ones aren't added again by themselves)
    agentsSeeded: { type: Boolean, default: false },
    updatedBy: { type: String, trim: true },
  },
  { timestamps: true }
);

export const CallingSettings = mongoose.model("OrganicCallingSettings", callingSettingsSchema);

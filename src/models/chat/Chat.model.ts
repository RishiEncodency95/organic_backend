import mongoose, { Schema } from "mongoose";

// Inbox & Leads values (admin chatbot/inbox)
export const INBOX_STATUSES = ["New", "In Progress", "Follow-up", "Assigned", "Waiting for Visitor", "Resolved"] as const;
export const INBOX_PRIORITIES = ["High", "Medium", "Low"] as const;
export const INBOX_CATEGORIES = ["lead", "enquiry", "support", "feedback", "complaint"] as const;

// One document per website chat session (Organic Mitra, the website chatbot).
const chatMessageSchema = new Schema(
  {
    // "agent": written by someone from the team after taking the chat over (admin → Chat Conversations)
    role: { type: String, enum: ["user", "assistant", "agent"], required: true },
    // A file from the team may have no words with it
    content: { type: String, default: "" },
    // agent messages: the team member who wrote it, and the team joining / leaving the chat
    by: { type: String, trim: true },
    event: { type: String, enum: ["joined", "left"] },
    // agent messages: photos and documents sent to the visitor
    files: {
      type: [new Schema({ href: { type: String }, label: { type: String }, type: { type: String }, size: { type: Number } }, { _id: false })],
      default: undefined,
    },
    // Assistant reply that had no answer in the knowledge — listed in the manager's Review Queue
    needsReview: { type: Boolean },
    // Assistant reply that was an approved answer (Chatbot Manager), its id: given as the team wrote it, without the AI
    fromAnswer: { type: Number },
    createdAt: { type: Date, default: Date.now },
  },
  { _id: false }
);

const chatSchema = new Schema(
  {
    sessionId: { type: String, required: true, unique: true, index: true, trim: true },
    pageUrl: { type: String, default: "", trim: true },
    // Details the visitor fills in before the chat starts
    lead: {
      name: { type: String, trim: true },
      // How the visitor confirmed they like to be addressed (said as "<salutation> ji")
      salutation: { type: String, trim: true },
      email: { type: String, trim: true, lowercase: true, index: true },
      phone: { type: String, trim: true, index: true },
    },
    // Case notes kept by the system after the conversation changes (Organic Mitra's script, "what is saved after every
    // conversation"): used by Organic Mitra so the visitor never repeats themselves, and shown to the team
    memory: {
      need: { type: String, trim: true },
      urgency: { type: String, trim: true },
      location: { type: String, trim: true },
      preferences: { type: String, trim: true },
      summary: { type: String, trim: true },
      conclusion: { type: String, trim: true },
      pending: { type: String, trim: true },
      nextAction: { type: String, trim: true },
      consent: { type: String, trim: true },
      language: { type: String, trim: true },
      updatedAt: { type: Date },
    },
    enquiryId: { type: Schema.Types.ObjectId, ref: "OrganicContactEnquiry" },
    // Quotation / callback requests made from the chat's forms
    requests: {
      type: [
        new Schema(
          {
            type: { type: String, enum: ["stall-quotation", "sales-callback"], required: true },
            stallSize: { type: String, trim: true },
            company: { type: String, trim: true },
            preferredTime: { type: String, trim: true },
            createdAt: { type: Date, default: Date.now },
          },
          { _id: false }
        ),
      ],
      default: [],
    },
    whatsappSentAt: { type: Date },
    // The callback Organic Mitra is arranging (chat.callback.ts): the number is confirmed with a WhatsApp OTP (without it, no
    // callback: 26 Nov 2026), then she asks when to call and in which language; once complete, the visitor and the admin get it on
    // WhatsApp with what the call is about and a summary of the conversation (admin → Chatbot Leads)
    // "Call me now" asked for by typing (chat.phonecall callNowTurn): confirming their saved number, asking for one, or
    // waiting for its WhatsApp OTP, before their phone is called and handed to the team (24 Nov 2026)
    callNow: {
      // ("ready": asked for in the website's voice call, placed once her line has been said and that call has ended)
      status: { type: String, enum: ["confirm", "number", "otp", "ready"] },
      phone: { type: String, trim: true },
      verified: { type: Boolean },
      urgent: { type: Boolean },
      at: { type: Date },
      otpSends: { type: Number },
      otpAttempts: { type: Number },
    },
    callback: {
      phone: { type: String, trim: true },
      // "otp": waiting for the code sent on WhatsApp; "details": asking the time and language; "confirm": read back for their
      // yes; "done": sent to the team; "unverified": ended without the number confirmed by the OTP — not arranged, never
      // sent to the team (26 Nov 2026)
      status: { type: String, enum: ["otp", "details", "confirm", "done", "unverified"] },
      channel: { type: String, enum: ["chat", "call"] },
      requestedAt: { type: Date },
      otpSentAt: { type: Date },
      otpSends: { type: Number },
      otpAttempts: { type: Number },
      // The OTP's digits so far, when it came in pieces ("234", then "567")
      otpPiece: { type: String },
      // How often they said they won't give the OTP (it keeps waiting for the code; she doesn't keep asking)
      otpDeclines: { type: Number },
      verifiedAt: { type: Date },
      // "declined": the visitor didn't want to give the OTP; "failed": it could not be sent or didn't match; "off": admin →
      // Chatbot Settings switched the OTP off
      otpSkipped: { type: String, enum: ["declined", "failed", "off", "urgent"] },
      preferredTime: { type: String, trim: true },
      // The preferred time as a date, when it named one ("kal subah 10 baje"): the follow-up time in Inbox & Leads
      callbackAt: { type: Date },
      language: { type: String, trim: true },
      // Visitor messages since the details were first asked (after a few the callback is sent with what is known)
      detailTurns: { type: Number },
      /* The review ("क्या यह सब सही है?"): what the call is about when they named something else, their yes, and the
         messages with no clear answer. Not in the schema before 26 Nov 2026, so never saved: their yes was lost, and
         the WhatsApp to the visitor (sent only after it) never went */
      topic: { type: String, trim: true },
      confirmedAt: { type: Date },
      confirmTurns: { type: Number },
      // An accident, an injury or a death just now: once the OTP confirms the number, it goes to the team at once (no time,
      // language or review)
      urgent: { type: Boolean },
      reason: { type: String, trim: true },
      summary: { type: String, trim: true },
      completedAt: { type: Date },
      notifiedAt: { type: Date },
      whatsappVisitor: { type: Boolean },
      whatsappAdmin: { type: Boolean },
    },
    /* The Sewa packages' details on WhatsApp (chat.packages.ts, 2 Dec 2026): Organic Mitra offered them ("offered"), asked for a
       number ("number"), is waiting for the WhatsApp OTP that confirms it ("otp"), or sent them ("sent") */
    packageDetails: {
      status: { type: String, enum: ["offered", "number", "detail_number", "otp", "sent"] },
      channel: { type: String, enum: ["chat", "call", "phone"] },
      phone: { type: String, trim: true },
      pendingDetail: { type: String, trim: true },
      offeredAt: { type: Date },
      otpSentAt: { type: Date },
      otpSends: { type: Number },
      otpAttempts: { type: Number },
      sentAt: { type: Date },
      sentTo: { type: String, trim: true },
    },
    // Who is chatting before the details form: saved under the visitor's IP ("Visitor 103.x.x.x")
    // until the mobile number is verified, then `lead` carries the real name and number.
    visitorName: { type: String, trim: true },
    visitor: {
      ip: { type: String, trim: true, index: true },
      userAgent: { type: String, trim: true },
      // The browser (an id the website keeps in it): admin → Chat Visitors shows each browser as its own visitor, so
      // people sharing one IP (a home or office Wi-Fi) aren't one row under one name (5 Dec 2026)
      browser: { type: String, trim: true, index: true },
    },
    // Set once the mobile number in `lead` is verified with the WhatsApp OTP
    phoneVerifiedAt: { type: Date },
    // 👍 / 👎 on the "Chat ended" screen
    feedback: { type: String, enum: ["yes", "no"] },
    messages: { type: [chatMessageSchema], default: [] },
    // Questions answered by the AI; without a verified number only FREE_AI_QUESTIONS are allowed
    aiQuestions: { type: Number, default: 0 },
    // General questions answered (who the PM is, a recipe…): after the limit in admin → Chatbot Settings she declines them
    generalQuestions: { type: Number, default: 0 },
    // The language the visitor writes in ("hi" for Hindi / Hinglish), shown in Chat Visitors
    language: { type: String, enum: ["en", "hi"] },
    // The language they asked her to reply in ("speak in English", "Kannada mein baat karo"): kept until they ask for
    // another (26 Nov 2026: "Yes" after "speak English only" was answered in Hinglish, five times)
    replyIn: { type: String, trim: true },
    // Off-topic messages in this chat (coding, questions about the chatbot's own system, general questions, flirting,
    // abuse): counted for the developers' WhatsApp alert (admin → AI Chatbot → Off-topic Alerts), sent once per chat
    offTopic: {
      count: { type: Number },
      byKind: {
        coding: { type: Number },
        system: { type: Number },
        general: { type: Number },
        romance: { type: Number },
        abuse: { type: Number },
      },
      // Lorem ipsum (placeholder text) sent: the first time a warning, the second the chat is paused (7 Dec 2026)
      lorem: { type: Number },
      lastAt: { type: Date },
      alertedAt: { type: Date },
      alertedTo: [{ type: String }],
    },
    // Chat Visitors (admin): the team closed this chat (the visitor's next message starts a new one),
    // emptied it, or blocked the visitor's IP
    closed: { type: Boolean, default: false },
    closedAt: { type: Date },
    closedBy: { type: String, trim: true },
    clearedAt: { type: Date },
    clearedBy: { type: String, trim: true },
    blocked: { type: Boolean, default: false },
    // The team lifted this chat's block (Chat Visitors / Off-topic Alerts → unblock), and when Organic Mitra, back in the chat,
    // reminded them politely why it had been closed (once after each block: chat.controller, 26 Nov 2026)
    unblockedAt: { type: Date },
    blockReminderAt: { type: Date },
    // Live chat: someone from the team took the chat over, so Organic Mitra doesn't reply (admin → Chat Conversations)
    agent: {
      active: { type: Boolean, default: false },
      by: { type: String, trim: true },
      since: { type: Date },
    },
    // "manual": an enquiry the team added in Inbox & Leads (phone call, walk-in…), not a website chat
    // "phone": a phone call with Organic Mitra (AI Calling); the call itself is in OrganicPhoneCall
    source: { type: String, enum: ["chat", "manual", "phone"], default: "chat", index: true },
    manual: {
      channel: { type: String, trim: true },
      category: { type: String, enum: INBOX_CATEGORIES },
      type: { type: String, trim: true },
      topic: { type: String, trim: true },
      detail: { type: String, trim: true },
    },
    // Team follow-up from Inbox & Leads: owner, status, priority, next follow-up and its history
    workflow: {
      assignedTo: { type: String, trim: true },
      team: { type: String, trim: true },
      status: { type: String, enum: INBOX_STATUSES },
      priority: { type: String, enum: INBOX_PRIORITIES },
      followUpKind: { type: String, enum: ["date", "review", "assign", "none"] },
      followUpAt: { type: Date },
      resolvedAt: { type: Date },
      spam: { type: Boolean },
      // The visitor's messages up to here have been read in the inbox
      seenAt: { type: Date },
      updatedAt: { type: Date },
      updatedBy: { type: String, trim: true },
      // Notification Settings rule that routed it, and when its overdue handling ran
      rule: { type: String, trim: true },
      escalatedAt: { type: Date },
      activity: {
        type: [
          new Schema(
            {
              kind: { type: String, enum: ["reply", "note", "event"], required: true },
              text: { type: String, required: true },
              by: { type: String, trim: true },
              at: { type: Date, default: Date.now },
            },
            { _id: false }
          ),
        ],
        default: undefined,
      },
    },
  },
  { timestamps: true }
);

// The admin's lists (most recent chats first: Chat Conversations, the Review Queue, the questions for the Q&A review)
chatSchema.index({ updatedAt: -1 });

const Chat = mongoose.model("OrganicChat", chatSchema);
export default Chat;

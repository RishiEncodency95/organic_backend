import mongoose, { Schema } from "mongoose";

/**
 * Organic Mitra (website chat) — an IP's abuse warnings and blocks. Three warnings in one chat, then the fourth abusive message
 * blocks that visitor's browser (their chat) for a day (Organic Mitra's manual) — not the IP: everyone else on it (an office
 * Wi-Fi, a mobile network) chats on. The team can block the whole IP for good, or lift blocks, in admin → Chatbot →
 * Chat Visitors.
 */
const chatBlockSchema = new Schema(
  {
    ip: { type: String, required: true, unique: true, index: true, trim: true },
    strikes: { type: Number, default: 0 },
    // The chat the warnings were given in: someone else on the same IP (a shared Wi-Fi) starts fresh
    strikeSession: { type: String, trim: true },
    // Blocked by abusive words this many times (each block 24 hours since 26 Nov 2026: chat.abuse)
    autoBlocks: { type: Number, default: 0 },
    // Browsers blocked for abusive words (their chat's sessionId): each until its time; `blocks`: how often (`permanent`:
    // from before 26 Nov 2026, when a second block lasted until the team lifted it). One visitor blocked the whole office
    // Wi-Fi before (24 Nov 2026)
    sessions: [{ _id: false, session: { type: String, trim: true }, until: { type: Date }, permanent: { type: Boolean }, blocks: { type: Number }, by: { type: String, trim: true }, reason: { type: String, trim: true } }],
    // The whole IP blocked: by the team (Chat Visitors → Block), or by warnings before 24 Nov 2026 (see chat.abuse)
    blockedUntil: { type: Date },
    // Blocked by the team (not by warnings)
    manual: { type: Boolean, default: false },
    blockedBy: { type: String, trim: true },
    reason: { type: String, trim: true },
  },
  { timestamps: true }
);

const ChatBlock = mongoose.model("ChatBlock", chatBlockSchema);
export default ChatBlock;

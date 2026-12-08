import mongoose, { Schema } from "mongoose";

/**
 * What Organic Mitra's AI and voice services were used for, per chat and day (admin → AI Chatbot → Chatbot Usage, and the AI
 * cost of a phone call): OpenAI tokens, speech-to-text seconds, characters spoken, voice-call time, and their cost in
 * US dollars at the list prices of chat.usage.ts. Kept from 17 Nov 2026 on; older chats have none.
 */
const chatUsageSchema = new Schema(
  {
    // The chat (OrganicChat.sessionId); "" = not tied to one chat (a reply read out, a voice message turned into text)
    sessionId: { type: String, default: "", index: true },
    // The day in India (YYYY-MM-DD)
    day: { type: String, required: true },
    // "chat": the website chatbot; "phone": a phone call (AI Calling)
    source: { type: String, enum: ["chat", "phone"], default: "chat" },
    llmIn: { type: Number, default: 0 },
    llmCached: { type: Number, default: 0 },
    llmOut: { type: Number, default: 0 },
    llmUsd: { type: Number, default: 0 },
    sttSeconds: { type: Number, default: 0 },
    sttUsd: { type: Number, default: 0 },
    ttsChars: { type: Number, default: 0 },
    ttsUsd: { type: Number, default: 0 },
    // Voice calls on the website (or phone calls): how many, and how long
    calls: { type: Number, default: 0 },
    callSeconds: { type: Number, default: 0 },
    costUsd: { type: Number, default: 0 },
    /* The speech-to-text and voice cost by service (from 26 Nov 2026; earlier rows have only sttUsd / ttsUsd): the cost of a
       visitor by service in Chat Visitors (OpenAI, Deepgram, Sarvam, ElevenLabs) */
    sttUsdBy: {
      deepgram: { type: Number, default: 0 },
      sarvam: { type: Number, default: 0 },
      openai: { type: Number, default: 0 },
    },
    ttsUsdBy: {
      elevenlabs: { type: Number, default: 0 },
      sarvam: { type: Number, default: 0 },
      openai: { type: Number, default: 0 },
      cartesia: { type: Number, default: 0 },
    },
    // …and what each service did (seconds heard, characters spoken), and how many OpenAI replies (Cost Analytics)
    sttSecondsBy: {
      deepgram: { type: Number, default: 0 },
      sarvam: { type: Number, default: 0 },
      openai: { type: Number, default: 0 },
    },
    ttsCharsBy: {
      elevenlabs: { type: Number, default: 0 },
      sarvam: { type: Number, default: 0 },
      openai: { type: Number, default: 0 },
      cartesia: { type: Number, default: 0 },
    },
    llmCalls: { type: Number, default: 0 },
    /* Fair use (Organic Mitra's Module 31), the visitor's day in the typed chat: her ordinary replies (not about Bharat Organic Expo's
       services or a need of theirs) and the general questions she answered (chat.budget) */
    replies: { type: Number, default: 0 },
    general: { type: Number, default: 0 },
  },
  { timestamps: true }
);

chatUsageSchema.index({ sessionId: 1, day: 1 }, { unique: true });
chatUsageSchema.index({ day: 1, source: 1 });

const ChatUsage = mongoose.model("OrganicChatUsage", chatUsageSchema);
export default ChatUsage;

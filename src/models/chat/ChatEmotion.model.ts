import mongoose, { Schema } from "mongoose";

/**
 * Admin → AI Training → Emotions: the team's scripts for how Organic Mitra answers a feeling ("मैं बहुत परेशान हूँ", a loss,
 * loneliness…), grouped by the document they came from, with each group's guidance (levels, words to avoid). Only the
 * script(s) closest to the visitor's words are given to her with that reply (chat.emotions), never all of them: her
 * rules stay short, so her replies stay fast.
 */
const chatEmotionSchema = new Schema(
  {
    // "script": one situation and its lines; "guide": the group's guidance (levels, what not to say, the team's rules)
    kind: { type: String, enum: ["script", "guide"], default: "script" },
    group: { type: String, trim: true, default: "" },
    // Its number in the document ("01"), for the order
    no: { type: String, trim: true, default: "" },
    title: { type: String, trim: true, default: "" },
    // Other ways people say it ("mann udaas hai", "tension mein hoon"): found by these too
    phrases: { type: [String], default: [] },
    hi: { type: String, default: "" },
    en: { type: String, default: "" },
    guide: { type: String, default: "" },
    // 1 general · 2 persistent · 3 high concern · 4 immediate danger
    level: { type: Number, default: 1, min: 1, max: 4 },
    enabled: { type: Boolean, default: true },
    order: { type: Number, default: 0 },
    // The embedding of each wording (the title, each phrase, the English line): matched by meaning
    vectors: { type: [[Number]], default: undefined, select: false },
    vectorsHash: { type: String, select: false },
    createdBy: { type: String, trim: true },
    updatedBy: { type: String, trim: true },
  },
  { timestamps: true }
);
chatEmotionSchema.index({ group: 1, order: 1 });

export const ChatEmotion = mongoose.model("ChatEmotion", chatEmotionSchema);

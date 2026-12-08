import mongoose, { Schema } from "mongoose";

/** The embedding of one passage of Organic Mitra's knowledge kept in the code (chat.preBooking.ts: the pre-booking master), made
    once for its text and kept, so a restart or a new server doesn't make it again */
const chatKnowledgeVectorSchema = new Schema(
  {
    source: { type: String, required: true, index: true },
    hash: { type: String, required: true, unique: true },
    embedding: { type: [Number], default: [] },
  },
  { timestamps: true }
);

export const ChatKnowledgeVector = mongoose.model("ChatKnowledgeVector", chatKnowledgeVectorSchema);

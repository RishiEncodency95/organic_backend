import mongoose, { Schema } from "mongoose";

/** Organic Mitra's knowledge read from the Bharat Organic Expo website (modules/chat/chat.website.ts): one passage of a page */
const chatWebPassageSchema = new Schema(
  {
    url: { type: String, default: "" },
    title: { type: String, default: "" },
    text: { type: String, required: true },
    hash: { type: String, required: true, unique: true },
    embedding: { type: [Number], default: [] },
  },
  { timestamps: true }
);

export const ChatWebPassage = mongoose.model("ChatWebPassage", chatWebPassageSchema);

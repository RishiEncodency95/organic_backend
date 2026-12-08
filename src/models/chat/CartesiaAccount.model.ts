import mongoose, { Schema } from "mongoose";

/**
 * Admin → AI Chatbot → Cartesia Keys (28 Nov 2026): Cartesia accounts lined up for Organic Mitra's voice, each with its API key
 * (speaks) and Admin key (reads its credits), both encrypted (calling.secrets). The first one with credits speaks; when
 * its credits run out the next one takes over by itself (cartesiaPool).
 */
const cartesiaAccountSchema = new Schema(
  {
    name: { type: String, trim: true, default: "" },
    apiKey: { type: String, required: true },
    adminKey: { type: String, default: "" },
    // the credits its plan gives a month (Free 20,000, Pro 100,000…): the table's total when Cartesia isn't asked
    planCredits: { type: Number, default: 20000 },
    // its place in the line (lower first)
    order: { type: Number, default: 0 },
    // its credits ran out (or Cartesia refused the key): skipped until its credits are back
    usedUpAt: { type: Date, default: null },
    usedUpWhy: { type: String, default: "" },
    refused: { type: Boolean, default: false },
    // characters this app had it say, by month ("2026-11": 3110)
    spent: { type: Schema.Types.Mixed, default: {} },
    // its balance as Cartesia last gave it (with the Admin key)
    balance: { left: { type: Number }, at: { type: Date } },
    createdBy: { type: String, trim: true },
    updatedBy: { type: String, trim: true },
  },
  { timestamps: true, minimize: false }
);

export const CartesiaAccount = mongoose.model("CartesiaAccount", cartesiaAccountSchema);

import mongoose, { Schema } from "mongoose";

/**
 * Admin → AI Chatbot → Service Keys & Credits: the API keys of Deepgram, Sarvam and ElevenLabs saved from the admin
 * (encrypted, calling.secrets), used instead of the .env's — a new key when credits run out needs no redeploy. One
 * document ("main"); a key not saved here is the .env's.
 */
const serviceKeysSchema = new Schema(
  {
    key: { type: String, default: "main", unique: true },
    // { deepgram?: sealed, sarvam?: sealed, elevenlabs?: sealed }
    keys: { type: Schema.Types.Mixed, default: {} },
    updatedBy: { type: String, trim: true },
  },
  { timestamps: true, minimize: false }
);

export const ServiceKeys = mongoose.model("ServiceKeys", serviceKeysSchema);

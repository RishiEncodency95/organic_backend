import mongoose, { Schema } from "mongoose";

/**
 * AI Calling — the music a caller hears while a transfer connects (admin → Calling Settings → Music while connecting):
 * one file (MP3 or WAV, up to 5 MB), kept here so the server can hand it to Plivo and play it on Organic Mitra's line.
 */
const holdMusicSchema = new Schema(
  {
    key: { type: String, default: "hold", unique: true },
    // What plays: one of the five tunes (calling.holdmusic TUNES), the team's own file ("custom"), or "none"
    choice: { type: String, trim: true },
    name: { type: String, trim: true },
    mime: { type: String, trim: true },
    size: { type: Number },
    data: { type: Buffer },
    updatedBy: { type: String, trim: true },
  },
  { timestamps: true }
);

const HoldMusic = mongoose.model("OrganicHoldMusic", holdMusicSchema);
export default HoldMusic;

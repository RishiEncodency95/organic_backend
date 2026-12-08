/**
 * Organic Mitra's Emotions (admin → AI Training → Emotions) copied from Moksha Voyage's database, where the team imported
 * them for Saumya (there is no file of them anywhere, only that database). Each script is copied with its group,
 * guidance, phrases and level; "Saumya" / "Moksha Voyage" in them become "Organic Mitra" / "Bharat Organic Expo". Then
 * their phrases and embeddings are made as an import in the admin makes them (needs OPENAI_API_KEY).
 *
 *   VOYAGE_MONGODB_URI="<Moksha Voyage's MongoDB URI>" npm run seed:emotions
 *   VOYAGE_MONGODB_URI="…" npm run seed:emotions -- --dry-run      (only says what it would copy)
 *
 * Read-only on Voyage's database. Safe to run again: each group copied from Voyage replaces the group of that name in
 * Bharat's (as a new import of it would); the groups the Bharat team made themselves are left as they are.
 */
import "dotenv/config";
import mongoose from "mongoose";
import { connectDB, disconnectDB } from "../src/config/db";
import { ChatEmotion } from "../src/models/chat/ChatEmotion.model";
import { prepareEmotions } from "../src/modules/chat/chat.emotions";

/** Voyage's names in a line, as Bharat Organic Expo's */
export const asBharat = (text: unknown) =>
  String(text ?? "")
    .replace(/Moksha\s+Voyage/gi, "Bharat Organic Expo")
    .replace(/मोक्ष\s+(?:वॉयेज|वोयाज|वॉयज|वोयेज)/g, "भारत ऑर्गेनिक एक्सपो")
    .replace(/Moksha\s+Sa(?:a)?thi/gi, "Organic Mitra")
    .replace(/मोक्ष\s+साथी/g, "ऑर्गेनिक मित्र")
    .replace(/Saumya/g, "Organic Mitra")
    .replace(/saumya/g, "organic mitra")
    .replace(/सौम्या/g, "ऑर्गेनिक मित्र");

type Source = { kind?: string; group?: string; no?: string; title?: string; phrases?: string[]; hi?: string; en?: string; guide?: string; level?: number; enabled?: boolean; order?: number };

async function main() {
  const dryRun = process.argv.includes("--dry-run");
  const uri = (process.env.VOYAGE_MONGODB_URI || "").trim();
  if (!uri) {
    console.error('Set VOYAGE_MONGODB_URI to Moksha Voyage\'s MongoDB URI: VOYAGE_MONGODB_URI="mongodb+srv://…" npm run seed:emotions');
    process.exit(1);
  }

  const voyage = await mongoose.createConnection(uri, { serverSelectionTimeoutMS: 20000 }).asPromise();
  const rows = (await voyage.collection("chatemotions").find({}).sort({ group: 1, order: 1 }).toArray()) as unknown as Source[];
  await voyage.close();
  const groups = [...new Set(rows.map((r) => String(r.group || "")))];
  console.log(`[seed:emotions] Moksha Voyage (${voyage.name}): ${rows.length} rows in ${groups.length} group(s): ${groups.join(", ") || "none"}`);
  if (!rows.length) {
    console.log("[seed:emotions] Nothing to copy (is that Voyage's database?).");
    return;
  }
  if (dryRun) {
    console.log("[seed:emotions] --dry-run: nothing saved.");
    return;
  }

  await connectDB();
  try {
    const by = "seed:emotions (from Moksha Voyage)";
    const scriptIds: string[] = [];
    for (const group of groups) {
      const mine = rows.filter((r) => String(r.group || "") === group);
      const name = asBharat(group);
      await ChatEmotion.deleteMany({ group: name });
      const docs = await ChatEmotion.insertMany(
        mine.map((r, i) => ({
          kind: r.kind === "guide" ? "guide" : "script",
          group: name,
          no: String(r.no || ""),
          title: asBharat(r.title),
          phrases: (r.phrases || []).map(asBharat),
          hi: asBharat(r.hi),
          en: asBharat(r.en),
          guide: asBharat(r.guide),
          level: Math.min(4, Math.max(1, Number(r.level) || 1)),
          enabled: r.enabled !== false,
          order: Number.isFinite(r.order) ? Number(r.order) : i,
          createdBy: by,
          updatedBy: by,
        }))
      );
      scriptIds.push(...docs.filter((d) => d.kind === "script").map((d) => String(d._id)));
      console.log(`[seed:emotions] "${name}": ${docs.length} saved`);
    }
    try {
      await prepareEmotions(scriptIds);
      console.log(`[seed:emotions] Phrases and embeddings made for ${scriptIds.length} scripts.`);
    } catch (error: any) {
      console.warn(`[seed:emotions] Saved, but embeddings not made (${error?.message}): set OPENAI_API_KEY and run again.`);
    }
    console.log("[seed:emotions] Done. A running server reads them after a restart (or any save in AI Training → Emotions).");
  } finally {
    await disconnectDB();
  }
}

if (require.main === module) {
  main().catch((error) => {
    console.error("[seed:emotions] Failed:", error?.message || error);
    process.exit(1);
  });
}

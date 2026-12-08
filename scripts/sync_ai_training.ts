/**
 * Brings admin → Chatbot → AI Training on this server's database to the state in scripts/data/ai_training.json
 * (run once after deploying, e.g. on Coolify where the live database is separate: `npm run sync:ai-training`, then
 * restart the app so Organic Mitra reloads what she knows):
 * - every instruction, note and file in the export is added, or updated when one with the same title is there; notes
 *   and files get their search passages made again (OpenAI embeddings — needs OPENAI_API_KEY);
 * - the greeting, ending message and contact details are set as in the export.
 * Anything else the team added on this server is left as it is. `--dry` only shows what would change.
 * The export is written from the Bharat Organic Expo website's own pages, with the same fields the admin page saves.
 */
import "dotenv/config";
import fs from "fs";
import path from "path";
import { connectDB, disconnectDB } from "../src/config/db";
import { ChatTraining } from "../src/models/chat/ChatTraining.model";
import { forget, prepare, saveSettings } from "../src/modules/chat/chat.training";

type Item = { kind: "instruction" | "note" | "file"; title: string; content: string; always: boolean; enabled: boolean; file?: Record<string, unknown>; createdBy: string };
type Export = { exportedAt: string; settings: { greeting: unknown; ending: unknown; contact: unknown }; items: Item[] };

const SOURCE = path.join(__dirname, "data", "ai_training.json");
// Earlier instructions that the export replaces under another title, and would contradict it
const REPLACED: string[] = [];
const DRY = process.argv.includes("--dry");

const main = async () => {
  const data: Export = JSON.parse(fs.readFileSync(SOURCE, "utf8"));
  await connectDB();
  let added = 0;
  let updated = 0;
  let same = 0;
  for (const it of data.items) {
    const existing = await ChatTraining.findOne({ kind: it.kind, title: it.title });
    const changed = !existing || existing.content !== it.content || Boolean(existing.always) !== it.always || existing.enabled !== it.enabled;
    if (!changed) {
      same++;
      continue;
    }
    console.log(`${existing ? "update" : "add   "}  ${it.kind.padEnd(11)} ${it.title}`);
    if (DRY) continue;
    const item = existing || new ChatTraining({ kind: it.kind, createdBy: it.createdBy || "AI Training sync" });
    item.set({ title: it.title, content: it.content, always: it.always, enabled: it.enabled, updatedBy: "AI Training sync", ...(it.file ? { file: it.file } : {}) });
    await prepare(item);
    await item.save();
    if (existing) updated++;
    else added++;
  }
  const replaced = REPLACED.length ? await ChatTraining.find({ kind: "instruction", title: { $in: REPLACED } }).select("title").lean() : [];
  for (const r of replaced) console.log(`remove  instruction ${r.title}`);
  if (!DRY && replaced.length) await ChatTraining.deleteMany({ _id: { $in: replaced.map((r) => r._id) } });
  if (!DRY) await saveSettings(data.settings, "AI Training sync");
  forget();
  console.log(
    `${DRY ? "Would change" : "Done"}: ${added} added, ${updated} updated, ${same} already the same, ${replaced.length} old instructions removed; greeting, ending and contact ${DRY ? "would be" : ""} set (export of ${data.exportedAt}).`
  );
  await disconnectDB();
};

main().catch(async (error) => {
  console.error("AI Training sync failed:", error);
  await disconnectDB().catch(() => {});
  process.exit(1);
});

import crypto from "crypto";
import mammoth from "mammoth";
import { ChatTraining, ChatTrainingSettings } from "../../models/chat/ChatTraining.model";
import { ChatWebPassage } from "../../models/chat/ChatWebPassage.model";
import { getOpenAI } from "../chatbot/chatbot.service";
import { logger } from "../../utils/logger";
import { CONTACT, SITE } from "./chat.prompt";
import { BUILT_IN_WARNINGS, setSavedWarnings, WARNING_FIELDS, warningLines, type WarningLines } from "./chat.warnings";

// pdf-parse has no type definitions (same import as chatbot.service)
// eslint-disable-next-line @typescript-eslint/no-require-imports
const pdfParse = require("pdf-parse");

/*
 * Admin → Chatbot → AI Training: what the team teaches Organic Mitra, and her greeting / ending / contact details. Nothing
 * here retrains the model: instructions and "always" notes go into Organic Mitra's rules with every reply, and the other notes
 * and files are split into passages; the passages closest to the visitor's question (by embeddings) go with it.
 */

export const MAX_TEXT_CHARS = 300_000; // about 100 pages: more is cut
export const MAX_RULES_CHARS = 26000; // everything that goes into the rules with every reply (the Master's rules, the service list and the brain folder's paste-ready instructions need ~22,000)
const CHUNK_CHARS = 900;
const MAX_CHUNKS = 340;
export const EMBEDDING_MODEL = "text-embedding-3-small";
export const EMBEDDING_SIZE = 512;
const MIN_SCORE = 0.3; // passages less related than this are not given to Organic Mitra
const BRAND = "Bharat Organic Expo";

/* ── Reading an uploaded file ── */
const FILE_TYPES: Record<string, "pdf" | "docx" | "text"> = {
  "application/pdf": "pdf",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": "docx",
  "text/plain": "text",
  "text/markdown": "text",
  "text/csv": "text",
};
const EXT_TYPES: Record<string, "pdf" | "docx" | "text"> = { pdf: "pdf", docx: "docx", txt: "text", md: "text", csv: "text" };
export const typeOf = (file: { mimetype: string; originalname?: string }) =>
  FILE_TYPES[file.mimetype] || EXT_TYPES[(file.originalname || "").toLowerCase().split(".").pop() || ""];

const tidy = (text: string) =>
  String(text || "")
    .replace(/\r/g, "")
    .replace(/[ \t]+/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();

/** The text of a PDF, Word (.docx) or text file */
export const readFile = async (file: { buffer: Buffer; mimetype: string; originalname: string }): Promise<{ text: string; pages?: number } | null> => {
  const type = typeOf(file);
  if (type === "pdf") {
    const result = await pdfParse(file.buffer);
    return { text: tidy(result.text), pages: result.numpages };
  }
  if (type === "docx") return { text: tidy((await mammoth.extractRawText({ buffer: file.buffer })).value) };
  if (type === "text") return { text: tidy(file.buffer.toString("utf8")) };
  return null;
};

/* ── Passages ── */
// Paragraphs joined up to CHUNK_CHARS; a longer paragraph is cut at sentence ends
export const toChunks = (text: string): string[] => {
  const parts = tidy(text)
    .split(/\n\s*\n|\n(?=[-•*\d]+[.)]?\s)/)
    .flatMap((paragraph) =>
      paragraph.length <= CHUNK_CHARS ? [paragraph] : paragraph.match(new RegExp(`[^]{1,${CHUNK_CHARS}}(?=[.!?।]\\s|$)[.!?।]?|[^]{1,${CHUNK_CHARS}}`, "g")) || []
    )
    .map((part) => part.replace(/\s+/g, " ").trim())
    .filter(Boolean);
  const chunks: string[] = [];
  let current = "";
  for (const part of parts) {
    if (current && current.length + part.length + 1 > CHUNK_CHARS) {
      chunks.push(current);
      current = "";
    }
    current += `${current ? "\n" : ""}${part}`;
  }
  if (current.trim().length > 20) chunks.push(current);
  return chunks.slice(0, MAX_CHUNKS);
};

/* A visitor's question as an embedding, made once per question text and kept (the most recent QUERY_CACHE): the AI
   Training search and the approved answers' match (chatbot.answers) use the same one, so a message costs one embedding,
   and a question asked again costs none */
const QUERY_CACHE = 500;
const queries = new Map<string, Promise<number[]>>();
export const embedQuery = (question: string): Promise<number[]> => {
  const text = question.slice(0, 1000);
  const known = queries.get(text);
  if (known) {
    // Most recently used last
    queries.delete(text);
    queries.set(text, known);
    return known;
  }
  const made = embed([text]).then(([vector]) => vector);
  queries.set(text, made);
  // A failed one is made again next time
  made.catch(() => queries.delete(text));
  if (queries.size > QUERY_CACHE) queries.delete(queries.keys().next().value as string);
  return made;
};

export const embed = async (texts: string[]): Promise<number[][]> => {
  const client = getOpenAI();
  if (!client) throw new Error("No OpenAI key is configured, so this can't be learned yet");
  const out: number[][] = [];
  for (let i = 0; i < texts.length; i += 64) {
    const res = await client.embeddings.create({ model: EMBEDDING_MODEL, input: texts.slice(i, i + 64), dimensions: EMBEDDING_SIZE });
    res.data.sort((a, b) => a.index - b.index).forEach((d) => out.push(d.embedding));
  }
  return out;
};

const hashOf = (item: { title?: string; content?: string }) => crypto.createHash("sha1").update(`${item.title}\n${item.content}`).digest("hex");
const needsChunks = (item: { kind: string; always?: boolean }) => item.kind !== "instruction" && !item.always;

type TrainingDoc = InstanceType<typeof ChatTraining>;

/** Makes the item's passages when they are missing or out of date (the caller saves the item) */
export const prepare = async (item: TrainingDoc) => {
  if (!needsChunks(item)) return item;
  const hash = hashOf(item);
  if (item.chunksHash === hash && item.chunks?.length) return item;
  const chunks = toChunks(item.content);
  if (!chunks.length) {
    item.set({ chunks: [], chunksHash: hash });
    return item;
  }
  // The title goes with each passage, so a search for the topic finds them
  const vectors = await embed(chunks.map((text) => `${item.title}\n${text}`));
  item.set({ chunks: chunks.map((text, i) => ({ text, embedding: vectors[i] })), chunksHash: hash });
  return item;
};

/* ── Greeting, ending and contact details ── */
export type GreetingLines = { title: string; chat: string; call: string; again: string; callAgain: string };
export type ContactDetails = { phones: string[]; emails: string[]; whatsapp: string; address: string; hours: string; website: string };

// The opening lines and the closing, from Organic Mitra's manual (v2.0: SC01 and SC53); {name} is their name
const BUILT_IN_GREETING: Record<"en" | "hi", GreetingLines> = {
  en: {
    title: "Namo Gange Namaskar 🙏",
    chat: "I'm Organic Mitra, your assistant for Bharat Organic Expo 2027. A warm welcome to you.",
    call: "Namo Gange Namaskar. I'm Organic Mitra. I welcome you on behalf of Bharat Organic Expo. What may I call you?",
    again: "Namo Gange Namaskar, {name} ji. Welcome back. What can I help you with today?",
    callAgain: "Namo Gange Namaskar, {name} ji. Welcome back. What can I help you with today?",
  },
  hi: {
    title: "नमो गंगे नमस्कार 🙏",
    chat: "मैं ऑर्गेनिक मित्र हूँ, भारत ऑर्गेनिक एक्सपो 2027 की सहायक। आपका हार्दिक स्वागत है।",
    call: "नमो गंगे नमस्कार। मैं ऑर्गेनिक मित्र हूँ। भारत ऑर्गेनिक एक्सपो की ओर से आपका स्वागत करती हूँ। आपको किस नाम से बुलाऊँ?",
    again: "नमो गंगे नमस्कार, {name} जी। आपका पुनः स्वागत है। आज किस बारे में सहायता चाहिए?",
    callAgain: "नमो गंगे नमस्कार, {name} जी। आपका पुनः स्वागत है। आज किस बारे में सहायता चाहिए?",
  },
};
// The closing line (the same shape as the chatbot this one was copied from; worded for the expo)
const BUILT_IN_ENDING = {
  en: "Thank you for connecting with Bharat Organic Expo. We look forward to welcoming you at Bharat Mandapam, New Delhi. Feel free to contact us whenever you need assistance. Namo Gange Namaskar.",
  hi: "भारत ऑर्गेनिक एक्सपो से जुड़ने के लिए धन्यवाद। भारत मंडपम, नई दिल्ली में आपका स्वागत करने की प्रतीक्षा रहेगी। आवश्यकता होने पर बेझिझक संपर्क कीजिएगा। नमो गंगे नमस्कार।",
};

/** The ending with their name for {name}; without a name: "धन्यवाद जी।" / "Thank you." */
export const endingFor = (line: string, name?: string) =>
  (name?.trim()
    ? line.split("{name}").join(name.trim())
    : line
        .replace(/,?\s*\{name\}\s*(?=जी)/gu, " ")
        .replace(/,?\s*\{name\}\s*ji\b/giu, "")
        .replace(/\{name\}/g, "")
  )
    .replace(/\s{2,}/g, " ")
    .trim();
const defaultContact = (): ContactDetails => ({
  phones: [`${CONTACT.helpline} (expo helpline, call / WhatsApp)`, `${CONTACT.conferencePhone} (Arogya Sangoshthi conference)`],
  emails: [CONTACT.email],
  whatsapp: CONTACT.helpline,
  address: "Namo Gange Wellness Pvt. Ltd., 12/29, Site II Industrial Area, Loni Road, Mohan Nagar, Ghaziabad – 201007, Uttar Pradesh",
  hours: "Monday – Saturday, 9:00 AM – 6:00 PM (Sunday closed)",
  website: SITE,
});

type SavedSettings = {
  greeting?: Record<"en" | "hi", GreetingLines>;
  ending?: { en: string; hi: string };
  contact?: ContactDetails;
  // AI Training → Warning messages (chat.warnings)
  warnings?: Record<"en" | "hi", WarningLines>;
  updatedBy?: string;
  updatedAt?: Date;
};
let current: SavedSettings | null = null;
const loadSettings = async () => {
  current = ((await ChatTrainingSettings.findOne({ key: "main" }).lean()) as SavedSettings | null) || {};
  // The warnings' words, for the code that says them and counts them (chat.warnings)
  setSavedWarnings(current.warnings);
  return current;
};

/** The team's warning lines read (once, after a start) before rules that quote them are written — the phone rules */
export const loadWarnings = async () => {
  if (!current) await loadSettings().catch(() => null);
};

/** For the admin and the website: what is in use now, the built-in defaults, and which parts the team saved */
export const getSettings = async () => {
  const saved = current || (await loadSettings());
  return {
    greeting: {
      en: { ...BUILT_IN_GREETING.en, ...(saved.greeting?.en || {}) },
      hi: { ...BUILT_IN_GREETING.hi, ...(saved.greeting?.hi || {}) },
    },
    ending: { ...BUILT_IN_ENDING, ...(saved.ending || {}) },
    contact: saved.contact || defaultContact(),
    warnings: warningLines(),
    defaults: { greeting: BUILT_IN_GREETING, ending: BUILT_IN_ENDING, contact: defaultContact(), warnings: BUILT_IN_WARNINGS },
    saved: { greeting: Boolean(saved.greeting), ending: Boolean(saved.ending), contact: Boolean(saved.contact), warnings: Boolean(saved.warnings) },
    updatedBy: saved.updatedBy,
    updatedAt: saved.updatedAt,
  };
};

const line = (value: unknown, max = 600) => (typeof value === "string" ? value.trim().slice(0, max) : "");
const list = (value: unknown, max: number) => (Array.isArray(value) ? value.map((v) => line(v, 120)).filter(Boolean).slice(0, max) : []);
const GREETING_FIELDS: (keyof GreetingLines)[] = ["title", "chat", "call", "again", "callAgain"];

/** Saves the parts given; null for a part puts it back to the built-in one */
export const saveSettings = async (patch: { greeting?: unknown; ending?: unknown; contact?: unknown; warnings?: unknown }, updatedBy: string) => {
  const set: Record<string, unknown> = { updatedBy };
  const unset: Record<string, 1> = {};
  if (patch.greeting !== undefined) {
    if (patch.greeting === null) unset.greeting = 1;
    else {
      const g = patch.greeting as Record<string, Record<string, unknown>>;
      set.greeting = Object.fromEntries(
        (["en", "hi"] as const).map((lang) => [lang, Object.fromEntries(GREETING_FIELDS.map((f) => [f, line(g?.[lang]?.[f]) || BUILT_IN_GREETING[lang][f]]))])
      );
    }
  }
  if (patch.ending !== undefined) {
    if (patch.ending === null) unset.ending = 1;
    else {
      const e = patch.ending as Record<string, unknown>;
      set.ending = { en: line(e?.en) || BUILT_IN_ENDING.en, hi: line(e?.hi) || BUILT_IN_ENDING.hi };
    }
  }
  // Warning messages: each line as written, an empty one back to the built-in line (a long line is kept whole: 1200)
  if (patch.warnings !== undefined) {
    if (patch.warnings === null) unset.warnings = 1;
    else {
      const w = patch.warnings as Record<string, Record<string, unknown>>;
      set.warnings = Object.fromEntries(
        (["en", "hi"] as const).map((lang) => [lang, Object.fromEntries(WARNING_FIELDS.map((f) => [f, line(w?.[lang]?.[f], 1200) || BUILT_IN_WARNINGS[lang][f]]))])
      );
    }
  }
  if (patch.contact !== undefined) {
    if (patch.contact === null) unset.contact = 1;
    else {
      const c = (patch.contact || {}) as Record<string, unknown>;
      set.contact = { phones: list(c.phones, 6), emails: list(c.emails, 6), whatsapp: line(c.whatsapp, 40), address: line(c.address, 400), hours: line(c.hours, 200), website: line(c.website, 200) };
    }
  }
  await ChatTrainingSettings.findOneAndUpdate({ key: "main" }, { $set: set, ...(Object.keys(unset).length ? { $unset: unset } : {}) }, { upsert: true });
  await loadSettings();
  forget();
  return getSettings();
};

const contactRules = (c?: ContactDetails) => {
  if (!c) return "";
  const parts = [
    c.phones?.length ? `Phone: ${c.phones.join(", ")}` : "",
    c.emails?.length ? `Email: ${c.emails.join(", ")}` : "",
    c.whatsapp ? `WhatsApp: ${c.whatsapp}` : "",
    c.address ? `Address: ${c.address}` : "",
    c.hours ? `Working hours: ${c.hours}` : "",
    c.website ? `Website: ${c.website}` : "",
  ].filter(Boolean);
  return parts.length ? `CONTACT DETAILS FROM THE ${BRAND.toUpperCase()} TEAM (official and current: when someone asks how to reach us, give exactly these):\n${parts.join("\n")}` : "";
};

/* ── In Organic Mitra's rules ── */
let rulesCache: { at: number; text: string } | null = null;
let index: { url: string; title: string; text: string; vector: Float32Array; norm: number }[] | null = null;
const RULES_CACHE_MS = 30_000;

/** After a change: the rules and the search use it from the next message */
export const forget = () => {
  rulesCache = null;
  index = null;
};

const clip = (text: string, room: number) => (text.length <= room ? text : `${text.slice(0, Math.max(0, room - 1))}…`);

/** The team's instructions, always-known notes, ending message and contact details ("" when there are none) */
export const rulesText = async (): Promise<string> => {
  if (rulesCache && Date.now() - rulesCache.at < RULES_CACHE_MS) return rulesCache.text;
  const items = await ChatTraining.find({ enabled: true, $or: [{ kind: "instruction" }, { always: true }] })
    .sort({ createdAt: 1 })
    .select("kind title content")
    .lean();
  let room = MAX_RULES_CHARS;
  const take = (item: { title?: string; content?: string }) => {
    const kept = clip(`- ${item.title ? `${item.title}: ` : ""}${String(item.content).replace(/\s*\n\s*/g, " ").trim()}`, room);
    room -= kept.length + 1;
    return room > 0 ? kept : "";
  };
  const rules = items.filter((i) => i.kind === "instruction").map(take).filter(Boolean);
  const facts = items.filter((i) => i.kind !== "instruction").map(take).filter(Boolean);
  const saved = current || (await loadSettings());
  // Organic Mitra's manual (SC53): the closing, the closing after grief, and when they don't want to talk further
  const close = { ...BUILT_IN_ENDING, ...(saved.ending || {}) };
  const ending = [
    `ENDING: when the visitor is finished ("thanks, that's all", "bye", "bas itna hi"), or says no to your asking whether they need anything else ("nahi", "bas", "kuch nahi", "no"; a bare "no" after anything else, such as an answer you gave, is NOT a goodbye: ask what they mean), reply with exactly this, in their language (and nothing more), {name} being their first name (without a name: "धन्यवाद जी।" / "Thank you."):\nEnglish: ${close.en}\nHindi / Hinglish: ${close.hi}`,
    `- After a conversation about a death or a hard time, close instead with: "हमारी संवेदना आपके साथ है, {name} जी। अगला कदम [the next step really agreed] रहेगा। नमो गंगे नमस्कार।" (no next step agreed: leave that sentence out).`,
    `- If they don't want to talk any further: "जी {name} जी। धन्यवाद। नमो गंगे नमस्कार।"`,
    `- In a safety crisis (danger, self-harm, a medical emergency) never close the conversation with a goodbye: first guide them to real help.`,
  ].join("\n");
  const text = [
    rules.length
      ? `INSTRUCTIONS FROM THE ${BRAND.toUpperCase()} TEAM (follow these; where they differ from the rules above, these win, but never invent facts, keep the rules on abuse, and say a line of sorrow only ONCE for a loss — in the reply where they first tell you of it, never again when the same death comes up later. Pre-booking is the one exception: there KNOWLEDGE → PRE-BOOKING and the Pre-Booking Master win over these, the team's decision of 5 Dec 2026):\n${rules.join("\n")}`
      : "",
    facts.length
      ? `FACTS FROM THE ${BRAND.toUpperCase()} TEAM (true and current: use them when they help; on pre-booking, where one differs from KNOWLEDGE → PRE-BOOKING or the Pre-Booking Master, those win):\n${facts.join("\n")}`
      : "",
    contactRules(saved.contact),
    ending,
  ]
    .filter(Boolean)
    .join("\n\n");
  rulesCache = { at: Date.now(), text };
  return text;
};

// The team's notes and files, and the pages Organic Mitra read from the website (chat.website)
const loadIndex = async () => {
  const [items, pages] = await Promise.all([
    ChatTraining.find({ enabled: true, kind: { $ne: "instruction" }, always: { $ne: true } }).select("title chunks").lean(),
    ChatWebPassage.find().select("url title text embedding").lean(),
  ]);
  const toEntry = (url: string, title: string, text: string, embedding: number[]) => ({
    url,
    title,
    text,
    vector: Float32Array.from(embedding),
    norm: Math.sqrt(embedding.reduce((sum, v) => sum + v * v, 0)) || 1,
  });
  index = [
    ...items.flatMap((item) => (item.chunks || []).filter((c) => c.embedding?.length).map((c) => toEntry("", item.title || `${BRAND} team notes`, c.text, c.embedding))),
    ...pages.filter((p) => p.embedding?.length).map((p) => toEntry(p.url || "", p.title || "Bharat Organic Expo website", p.text, p.embedding)),
  ];
  return index;
};

/** Loads the passages in the background at start, so the first search (a question in a call) doesn't wait for them */
export const warmPassages = () => {
  if (!index) loadIndex().catch((error) => logger.warn(`Organic Mitra training passages not loaded at start: ${error?.message}`));
};

/** How many passages Organic Mitra can search from the team's notes and files */
export const passageCount = async () => (index || (await loadIndex())).filter((p) => !p.url).length;

/** The team's passages closest to the question */
export const search = async (question: string, limit = 5): Promise<{ url: string; title: string; text: string; score: number }[]> => {
  // No question (a call's opening brief): nothing to look for, so the passages aren't loaded (slow on a cold start)
  if (!question.trim()) return [];
  const items = index || (await loadIndex());
  if (!items.length) return [];
  const query = await embedQuery(question);
  const queryNorm = Math.sqrt(query.reduce((sum, v) => sum + v * v, 0)) || 1;
  return items
    .map((item) => {
      let dot = 0;
      for (let i = 0; i < query.length; i++) dot += query[i] * item.vector[i];
      return { url: item.url, title: item.title, text: item.text, score: dot / (queryNorm * item.norm) };
    })
    .filter((p) => p.score >= MIN_SCORE)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit);
};

/** What goes with a visitor's message: the team's rules, and the passages related to it */
export const contextFor = async (question: string) => {
  try {
    const [rules, passages] = await Promise.all([rulesText(), search(question)]);
    return { rules, passages };
  } catch (error: any) {
    logger.warn(`Organic Mitra training context unavailable: ${error?.message}`);
    return { rules: "", passages: [] };
  }
};

/** Re-makes any missing passages (e.g. after the OpenAI key was added) */
export const reembedAll = async () => {
  const items = await ChatTraining.find({ kind: { $ne: "instruction" }, always: { $ne: true } });
  let embedded = 0;
  for (const item of items) {
    const before = item.chunksHash;
    await prepare(item);
    if (item.chunksHash !== before || item.isModified("chunks")) {
      await item.save();
      embedded += 1;
    }
  }
  forget();
  return { passages: await passageCount(), embedded };
};

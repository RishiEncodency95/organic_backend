/*
 * Admin → AI Training → Emotions (25 Nov 2026): the team's scripts for feelings — "मैं बहुत परेशान हूँ", a loss,
 * loneliness, "जीने का मन नहीं करता" — pasted from their documents. None of them is in Organic Mitra's rules (which stay
 * short and cached, so she answers fast): the one or two closest in meaning to the visitor's words are given to her
 * with that reply only, found with the same embedding as the knowledge search (made once per message, cached), so
 * a reply doesn't wait for them. Her safety rules for self-harm stay in her rules always (chat.prompt).
 */
import crypto from "crypto";
import { Request, Response } from "express";
import asyncHandler from "../../utils/asyncHandler";
import { ApiError } from "../../utils/ApiError";
import { ApiResponse } from "../../utils/ApiResponse";
import { logger } from "../../utils/logger";
import { ChatEmotion } from "../../models/chat/ChatEmotion.model";
import { embed, embedQuery } from "./chat.training";
import { getOpenAI } from "../chatbot/chatbot.service";
import { env } from "../../config/env";
import { adminName } from "./inbox.controller";

/* ── Reading a document: "01  मैं बहुत परेशान हूँ" / "Hindi | …" / "English | …" ── */

export type ParsedScript = { no: string; title: string; hi: string; en: string; level: number };
export type ParsedGroup = { group: string; guide: string; scripts: ParsedScript[] };

const HEADING = /^(\d{1,2}(?:\s*[–-]\s*\d{1,2})?)[.)]?\s+(.{2,160})$/;
const HINDI = /^(?:hindi|हिंदी|हिन्दी)\s*[|:–-]\s*(.+)$/i;
const ENGLISH = /^(?:english|अंग्रेज़ी|अंग्रेजी)\s*[|:–-]\s*(.+)$/i;

/** How serious a script is, from its words: immediate danger (112), self-harm, persistent (a professional), general */
const levelOf = (text: string) =>
  /\b112\b|emergency department|तत्काल आत्महत्या|immediate safety/i.test(text)
    ? 4
    : /खुद को नुकसान|जीवन समाप्त|आत्महत्या|harm(?:ing)? yourself|ending your life|suicid/i.test(text)
      ? 3
      : /विशेषज्ञ|professional|डिप्रेशन|depress/i.test(text)
        ? 2
        : 1;

export const parseEmotions = (raw: string): ParsedGroup => {
  const lines = String(raw || "")
    .replace(/\r/g, "")
    .split("\n")
    .map((l) => l.replace(/[\t ]+/g, " ").trim())
    .filter((l) => l && !/^[\s•·-]*$/.test(l));
  const group = (lines[0] || "Emotions").slice(0, 120);
  const scripts: ParsedScript[] = [];
  const guide: string[] = [];
  let block: { no: string; title: string; hi: string; en: string; other: string[] } | null = null;
  const close = () => {
    if (!block) return;
    if (block.hi || block.en) {
      const all = `${block.title} ${block.hi} ${block.en}`;
      scripts.push({ no: block.no, title: block.title.slice(0, 160), hi: block.hi.slice(0, 1500), en: block.en.slice(0, 1500), level: levelOf(all) });
    } else guide.push([`${block.no} ${block.title}`, ...block.other].join("\n"));
    block = null;
  };
  for (const line of lines.slice(1)) {
    const heading = HEADING.exec(line);
    const hi = HINDI.exec(line);
    const en = ENGLISH.exec(line);
    if (heading && !hi && !en) {
      close();
      block = { no: heading[1].replace(/\s+/g, ""), title: heading[2].trim(), hi: "", en: "", other: [] };
    } else if (block && hi) block.hi = hi[1].trim();
    else if (block && en) block.en = en[1].trim();
    else if (block) block.other.push(line);
    // (before the first numbered part: the document's subtitle and purpose)
    else guide.push(line);
  }
  close();
  return { group, guide: guide.join("\n").slice(0, 4000), scripts };
};

/* ── Matching ── */

type Entry = { id: string; group: string; title: string; hi: string; en: string; level: number; vectors: Float32Array[]; norms: number[] };
let index: { entries: Entry[]; guides: Map<string, string> } | null = null;
let loading: Promise<{ entries: Entry[]; guides: Map<string, string> }> | null = null;
export const forgetEmotions = () => {
  index = null;
  loading = null;
  void loadIndex().catch(() => undefined);
};
/** Whether any script is saved (known once loaded: loaded at start and after every change) */
export const haveEmotions = () => Boolean(index?.entries.length);

export const loadIndex = () =>
  (loading ||= (async () => {
    const docs = await ChatEmotion.find({ enabled: true }).select("+vectors kind group title hi en level guide").lean<any[]>();
    const entries: Entry[] = docs
      .filter((d) => d.kind !== "guide" && Array.isArray(d.vectors) && d.vectors.length)
      .map((d) => {
        const vectors = (d.vectors as number[][]).map((v) => Float32Array.from(v));
        return {
          id: String(d._id),
          group: d.group,
          title: d.title,
          hi: d.hi,
          en: d.en,
          level: d.level || 1,
          vectors,
          norms: vectors.map((v) => Math.sqrt(v.reduce((s, x) => s + x * x, 0)) || 1),
        };
      });
    const guides = new Map<string, string>(docs.filter((d) => d.kind === "guide" && d.guide).map((d) => [d.group, d.guide]));
    index = { entries, guides };
    return index;
  })().catch((error) => {
    loading = null;
    throw error;
  }));

/* Closer than this (cosine, text-embedding-3-small) is the same feeling; a script is given only then. Measured 25 Nov
   2026 with each script's phrases: "mann bahut udaas hai", "papa nahi rahe", "jeene ka mann nahi karta" 0.77–0.89;
   "asthi visarjan ka rate", "cremation booking", "thank you", "ambulance chahiye" 0.33–0.46 */
const MIN_SCORE = 0.6;
const MAX_SCRIPTS = 2;
/* Their own words of not wanting to live, ending their life or harming themselves: only then a script that asks about it
   (level 3–4) is given (28 Nov 2026: "डिप्रेस्ड हूँ" … "सो नहीं पा रहा" was asked straight away about ending their life) */
export const SELF_HARM_WORDS =
  /suicid|khudkushi|aatmahatya|atmahatya|आत्महत्या|ख़ुदकुशी|खुदकुशी|kill\s+myself|end\s+my\s+life|want\s+to\s+die|no\s+reason\s+to\s+live|marna\s+chah|mar\s+ja(?:u|un|ana|aana)\b|jeene\s+ka\s+man|jine\s+ka\s+man|jeena\s+nahi|zindagi\s+se\s+thak|jindagi\s+se\s+thak|khud\s+ko\s+(?:nuksan|nuksaan|khatam|khatm)|kya\s+fayda\s+jeene|jaan\s+de\s+du|मरना\s+चाह|मर\s+जा(?:ऊँ|ऊं|ना)|मर\s+जाना|जीने\s+का\s+मन|जीना\s+नहीं|ज़िंदगी\s+से\s+थक|जिंदगी\s+से\s+थक|खुद\s+को\s+(?:नुकसान|ख़त्म|खत्म)|जान\s+दे\s+दूँ|जान\s+दे\s+दूं|जीने\s+का\s+(?:क्या\s+)?(?:फ़ायदा|फायदा)|सब\s+(?:ख़त्म|खत्म)\s+कर\s+दूँ/iu;

/**
 * The team's script(s) for the feeling in these words, as a note for her reply, or "" (none close enough, or none
 * saved: then no embedding is asked for at all). `meaningOf`: the words whose embedding is being made already.
 */
export const emotionsFor = async (said: string, meaningOf?: string): Promise<string> => {
  const text = String(said || "").trim();
  // ("haan", "ok", a number: no feeling to look for)
  if (text.replace(/[\d\s.,!?।]/g, "").length < 6) return "";
  const { entries, guides } = index || (await loadIndex());
  if (!entries.length) return "";
  const q = await embedQuery(meaningOf || text);
  const qNorm = Math.sqrt(q.reduce((s, x) => s + x * x, 0)) || 1;
  const found = entries
    .map((e) => {
      let best = 0;
      e.vectors.forEach((v, i) => {
        let dot = 0;
        for (let k = 0; k < q.length; k++) dot += q[k] * v[k];
        best = Math.max(best, dot / (qNorm * e.norms[i]));
      });
      return { e, score: best };
    })
    .filter((m) => m.score >= MIN_SCORE)
    // (a script asking about self-harm: only when their words speak of it)
    .filter((m) => m.e.level < 3 || SELF_HARM_WORDS.test(text))
    .sort((a, b) => b.score - a.score)
    .slice(0, MAX_SCRIPTS);
  if (!found.length) return "";
  const groups = [...new Set(found.map((m) => m.e.group))];
  const guide = groups
    .map((g) => guides.get(g))
    .filter(Boolean)
    .join("\n")
    .slice(0, 900);
  return [
    `FEELINGS — the Bharat Organic Expo team's script for what the visitor may be feeling (from "${groups.join('", "')}"). Only if THIS message really expresses it: let your reply follow it, in their language and in your own natural, gentle words (never read out mechanically), with their name for {name} ("जी" after it; without a name, leave it out), then carry on helping as your rules say. Anything about harming themselves follows your EMOTIONAL SUPPORT rules at once (112, Tele-MANAS 14416). Not what they mean: ignore this.`,
    ...found.map(({ e }) => `• "${e.title}" (level ${e.level} of 4) — Hindi: ${e.hi || "-"} | English: ${e.en || "-"}`),
    guide ? `The team's guidance for these: ${guide}` : "",
  ]
    .filter(Boolean)
    .join("\n");
};

/* ── Saving ── */

const wordingsOf = (d: { title?: string; phrases?: string[]; en?: string; hi?: string }) =>
  [d.title, ...(d.phrases || []), d.en || d.hi].map((t) => String(t || "").trim()).filter(Boolean).slice(0, 12);
const hashOf = (wordings: string[]) => crypto.createHash("sha1").update(wordings.join("\n")).digest("hex");

/**
 * How visitors say each feeling, written once when a script is saved: 2 in Hinglish (Roman letters), 2 in Hindi, 1 in
 * English. Without them a message typed in Hinglish ("mann bahut udaas hai") came only 0.35 close to the Devanagari
 * script and was missed; with them, 0.77–0.89 (25 Nov 2026). [] each when they can't be written now.
 */
const suggestPhrases = async (scripts: { title: string; en: string }[]): Promise<string[][]> => {
  const client = getOpenAI();
  if (!client || !scripts.length) return scripts.map(() => []);
  try {
    const res = await client.chat.completions.create(
      {
        model: env.OPENAI_MODEL,
        temperature: 0.4,
        max_completion_tokens: 2500,
        response_format: { type: "json_object" },
        messages: [
          {
            role: "system",
            content:
              'For each numbered situation, write 5 short messages (3 to 8 words) a website visitor in India might type when they feel this: 2 in Hinglish (Hindi in Roman letters, e.g. "mann bahut udaas hai"), 2 in Hindi (Devanagari), 1 in English. Everyday words, as people really type. Return JSON {"situations": [{"n": 1, "phrases": ["…", "…", "…", "…", "…"]}, …]}: one object per situation, n = its number.',
          },
          { role: "user", content: scripts.map((s, i) => `${i + 1}. ${s.title}${s.en ? ` (what she answers: ${s.en.slice(0, 160)})` : ""}`).join(String.fromCharCode(10)) },
        ],
      },
      { timeout: 40_000 }
    );
    const found = (JSON.parse(res.choices[0]?.message?.content || "{}") as { situations?: { n?: unknown; phrases?: unknown }[] }).situations || [];
    return scripts.map((_, i) => phrasesOf((found.find((x) => Number(x?.n) === i + 1) || found[i])?.phrases).slice(0, 6));
  } catch (error: any) {
    logger.warn(`Organic Mitra emotions: the phrases couldn't be written: ${error?.message}`);
    return scripts.map(() => []);
  }
};

/** Phrases for the scripts that have fewer than 3 (written once, kept with them; the team can change them) */
const fillPhrases = async (ids: string[]) => {
  const docs = await ChatEmotion.find({ _id: { $in: ids }, kind: "script" }).select("title en phrases").lean<any[]>();
  const todo = docs.filter((d) => (d.phrases || []).length < 3);
  if (!todo.length) return;
  const lists = await suggestPhrases(todo.map((d) => ({ title: d.title, en: d.en })));
  await Promise.all(
    todo.map((d, i) =>
      lists[i].length ? ChatEmotion.updateOne({ _id: d._id }, { $set: { phrases: [...new Set([...(d.phrases || []), ...lists[i]])].slice(0, 10) } }) : null
    )
  );
};

/** The embeddings of the scripts whose wording changed (all at once, one request) */
const embedScripts = async (ids: string[]) => {
  const docs = await ChatEmotion.find({ _id: { $in: ids }, kind: "script" }).select("+vectorsHash title phrases en hi").lean<any[]>();
  const todo = docs.map((d) => ({ d, wordings: wordingsOf(d) })).filter(({ d, wordings }) => d.vectorsHash !== hashOf(wordings));
  if (!todo.length) return;
  const vectors = await embed(todo.flatMap((t) => t.wordings));
  let at = 0;
  for (const { d, wordings } of todo) {
    const mine = vectors.slice(at, at + wordings.length);
    at += wordings.length;
    await ChatEmotion.updateOne({ _id: d._id }, { $set: { vectors: mine, vectorsHash: hashOf(wordings) } });
  }
};

/** Phrases and embeddings for scripts saved outside the admin (scripts/seed_emotions_from_voyage.ts), as an import makes them */
export const prepareEmotions = async (ids: string[]) => {
  await fillPhrases(ids);
  await embedScripts(ids);
};

const str = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");
const phrasesOf = (v: unknown) =>
  (Array.isArray(v) ? v : typeof v === "string" ? v.split(/\n|,/) : [])
    .map((p) => String(p).trim())
    .filter(Boolean)
    .slice(0, 10)
    .map((p) => p.slice(0, 160));

/* ── Admin ── */

// GET /api/admin/chats/training/emotions — the groups, each with its guidance and scripts
export const listEmotions = asyncHandler(async (_req: Request, res: Response) => {
  const docs = await ChatEmotion.find().sort({ group: 1, order: 1, createdAt: 1 }).lean<any[]>();
  type Group = { group: string; guide: string; guideId?: string; scripts: any[] };
  const groups = new Map<string, Group>();
  for (const d of docs) {
    const g: Group = groups.get(d.group) || { group: String(d.group), guide: "", scripts: [] };
    if (d.kind === "guide") {
      g.guide = d.guide;
      g.guideId = String(d._id);
    } else
      g.scripts.push({ id: String(d._id), no: d.no, title: d.title, phrases: d.phrases || [], hi: d.hi, en: d.en, level: d.level, enabled: d.enabled !== false, updatedAt: d.updatedAt });
    groups.set(d.group, g);
  }
  const list = [...groups.values()];
  res.status(200).json(ApiResponse.ok("Emotions", { groups: list, scripts: list.reduce((n, g) => n + g.scripts.length, 0) }));
});

/**
 * POST /api/admin/chats/training/emotions/import { text, preview? } — a document pasted as it is: its scripts (and its
 * guidance) read from it; with preview only shown, else saved (a group of that name already saved is replaced)
 */
export const importEmotions = asyncHandler(async (req: Request, res: Response) => {
  const text = String(req.body?.text || "");
  if (text.trim().length < 20) throw ApiError.badRequest("Paste the document's text first.");
  if (text.length > 60_000) throw ApiError.badRequest("That is too long for one document (60,000 characters at most).");
  const parsed = parseEmotions(text);
  const group = str(req.body?.group, 120) || parsed.group;
  if (!parsed.scripts.length) throw ApiError.badRequest("No scripts found: each needs a numbered title, then “Hindi | …” and/or “English | …” lines.");
  if (req.body?.preview) {
    res.status(200).json(ApiResponse.ok("Preview", { ...parsed, group }));
    return;
  }
  const by = await adminName(req);
  await ChatEmotion.deleteMany({ group });
  const docs = await ChatEmotion.insertMany([
    ...(parsed.guide ? [{ kind: "guide", group, guide: parsed.guide, createdBy: by, updatedBy: by }] : []),
    ...parsed.scripts.map((s, i) => ({ kind: "script", group, no: s.no, title: s.title, hi: s.hi, en: s.en, level: s.level, order: i, createdBy: by, updatedBy: by })),
  ]);
  try {
    const ids = docs.filter((d) => d.kind === "script").map((d) => String(d._id));
    await fillPhrases(ids);
    await embedScripts(ids);
  } catch (error: any) {
    logger.warn(`Organic Mitra emotions: "${group}" saved, but not ready to be found yet: ${error?.message}`);
  }
  forgetEmotions();
  logger.info(`Organic Mitra emotions: "${group}" saved by ${by} (${parsed.scripts.length} scripts)`);
  res.status(201).json(ApiResponse.ok(`${parsed.scripts.length} scripts saved`, { group, scripts: parsed.scripts.length }));
});

const bodyOf = (b: Record<string, unknown>) => ({
  title: str(b.title, 160),
  phrases: phrasesOf(b.phrases),
  hi: str(b.hi, 1500),
  en: str(b.en, 1500),
  level: Math.min(4, Math.max(1, Math.round(Number(b.level) || 1))),
});

// POST /api/admin/chats/training/emotions { group, title, phrases, hi, en, level } — one script by hand
export const createEmotion = asyncHandler(async (req: Request, res: Response) => {
  const group = str(req.body?.group, 120) || "My emotions";
  const body = bodyOf(req.body || {});
  if (!body.title || (!body.hi && !body.en)) throw ApiError.badRequest("A script needs a title and its Hindi or English lines.");
  const by = await adminName(req);
  const count = await ChatEmotion.countDocuments({ group, kind: "script" });
  const doc = await ChatEmotion.create({ kind: "script", group, ...body, order: count, createdBy: by, updatedBy: by });
  await fillPhrases([String(doc._id)])
    .then(() => embedScripts([String(doc._id)]))
    .catch((error) => logger.warn(`Organic Mitra emotions: not embedded yet: ${error?.message}`));
  forgetEmotions();
  res.status(201).json(ApiResponse.ok("Script added", { id: String(doc._id) }));
});

// PUT /api/admin/chats/training/emotions/:id { title, phrases, hi, en, level, enabled } — or a group's guidance { guide }
export const updateEmotion = asyncHandler(async (req: Request, res: Response) => {
  const doc = await ChatEmotion.findById(String(req.params.id));
  if (!doc) throw ApiError.notFound("Not found");
  const by = await adminName(req);
  if (doc.kind === "guide") doc.guide = str(req.body?.guide, 4000);
  else {
    if (req.body?.enabled !== undefined && Object.keys(req.body).length === 1) doc.enabled = Boolean(req.body.enabled);
    else {
      const body = bodyOf(req.body || {});
      if (!body.title || (!body.hi && !body.en)) throw ApiError.badRequest("A script needs a title and its Hindi or English lines.");
      Object.assign(doc, body);
      if (req.body?.enabled !== undefined) doc.enabled = Boolean(req.body.enabled);
    }
  }
  doc.updatedBy = by;
  await doc.save();
  if (doc.kind === "script")
    await fillPhrases([String(doc._id)])
      .then(() => embedScripts([String(doc._id)]))
      .catch((error) => logger.warn(`Organic Mitra emotions: not embedded yet: ${error?.message}`));
  forgetEmotions();
  res.status(200).json(ApiResponse.ok("Saved", { id: String(doc._id) }));
});

// DELETE /api/admin/chats/training/emotions/:id — one script; ?group=1 with the group's name in the body: the whole group
export const deleteEmotion = asyncHandler(async (req: Request, res: Response) => {
  if (req.query.group) {
    const group = str(req.body?.group ?? req.query.name, 120);
    if (!group) throw ApiError.badRequest("Which group?");
    const r = await ChatEmotion.deleteMany({ group });
    forgetEmotions();
    res.status(200).json(ApiResponse.ok("Group deleted", { deleted: r.deletedCount }));
    return;
  }
  await ChatEmotion.deleteOne({ _id: String(req.params.id) });
  forgetEmotions();
  res.status(200).json(ApiResponse.ok("Deleted", null));
});

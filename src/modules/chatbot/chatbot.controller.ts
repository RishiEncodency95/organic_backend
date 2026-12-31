import { Request, Response } from "express";
import { isValidObjectId } from "mongoose";
import Chat from "../../models/chat/Chat.model";
import KnowledgeSource from "../../models/chat/KnowledgeSource.model";
import { Admin } from "../../models/Admin.model";
import asyncHandler from "../../utils/asyncHandler";
import { ApiError } from "../../utils/ApiError";
import { ApiResponse } from "../../utils/ApiResponse";
import { env } from "../../config/env";
import { getSettings as getTrainingSettings } from "../chat/chat.training";
import { knowledgeFor } from "../chat/chat.preBooking";
import type { WarningLines } from "../chat/chat.warnings";
import { buildInstructions, withBotName } from "../chat/chat.prompt";
import { fromCompletion, recordUsage } from "../chat/chat.usage";
import {
  CONFIG_SECTIONS,
  askBot,
  clearLiveCache,
  extractFileText,
  extractWebText,
  getBotContext,
  getConfigDoc,
  getOpenAI,
  getPublicSettings,
  type ConfigSection,
} from "./chatbot.service";
import { askedQuestions, syncApprovedToKnowledge, topicOf } from "./chatbot.answers";
import { aboutUs } from "./chatbot.relevance";
import { logger } from "../../utils/logger";

/** AI Training → Knowledge in step with the Q&A list just saved (its approved answers as notes); never fails the save */
const keepKnowledge = async (answers: unknown, req: Request) => {
  try {
    await syncApprovedToKnowledge(answers, await adminName(req));
  } catch (error: any) {
    logger.warn(`Approved answers: AI Training → Knowledge not updated: ${error?.message}`);
  }
};

/** Source as the admin panel lists it — the extracted text itself stays on the server */
const sourceView = (s: any) => ({
  _id: s._id,
  name: s.name,
  kind: s.kind,
  url: s.url,
  includeLinked: s.includeLinked,
  frequency: s.frequency,
  topic: s.topic,
  owner: s.owner,
  status: s.status,
  error: s.error,
  checkedAt: s.checkedAt,
  chars: (s.content || "").length,
  pendingChars: s.pendingContent ? s.pendingContent.length : undefined,
  preview: (s.pendingContent || s.content || "").slice(0, 600),
});

const adminName = async (req: Request) => {
  const id = req.user?.id;
  if (!id || !isValidObjectId(id)) return "Admin";
  const admin = await Admin.findById(id).select("name fullName email").lean<any>();
  return admin?.name || admin?.fullName || admin?.email || "Admin";
};

// ─── Manager config (draft / publish) ────────────────────────────────────────

// GET /api/admin/chatbot/manager — draft of every section, versions, AI status
export const getManager = asyncHandler(async (_req: Request, res: Response) => {
  const doc = await getConfigDoc();
  const draft = (doc.draft || {}) as Record<string, unknown>;
  const live = (doc.published || {}) as Record<string, unknown>;
  const [sources, answers] = await Promise.all([
    KnowledgeSource.countDocuments({ status: { $ne: "Published" } }),
    withAskedQuestions(draft.answers, doc.dismissedQuestions || []),
  ]);
  res.status(200).json(
    ApiResponse.ok("Chatbot manager", {
      draft: answers ? { ...draft, answers } : draft,
      pending: !!doc.pending || sources > 0,
      versions: versionList(doc.versions),
      // Unpublished edits per area, for the Publish popup
      changes: {
        buttons: changedCount(draft.buttons, live.buttons),
        answers: changedCount(draft.answers, live.answers),
        sources,
        forms: changedCount(draft.forms, live.forms) + changedCount(draft.rules, live.rules),
        settings: changedCount(draft.settings, live.settings),
      },
      ai: { configured: !!env.OPENAI_API_KEY, model: env.OPENAI_MODEL },
    })
  );
});

/* The Q&A list with the questions visitors asked that the AI answered itself (askedQuestions), after the team's
   entries: "Needs Review", the AI's answer to start from (in English or Hindi as it was given), `key` marking them. They
   are not saved here: the Q&A tab saves its whole list once the team changes anything, so they become the team's own
   entries then (known by their question, phrases and `key`, however the team rewords them). One the team deletes is set
   aside by the tab (dismissReview); one that leaves the draft any other way (a version restored) is offered again.
   Undefined while the Q&A has never been saved (the tab saves its starting answers). */
const withAskedQuestions = async (answers: unknown, dismissed: string[]) => {
  if (!Array.isArray(answers)) return undefined;
  const saved = answers as { id?: number; question?: string; phrases?: string[]; key?: string; status?: string }[];
  const known = saved.flatMap((a) => [a?.question || "", ...(a?.phrases || []), typeof a?.key === "string" ? a.key : ""]);
  const found = await askedQuestions(known, dismissed).catch(() => []);
  /* Only questions about Bharat Organic Expo and its subjects (chatbot.relevance): small talk, fragments of speech, a job,
     complaints about the bot are left out — also those added earlier and still untouched ("Needs Review" with their
     `key`), which go when the tab next saves its list. The team's own entries always stay. */
  const added = (a: (typeof saved)[number]) => a?.status === "Needs Review" && typeof a?.key === "string";
  const ours = await aboutUs([...found.map((q) => q.question), ...saved.filter(added).map((a) => a.question || "")]).catch(() => null);
  const isOurs = (question = "") => !ours || ours.has(question.trim().toLowerCase().replace(/\s+/g, " "));
  const list = saved.filter((a) => !added(a) || isOurs(a.question));
  const asked = found.filter((q) => isOurs(q.question));
  if (!asked.length) return list;
  let id = Math.max(0, ...list.map((a) => Number(a?.id) || 0));
  return [
    ...list,
    ...asked.map((q) => ({
      id: ++id,
      question: q.question,
      topic: topicOf(q.question),
      status: "Needs Review",
      // The same question asked in other words
      phrases: [...new Set(q.similar)].filter((s) => s !== q.question).slice(0, 10),
      // The AI's own words, to check and correct before approving
      answer: /[ऀ-෿]/.test(q.reply) || !/^[\p{Script=Latin}\p{N}\p{P}\p{S}\s]+$/u.test(q.reply) ? { en: "", hi: q.reply } : { en: q.reply, hi: "" },
      nextAction: "None",
      nextTarget: "—",
      key: q.key,
    })),
  ];
};

/** Newest first, without the snapshots */
const versionList = (versions: any[] = []) =>
  [...versions].sort((a, b) => b.minor - a.minor).map((v) => ({ minor: v.minor, note: v.note, by: v.by, date: v.date }));

/** How many items differ between draft and live (lists by id or position, anything else as one) */
const changedCount = (draft: unknown, live: unknown): number => {
  if (draft === undefined) return 0;
  if (Array.isArray(draft) || Array.isArray(live)) {
    const a = Array.isArray(draft) ? draft : [];
    const b = Array.isArray(live) ? live : [];
    const key = (x: any, i: number) => String(x?.id ?? x?._id ?? i);
    const liveById = new Map(b.map((x, i) => [key(x, i), JSON.stringify(x)]));
    const draftIds = new Set(a.map(key));
    const changed = a.filter((x, i) => liveById.get(key(x, i)) !== JSON.stringify(x)).length;
    const removed = b.filter((x, i) => !draftIds.has(key(x, i))).length;
    return changed + removed;
  }
  if (draft && typeof draft === "object" && !Array.isArray(draft)) {
    const d = draft as Record<string, unknown>;
    const l = (live || {}) as Record<string, unknown>;
    return Object.keys(d).filter((k) => JSON.stringify(d[k]) !== JSON.stringify(l[k])).length;
  }
  return JSON.stringify(draft) === JSON.stringify(live) ? 0 : 1;
};

// POST /api/admin/chatbot/manager/restore — { minor }: that version becomes the draft again
export const restoreVersion = asyncHandler(async (req: Request, res: Response) => {
  const doc = await getConfigDoc();
  const version = doc.versions.find((v) => v.minor === Number(req.body.minor));
  if (!version?.snapshot) throw ApiError.badRequest("This version can no longer be restored.");
  doc.draft = JSON.parse(JSON.stringify(version.snapshot));
  doc.markModified("draft");
  doc.pending = true;
  await doc.save();
  await keepKnowledge((doc.draft as Record<string, unknown> | undefined)?.answers, req);
  res.status(200).json(ApiResponse.ok("Restored to draft", { draft: doc.draft, pending: true }));
});

// PUT /api/admin/chatbot/manager/draft — saves one section of the draft
export const saveDraftSection = asyncHandler(async (req: Request, res: Response) => {
  const section = String(req.body.section) as ConfigSection;
  if (!CONFIG_SECTIONS.includes(section)) throw ApiError.badRequest("Unknown section");
  if (req.body.data === undefined) throw ApiError.badRequest("data is required");
  if (JSON.stringify(req.body.data).length > 500_000) throw ApiError.badRequest("This section is too large");
  const doc = await getConfigDoc();
  doc.set(`draft.${section}`, req.body.data);
  doc.markModified("draft");
  doc.pending = true;
  await doc.save();
  if (section === "answers") await keepKnowledge(req.body.data, req);
  res.status(200).json(ApiResponse.ok("Draft saved", { pending: true }));
});

// POST /api/admin/chatbot/manager/publish — the draft (and draft knowledge) goes live
export const publishManager = asyncHandler(async (req: Request, res: Response) => {
  const note = String(req.body.note || "").trim().slice(0, 300);
  const doc = await getConfigDoc();
  const minor = Math.max(0, ...(doc.versions || []).map((v) => v.minor)) + 1;
  doc.published = JSON.parse(JSON.stringify(doc.draft || {}));
  doc.markModified("published");
  doc.pending = false;
  doc.versions.push({ minor, note: note || "Published changes", by: await adminName(req), date: new Date(), snapshot: doc.published });
  // Older versions stay in the history without their (large) snapshot
  const keep = new Set([...doc.versions].sort((a, b) => b.minor - a.minor).slice(0, 20).map((v) => v.minor));
  doc.versions.forEach((v) => {
    if (!keep.has(v.minor)) v.snapshot = undefined;
  });
  doc.markModified("versions");
  await doc.save();

  // Knowledge goes live with the rest: new sources and reviewed updates
  await KnowledgeSource.updateMany({ status: "Draft" }, { $set: { status: "Published" } });
  const pendingUpdates = await KnowledgeSource.find({ status: "Update pending" });
  for (const s of pendingUpdates) {
    if (s.pendingContent) s.content = s.pendingContent;
    s.pendingContent = undefined;
    s.status = "Published";
    await s.save();
  }
  clearLiveCache();

  res.status(200).json(ApiResponse.ok("Published", { versions: versionList(doc.versions), pending: false }));
});

// ─── Knowledge sources ───────────────────────────────────────────────────────

// GET /api/admin/chatbot/sources
export const listSources = asyncHandler(async (_req: Request, res: Response) => {
  const rows = await KnowledgeSource.find().sort({ createdAt: 1 }).lean();
  res.status(200).json(ApiResponse.ok("Sources", rows.map(sourceView)));
});

/** "Q: …  A: …" text for a manual FAQ source */
const faqText = (body: any) => {
  let phrases: string[] = [];
  try {
    phrases = Array.isArray(body.phrases) ? body.phrases : JSON.parse(body.phrases || "[]");
  } catch {
    phrases = [];
  }
  return [
    `Q: ${String(body.question || "").trim()}`,
    phrases.length ? `Also asked as: ${phrases.join(" | ")}` : "",
    body.answerEn ? `Answer (English): ${String(body.answerEn).trim()}` : "",
    body.answerHi ? `Answer (Hindi): ${String(body.answerHi).trim()}` : "",
  ]
    .filter(Boolean)
    .join("\n");
};

// POST /api/admin/chatbot/sources — website page, document (multipart "file") or manual text
export const createSource = asyncHandler(async (req: Request, res: Response) => {
  const body = req.body || {};
  const kind = String(body.kind) as "web" | "pdf" | "manual";
  if (!["web", "pdf", "manual"].includes(kind)) throw ApiError.badRequest("Invalid source type");
  const name = String(body.name || "").trim().slice(0, 150);
  if (!name) throw ApiError.badRequest("Source name is required");

  let content = "";
  let url: string | undefined;
  try {
    if (kind === "web") {
      url = String(body.url || "").trim();
      if (!url) throw new Error("Website address is required.");
      content = await extractWebText(url, String(body.includeLinked) === "true");
    } else if (kind === "pdf") {
      const file = req.file;
      if (!file) throw new Error("Please choose a PDF, DOCX or TXT file.");
      content = await extractFileText(file.buffer, file.originalname);
    } else {
      content = body.text ? String(body.text).trim() : faqText(body);
      if (!content.trim()) throw new Error("Please add the text content.");
      content = content.slice(0, 30_000);
    }
  } catch (error: any) {
    throw ApiError.badRequest(error?.message || "Could not read this source.");
  }

  const source = await KnowledgeSource.create({
    name,
    kind,
    url,
    includeLinked: String(body.includeLinked) === "true",
    frequency: body.frequency || "Manually",
    topic: body.topic || "General",
    owner: body.owner,
    status: "Draft",
    content,
    checkedAt: new Date(),
  });
  res.status(201).json(ApiResponse.created("Source added", sourceView(source)));
});

/** Fetches a website source again; a published source keeps its text until the update is reviewed */
const refreshWebSource = async (s: any): Promise<boolean> => {
  try {
    const text = await extractWebText(s.url, s.includeLinked);
    s.error = undefined;
    s.checkedAt = new Date();
    const current = s.pendingContent || s.content;
    if (text === current) {
      await s.save();
      return false;
    }
    if (s.status === "Draft") s.content = text;
    else {
      s.pendingContent = text;
      s.status = "Update pending";
    }
    await s.save();
    return true;
  } catch (error: any) {
    s.error = error?.message || "Could not fetch the page";
    s.checkedAt = new Date();
    await s.save();
    return false;
  }
};

// POST /api/admin/chatbot/sources/check — "Check for Updates" on every website source
export const checkSources = asyncHandler(async (_req: Request, res: Response) => {
  const sources = await KnowledgeSource.find({ kind: "web" });
  let changed = 0;
  for (const s of sources) if (await refreshWebSource(s)) changed += 1;
  clearLiveCache();
  const rows = await KnowledgeSource.find().sort({ createdAt: 1 }).lean();
  res.status(200).json(ApiResponse.ok("Checked", { changed, sources: rows.map(sourceView) }));
});

// POST /api/admin/chatbot/sources/:id/refresh
export const refreshSource = asyncHandler(async (req: Request, res: Response) => {
  const s = await KnowledgeSource.findById(String(req.params.id));
  if (!s) throw ApiError.notFound("Source not found");
  const changed = s.kind === "web" ? await refreshWebSource(s) : false;
  res.status(200).json(ApiResponse.ok("Checked", { changed, source: sourceView(s) }));
});

// PATCH /api/admin/chatbot/sources/:id — approve / keep a pending update, or edit details
export const updateSource = asyncHandler(async (req: Request, res: Response) => {
  const s = await KnowledgeSource.findById(String(req.params.id));
  if (!s) throw ApiError.notFound("Source not found");
  const { action, name, topic, owner } = req.body || {};
  // "approve" needs no change here: an approved update goes live with the next publish.
  // "keep" drops the fetched update and keeps the published text.
  if (action === "keep") {
    s.pendingContent = undefined;
    if (s.status === "Update pending") s.status = "Published";
  }
  if (name) s.name = String(name).trim().slice(0, 150);
  if (topic) s.topic = String(topic).trim();
  if (owner) s.owner = String(owner).trim();
  await s.save();
  clearLiveCache();
  res.status(200).json(ApiResponse.ok("Source updated", sourceView(s)));
});

// DELETE /api/admin/chatbot/sources/:id
export const deleteSource = asyncHandler(async (req: Request, res: Response) => {
  const id = String(req.params.id);
  if (!isValidObjectId(id)) throw ApiError.badRequest("Invalid source id");
  await KnowledgeSource.deleteOne({ _id: id });
  clearLiveCache();
  res.status(200).json(ApiResponse.ok("Source deleted", null));
});

// ─── Tests, preview and review queue ─────────────────────────────────────────

// POST /api/admin/chatbot/test — one real reply from the bot, with the live or draft knowledge
export const testBot = asyncHandler(async (req: Request, res: Response) => {
  const question = String(req.body.question || "").trim().slice(0, 1000);
  if (!question) throw ApiError.badRequest("Question is required");
  const mode = req.body.mode === "live" ? "live" : "draft";
  const history = Array.isArray(req.body.history)
    ? req.body.history
        .filter((m: any) => (m?.role === "user" || m?.role === "assistant") && typeof m.content === "string" && m.content.trim())
        .map((m: any) => ({ role: m.role, content: String(m.content).slice(0, 2000) }))
    : [];
  try {
    const result = await askBot({ question, mode, language: req.body.language, history });
    res.status(200).json(ApiResponse.ok("Reply", result));
  } catch (error: any) {
    throw new ApiError(502, error?.message || "The AI could not reply. Please try again.");
  }
});

/* Writing an answer for the team to approve (Questions & Answers → a question → "Regenerate with AI"): not a chat reply,
   but the words every visitor asking it will get, in English and in Hindi */
const ANSWER_WRITING = `WRITING AN APPROVED ANSWER (not a chat reply). The Bharat Organic Expo team is writing the answer it will approve for this
question; it will be given as written to every visitor who asks it, typed or spoken in a call. So:
- Answer the question itself, completely and correctly, in two to four short sentences, only with facts from the knowledge
  above (services, packages, prices, cities, timings, festival dates): never make up a price, a date, a policy or a promise.
- No greeting, no visitor's name, no "ji" for them, no question back (unless the answer is to ask for one detail), and no
  markers like [[...]].
- Warm and respectful, as in the rules above; add the helpline or a page link only where it really helps.
- If the knowledge doesn't answer it, say plainly what Bharat Organic Expo can do and that the team will confirm the rest, with
  the helpline, and set "found" to false.
- Write it twice: "en" in English, and "hi" in natural spoken Hindi in Devanagari (service and package names may stay as
  they are).
Reply only with JSON: {"en": "...", "hi": "...", "found": true}`;

const MARKERS_IN_TEXT = /\[\[[^\]\n]*\]\]/g;

// POST /api/admin/chatbot/answers/draft { question, phrases?, id? } — an answer written by the AI from the draft knowledge,
// to check, change and approve (nothing is saved here). `id`: the answer being rewritten, left out of what the AI is
// given, so it writes it afresh instead of repeating it
export const draftAnswer = asyncHandler(async (req: Request, res: Response) => {
  const question = String(req.body.question || "").trim().slice(0, 300);
  if (!question) throw ApiError.badRequest("Write the question first");
  const phrases: string[] = Array.isArray(req.body.phrases)
    ? req.body.phrases.map((p: unknown) => String(p ?? "").trim().slice(0, 150)).filter(Boolean).slice(0, 10)
    : [];
  const id = Number(req.body.id);
  const client = getOpenAI();
  if (!client) throw new ApiError(503, "OPENAI_API_KEY is not configured on the server.");
  // (a question about pre-booking: drafted from the Pre-Booking Master, chat.preBooking)
  const [{ ctx }, training] = await Promise.all([getBotContext("draft"), knowledgeFor([question, ...phrases].join("\n"))]);
  const answers = (ctx.answers || []).filter((a) => !Number.isFinite(id) || a.id !== id);
  try {
    const response = await client.chat.completions.create(
      {
        model: env.OPENAI_MODEL,
        messages: [
          { role: "system", content: `${buildInstructions(undefined, { ...ctx, answers, training })}\n\n${ANSWER_WRITING}` },
          { role: "user", content: `Question: ${question}${phrases.length ? `\nAlso asked as: ${phrases.join(" | ")}` : ""}` },
        ],
        response_format: { type: "json_object" },
        max_completion_tokens: 1200,
      },
      { timeout: 45000 }
    );
    recordUsage(null, fromCompletion(env.OPENAI_MODEL, response.usage));
    const written = JSON.parse(response.choices[0]?.message?.content || "{}") as { en?: unknown; hi?: unknown; found?: unknown };
    const clean = (text: unknown) => String(text ?? "").replace(MARKERS_IN_TEXT, "").replace(/\s+\n/g, "\n").trim().slice(0, 1000);
    const en = clean(written.en);
    const hi = clean(written.hi);
    if (!en && !hi) throw new Error("The AI wrote no answer. Please try again.");
    res.status(200).json(ApiResponse.ok("Answer written", { en, hi, found: written.found !== false }));
  } catch (error: any) {
    throw new ApiError(502, error?.message || "The AI could not write an answer. Please try again.");
  }
});

// GET /api/admin/chatbot/review — questions the bot could not answer, most asked first
export const getReviewQueue = asyncHandler(async (_req: Request, res: Response) => {
  const doc = await getConfigDoc();
  const dismissed = new Set(doc.dismissedQuestions || []);
  const rows = await Chat.find({ "messages.needsReview": true }).select("messages").sort({ updatedAt: -1 }).limit(500).lean();

  const byQuestion = new Map<string, { question: string; asked: number; visitorMessage: string; botReply: string; lastAskedAt: Date }>();
  for (const chat of rows) {
    const msgs = chat.messages as { role: string; content: string; needsReview?: boolean; createdAt: Date }[];
    msgs.forEach((m, i) => {
      if (m.role !== "assistant" || !m.needsReview) return;
      const asked = [...msgs.slice(0, i)].reverse().find((x) => x.role === "user");
      if (!asked) return;
      const key = asked.content.trim().toLowerCase().replace(/[?.!\s]+$/, "");
      if (!key || dismissed.has(key)) return;
      const prev = byQuestion.get(key);
      byQuestion.set(key, {
        question: prev?.question || asked.content.trim(),
        asked: (prev?.asked || 0) + 1,
        visitorMessage: asked.content,
        botReply: m.content,
        lastAskedAt: prev && prev.lastAskedAt > m.createdAt ? prev.lastAskedAt : m.createdAt,
      });
    });
  }
  const items = [...byQuestion.entries()]
    .map(([key, v]) => ({ key, ...v }))
    .sort((a, b) => b.asked - a.asked || +new Date(b.lastAskedAt) - +new Date(a.lastAskedAt))
    .slice(0, 50);
  res.status(200).json(ApiResponse.ok("Review queue", items));
});

// POST /api/admin/chatbot/review/dismiss — { key, undo? }
export const dismissReview = asyncHandler(async (req: Request, res: Response) => {
  const key = String(req.body.key || "").trim().toLowerCase();
  if (!key) throw ApiError.badRequest("key is required");
  const doc = await getConfigDoc();
  const list = new Set(doc.dismissedQuestions || []);
  if (req.body.undo) list.delete(key);
  else list.add(key);
  doc.dismissedQuestions = [...list].slice(-2000);
  await doc.save();
  res.status(200).json(ApiResponse.ok("Saved", null));
});

// ─── Public ──────────────────────────────────────────────────────────────────

// GET /api/chat/config — published name, greetings and on/off for the website chat
export const getPublicChatConfig = asyncHandler(async (_req: Request, res: Response) => {
  /* Asked again each time (its ETag answers 304 when nothing changed): with "max-age=60" the chatbot switched off and on
     again in Chatbot Settings stayed hidden on the website for a minute, the browser keeping its "off" (as Moksha Voyage's) */
  res.setHeader("Cache-Control", "no-cache");
  // The greeting saved in AI Training (only once the team has saved one)
  const [publicSettings, training] = await Promise.all([getPublicSettings(), getTrainingSettings().catch(() => null)]);
  const names = { en: publicSettings.name, hi: publicSettings.nameHi };
  const own = (text: string) => withBotName(text, names);
  const greeting = training?.saved.greeting
    ? {
        en: { title: own(training.greeting.en.title), chat: own(training.greeting.en.chat), again: own(training.greeting.en.again) },
        hi: { title: own(training.greeting.hi.title), chat: own(training.greeting.hi.chat), again: own(training.greeting.hi.again) },
      }
    : null;
  // The number the chat itself gives out ("call our helpline …"): the first phone in AI Training → Contact details
  const helpline = String(training?.contact?.phones?.[0] || "").replace(/\s*\(.*\)\s*$/, "").trim() || undefined;
  // The warning lines the website's own filter says (AI Training → Warning messages, else the built-in ones; {name} = the
  // visitor's name). Only the words: the website and the server still count the warnings and block the chat.
  const site = (lines: WarningLines) => ({ first: lines.first, second: lines.second, third: lines.third, blocked: lines.blocked, blockedForever: lines.blockedForever });
  const warnings = training?.warnings ? { en: site(training.warnings.en), hi: site(training.warnings.hi) } : undefined;
  res.status(200).json(ApiResponse.ok("Chat config", { ...publicSettings, greeting, helpline, warnings }));
});

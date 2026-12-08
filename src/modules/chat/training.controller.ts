import { Request, Response } from "express";
import asyncHandler from "../../utils/asyncHandler";
import { ApiError } from "../../utils/ApiError";
import { ApiResponse } from "../../utils/ApiResponse";
import { env } from "../../config/env";
import { ChatTraining } from "../../models/chat/ChatTraining.model";
import KnowledgeSource from "../../models/chat/KnowledgeSource.model";
import { getBotContext, getOpenAI } from "../chatbot/chatbot.service";
import { adminName } from "./inbox.controller";
import { buildInstructions, builtInRules, CONTACT, GENERAL_MARKER, knowledgeSections, NO_ANSWER_MARKER } from "./chat.prompt";
import * as training from "./chat.training";
import { ChatWebPassage } from "../../models/chat/ChatWebPassage.model";
import { rebuildWebsite } from "./chat.website";
import { forSpeech, forVoice, streamSpeech, voiceLabel } from "./chat.voice";

/*
 * Admin → Chatbot → AI Training (same API as the Design House admin):
 *   GET    /admin/chats/training             everything taught, with counts
 *   POST   /admin/chats/training             { kind: "instruction" | "note", title, content, always? }
 *   POST   /admin/chats/training/file        form: file (PDF, .docx, .txt, .md, .csv), title?, always?
 *   PUT    /admin/chats/training/:id         { title?, content?, enabled?, always? }
 *   DELETE /admin/chats/training/:id
 *   POST   /admin/chats/training/test        { message, history? } → Organic Mitra's reply, nothing saved
 *   GET    /admin/chats/training/speak?text  the reply read out in Organic Mitra's voice (MP3)
 *   GET    /admin/chats/training/settings    greeting, ending message and contact details
 *   PUT    /admin/chats/training/settings    { greeting?, ending?, contact?, warnings? }; null = back to the built-in one
 *   GET    /admin/chats/training/knowledge   what Organic Mitra already knows without being taught
 *   POST   /admin/chats/reindex              makes any missing passages again
 */

const text = (value: unknown, max: number) => (typeof value === "string" ? value.trim().slice(0, max) : "");
const MAX_TITLE = 120;
const MAX_NOTE = 20000;

// The list leaves out the embeddings (large) and gives the text's size and passage count instead
const toItem = (doc: any) => {
  const item = doc.toObject ? doc.toObject() : doc;
  const { chunks, chunksHash, __v, approvedAnswer, ...rest } = item;
  // (an approved answer's note: without the embeddings of its wordings, also large)
  const answer = approvedAnswer ? (({ vectors: _vectors, ...words }) => words)(approvedAnswer) : undefined;
  return { ...rest, ...(answer ? { approvedAnswer: answer } : {}), chars: (item.content || "").length, passages: (chunks || []).length };
};

const findItem = async (id: string) => {
  const item = await ChatTraining.findById(id).catch(() => null);
  if (!item) throw ApiError.notFound("Not found");
  return item;
};

const prepareOrFail = async (item: InstanceType<typeof ChatTraining>) => {
  try {
    await training.prepare(item);
  } catch (error: any) {
    throw ApiError.badRequest(error?.message || "This couldn't be learned right now");
  }
};

export const getTraining = asyncHandler(async (_req: Request, res: Response) => {
  const [items, rules, taught, website] = await Promise.all([
    ChatTraining.find().sort({ createdAt: -1 }).lean(),
    training.rulesText(),
    training.passageCount(),
    ChatWebPassage.countDocuments(),
  ]);
  res.status(200).json(
    ApiResponse.ok("AI training", {
      items: items.map(toItem),
      counts: { website, taught },
      rulesChars: rules.length,
      maxRulesChars: training.MAX_RULES_CHARS,
      model: env.OPENAI_MODEL,
      voiceModel: voiceLabel(),
      aiReady: Boolean(getOpenAI()),
    })
  );
});

export const addTraining = asyncHandler(async (req: Request, res: Response) => {
  const kind = req.body?.kind === "instruction" ? "instruction" : req.body?.kind === "note" ? "note" : "";
  if (!kind) throw ApiError.badRequest("Choose an instruction or a note");
  const content = text(req.body?.content, MAX_NOTE);
  if (!content) throw ApiError.badRequest(kind === "instruction" ? "Write the instruction" : "Write the note");
  const by = await adminName(req);
  const item = new ChatTraining({ kind, title: text(req.body?.title, MAX_TITLE), content, always: kind === "note" ? Boolean(req.body?.always) : false, createdBy: by, updatedBy: by });
  await prepareOrFail(item);
  await item.save();
  training.forget();
  res.status(201).json(ApiResponse.created(kind === "instruction" ? "Instruction added" : "Note added", toItem(item)));
});

export const uploadTraining = asyncHandler(async (req: Request, res: Response) => {
  const file = req.file;
  if (!file) throw ApiError.badRequest("Choose a file");
  if (!training.typeOf(file)) throw ApiError.badRequest("Upload a PDF, Word (.docx), .txt, .md or .csv file");
  let read: { text: string; pages?: number } | null = null;
  try {
    read = await training.readFile(file);
  } catch {
    throw ApiError.badRequest("This file couldn't be read. If it is a password-protected PDF, remove the password and upload it again.");
  }
  if (!read?.text || read.text.length < 20) {
    throw ApiError.badRequest("No text was found in this file. A scanned PDF (photos of pages) has no text to read: upload a PDF with selectable text, or type the details as a note.");
  }
  const by = await adminName(req);
  const item = new ChatTraining({
    kind: "file",
    title: text(req.body?.title, MAX_TITLE) || file.originalname.replace(/\.[^.]+$/, "").slice(0, MAX_TITLE),
    content: read.text.slice(0, training.MAX_TEXT_CHARS),
    always: req.body?.always === "true",
    file: { name: file.originalname.slice(0, 200), mime: file.mimetype, size: file.size, pages: read.pages },
    createdBy: by,
    updatedBy: by,
  });
  await prepareOrFail(item);
  await item.save();
  training.forget();
  res
    .status(201)
    .json(ApiResponse.created(read.text.length > training.MAX_TEXT_CHARS ? "File learned (it was long, so only its first part was kept)" : "File learned", toItem(item)));
});

export const updateTraining = asyncHandler(async (req: Request, res: Response) => {
  const item = await findItem(String(req.params.id));
  if (req.body?.title !== undefined) item.title = text(req.body.title, MAX_TITLE);
  if (req.body?.content !== undefined && item.kind !== "file") {
    const content = text(req.body.content, MAX_NOTE);
    if (!content) throw ApiError.badRequest("The text can't be empty");
    item.content = content;
  }
  if (req.body?.enabled !== undefined) item.enabled = Boolean(req.body.enabled);
  if (req.body?.always !== undefined && item.kind !== "instruction") item.always = Boolean(req.body.always);
  item.updatedBy = await adminName(req);
  await prepareOrFail(item);
  await item.save();
  training.forget();
  res.status(200).json(ApiResponse.ok("Saved", toItem(item)));
});

export const deleteTraining = asyncHandler(async (req: Request, res: Response) => {
  const item = await findItem(String(req.params.id));
  await item.deleteOne();
  training.forget();
  res.status(200).json(ApiResponse.ok("Deleted", null));
});

const DONE = /^(ok(ay)?|thanks?|thank (you|u)|bye|good ?bye|dhanyavaad|dhanyawad|shukriya|theek hai|thik hai|bas|that'?s all|nothing( else)?|no thanks?)\b[\s\w!.🙏]*$/i;

// POST /admin/chats/training/test — Organic Mitra's reply with everything taught, as a visitor would get it (nothing saved)
export const testTraining = asyncHandler(async (req: Request, res: Response) => {
  const message = text(req.body?.message, 1500);
  if (!message) throw ApiError.badRequest("Type a message");
  const client = getOpenAI();
  if (!client) throw ApiError.badRequest("No OpenAI key is configured on the server");
  const history = (Array.isArray(req.body?.history) ? req.body.history : [])
    .slice(-12)
    .filter((m: any) => (m?.role === "user" || m?.role === "assistant") && typeof m.content === "string")
    .map((m: any) => ({ role: m.role as "user" | "assistant", content: String(m.content).slice(0, 1500) }));

  const [{ ctx }, taught] = await Promise.all([getBotContext("live"), training.contextFor(message)]);
  const model = env.OPENAI_MODEL;
  const response = await client.responses.create({
    model,
    instructions: buildInstructions("Admin (test)", { ...ctx, training: taught }, {}),
    input: [...history, { role: "user" as const, content: message }],
    max_output_tokens: 800,
    ...(/^(gpt-5|o\d)/.test(model) ? { reasoning: { effort: "low" as const } } : {}),
  });
  const raw = response.output_text || "";
  const reply = raw.split(NO_ANSWER_MARKER).join("").split(GENERAL_MARKER).join("").replace(/\[\[NAME:[^\]\n]*\]\]/g, "").trim();

  // The steps it took, for the workflow in the admin to light up
  const trace = ["trigger", "agent", "website"];
  if (taught.passages.length) trace.push("knowledge");
  const digits = reply.replace(/\D/g, "");
  if (digits.includes(CONTACT.helpline.replace(/\D/g, "").slice(-10)) || reply.toLowerCase().includes(CONTACT.email)) trace.push("contact");
  trace.push("decide");
  if (/mobile number|10-digit|call you back|call back/i.test(reply)) trace.push("lead");
  trace.push("reply");
  const finished = DONE.test(message);
  if (finished) trace.push("ending");
  res.status(200).json(
    ApiResponse.ok("Test reply", {
      text: reply || "(no reply)",
      searched: [{ query: message, results: taught.passages.map((p) => ({ title: p.title, url: p.url || "", text: p.text.slice(0, 220) })) }],
      trace,
      finished,
    })
  );
});

// GET /admin/chats/training/speak?text= — a test reply read out in Organic Mitra's voice
export const speakTraining = asyncHandler(async (req: Request, res: Response) => {
  const said = forSpeech(text(req.query.text, 600));
  if (!said) throw ApiError.badRequest("Nothing to read out");
  await streamSpeech(await forVoice(said), res);
});

export const getTrainingSettings = asyncHandler(async (_req: Request, res: Response) => {
  res.status(200).json(ApiResponse.ok("Settings", await training.getSettings()));
});

export const saveTrainingSettings = asyncHandler(async (req: Request, res: Response) => {
  const { greeting, ending, contact, warnings } = req.body || {};
  const data = await training.saveSettings({ greeting, ending, contact, warnings }, await adminName(req));
  res.status(200).json(ApiResponse.ok("Saved: Organic Mitra uses it from the next message", data));
});

// GET /admin/chats/training/knowledge — what Organic Mitra already knows: its basics, services, the Manager's sources, its rules
export const getTrainingKnowledge = asyncHandler(async (_req: Request, res: Response) => {
  const sections = knowledgeSections();
  const services = sections
    .filter((s) => /categories|exhibitors|buyers|visitor|sponsorship|conference|awards|msme/i.test(s.title))
    .flatMap((s) => s.text.split(/\n?- /).map((l) => l.split(/ — |:/)[0].trim()))
    .filter((name) => name && name.length < 60);
  const [sources, passages] = await Promise.all([
    KnowledgeSource.find({ status: { $ne: "Draft" } }).select("name url content updatedAt").sort({ updatedAt: -1 }).lean<any[]>(),
    ChatWebPassage.find().select("url title text updatedAt").sort({ url: 1 }).lean<any[]>(),
  ]);
  // The website's passages, one entry per page
  const byPage = new Map<string, { url: string; title: string; passages: number; text: string; checkedAt: Date }>();
  for (const p of passages) {
    const page = byPage.get(p.url) || { url: p.url, title: p.title, passages: 0, text: "", checkedAt: p.updatedAt };
    page.passages += 1;
    if (page.text.length < 4000) page.text += `${page.text ? "\n\n" : ""}${p.text}`;
    if (p.updatedAt > page.checkedAt) page.checkedAt = p.updatedAt;
    byPage.set(p.url, page);
  }
  res.status(200).json(
    ApiResponse.ok("Knowledge", {
      basics: sections.map((s) => ({ title: s.title, url: "", text: s.text })),
      services: [...new Set(services)],
      documents: [],
      pages: [
        ...byPage.values(),
        ...sources.map((s) => ({ url: s.url || "", title: `${s.name} (Chatbot Manager)`, passages: 1, text: String(s.content || "").slice(0, 4000), checkedAt: s.updatedAt })),
      ],
      rules: builtInRules(),
    })
  );
});

// POST /admin/chats/reindex — makes any missing passages again (e.g. after the OpenAI key was added)
export const reindexTraining = asyncHandler(async (_req: Request, res: Response) => {
  if (!getOpenAI()) {
    res.status(200).json(ApiResponse.ok("Skipped", { skipped: "No OpenAI key configured" }));
    return;
  }
  const website = await rebuildWebsite().catch((error: any) => ({ skipped: error?.message || "The website could not be read" }));
  const taught = await training.reembedAll();
  res.status(200).json(ApiResponse.ok("Website read again", { ...website, embeddedNotes: taught.embedded }));
});

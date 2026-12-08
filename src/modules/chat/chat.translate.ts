import { Request, Response } from "express";
import { isValidObjectId } from "mongoose";
import Chat from "../../models/chat/Chat.model";
import { env } from "../../config/env";
import asyncHandler from "../../utils/asyncHandler";
import { ApiError } from "../../utils/ApiError";
import { ApiResponse } from "../../utils/ApiResponse";
import { logger } from "../../utils/logger";
import { getOpenAI } from "../chatbot/chatbot.service";
import { fromCompletion, recordUsage } from "./chat.usage";

/*
 * Admin → Chat Conversations → Translate (26 Nov 2026): the whole chat in any language the team picks — Hindi, English,
 * Hinglish, French, Gujarati, Kannada, Tamil, Punjabi, Haryanvi, Bhojpuri, Urdu, Spanish or any other — to read it, by
 * OpenAI. Only for reading: the chat itself never changes, and the page shows its own language again once the team leaves
 * the chat. A translation is kept in memory for a while (the same chat, unchanged, in the same language costs nothing).
 */

// The last messages of a long chat, in batches small enough for one answer each
const MAX_MESSAGES = 300;
const BATCH_CHARS = 2500;
const BATCH_MESSAGES = 30;
const CACHE_MS = 30 * 60 * 1000;
const cache = new Map<string, { at: number; texts: (string | null)[] }>();

const SYSTEM = `You translate a website chat between a visitor and Organic Mitra (Bharat Organic Expo's assistant) so that the team can read it.
Translate EACH message into the language asked, as a native speaker would write it: Hinglish = Hindi in Roman letters; Haryanvi, Bhojpuri and other dialects in Devanagari, in that dialect; every other language in its own script.
Keep the meaning and the tone, and keep names, numbers, prices, dates, phone numbers, links and emojis exactly as they are. Translate everything else, including words in any other language inside a message. A message already in that language comes back as it is.
Never add, drop, merge or explain anything. Return JSON: {"t": ["…", "…"]} — one string per message, in the same order and the same number.`;

type OpenAIClient = NonNullable<ReturnType<typeof getOpenAI>>;

const translateBatch = async (client: OpenAIClient, language: string, texts: string[]): Promise<string[]> => {
  const res = await client.chat.completions.create(
    {
      model: env.OPENAI_MODEL,
      temperature: 0,
      max_completion_tokens: 6000,
      response_format: { type: "json_object" },
      messages: [
        { role: "system", content: SYSTEM },
        { role: "user", content: JSON.stringify({ language, messages: texts }) },
      ],
    },
    { timeout: 90_000 }
  );
  recordUsage(null, fromCompletion(env.OPENAI_MODEL, res.usage));
  const parsed = JSON.parse(res.choices[0]?.message?.content || "{}") as { t?: unknown };
  const out = Array.isArray(parsed.t) ? parsed.t.map((x) => String(x ?? "")) : [];
  if (out.length !== texts.length) throw new Error(`the translation came back with ${out.length} of ${texts.length} messages`);
  return out;
};

/** The language asked for, as sent from the admin ("" when none) */
export const languageAsked = (value: unknown) =>
  String(value || "")
    .replace(/[^\p{L}\p{M}\s()-]/gu, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 40);

/**
 * These texts in `language`, each in its place ("" stays ""), by OpenAI in batches; kept in memory under `key` (the same
 * texts, unchanged, in the same language cost nothing). Throws a 502 ApiError when it can't be done.
 */
export const translateTexts = async (language: string, all: string[], key: string): Promise<{ texts: (string | null)[]; cached: boolean }> => {
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < CACHE_MS) return { texts: hit.texts, cached: true };
  const client = getOpenAI();
  if (!client) throw ApiError.badRequest("No OpenAI key is configured on the server");

  const from = Math.max(0, all.length - MAX_MESSAGES);
  const todo = all.map((t, i) => ({ i, text: i >= from ? String(t || "").trim().slice(0, 3000) : "" })).filter((m) => m.text);
  const batches: { i: number; text: string }[][] = [];
  let current: { i: number; text: string }[] = [];
  let size = 0;
  for (const m of todo) {
    if (current.length && (size + m.text.length > BATCH_CHARS || current.length >= BATCH_MESSAGES)) {
      batches.push(current);
      current = [];
      size = 0;
    }
    current.push(m);
    size += m.text.length;
  }
  if (current.length) batches.push(current);

  const texts: (string | null)[] = all.map(() => null);
  try {
    const results = await Promise.all(batches.map((batch) => translateBatch(client, language, batch.map((m) => m.text))));
    batches.forEach((batch, k) => batch.forEach((m, j) => (texts[m.i] = results[k][j])));
  } catch (error: any) {
    logger.warn(`Chatbot: couldn't translate into ${language} (${key}): ${error?.message}`);
    throw new ApiError(502, "It couldn't be translated right now. Please try again.");
  }
  cache.set(key, { at: Date.now(), texts });
  if (cache.size > 200) cache.delete(cache.keys().next().value as string);
  return { texts, cached: false };
};

/** POST /api/admin/chats/:id/translate { language } → { language, texts }: each message's translation, by its place in
    the chat (null for a message with no text, such as "the team joined") */
export const translateChat = asyncHandler(async (req: Request, res: Response) => {
  const id = String(req.params.id);
  if (!isValidObjectId(id)) throw ApiError.badRequest("Invalid chat id");
  const language = languageAsked(req.body?.language);
  if (!language) throw ApiError.badRequest("Choose a language");
  const chat = await Chat.findById(id).select({ messages: 1, updatedAt: 1 }).lean<{ messages?: { content?: string; event?: string }[]; updatedAt?: Date }>();
  if (!chat) throw ApiError.notFound("Chat not found");
  const messages = chat.messages || [];
  const key = `chat:${id}:${language.toLowerCase()}:${messages.length}:${new Date(chat.updatedAt || 0).getTime()}`;
  const { texts, cached } = await translateTexts(
    language,
    messages.map((m) => (m.event ? "" : String(m.content || ""))),
    key
  );
  res.status(200).json(ApiResponse.ok("Translated", { language, texts, cached }));
});

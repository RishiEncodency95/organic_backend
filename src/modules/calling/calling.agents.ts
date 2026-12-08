/*
 * AI Calling — voice agents and their knowledge files (admin → AI Calling → Voice Agents / Knowledge Base).
 * Every agent is Organic Mitra with this agent's greeting, instructions (its purpose and script), knowledge files and voice.
 */
import mongoose from "mongoose";
import { ApiError } from "../../utils/ApiError";
import { logger } from "../../utils/logger";
import { CallNumber } from "../../models/calling/Telephony.model";
import { CallKnowledge, VoiceAgent } from "../../models/calling/VoiceAgent.model";
import type { VoiceConfig } from "../chatbot/chatbot.runtime";
import { embed, readFile, toChunks } from "../chat/chat.training";

/* ── Agents ── */

export type AgentInput = {
  name?: string;
  description?: string;
  direction?: string;
  greeting?: string;
  greetingAgain?: string;
  outboundGreeting?: string;
  instructions?: string;
  useAiTraining?: boolean;
  documentIds?: string[];
  voice?: { provider?: string; voiceId?: string; voiceName?: string; speed?: number | null };
  active?: boolean;
  isDefault?: boolean;
};

const text = (value: unknown, max: number) => String(value ?? "").trim().slice(0, max);

const PROVIDERS = ["chatbot", "elevenlabs", "sarvam"] as const;
const DIRECTIONS = ["inbound", "outbound", "both"] as const;
const oneOf = <T extends string>(list: readonly T[], value: unknown, fallback: T): T => (list.includes(value as T) ? (value as T) : fallback);

const fieldsOf = (o: AgentInput) => {
  const provider = oneOf(PROVIDERS, o.voice?.provider, "chatbot");
  const speed = Number(o.voice?.speed);
  return {
    name: text(o.name, 80),
    description: text(o.description, 300),
    direction: oneOf(DIRECTIONS, o.direction, "both"),
    greeting: text(o.greeting, 600),
    greetingAgain: text(o.greetingAgain, 600),
    outboundGreeting: text(o.outboundGreeting, 600),
    instructions: text(o.instructions, 12000),
    useAiTraining: o.useAiTraining !== false,
    documentIds: (o.documentIds || []).filter((id) => mongoose.isValidObjectId(id)),
    voice: {
      provider,
      voiceId: provider === "chatbot" ? "" : text(o.voice?.voiceId, 100),
      voiceName: provider === "chatbot" ? "" : text(o.voice?.voiceName, 100),
      ...(Number.isFinite(speed) && speed > 0 ? { speed: Math.min(2, Math.max(0.5, speed)) } : {}),
    },
    active: o.active !== false,
  };
};

/** An agent as it would be saved (for a test chat with what is on the screen, saved or not) */
export const agentDraft = (o: AgentInput) => fieldsOf(o);

export const listAgents = () => VoiceAgent.find().sort({ isDefault: -1, createdAt: 1 }).lean<any[]>();

export const getAgent = async (id: string) => {
  const agent = mongoose.isValidObjectId(id) ? await VoiceAgent.findById(id).lean<any>() : null;
  if (!agent) throw ApiError.notFound("Agent not found");
  return agent;
};

export const setDefaultAgent = async (id: string) => {
  if (!mongoose.isValidObjectId(id) || !(await VoiceAgent.exists({ _id: id }))) throw ApiError.notFound("Agent not found");
  await VoiceAgent.updateMany({ _id: { $ne: id } }, { $set: { isDefault: false } });
  await VoiceAgent.updateOne({ _id: id }, { $set: { isDefault: true, active: true } });
};

export const saveAgent = async (o: AgentInput, by: string, id?: string) => {
  const fields = fieldsOf(o);
  if (!fields.name) throw ApiError.badRequest("Give the agent a name");
  if (fields.voice.provider !== "chatbot" && !fields.voice.voiceId) throw ApiError.badRequest("Choose the agent's voice");
  let agentId = id;
  if (id) {
    if (!(await VoiceAgent.findByIdAndUpdate(id, { $set: { ...fields, updatedBy: by } }))) throw ApiError.notFound("Agent not found");
  } else {
    const first = !(await VoiceAgent.exists({}));
    agentId = String((await VoiceAgent.create({ ...fields, isDefault: first, createdBy: by, updatedBy: by }))._id);
  }
  if (o.isDefault) await setDefaultAgent(agentId!);
  return getAgent(agentId!);
};

export const deleteAgent = async (id: string) => {
  const agent = await getAgent(id);
  await VoiceAgent.deleteOne({ _id: id });
  await CallNumber.updateMany({ inboundAgentId: id }, { $set: { inboundAgentId: null } });
  if (agent.isDefault) {
    const next = await VoiceAgent.findOne({ active: true }).sort({ createdAt: 1 });
    if (next) await setDefaultAgent(String(next._id));
  }
};

/**
 * The agent for a call: the one chosen (an outgoing call's, the number's), else the default — each only if it handles
 * this kind of call; none = Organic Mitra as she is
 */
export const agentFor = async (direction: "inbound" | "outbound", ...ids: (string | null | undefined)[]) => {
  const handles = { active: true, direction: { $in: [direction, "both"] as (typeof DIRECTIONS)[number][] } };
  for (const id of ids) {
    if (id && mongoose.isValidObjectId(String(id))) {
      const agent = await VoiceAgent.findOne({ _id: id, ...handles }).lean<any>();
      if (agent) return agent;
    }
  }
  // The default agent, else the first one made for this kind of call
  return (await VoiceAgent.findOne({ isDefault: true, ...handles }).lean<any>()) || VoiceAgent.findOne(handles).sort({ createdAt: 1 }).lean<any>();
};

/** The voice an agent speaks with, over the chatbot's (none: the chatbot's own voice) */
export const agentVoice = (agent: any): Partial<VoiceConfig> | undefined => {
  const v = agent?.voice;
  if (!v || !v.voiceId || v.provider === "chatbot") return undefined;
  if (v.provider === "elevenlabs") return { provider: "elevenlabs", elevenVoiceId: v.voiceId, elevenVoiceName: v.voiceName || "", ...(v.speed ? { elevenSpeed: v.speed } : {}) };
  if (v.provider === "sarvam") return { provider: "sarvam", sarvamSpeaker: v.voiceId, ...(v.speed ? { sarvamPace: v.speed } : {}) };
  return undefined;
};

/** The agent's own rules for its calls, added after Organic Mitra's */
export const agentRules = (agent: any) =>
  agent?.instructions?.trim()
    ? `THIS CALL'S AGENT ("${agent.name}"): what the Bharat Organic Expo team set up for these calls. Follow it, within all the rules above:\n${agent.instructions.trim()}${
        agent.documentIds?.length ? "\nFor facts in this agent's own documents, call search_knowledge." : ""
      }`
    : "";

/** "{name}" in an agent's greeting: the name Organic Mitra knows them by, or left out; "{purpose}": why she is calling */
export const fillGreeting = (greeting: string, called: string, purpose = "") =>
  (called
    ? greeting.replace(/\{name\}/g, called)
    : greeting.replace(/[,،]?\s*\{name\}\s*(?:जी|ji)?/gi, "")
  )
    .replace(/\{purpose\}/g, purpose.trim())
    .replace(/\s{2,}/g, " ")
    .trim();

/* ── Knowledge files ── */

const DOC_TYPES = /\.(pdf|docx|txt|md)$/i;

export const listDocs = () => CallKnowledge.find().sort({ createdAt: -1 }).lean<any[]>();

/** Reads the file, splits it into passages and embeds them (in the background; the list shows "processing") */
export const addDoc = async (file: { buffer: Buffer; mimetype: string; originalname: string; size: number }, title: string, by: string) => {
  if (!DOC_TYPES.test(file.originalname)) throw ApiError.badRequest("Upload a PDF, DOCX, TXT or MD file");
  const read = await readFile(file).catch(() => null);
  const content = read?.text?.trim() || "";
  if (!content) throw ApiError.badRequest("No text could be read from this file");
  const doc = await CallKnowledge.create({
    title: text(title, 120) || file.originalname.replace(/\.[^.]+$/, ""),
    fileName: file.originalname,
    mime: file.mimetype,
    size: file.size,
    chars: content.length,
    status: "processing",
    createdBy: by,
  });
  void (async () => {
    try {
      const chunks = toChunks(content);
      const vectors = await embed(chunks.map((c) => `${doc.title}\n${c}`));
      await CallKnowledge.updateOne(
        { _id: doc._id },
        { $set: { chunks: chunks.map((c, i) => ({ text: c, embedding: vectors[i] })), chunkCount: chunks.length, status: "ready", error: "" } }
      );
    } catch (error: any) {
      logger.error(`AI Calling: knowledge file ${doc._id} failed: ${error?.message}`);
      await CallKnowledge.updateOne({ _id: doc._id }, { $set: { status: "failed", error: String(error?.message || "Processing failed").slice(0, 300) } });
    }
  })();
  return doc.toObject();
};

export const deleteDoc = async (id: string) => {
  if (!mongoose.isValidObjectId(id)) throw ApiError.notFound("File not found");
  await CallKnowledge.deleteOne({ _id: id });
  await VoiceAgent.updateMany({}, { $pull: { documentIds: new mongoose.Types.ObjectId(id) } });
};

const cosine = (a: number[], b: number[]) => {
  let dot = 0;
  let na = 0;
  let nb = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    na += a[i] * a[i];
    nb += b[i] * b[i];
  }
  return dot / (Math.sqrt(na) * Math.sqrt(nb) || 1);
};

/** The passages of an agent's files closest to the question */
export const searchDocs = async (docIds: unknown[], query: string, limit = 4): Promise<{ title: string; text: string; score: number }[]> => {
  const ids = (docIds || []).map(String).filter((id) => mongoose.isValidObjectId(id));
  if (!ids.length || !query.trim()) return [];
  const docs = await CallKnowledge.find({ _id: { $in: ids }, status: "ready" }).select("+chunks title").lean<any[]>();
  if (!docs.length) return [];
  const [q] = await embed([query]);
  return docs
    .flatMap((d) => (d.chunks || []).filter((c: any) => c.embedding?.length).map((c: any) => ({ title: d.title, text: c.text, score: cosine(q, c.embedding) })))
    .sort((a, b) => b.score - a.score)
    .slice(0, limit);
};

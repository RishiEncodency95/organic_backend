/*
 * Admin → AI Chatbot → Demo Bot (developers): which part of Organic Mitra works on a message or a call, step by step — the
 * visitor's words, Deepgram hearing them, Sarvam writing them down, an approved answer, the knowledge search, OpenAI,
 * her voice (Sarvam / ElevenLabs), the phone line (Plivo), a transfer — so the page can light its flow as it happens.
 * Kept in memory only (the last few minutes, a few hundred steps): nothing is saved and nothing waits for it.
 */

import type { Request, Response } from "express";
import { ApiResponse } from "../../utils/ApiResponse";

export type TraceKind = "chat" | "voice" | "phone";
export type TraceStep =
  | "message" // a typed message reached the server
  | "deepgram" // Deepgram heard the words (a call)
  | "sarvam" // Sarvam wrote them down again, in clean Hindi
  | "diarize" // another voice was left out (the website call: chat.speakers)
  | "approved" // an approved answer (Chatbot Manager) was given
  | "knowledge" // the team's notes and files were searched (by meaning)
  | "emotions" // a feeling's script went with the reply (AI Training → Emotions)
  | "openai" // OpenAI wrote the reply
  | "tts" // her voice was made (Sarvam / ElevenLabs / OpenAI)
  | "reply" // the reply went to the visitor
  | "lead" // a call back / lead went to the team
  | "plivo" // a phone call was answered (Plivo)
  | "stream" // the call's audio reached Organic Mitra
  | "transfer" // she is handing the call to the team
  | "ring" // a senior's phone is rung
  | "senior" // the senior joined
  | "hangup" // the call ended
  | "summary"; // the call's summary and WhatsApp

export type TraceEvent = { at: number; session: string; kind: TraceKind; step: TraceStep; label?: string; ms?: number };

const KEEP_MS = 5 * 60_000;
const MAX = 600;
const events: TraceEvent[] = [];
// Which kind a session is (a website voice call, a phone call), for the steps that don't know it (her voice)
const kinds = new Map<string, TraceKind>();

/** One step, for the demo page (never throws, never waits) */
export const traceStep = (session: string | null | undefined, kind: TraceKind | null, step: TraceStep, label?: string, ms?: number) => {
  try {
    const id = String(session || "");
    const k = kind || kinds.get(id);
    if (!k) return;
    if (id && kind) {
      kinds.set(id, kind);
      if (kinds.size > 300) kinds.delete(kinds.keys().next().value as string);
    }
    events.push({ at: Date.now(), session: id, kind: k, step, ...(label ? { label: String(label).replace(/\s+/g, " ").slice(0, 120) } : {}), ...(ms !== undefined ? { ms: Math.round(ms) } : {}) });
    const old = Date.now() - KEEP_MS;
    while (events.length > MAX || (events.length && events[0].at < old)) events.shift();
  } catch {
    // (a demo aid: never in the way)
  }
};

/** The steps after `after` (ms), oldest first */
export const traceSince = (after: number) => events.filter((e) => e.at > after);

/* ── Admin: GET /api/admin/chatbot/demo/trace?after=<ms> — the steps since then, for the Demo Bot page ── */

export const demoTrace = (req: Request, res: Response) => {
  const after = Math.max(0, Number(req.query.after) || 0);
  res.set("Cache-Control", "no-store");
  res.status(200).json(ApiResponse.ok("Trace", { now: Date.now(), events: traceSince(after) }));
};

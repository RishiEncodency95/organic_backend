import fs from "fs";
import path from "path";
import { Request, Response } from "express";
import mongoose from "mongoose";
import asyncHandler from "../../utils/asyncHandler";
import { ApiError } from "../../utils/ApiError";
import { ApiResponse } from "../../utils/ApiResponse";
import { logger } from "../../utils/logger";
import HoldMusic from "../../models/calling/HoldMusic.model";
import PhoneCall from "../../models/calling/PhoneCall.model";
import { voiceScope } from "../chatbot/chatbot.runtime";
import { synthesize } from "../chat/chat.voice";
import { agentFor, agentVoice } from "./calling.agents";
import { forPhone, ulawToWav } from "./calling.audio";
import { TEAM_BUSY_SPOKEN, confirmAttrs, escapeXml, publicUrl, teamConfirmUrl } from "./calling.plivo";
import { callingSettings } from "./calling.settings";

/*
 * Music while connecting (admin → Calling Settings): what the caller hears while a transfer connects — in a plain
 * transfer Plivo plays it instead of the senior's ring (or caller tune), through dialMusic; in a 3-way call Organic Mitra's line
 * plays it until the senior joins (calling.bridge). The team picks one of the tunes kept for it (assets/hold-music: the
 * website's own background music, and five calm tunes made for it, synthesised, no one's recording), uploads its own
 * MP3, or chooses none (the ring, as before).
 */

export const TUNES = [
  // The music of bharatorganicexpo.com (frontend public/audio/background-music.mp3), the same on a call (27 Nov 2026)
  { id: "website", name: "Website music — as on bharatorganicexpo.com" },
  { id: "tanpura", name: "Tanpura — a calm drone" },
  { id: "bells", name: "Temple bells — soft and sparse" },
  { id: "bansuri", name: "Bansuri — a slow flute tune" },
  { id: "calm", name: "Calm pad — gentle chords" },
  { id: "santoor", name: "Santoor — light rippling notes" },
] as const;
type TuneId = (typeof TUNES)[number]["id"];
export type MusicChoice = TuneId | "custom" | "none";
// Until the team chooses: the website's music (the tanpura before 27 Nov 2026)
const DEFAULT_CHOICE: MusicChoice = "website";

const MAX_BYTES = 5 * 1024 * 1024;
// A 3-way call's music on her line: at most this much of it, looped
const MOST_SECONDS = 120;
const TUNES_DIR = path.resolve(process.cwd(), "assets", "hold-music");
const isTune = (id: string): id is TuneId => TUNES.some((t) => t.id === id);
// (the website's music kept as its first 2 minutes, 16 kHz mono, faded at both ends: read for the phone at once — the
// whole 8-minute MP3 took ~30 s to decode on the first transfer)
const tuneFile = (id: TuneId) => path.join(TUNES_DIR, `${id}.wav`);

type Current = { choice: MusicChoice; name: string; mime: string; data: Buffer | null; version: string };
let cache: { at: number; current: Current; custom: { name: string; size: number; updatedAt: Date } | null } | null = null;
const CACHE_MS = 60_000;
const tuneData = new Map<TuneId, Buffer>();

const readTune = (id: TuneId) => {
  if (!tuneData.has(id)) {
    try {
      tuneData.set(id, fs.readFileSync(tuneFile(id)));
    } catch (error: any) {
      logger.warn(`AI Calling: the tune "${id}" couldn't be read (${tuneFile(id)}): ${error?.message}`);
      return null;
    }
  }
  return tuneData.get(id)!;
};

const load = async () => {
  if (cache && Date.now() - cache.at < CACHE_MS) return cache;
  const doc = await HoldMusic.findOne({ key: "hold" }).lean<any>();
  const customData = doc?.data ? Buffer.from(doc.data.buffer ?? doc.data) : null;
  const custom = customData ? { name: String(doc.name || "Your music"), size: Number(doc.size) || customData.length, updatedAt: doc.updatedAt } : null;
  const wanted = String(doc?.choice || (customData ? "custom" : DEFAULT_CHOICE));
  const version = String(doc?.updatedAt ? new Date(doc.updatedAt).getTime() : 0);
  let current: Current = { choice: "none", name: "", mime: "", data: null, version };
  if (wanted === "custom" && customData) current = { choice: "custom", name: custom!.name, mime: String(doc.mime || "audio/mpeg"), data: customData, version };
  else if (isTune(wanted)) {
    const data = readTune(wanted);
    if (data) current = { choice: wanted, name: TUNES.find((t) => t.id === wanted)!.name, mime: "audio/wav", data, version: `${wanted}-${version}` };
  }
  cache = { at: Date.now(), current, custom };
  return cache;
};

/** Calling Settings: what plays now (and the address Plivo fetches it from), the five tunes, and the team's own file
    (each one plays in the admin from /api/calling/hold-music/<id>) */
export const holdMusicInfo = async () => {
  const { current, custom } = await load();
  return {
    choice: current.choice,
    name: current.name,
    url: current.data ? `${publicUrl()}/api/calling/hold-music?v=${current.version}` : null,
    version: current.version,
    tunes: TUNES.map((t) => ({ ...t })),
    custom,
  };
};

/** The address Plivo's <Dial dialMusic> fetches (an XML that plays the music, and her hold lines), or "" when none is
    chosen; `callId` and `attempt`: whose call (her lines in its agent's voice) and which ring it is */
export const dialMusicUrl = async (callId = "", attempt = 1) =>
  (await load()).current.data
    ? `${publicUrl()}/api/calling/plivo/dial-music?${new URLSearchParams({ ...(callId ? { call: callId } : {}), try: String(attempt) })}`
    : "";

/* The music as the phone line plays it, kept until the music changes (by its version): before 27 Nov 2026 it was made
   again every minute, and a long file kept the caller waiting for its music on a transfer */
let onPhone: { version: string; ulaw: Buffer | null } | null = null;
/** The music as the phone line plays it (8 kHz μ-law), at most MOST_SECONDS; null when none is chosen or it can't be read */
export const holdMusicForPhone = async (): Promise<Buffer | null> => {
  const c = await load();
  if (!c.current.data) return null;
  if (onPhone?.version !== c.current.version) {
    const ulaw = await forPhone(c.current.data, 0.6).catch(() => null);
    onPhone = { version: c.current.version, ulaw: ulaw ? ulaw.subarray(0, MOST_SECONDS * 8000) : null };
    if (!onPhone.ulaw) logger.warn("AI Calling: the music while connecting couldn't be read for the phone line");
  }
  return onPhone.ulaw;
};

const send = (res: Response, data: Buffer, mime: string) => {
  res.setHeader("Content-Type", mime || "audio/mpeg");
  res.setHeader("Content-Length", String(data.length));
  res.setHeader("Cache-Control", "public, max-age=300");
  res.status(200).send(data);
};

// GET /api/calling/hold-music — the music chosen now (public: Plivo fetches it)
export const serveHoldMusic = asyncHandler(async (_req: Request, res: Response) => {
  const { current } = await load();
  if (!current.data) {
    res.status(404).type("text/plain").send("No music chosen");
    return;
  }
  send(res, current.data, current.mime);
});

// A tune as the phone line carries it (?phone=1), kept for the next listen: by tune, or the team's file by its version
const asOnPhone = new Map<string, Buffer>();

// GET /api/calling/hold-music/:tune[?phone=1] — one of the five tunes, or the team's own file ("custom"), to listen to;
// with phone=1 as the caller hears it (8 kHz phone quality, at the volume it plays on the call)
export const serveTune = asyncHandler(async (req: Request, res: Response) => {
  const id = String(req.params.tune || "");
  let data: Buffer | null = null;
  let mime = "audio/wav";
  let key = id;
  if (id === "custom") {
    const doc = await HoldMusic.findOne({ key: "hold" }).select({ data: 1, mime: 1, updatedAt: 1 }).lean<any>();
    data = doc?.data ? Buffer.from(doc.data.buffer ?? doc.data) : null;
    if (!data) throw ApiError.notFound("No music uploaded");
    mime = String(doc.mime || "audio/mpeg");
    key = `custom-${doc.updatedAt ? new Date(doc.updatedAt).getTime() : 0}`;
  } else data = isTune(id) ? readTune(id) : null;
  if (!data) throw ApiError.notFound("No such tune");
  if (req.query.phone !== "1") {
    send(res, data, mime);
    return;
  }
  if (!asOnPhone.has(key)) {
    const ulaw = await forPhone(data, 0.6).catch(() => null);
    if (!ulaw?.length) throw ApiError.badRequest("This music couldn't be read for the phone line");
    for (const k of asOnPhone.keys()) if (k.startsWith("custom-") && key.startsWith("custom-")) asOnPhone.delete(k);
    asOnPhone.set(key, ulawToWav(ulaw.subarray(0, MOST_SECONDS * 8000)));
  }
  send(res, asOnPhone.get(key)!, "audio/wav");
});

// GET / POST /api/calling/plivo/dial-music?call&try — what Plivo plays to the caller while the team's phone rings: the
// music, and every few seconds (Calling Settings) her line asking them to stay on the line
export const dialMusicXml = asyncHandler(async (req: Request, res: Response) => {
  const info = await holdMusicInfo();
  const { holdWaitSeconds } = await callingSettings();
  const callId = typeof req.query.call === "string" && mongoose.isValidObjectId(req.query.call) ? req.query.call : "";
  const attempt = Math.max(1, Number(req.query.try) || 1);
  let body = `<Wait length="60"/>`;
  if (info.url) {
    const steps: string[] = [];
    // More than a ring's worth (Plivo stops it once the senior answers or the ring ends)
    for (let i = 0; i < 6; i++)
      steps.push(
        `<Play>${escapeXml(holdPartUrl(holdWaitSeconds, info.version))}</Play>`,
        `<Play>${escapeXml(holdLineUrl(`wait-${(attempt * 2 + i) % PLAIN_WAIT_LINES.length}`, callId))}</Play>`
      );
    body = steps.join("\n  ");
  }
  res.status(200).type("application/xml").send(`<?xml version="1.0" encoding="UTF-8"?>\n<Response>\n  ${body}\n</Response>`);
});

/** The number ring `attempt` of a transfer rings: its Transfer Team list in turn (Tier 1 → … → Admin, then again) */
export const chainNumber = (call: { transfer?: { chain?: { phone?: string }[] } }, attempt: number) => {
  const chain = (call.transfer?.chain || []).filter((c) => c.phone);
  return chain.length ? String(chain[(Math.max(1, attempt) - 1) % chain.length].phone) : "";
};
/** …and who that is */
export const chainPerson = (call: { transfer?: { chain?: { name?: string; designation?: string; phone?: string; level?: string }[] } }, attempt: number) => {
  const chain = (call.transfer?.chain || []).filter((c) => c.phone);
  return chain.length ? chain[(Math.max(1, attempt) - 1) % chain.length] : null;
};

/* ── On hold for a senior (busy, or not picking up) ──
   The caller isn't let go: music, and Organic Mitra — in her own voice — asking them to stay on the line every few seconds,
   while the senior is rung again, for as long as Calling Settings say (then a call back is noted). On a 3-way call her
   line plays it (calling.bridge); on a plain transfer Plivo does, from these addresses. */

/** The senior's phone rang out or was cut: said once, and the caller kept on hold (the team's words, 24 Nov 2026) */
export const HOLD_BUSY_LINE =
  "हमारे सभी अधिकारी इस समय दूसरी कॉल पर व्यस्त हैं। कृपया लाइन पर बने रहिए — जैसे ही कोई अधिकारी उपलब्ध होंगे, आपकी कॉल तुरंत जोड़ दी जाएगी।";
/** …and every few seconds while they wait, in turn (so it never sounds the same twice running) */
export const HOLD_WAIT_LINES = [
  "आपकी कॉल हमारे लिए महत्वपूर्ण है। कृपया लाइन पर बने रहिए, हमारे अधिकारी जल्द ही आपसे जुड़ेंगे।",
  "हमारे सभी अधिकारी अभी व्यस्त हैं। कृपया प्रतीक्षा करें — जैसे ही कोई अधिकारी उपलब्ध होंगे, आपकी कॉल जोड़ दी जाएगी।",
  "आपके धैर्य के लिए धन्यवाद। आपकी कॉल कतार में है, कृपया लाइन पर बने रहिए।",
  "अगर आप इंतज़ार नहीं करना चाहते, तो ऑर्गेनिक मित्र कहकर बताइए — मैं आपका कॉल-बैक नोट कर दूँगी। वरना कृपया लाइन पर बने रहिए।",
  "बस कुछ ही पल और — हमारे अधिकारी जल्द ही आपसे बात करेंगे। कृपया प्रतीक्षा करें।",
  "आपकी प्रतीक्षा के लिए धन्यवाद। जैसे ही कोई अधिकारी फ्री होंगे, आपकी कॉल उनसे जोड़ दी जाएगी।",
];
// On a plain transfer she isn't listening: not the line that asks them to call her by name
const PLAIN_WAIT_LINES = HOLD_WAIT_LINES.filter((line) => !/ऑर्गेनिक मित्र/.test(line));

const holdLineText = (id: string) => {
  if (id === "busy") return HOLD_BUSY_LINE;
  if (id === "end") return TEAM_BUSY_SPOKEN;
  const n = /^wait-(\d+)$/.exec(id)?.[1];
  return n === undefined ? "" : PLAIN_WAIT_LINES[Number(n) % PLAIN_WAIT_LINES.length];
};

const holdLineUrl = (id: string, callId = "") => `${publicUrl()}/api/calling/plivo/hold-line/${id}${callId ? `?call=${callId}` : ""}`;
const holdPartUrl = (seconds: number, version: string) => `${publicUrl()}/api/calling/plivo/hold-part?${new URLSearchParams({ s: String(seconds), v: version })}`;

/** The agent's voice on this call (none: Organic Mitra's own, from Chatbot Settings) */
const voiceOfCall = async (callId?: string) => {
  if (!callId || !mongoose.isValidObjectId(callId)) return undefined;
  const call = await PhoneCall.findById(callId).select({ agentId: 1, direction: 1 }).lean<any>();
  if (!call) return undefined;
  const agent = await agentFor(call.direction === "outbound" ? "outbound" : "inbound", call.agentId ? String(call.agentId) : null).catch(() => null);
  return agentVoice(agent);
};

/** One of her hold lines in her voice (kept by the voice module once made); null when no voice could make it */
export const holdLineAudio = async (id: string, callId?: string): Promise<Buffer | null> => {
  const text = holdLineText(id);
  if (!text) return null;
  const voice = await voiceOfCall(callId).catch(() => undefined);
  const make = () => synthesize(text, AbortSignal.timeout(20_000), true);
  return (voice ? voiceScope.run(voice, make) : make()).catch(() => null);
};

/** Her hold lines made ahead (when a call is handed over), so each plays at once when its time comes */
export const warmHoldLines = (callId?: string) => {
  void (async () => {
    for (const id of ["busy", "end", ...PLAIN_WAIT_LINES.map((_, i) => `wait-${i}`)]) await holdLineAudio(id, callId);
  })().catch(() => undefined);
};

/** Her line as Plivo XML: <Play> of her voice when it can be made (within a few seconds), else Plivo's voice */
export const holdLineXml = async (id: string, callId?: string) => {
  const audio = await Promise.race([holdLineAudio(id, callId), new Promise<null>((r) => setTimeout(() => r(null), 6000).unref())]);
  return audio ? `<Play>${escapeXml(holdLineUrl(id, callId))}</Play>` : `<Speak language="hi-IN" voice="WOMAN">${escapeXml(holdLineText(id))}</Speak>`;
};

// A moment of silence (8 kHz μ-law silence is 0xFF): played when a line couldn't be made, so Plivo carries on
const SILENCE = ulawToWav(Buffer.alloc(2400, 0xff));
const audioType = (audio: Buffer) => (audio.subarray(0, 4).toString("ascii") === "RIFF" ? "audio/wav" : "audio/mpeg");

// GET /api/calling/plivo/hold-line/:id?call — one of her hold lines, in the voice of that call's agent
export const serveHoldLine = asyncHandler(async (req: Request, res: Response) => {
  const audio = await holdLineAudio(String(req.params.id || ""), typeof req.query.call === "string" ? req.query.call : undefined);
  if (!audio) logger.warn(`AI Calling: the hold line "${req.params.id}" couldn't be made: silence played`);
  send(res, audio || SILENCE, audio ? audioType(audio) : "audio/wav");
});

// The music, as many seconds of it as asked (looped, faded in and out): played between her lines
const parts = new Map<string, Buffer>();
const holdPart = async (seconds: number) => {
  const { current } = await load();
  const ulaw = await holdMusicForPhone();
  if (!ulaw?.length) return null;
  const key = `${current.version}-${seconds}`;
  if (!parts.has(key)) {
    const out = Buffer.alloc(seconds * 8000);
    for (let i = 0; i < out.length; i++) out[i] = ulaw[i % ulaw.length];
    const wav = ulawToWav(out);
    const at = (k: number) => 44 + k * 2;
    const fade = Math.min(4000, Math.floor(out.length / 4));
    for (let i = 0; i < fade; i++) {
      wav.writeInt16LE(Math.round((wav.readInt16LE(at(i)) * i) / fade), at(i));
      const end = out.length - 1 - i;
      wav.writeInt16LE(Math.round((wav.readInt16LE(at(end)) * i) / fade), at(end));
    }
    if (parts.size > 8) parts.clear();
    parts.set(key, wav);
  }
  return parts.get(key)!;
};

// GET /api/calling/plivo/hold-part?s — the music for that many seconds (5–60)
export const serveHoldPart = asyncHandler(async (req: Request, res: Response) => {
  const part = await holdPart(Math.min(60, Math.max(5, Math.round(Number(req.query.s) || 20))));
  send(res, part || SILENCE, "audio/wav");
});

/**
 * A plain transfer the senior didn't pick up, the caller kept on hold: her line ("सभी अधिकारी… सहायता कर रहे हैं" the
 * first time, then one of her waiting lines), a little music, and the senior's phone rung again (ring `attempt`), with
 * the music and her lines while it rings. How that ring went comes back to transfer-done.
 */
// confirm: they press 1 to take the call (Transfer Settings: their voicemail never joins it)
export const ringAgainXml = async (o: { callId: string; configId?: string; attempt: number; number: string; callerId: string; first?: boolean; ringSeconds?: number; gapSeconds?: number; confirm?: boolean }) => {
  const { current } = await load();
  // (the first ring: no line and no pause — she has just said she is connecting them)
  const said = o.first ? "" : await holdLineXml(o.attempt === 2 ? "busy" : `wait-${o.attempt % PLAIN_WAIT_LINES.length}`, o.callId);
  // The pause before the next ring (Transfer Settings), with the music; the ring itself as long as that level's is
  const gap = Math.min(60, Math.max(3, Math.round(o.gapSeconds ?? 8)));
  const ring = Math.min(120, Math.max(15, Math.round(o.ringSeconds ?? 30)));
  const pause = o.first ? "" : current.data ? `<Play>${escapeXml(holdPartUrl(Math.max(5, gap), current.version))}</Play>` : `<Wait length="${gap}"/>`;
  const done = new URLSearchParams({ call: o.callId, ...(o.configId ? { cfg: o.configId } : {}), try: String(o.attempt) });
  const music = await dialMusicUrl(o.callId, o.attempt);
  const action = `${publicUrl()}/api/calling/plivo/transfer-done?${done}`;
  return `<?xml version="1.0" encoding="UTF-8"?>\n<Response>${said ? `\n  ${said}` : ""}${pause ? `\n  ${pause}` : ""}\n  <Dial callerId="${escapeXml(o.callerId)}" timeout="${ring}" action="${escapeXml(action)}" method="POST" redirect="true"${
    music ? ` dialMusic="${escapeXml(music)}"` : ""
  }${confirmAttrs(o.confirm ? teamConfirmUrl() : undefined)}>\n    <Number>${escapeXml(o.number)}</Number>\n  </Dial>\n</Response>`;
};

const byOf = (req: Request) => {
  const user = (req as any).user || {};
  return String(user.name || user.email || "Admin");
};

// PUT /api/admin/calling/settings/hold-music/choice { choice } — a tune, the team's own file ("custom"), or "none"
export const chooseHoldMusic = asyncHandler(async (req: Request, res: Response) => {
  const choice = String(req.body?.choice || "");
  if (!isTune(choice) && choice !== "custom" && choice !== "none") throw ApiError.badRequest("Choose a tune, your own music or none");
  if (choice === "custom" && !(await HoldMusic.exists({ key: "hold", data: { $exists: true } }))) throw ApiError.badRequest("Upload your music first");
  await HoldMusic.findOneAndUpdate({ key: "hold" }, { $set: { choice, updatedBy: byOf(req) } }, { upsert: true });
  cache = null;
  res.status(200).json(ApiResponse.ok("Music chosen", { holdMusic: await holdMusicInfo() }));
});

// PUT /api/admin/calling/settings/hold-music (multipart "file") — the team's own music, chosen at once
export const uploadHoldMusic = asyncHandler(async (req: Request, res: Response) => {
  const file = (req as Request & { file?: { buffer: Buffer; mimetype: string; originalname: string; size: number } }).file;
  if (!file) throw ApiError.badRequest("Choose an MP3 file");
  if (file.size > MAX_BYTES) throw ApiError.badRequest("The file must be 5 MB or smaller");
  const isMp3 = /mpeg|mp3/i.test(file.mimetype) || /\.mp3$/i.test(file.originalname);
  const isWav = /wav/i.test(file.mimetype) || /\.wav$/i.test(file.originalname);
  if (!isMp3 && !isWav) throw ApiError.badRequest("Upload an MP3 (or WAV) file");
  // It must play on the phone line too (decoded here, as her line will)
  const playable = await forPhone(file.buffer, 0.6).catch(() => null);
  if (!playable?.length) throw ApiError.badRequest("This file couldn't be played. Try another MP3.");
  await HoldMusic.findOneAndUpdate(
    { key: "hold" },
    { $set: { choice: "custom", name: file.originalname.slice(0, 120), mime: isWav ? "audio/wav" : "audio/mpeg", size: file.size, data: file.buffer, updatedBy: byOf(req) } },
    { upsert: true }
  );
  cache = null;
  res.status(200).json(ApiResponse.ok("Music saved", { holdMusic: await holdMusicInfo() }));
});

// DELETE /api/admin/calling/settings/hold-music — the team's own file goes (the tanpura plays again if it was chosen)
export const removeHoldMusic = asyncHandler(async (req: Request, res: Response) => {
  const doc = await HoldMusic.findOne({ key: "hold" }).select({ choice: 1 }).lean<any>();
  await HoldMusic.updateOne(
    { key: "hold" },
    { $unset: { data: 1, name: 1, mime: 1, size: 1 }, $set: { ...(doc?.choice === "custom" ? { choice: DEFAULT_CHOICE } : {}), updatedBy: byOf(req) } }
  );
  cache = null;
  res.status(200).json(ApiResponse.ok("Music removed", { holdMusic: await holdMusicInfo() }));
});

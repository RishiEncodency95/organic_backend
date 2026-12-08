import { env } from "../../config/env";
import { logger } from "../../utils/logger";

/*
 * The website's voice call hears everyone in the room (30 Nov 2026: someone else's words were written down and answered).
 * Deepgram's live stream can't tell Hindi voices apart (every word "speaker 0", even a woman and a man taking turns), but
 * its recordings with the newest diarizer can (diarize_version=latest). So each turn is sent again with the visitor's own
 * voice before it — their first turn of a second and a half or more — and Deepgram says whose words are whose: the words
 * in the visitor's voice are kept, another voice's are left out, and a turn of another voice alone is not answered. If two
 * turns in a row were only "another voice", that voice is taken as the visitor's (their first turn may not have been them).
 */
export type SpokenWord = { speaker?: number; word?: string; punctuated_word?: string; start?: number; end?: number; confidence?: number };

export type SpeakerVerdict =
  // Only the visitor's words (all of the turn, or the visitor's part of it)
  | { keep: "all" }
  | { keep: "main"; text: string; words: SpokenWord[]; left: string }
  // Only another voice: not their turn
  | { keep: "none"; left: string };

/** Deepgram on a recording with its voices told apart (the newest diarizer: the default one hears Hindi as one voice) */
export const DIARIZE_PARAMS = { smart_format: "true", punctuate: "true", diarize: "true", diarize_version: "latest" } as const;

// The visitor's voice to compare with: their first turn this long or longer (16 kHz, 16-bit), at most this much of it
const FEWEST_REFERENCE_BYTES = 1.5 * 32000;
const MOST_REFERENCE_BYTES = 6 * 32000;
// Silence between their voice and the turn (1 s): Deepgram's words before it are theirs, after it the turn's
const GAP = Buffer.alloc(32000);
const VOICE_CHECK_TIMEOUT_MS = 2500;

const textOf = (words: SpokenWord[]) =>
  words
    .map((w) => w.punctuated_word || w.word || "")
    .filter(Boolean)
    .join(" ")
    .trim();

/** The voice that said most of these words */
const mostOf = (words: SpokenWord[]) => {
  const count = new Map<number, number>();
  for (const w of words) if (typeof w.speaker === "number") count.set(w.speaker, (count.get(w.speaker) || 0) + 1);
  return [...count.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
};

/* Deepgram's diarizer still splits one Hindi speaker in two at times (3 Dec 2026: "वंश बोला है", the visitor giving
   their name, was left out as another voice; "पंच को लाया मैंने" became "मैंने"). So words are left out only when it is
   clear: another voice of at least MIN_OTHER_WORDS words in one stretch, not mixed in among the visitor's, with at
   least MIN_MAIN_WORDS of the visitor's left when part of the turn is kept. Anything less certain is kept whole. */
const MIN_OTHER_WORDS = 3;
const MIN_MAIN_WORDS = 2;

/** What to keep of a turn's words, the visitor's voice being `visitor` */
export const verdictFor = (words: SpokenWord[], visitor: number): SpeakerVerdict => {
  const mine = words.filter((w) => w.speaker === visitor);
  const others = words.filter((w) => typeof w.speaker === "number" && w.speaker !== visitor);
  if (others.length < MIN_OTHER_WORDS) return { keep: "all" };
  // (the other voice in one stretch, before or after the visitor's words — not a word here and there among them)
  const at = words.flatMap((w, i) => (typeof w.speaker === "number" && w.speaker !== visitor ? [i] : []));
  if (at[at.length - 1] - at[0] + 1 !== at.length) return { keep: "all" };
  if (mine.length === 0) return { keep: "none", left: textOf(others) };
  if (mine.length < MIN_MAIN_WORDS) return { keep: "all" };
  return { keep: "main", text: textOf(mine), words: mine, left: textOf(others) };
};

const wavOf = (pcm: Buffer) => {
  const h = Buffer.alloc(44);
  h.write("RIFF", 0);
  h.writeUInt32LE(36 + pcm.length, 4);
  h.write("WAVE", 8);
  h.write("fmt ", 12);
  h.writeUInt32LE(16, 16);
  h.writeUInt16LE(1, 20);
  h.writeUInt16LE(1, 22);
  h.writeUInt32LE(16000, 24);
  h.writeUInt32LE(32000, 28);
  h.writeUInt16LE(2, 32);
  h.writeUInt16LE(16, 34);
  h.write("data", 36);
  h.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([h, pcm]);
};

/** The website's call: whose voice each turn is (16 kHz 16-bit PCM of the turn). Never throws: unsure → all kept. */
export class VisitorVoice {
  private reference: Buffer | null = null;
  private othersInARow = 0;
  /** Seconds of sound sent to Deepgram by the last check (for its cost) */
  sentSeconds = 0;

  async check(turn: Buffer): Promise<SpeakerVerdict> {
    this.sentSeconds = 0;
    if (!this.reference) {
      if (turn.length >= FEWEST_REFERENCE_BYTES) this.reference = turn.subarray(0, MOST_REFERENCE_BYTES);
      return { keep: "all" };
    }
    if (!env.DEEPGRAM_API_KEY || turn.length < 0.4 * 32000) return { keep: "all" };
    const reference = this.reference;
    const pcm = Buffer.concat([reference, GAP, turn]);
    const params = new URLSearchParams({ model: env.DEEPGRAM_STT_MODEL, language: env.DEEPGRAM_STT_LANGUAGE, ...DIARIZE_PARAMS });
    let words: SpokenWord[];
    try {
      const res = await fetch(`https://api.deepgram.com/v1/listen?${params}`, {
        method: "POST",
        headers: { Authorization: `Token ${env.DEEPGRAM_API_KEY}`, "Content-Type": "audio/wav" },
        body: new Uint8Array(wavOf(pcm)),
        signal: AbortSignal.timeout(VOICE_CHECK_TIMEOUT_MS),
      });
      this.sentSeconds = pcm.length / 32000;
      if (!res.ok) {
        logger.warn(`Organic Mitra pipeline: the voice check got Deepgram ${res.status}: all kept`);
        return { keep: "all" };
      }
      const data: any = await res.json();
      words = data?.results?.channels?.[0]?.alternatives?.[0]?.words || [];
    } catch (error: any) {
      logger.warn(`Organic Mitra pipeline: the voice check didn't answer in time (${error?.message}): all kept`);
      return { keep: "all" };
    }
    const turnFrom = (reference.length + GAP.length / 2) / 32000;
    const theirs = words.filter((w) => (w.end ?? 0) <= turnFrom);
    const visitor = mostOf(theirs);
    // (no words heard in their own voice, or too few to know it by: a better one is taken, this turn kept)
    if (visitor === null || theirs.filter((w) => w.speaker === visitor).length < MIN_OTHER_WORDS) {
      if (turn.length >= FEWEST_REFERENCE_BYTES) this.reference = turn.subarray(0, MOST_REFERENCE_BYTES);
      return { keep: "all" };
    }
    const verdict = verdictFor(
      words.filter((w) => (w.start ?? 0) >= turnFrom),
      visitor
    );
    if (verdict.keep !== "none") {
      this.othersInARow = 0;
      return verdict;
    }
    // Two turns in a row of "another voice" alone: it is the visitor after all (their first turn wasn't them)
    if (++this.othersInARow >= 2) {
      this.othersInARow = 0;
      if (turn.length >= FEWEST_REFERENCE_BYTES) this.reference = turn.subarray(0, MOST_REFERENCE_BYTES);
      return { keep: "all" };
    }
    return verdict;
  }
}

/** For admin → Demo Bot → Voice separation: each voice's words in order, and what the call would keep */
export const separateVoices = (words: SpokenWord[]) => {
  const turns: { speaker: number; text: string; start: number; end: number }[] = [];
  for (const w of words) {
    const speaker = typeof w.speaker === "number" ? w.speaker : 0;
    const last = turns[turns.length - 1];
    const piece = w.punctuated_word || w.word || "";
    if (last && last.speaker === speaker) {
      last.text = `${last.text} ${piece}`.trim();
      last.end = w.end ?? last.end;
    } else turns.push({ speaker, text: piece, start: w.start ?? 0, end: w.end ?? 0 });
  }
  const main = turns[0]?.speaker ?? 0;
  const kept = textOf(words.filter((w) => (typeof w.speaker === "number" ? w.speaker : 0) === main));
  const left = textOf(words.filter((w) => (typeof w.speaker === "number" ? w.speaker : 0) !== main));
  return { main, turns, kept, left, speakers: new Set(turns.map((t) => t.speaker)).size };
};

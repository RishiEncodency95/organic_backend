import crypto from "crypto";
import Chat from "../../models/chat/Chat.model";
import { ChatTraining } from "../../models/chat/ChatTraining.model";
import { logger } from "../../utils/logger";
import { embedQuery, embed, forget, prepare } from "../chat/chat.training";
import { hasPastDate } from "../chat/chat.calendar";

/*
 * The Chatbot Manager's approved answers (Questions & Answers, status "Approved", published), used before the model:
 * a visitor's question that is one of them is answered with the team's own words at once, with no OpenAI call for the
 * reply. Nothing here is a knowledge base of its own: it is an index over the published approved answers, rebuilt when
 * they change (see getBotContext), kept in memory.
 *
 * "One of them" means reliably the same question, never just a similar one:
 *   - the same words as the approved question or one of its phrases (punctuation, case and "ji" / "please" aside), or
 *   - nearly the same meaning (cosine ≥ SAME_MEANING on the embeddings the AI Training search uses), clearly closer than
 *     any other approved answer, and about the same things: the same packages, places, services, prices and numbers.
 *     Measured on this model, a question about another city scored 0.84 ("Haridwar mein asthi visarjan kaise hota
 *     hai?" / "Varanasi mein …") and another package 0.75 ("Samman Sewa kitne ka hai?" / "Shraddha Sewa …"), while the
 *     same question reworded scored 0.90–0.92: so a high bar, and the things they name must agree.
 * Anything else goes to the model as before (which has the approved answers in its rules anyway).
 */

// `vectors`: the embedding of each wording (question, then phrases), when stored with it (AI Training → Knowledge)
export type ApprovedAnswer = { id?: number; question: string; phrases?: string[]; en?: string; hi?: string; vectors?: number[][] };
export type AnswerMatch = { answer: ApprovedAnswer; how: "exact" | "similar"; score: number };

const SAME_MEANING = 0.9;
const CLEARLY_CLOSEST = 0.03;
// A question this short ("haan", "ok ji") is never matched by meaning: it answers something said before
const FEWEST_WORDS_BY_MEANING = 3;

// Words that don't change the question ("ji", "please", "bataiye")
const FILLER = new Set(
  "ji jee please plz pls kripya kirpya sir madam mam maam bataiye bataye batayein batao bata dijiye zara jara जी कृपया प्लीज़ प्लीज सर मैडम बताइए बताइये बताओ बताएं बताएँ दीजिए ज़रा जरा".split(" ")
);

/** The question as compared: lower case, no punctuation, single spaces, no filler words */
export const normalizeQuestion = (text: string) =>
  String(text || "")
    .normalize("NFC")
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}\s]/gu, " ")
    .split(/\s+/)
    .filter((w) => w && !FILLER.has(w))
    .join(" ");

/* The things a question is about, which an answer to another one would get wrong: packages, places, services, a price,
   numbers. Each in Roman and Devanagari. */
const THINGS: [string, RegExp][] = [
  ["samman", /samm?aa?n|सम्मान/],
  ["shraddha-sewa", /shraddh?a\s*sew|श्रद्धा\s*सेवा/],
  ["sankalp", /sankalp|संकल्प/],
  ["shraddh", /shra+d+h(?!a\s*sew)|श्राद्ध/],
  ["pind", /pind|पिंड|पिण्ड/],
  ["tarpan", /tarpan|तर्पण/],
  ["terahvi", /terahv|terhv|तेरहव/],
  ["barsi", /barsi|बरसी/],
  ["asthi", /asthi|अस्थि/],
  ["ambulance", /ambulance|एम्बुलेंस|एंबुलेंस/],
  ["hearse", /hearse|shav\s*vahan|शव\s*वाहन/],
  ["freezer", /freezer|फ्रीज़र|फ्रीजर/],
  ["pandit", /pandit|पंडित|purohit|पुरोहित/],
  ["prebooking", /pre-?\s*book|pre-?\s*plan|advance\s*plan|प्री-?\s*बुक|एडवांस/],
  ["repatriation", /repatriat|international|videsh|विदेश/],
  ["price", /price|cost|charge|rate|kitn[aei]\s*(?:ka|ki|ke|paisa|rupa|kharch)|kharch|paisa|rupa|fees?\b|दाम|कीमत|खर्च|कितने\s*का|कितने\s*की|चार्ज|रेट|पैस|रुपय/],
  ["haridwar", /haridwar|हरिद्वार/],
  ["varanasi", /varanasi|banaras|benaras|kashi|वाराणसी|बनारस|काशी/],
  ["prayagraj", /prayagraj|allahabad|sangam|प्रयागराज|इलाहाबाद|संगम/],
  ["gaya", /gaya\s*ji|gaya\s*(?:mein|me|main)\b|bodh\s*gaya|गया\s*जी|गया\s*में/],
  ["rishikesh", /rishikesh|ऋषिकेश/],
  ["delhi", /delhi|dilli|दिल्ली|ncr/],
  ["ghaziabad", /ghaziabad|गाज़ियाबाद|गाजियाबाद/],
  ["noida", /noida|नोएडा/],
  ["london", /london|\buk\b|britain|लंदन|यूके/],
  ["visakhapatnam", /visakhapatnam|vizag|विशाखापत्तनम/],
];
const thingsIn = (text: string) => {
  const t = String(text || "").toLowerCase();
  const found = THINGS.filter(([, pattern]) => pattern.test(t)).map(([name]) => name);
  for (const n of t.match(/\d+/g) || []) found.push(`#${n}`);
  return found.sort().join(",");
};

type Entry = { answer: ApprovedAnswer; text: string; key: string; things: string };
/* The index: exact wordings, and each wording's embedding as a unit vector (a match is a dot product), null until made.
   `matches`: the answer found for a question already asked (its words, normalized): asked again, no embedding or search */
type Index = { hash: string; exact: Map<string, ApprovedAnswer>; entries: Entry[]; vectors: Float32Array[] | null; matches: Map<string, AnswerMatch | null> };
let index: Index | null = null;
let indexedFrom: ApprovedAnswer[] | null = null;
let building: Promise<void> | null = null;
const MOST_MATCHES_KEPT = 1000;

// Their words only: the stored embeddings follow the words, and would make the hash slow (each is 512 numbers)
const hashOf = (answers: ApprovedAnswer[]) =>
  crypto
    .createHash("sha1")
    .update(JSON.stringify(answers.map(({ vectors: _vectors, ...words }) => words)))
    .digest("hex");

/** A unit-length copy of an embedding */
const unit = (v: number[]) => {
  let n = 0;
  for (const x of v) n += x * x;
  n = Math.sqrt(n) || 1;
  return Float32Array.from(v, (x) => x / n);
};
const dot = (a: Float32Array, b: Float32Array) => {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += a[i] * b[i];
  return s;
};

/**
 * The index of these approved answers (as approved now: withApprovedNotes): their exact wordings at once, and their
 * embeddings: the ones stored when each was approved (AI Training → Knowledge) at once too, with no request (also after a
 * restart); any not stored (answers published before that) made in the background, in one request. Until those are made,
 * only exact matches are found. Built again only when the answers change. `prepare(answer)` readies what a reply needs
 * (its Hindi in Devanagari for the voice).
 */
export const useApprovedAnswers = (answers: ApprovedAnswer[] = [], prepare?: (answer: ApprovedAnswer) => void) => {
  // The same list as before (the live answers are kept for 30 s): nothing to do, not even its hash
  if (index && answers === indexedFrom) return index;
  indexedFrom = answers;
  const hash = hashOf(answers);
  if (index?.hash === hash) return index;
  const exact = new Map<string, ApprovedAnswer>();
  const entries: Entry[] = [];
  const stored: (number[] | undefined)[] = [];
  for (const answer of answers) {
    const texts = [answer.question, ...(answer.phrases || [])];
    texts.forEach((text, k) => {
      const key = normalizeQuestion(text);
      if (!key) return;
      if (!exact.has(key)) exact.set(key, answer);
      entries.push({ answer, text, key, things: thingsIn(text) });
      const vector = answer.vectors?.length === texts.length ? answer.vectors[k] : undefined;
      stored.push(vector?.length ? vector : undefined);
    });
    prepare?.(answer);
  }
  const next: Index = { hash, exact, entries, vectors: null, matches: new Map() };
  index = next;
  const missing = entries.map((_, i) => i).filter((i) => !stored[i]);
  if (!missing.length) {
    next.vectors = stored.map((v) => unit(v!));
    return next;
  }
  const made: Promise<void> = embed(missing.map((i) => entries[i].text))
    .then((vectors) => {
      if (index !== next) return;
      const all = [...stored];
      missing.forEach((i, j) => (all[i] = vectors[j]));
      next.vectors = all.map((v) => unit(v!));
    })
    .catch((error: any) => {
      logger.warn(`Approved answers: could not index their meaning (exact wording still used): ${error?.message}`);
    })
    .finally(() => {
      if (building === made) building = null;
    });
  building = made;
  return next;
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
  return na && nb ? dot / Math.sqrt(na * nb) : 0;
};

/** The approved answer to exactly this question (same words), if there is one */
export const exactAnswer = (question: string): AnswerMatch | null => {
  const answer = index?.exact.get(normalizeQuestion(question));
  return answer ? { answer, how: "exact", score: 1 } : null;
};

/**
 * The approved answer to this question, if one is reliably the same question (see above): exact first, then by meaning
 * from `vector` (the question's embedding, when the caller has it) or one made now (cached: the AI Training search
 * makes the same one for a typed message). `waitMs`: how long a call may wait for the embedding (a voice reply can't
 * wait long); past it, only an exact match counts.
 */
// `meaningOf`: the words whose embedding is compared (a call: Deepgram's, made while Sarvam wrote them down again)
export const findApprovedAnswer = async (question: string, options: { waitMs?: number; meaningOf?: string } = {}): Promise<AnswerMatch | null> => {
  const exact = exactAnswer(question) || (options.meaningOf ? exactAnswer(options.meaningOf) : null);
  if (exact) return exact;
  const current = index;
  if (!current?.vectors || !current.entries.length) return null;
  const key = normalizeQuestion(question);
  if (key.split(" ").length < FEWEST_WORDS_BY_MEANING) return null;
  // Asked before in these words: the same result, with no embedding or search
  const asked = `${key}|${options.meaningOf ? normalizeQuestion(options.meaningOf) : ""}`;
  if (current.matches.has(asked)) return current.matches.get(asked)!;
  const embedding = embedQuery(options.meaningOf || question);
  const vector = options.waitMs === undefined ? await embedding.catch(() => null) : await Promise.race([embedding.catch(() => null), new Promise<null>((resolve) => setTimeout(() => resolve(null), options.waitMs))]);
  // (no embedding in time: nothing is kept, so it is looked at properly next time)
  if (!vector || index !== current || !current.vectors) return null;
  const match = closest(current, unit(vector), thingsIn(question));
  current.matches.set(asked, match);
  if (current.matches.size > MOST_MATCHES_KEPT) current.matches.delete(current.matches.keys().next().value as string);
  return match;
};

/** The approved answer this embedding (a unit vector) reliably asks, if one does (see SAME_MEANING) */
const closest = (current: Index, query: Float32Array, things: string): AnswerMatch | null => {
  // The closest wording of each approved answer
  const best = new Map<ApprovedAnswer, { score: number; entry: Entry }>();
  current.entries.forEach((entry, i) => {
    const score = dot(query, current.vectors![i]);
    const known = best.get(entry.answer);
    if (!known || score > known.score) best.set(entry.answer, { score, entry });
  });
  const ranked = [...best.values()].sort((a, b) => b.score - a.score);
  const [top, second] = ranked;
  if (!top || top.score < SAME_MEANING) return null;
  if (second && top.score - second.score < CLEARLY_CLOSEST) return null;
  // About the same things: another package, city, service or price is another question
  if (top.entry.things !== things) return null;
  return { answer: top.entry.answer, how: "similar", score: top.score };
};

/** The words of an approved answer for this reply: "en", or "hi" (Hindi / Hinglish); undefined when it has none, or
    when they give a date that has passed since it was approved (an event, a seva date): the model answers then, with
    that date marked as over (markPastDates), so a passed date is never said as coming */
export const answerIn = (answer: ApprovedAnswer, language: "en" | "hi") => {
  const words = (language === "en" ? answer.en : answer.hi)?.trim();
  return words && !hasPastDate(words) ? words : undefined;
};

// ─── Questions asked, for the team to verify ─────────────────────────────────

/* The questions visitors asked that the AI answered itself (not from an approved answer, and not "not in the knowledge":
   those are the Review Queue's), with its answer, as the Chatbot Manager's Q&A lists them for review: "Needs Review",
   the AI's words to start from. Once the team approves one (and publishes), it is answered as written, with no OpenAI
   reply. Read from the saved chats when the Manager is opened: nothing more is written while visitors chat. */
// A question, or asking to be told ("मुझे अस्थि विसर्जन के बारे में जानना है", "सेवाओं की जानकारी दीजिए")
const ASKS =
  /[?？]|(?<![\p{L}\p{M}])(?:kya|kaise|kab|kahan|kahaan|kitna|kitne|kitni|kaun|kaunsa|kaunse|kyun|kyon|what|how|when|where|which|who|why|can|could|does|do you|is there|are there|क्या|कैसे|कब|कहाँ|कहां|कितना|कितने|कितनी|कौन|कौनसा|कौनसे|क्यों|jaanna|janna|jankari|jaankari|batao|bataiye|bataye|batayein|batana|samjhao|samjhaiye|chahiye|chaahiye|ke baare|ke bare|about|tell me|explain|information|info|details|need|want|जानना|जानकारी|बताइए|बताइये|बताओ|बताएं|बताएँ|बताना|बताएगी|समझाइए|समझाओ|चाहिए|के बारे)(?![\p{L}\p{M}])/iu;
/* Her short opening lines in a call ("हम्म, ठीक है।", "जी, अभी बताती हूँ।": the FILLERS and CHECKING lines in chat.pipeline),
   left out of the answer the team starts from */
const OPENERS = new Set(
  [
    "अच्छा, बताती हूँ।", "जी, अभी बताती हूँ।", "हम्म, एक सेकंड।", "अच्छा, देखती हूँ।", "जी, बिल्कुल।", "ठीक है, बताती हूँ।", "अच्छा।", "जी, समझ गई।", "हम्म, ठीक है।",
    "अच्छा जी।", "जी।", "Sure, let me tell you.", "Okay, one second.", "Right, let me see.", "Okay.", "I see.", "Alright.", "एक मिनट, मैं देख लेती हूँ।",
    "रुकिए, मैं अभी चेक करती हूँ।", "अच्छा, ज़रा देख लेती हूँ।", "एक सेकंड, मैं जानकारी देख रही हूँ।", "One moment, let me check.", "Let me just look that up.",
    "Give me a second, I'll check.",
  ].map(normalizeQuestion)
);
const withoutOpeners = (reply: string) => {
  let rest = reply.trim();
  for (;;) {
    const first = rest.match(/^[^।.!?]*[।.!?]+\s*/)?.[0];
    if (!first || first.length >= rest.length || !OPENERS.has(normalizeQuestion(first))) return rest;
    rest = rest.slice(first.length);
  }
};
const RECENT_CHATS = 400;
const MOST_QUESTIONS = 30;
// Compared by meaning before the list is cut to MOST_QUESTIONS
const MOST_CANDIDATES = 100;
/* The same question for the review list, by meaning (and about the same things): measured on this model, the same question
   reworded scored 0.72–0.96 ("मुझे भारत ऑर्गेनिक एक्सपो के बारे में जानना है।" / "…बताइए।" 0.96, "टीम का नाम बताएंगे आप?" / "अरे
   आपकी टीम के नाम तो बताओ…" 0.73), different ones up to 0.69 ("सेवाओं की जानकारी" / "भारत ऑर्गेनिक एक्सपो के बारे में"). One like
   a question already in the Q&A is left out (the team sees that one there); new ones alike become one entry, the others
   its Similar Questions. One the team set aside is matched only when nearly the same (SAME_MEANING): they don't see it. */
const SAME_FOR_REVIEW = 0.72;
// How long the Manager waits for the questions' meaning (the first time: later they are kept); past it, words only
const REVIEW_WAIT_MS = 6000;
const MOST_MEANINGS = 3000;
const meanings = new Map<string, number[]>();

/** The embeddings of these texts, the ones not made before in one request (kept for the next time the Manager opens) */
const meaningsOf = async (texts: string[]) => {
  const missing = [...new Set(texts)].filter((t) => !meanings.has(t));
  if (missing.length) {
    const vectors = await embed(missing);
    missing.forEach((t, i) => meanings.set(t, vectors[i]));
    for (const old of meanings.keys()) {
      if (meanings.size <= MOST_MEANINGS) break;
      meanings.delete(old);
    }
  }
  return texts.map((t) => meanings.get(t) || null);
};

export type AskedQuestion = { key: string; question: string; reply: string; asked: number; lastAskedAt: Date; similar: string[] };

const byAsked = (a: AskedQuestion, b: AskedQuestion) => b.asked - a.asked || +b.lastAskedAt - +a.lastAskedAt;

/** Without the questions the Q&A has (or the team set aside) in other words, and those alike as one (see SAME_FOR_REVIEW) */
const newByMeaning = async (asked: AskedQuestion[], known: string[], dismissed: string[]) => {
  if (!asked.length || (!known.length && !dismissed.length && asked.length < 2)) return asked;
  const texts = [...asked.map((q) => q.question), ...known, ...dismissed];
  const vectors = await Promise.race([
    meaningsOf(texts).catch((error: any) => {
      logger.warn(`Asked questions: could not compare their meaning (same words only): ${error?.message}`);
      return null;
    }),
    new Promise<null>((resolve) => setTimeout(() => resolve(null), REVIEW_WAIT_MS)),
  ]);
  if (!vectors) return asked;
  const others = [...known, ...dismissed].map((text, i) => ({
    vector: vectors[asked.length + i],
    things: thingsIn(text),
    bar: i < known.length ? SAME_FOR_REVIEW : SAME_MEANING,
  }));
  const kept: { question: AskedQuestion; vector: number[] | null; things: string }[] = [];
  asked.forEach((question, i) => {
    const vector = vectors[i];
    const things = thingsIn(question.question);
    if (vector) {
      if (others.some((o) => o.vector && o.things === things && cosine(vector, o.vector) >= o.bar)) return;
      const same = kept.find((k) => k.vector && k.things === things && cosine(vector, k.vector) >= SAME_FOR_REVIEW);
      if (same) {
        same.question.asked += question.asked;
        same.question.similar.push(question.question, ...question.similar);
        return;
      }
    }
    kept.push({ question, vector, things });
  });
  return kept.map((k) => k.question).sort(byAsked);
};

/**
 * The questions asked most (then most recently) in recent chats that the AI answered itself, leaving out those the
 * Q&A already has (`known`: its questions and phrases) and those the team set aside (`dismissed`: their keys), in the
 * same words or the same meaning (newByMeaning). A message with digits or an email (a number, an OTP) or of a word or
 * two (a name, "haan") is not a question to keep.
 */
export const askedQuestions = async (knownTexts: string[], dismissedKeys: string[]): Promise<AskedQuestion[]> => {
  const known = new Set(knownTexts.map(normalizeQuestion).filter(Boolean));
  const dismissed = new Set(dismissedKeys.map(normalizeQuestion).filter(Boolean));
  const chats = await Chat.find({ source: { $ne: "manual" }, "messages.role": "assistant" })
    .sort({ updatedAt: -1 })
    .limit(RECENT_CHATS)
    .select({ messages: { $slice: -60 } })
    .lean<{ messages?: { role: string; content?: string; event?: string; needsReview?: boolean; fromAnswer?: number; createdAt?: Date }[] }[]>();
  const byKey = new Map<string, AskedQuestion>();
  for (const chat of chats) {
    const messages = chat.messages || [];
    messages.forEach((m, i) => {
      if (m.role !== "user") return;
      const question = String(m.content || "").trim();
      const words = question.split(/\s+/).length;
      if (words < 3 || words > 30 || !ASKS.test(question) || /\d{3,}|@/.test(question)) return;
      // Her reply to it: the AI's own (the next message, if it is hers)
      const reply = messages[i + 1];
      if (!reply || reply.role !== "assistant" || reply.event || reply.needsReview || reply.fromAnswer !== undefined || !reply.content?.trim()) return;
      const key = normalizeQuestion(question);
      if (!key || known.has(key) || dismissed.has(key)) return;
      const at = new Date(m.createdAt || 0);
      const answer = withoutOpeners(reply.content);
      // Only an opening line ("जी, अभी बताती हूँ।", the call ended before her answer): nothing to start from
      if (OPENERS.has(normalizeQuestion(answer))) return;
      const seen = byKey.get(key);
      if (!seen) byKey.set(key, { key, question, reply: answer, asked: 1, lastAskedAt: at, similar: [] });
      else {
        seen.asked += 1;
        if (at > seen.lastAskedAt) Object.assign(seen, { question, reply: answer, lastAskedAt: at });
      }
    });
  }
  const candidates = [...byKey.values()].sort(byAsked).slice(0, MOST_CANDIDATES);
  return (await newByMeaning(candidates, [...new Set(knownTexts.map((t) => String(t || "").trim()).filter(Boolean))], [...dismissed].slice(-500))).slice(0, MOST_QUESTIONS);
};

/** The Q&A topic a question most likely belongs to (as the admin's review queue guesses it) */
export const topicOf = (question: string) => {
  const t = question.toLowerCase();
  if (/passed away|expired|death|died|guzar|nidhan|dehant|urgent|emergency|turant|देहांत|निधन/.test(t)) return "Immediate Help";
  if (/package|sewa|samman|sankalp|price|cost|kitna|पैकेज|सेवा|कितना/.test(t)) return "Sewa Packages";
  if (/pre-?book|advance|pre-?plan/.test(t)) return "Pre-Booking";
  if (/repatriat|international|abroad|videsh|\buk\b|london|airline|flight|विदेश/.test(t)) return "Repatriation";
  if (/asthi|visarjan|pind|tarpan|shra(d|dd)h|terahvi|barsi|pandit|puja|pooja|ritual|bhoj|अस्थि|पिंड|श्राद्ध|पंडित|पूजा/.test(t)) return "Rituals & Ceremonies";
  if (/cremat|antim|sanskar|funeral|mortuary|freezer|ambulance|hearse|transport|अंतिम|संस्कार|एम्बुलेंस/.test(t)) return "Cremation & Last Rites";
  return "General Information";
};

/** Whether approved answers can be found by meaning now (else making a question's embedding would be wasted) */
export const canMatchMeaning = () => Boolean(index?.vectors?.length);

/** For tests: whether the meaning index is still being made */
export const indexing = () => building;

// ─── Approved answers in AI Training → Knowledge ─────────────────────────────

/* Each answer approved in Chatbot Manager → Questions & Answers is also a note in AI Training → Knowledge ("Taught by
   you"), from the moment it is approved: Organic Mitra finds it by search like the team's other notes, and her answers from
   the approved list (findApprovedAnswer) use it at once too, before the Manager's changes are published. The Manager
   stays where it is written: the note is made again when the answer changes there, and goes when it is no longer
   approved (or is deleted). */

type ManagerEntry = { id?: unknown; status?: unknown; question?: unknown; phrases?: unknown; answer?: { en?: unknown; hi?: unknown } };

const str = (value: unknown) => (typeof value === "string" ? value.trim() : "");

/** The approved answers in a Manager Q&A list, as kept in the knowledge */
type KnownAnswer = { id: number; question: string; phrases: string[]; en: string; hi: string };
const approvedIn = (answers: unknown): KnownAnswer[] =>
  (Array.isArray(answers) ? (answers as ManagerEntry[]) : [])
    .filter((a) => a?.status === "Approved" && Number.isFinite(Number(a.id)) && str(a.question) && (str(a.answer?.en) || str(a.answer?.hi)))
    .map((a) => ({
      id: Number(a.id),
      question: str(a.question),
      phrases: Array.isArray(a.phrases) ? (a.phrases as unknown[]).map(str).filter(Boolean) : [],
      en: str(a.answer?.en),
      hi: str(a.answer?.hi),
    }));

/** The note's text: the question, the other ways it is asked, and the answer in each language it has */
export const noteFor = (a: ApprovedAnswer) =>
  [
    `Question: ${a.question}`,
    a.phrases?.length ? `Also asked as: ${a.phrases.join(" | ")}` : "",
    a.en ? `Answer (English): ${a.en}` : "",
    a.hi ? `Answer (Hindi / Hinglish): ${a.hi}` : "",
  ]
    .filter(Boolean)
    .join("\n");

let notesCache: { at: number; list: Promise<(ApprovedAnswer & { enabled: boolean })[] | null> } | null = null;
const NOTES_CACHE_MS = 30_000;

/** The approved answers kept as notes, read again every 30 s or after a change (null: they couldn't be read) */
const approvedNotes = () => {
  if (!notesCache || Date.now() - notesCache.at > NOTES_CACHE_MS) {
    notesCache = {
      at: Date.now(),
      list: ChatTraining.find({ "approvedAnswer.id": { $exists: true } })
        .select("approvedAnswer enabled")
        .lean<{ approvedAnswer: ApprovedAnswer; enabled?: boolean }[]>()
        .then((docs) =>
          docs.map((d) => ({
            id: d.approvedAnswer.id,
            question: d.approvedAnswer.question,
            phrases: d.approvedAnswer.phrases || [],
            en: d.approvedAnswer.en || "",
            hi: d.approvedAnswer.hi || "",
            // (their embeddings, made when approved: the index uses them as they are)
            ...(d.approvedAnswer.vectors?.length ? { vectors: d.approvedAnswer.vectors } : {}),
            enabled: d.enabled !== false,
          }))
        )
        .catch(() => null),
    };
  }
  return notesCache.list;
};
// The answers made from the notes last read: the same list (the same object) until the notes are read again
let liveFromNotes: { notes: unknown; answers: ApprovedAnswer[] } | null = null;

/**
 * The approved answers Organic Mitra uses now: once the Manager's list has been kept in the knowledge, the ones approved
 * there as they are now (approved, disapproved or removed in the Manager counts at once, as in AI Training →
 * Knowledge; one switched off there is left out); before that, or if the notes can't be read, the published ones.
 */
export const withApprovedNotes = async (published: ApprovedAnswer[] = []): Promise<ApprovedAnswer[]> => {
  const notes = await approvedNotes();
  if (!notes?.length) return published;
  if (liveFromNotes?.notes !== notes) liveFromNotes = { notes, answers: notes.filter((n) => n.enabled).map(({ enabled: _enabled, ...answer }) => answer) };
  return liveFromNotes.answers;
};

const sameAnswer = (a: ApprovedAnswer, b?: ApprovedAnswer | null) =>
  Boolean(b) && a.question === b!.question && a.en === (b!.en || "") && a.hi === (b!.hi || "") && (a.phrases || []).join("\n") === (b!.phrases || []).join("\n");

/**
 * Keeps AI Training → Knowledge in step with the Manager's Q&A list (its draft, as saved): a note for each approved
 * answer, made or made again only when the answer changed (so an edit to the note in AI Training stays until then),
 * and none for the rest. Returns how many notes changed.
 */
export const syncApprovedToKnowledge = async (answers: unknown, by: string) => {
  if (!Array.isArray(answers)) return 0;
  const approved = approvedIn(answers);
  const notes = await ChatTraining.find({ "approvedAnswer.id": { $exists: true } });
  const byId = new Map(notes.map((n) => [Number(n.approvedAnswer?.id), n]));
  let changed = 0;
  // Changed (or new), or without the embeddings of its wordings yet (a note made before they were kept)
  const writes: { answer: KnownAnswer; note?: (typeof notes)[number]; sameWords: boolean }[] = [];
  for (const answer of approved) {
    const note = byId.get(answer.id);
    byId.delete(answer.id);
    const kept = note?.approvedAnswer ? { id: answer.id, question: note.approvedAnswer.question || "", phrases: note.approvedAnswer.phrases || [], en: note.approvedAnswer.en || "", hi: note.approvedAnswer.hi || "" } : null;
    const sameWords = sameAnswer(answer, kept);
    const embedded = (note?.approvedAnswer?.vectors?.length || 0) === 1 + answer.phrases.length;
    if (!sameWords || !embedded) writes.push({ answer, note, sameWords });
  }
  /* The embedding of each wording (the question and each phrase), made here when the answer is approved, all in one
     request: stored with it, a visitor's question is matched by meaning straight away (no request then, nor after a
     restart). If they can't be made now, they are made when the answers are indexed (useApprovedAnswers). */
  const texts = writes.flatMap(({ answer }) => [answer.question, ...answer.phrases]);
  const vectors = texts.length
    ? await embed(texts).catch((error: any) => {
        logger.warn(`Approved answers: their meaning couldn't be stored now (made when used): ${error?.message}`);
        return null;
      })
    : null;
  let at = 0;
  for (const { answer, note, sameWords } of writes) {
    const count = 1 + answer.phrases.length;
    const own = vectors?.slice(at, at + count);
    at += count;
    const stored = { ...answer, ...(own?.length === count ? { vectors: own } : {}) };
    if (note && sameWords) {
      // Only its embeddings were missing: the note itself stays as it is (an edit to it in AI Training too)
      if (!stored.vectors) continue;
      note.set("approvedAnswer.vectors", stored.vectors);
      await note.save();
      continue;
    }
    const item = note || new ChatTraining({ kind: "note", always: false, createdBy: `${by} (Chatbot Manager)` });
    item.set({ title: answer.question.slice(0, 120), content: noteFor(answer), approvedAnswer: stored, updatedBy: `${by} (Chatbot Manager)` });
    // Its passages for the search: if they can't be made now, the note is kept anyway (AI Training's "Refresh" makes them)
    await prepare(item).catch((error: any) => logger.warn(`Approved answer ${answer.id}: not searchable yet: ${error?.message}`));
    await item.save();
    changed++;
  }
  // (embeddings added to notes already there: the answers are read again, with them)
  if (writes.length) notesCache = null;
  // No longer approved there (or deleted): out of the knowledge
  const gone = [...byId.values()];
  if (gone.length) {
    await ChatTraining.deleteMany({ _id: { $in: gone.map((n) => n._id) } });
    changed += gone.length;
  }
  if (changed) {
    forget();
    notesCache = null;
    logger.info(`Approved answers: ${changed} note(s) changed in AI Training → Knowledge`);
  }
  return changed;
};

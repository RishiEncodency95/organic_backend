/**
 * Organic Mitra's pre-booking knowledge: the team's Domestic Pre-Booking Master (English, version 1.4, approved, policy
 * effective 1 Dec 2026) and her approved pre-booking questions and answers made from it (version 1.2, Hindi and
 * English), both in preBooking.master.ts (made from the team's files by scripts/build_pre_booking_knowledge.ts; 5 Dec
 * 2026: version 1.4 replaced 1.3, whose instalments were for ages 18 to 70 only — now 18 and over, no upper limit).
 *
 * The essentials are always in her rules (chat.prompt, KNOWLEDGE → PRE-BOOKING). For a question about pre-booking the
 * closest approved answers and the master's passages closest to it go with the reply as well, and they win over the
 * team's older notes on pre-booking (60+ only, rates quoted separately, refund terms not decided: decided 5 Dec 2026,
 * the old text kept in scripts/data/pre_booking_old_knowledge_backup.md). Fast: the passages are embedded once (kept in Mongo,
 * ChatKnowledgeVector) and searched in memory with the question's embedding the AI Training search makes anyway, so a
 * message costs no extra request.
 */
import crypto from "crypto";
import { ChatKnowledgeVector } from "../../models/chat/ChatKnowledgeVector.model";
import { logger } from "../../utils/logger";
import { contextFor, embed, embedQuery, EMBEDDING_MODEL, EMBEDDING_SIZE, search } from "./chat.training";
import { PRE_BOOKING_ANSWERS, PRE_BOOKING_ANSWERS_VERSION, PRE_BOOKING_MASTER } from "./preBooking.master";

const SOURCE = "pre-booking" as const;
const CHUNK_CHARS = 1000;
const PASSAGES = 4; // the master's passages given with a question about pre-booking
const ANSWER_PASSAGES = 2; // and the team's approved answers closest to it, ahead of them
const OTHER_PASSAGES = 2; // the team's other passages kept beside them (none of them about pre-booking)
const MIN_SCORE = 0.25; // a passage of the master less related than this is not given
const FOLLOW_UP_SCORE = 0.35; // a message without pre-booking words, after talk of it: given only if this related
const WAIT_MS = 1500; // a reply never waits longer for the passages (only right after a start): her rules have the essentials
const RETRY_MS = 60_000;

export const MASTER_TITLE = `Pre-Booking Master v${PRE_BOOKING_MASTER.version}`;
export const ANSWER_TITLE = `Approved pre-booking answer v${PRE_BOOKING_ANSWERS_VERSION}`;

/* What makes a message about pre-booking, in English, Hindi and Hinglish: the service's names, paying for it ahead
   (instalments, EMI, lump sum), its health check-up, renewal, waiver, nominee and the three plans. Not words an
   immediate service uses as well ("advance payment", "pehle se tay", a hospital's check-up). No \b around Devanagari:
   JavaScript's word boundaries know only Latin letters. */
const PRE_BOOKING_WORDS = new RegExp(
  [
    "pre[\\s-]?(book|plan|need|arrang)",
    "advance\\s*(m[ae]i?n?\\s+|ke\\s+liye\\s+)?(plan|book|arrang|registration)",
    "(plan|book|arrang)\\w*\\s+(\\w+\\s+){0,3}(in|me|mein)\\s+advance",
    "(pehle|pahle|abhi)\\s*se\\s*(hi\\s*)?(book|plan|arrang|vyavastha|vyavasta|intezam|intjam|intazam|register)",
    "(vyavastha|vyavasta|intezam|intazam|booking|plan\\w*|arrangement\\w*)\\s+(\\w+\\s+){0,2}(pehle|pahle|abhi)\\s*se",
    "\\b(apn[ae]|mer[ae]|my own)\\s+(hi\\s+|khud\\s+ke\\s+)?(antim\\s+sanskar|funeral|cremation|last rites)",
    "(jeete|jite|jeetey)\\s*ji",
    "future\\s+(ke\\s+liye|k\\s+liye|me|mein|plan|booking|arrangement)",
    "\\bemis?\\b",
    "instal+ments?",
    "\\b[kq]is+h?t(e|en|o|on|ein|ain)?\\b",
    "\\brenew",
    "waive",
    "health\\s*check",
    "lump[\\s-]?sum|\\bek\\s*mu?sht",
    "\\bsamm?aa?n\\s*(seva|sewa|package|plan)|\\bshra?d+h?a\\s*(seva|sewa|package|plan)|moksh?a?\\s*sankalp",
    "nominee",
    "प्री[\\s-]?(बुक|प्लान|प्लैन)",
    "(एडवांस|अग्रिम|पहले\\s*से|अभी\\s*से)\\s*(ही\\s*)?(में\\s*)?(बुक|प्लान|योजना|व्यवस्था|इंतज़ाम|इंतजाम|पंजीकरण)",
    "(व्यवस्था|इंतज़ाम|इंतजाम|बुकिंग|योजना)\\s+(\\S+\\s+){0,2}(पहले|अभी)\\s*से",
    "(अपने|मेरे)\\s+(ही\\s+|खुद\\s+के\\s+)?अंतिम\\s+संस्कार",
    "जीते\\s*जी",
    "भविष्य\\s*(के\\s*लिए|की\\s*(योजना|व्यवस्था|बुकिंग))",
    "किस्त|किश्त|क़िस्त|ईएमआई|इंस्टॉलमेंट|इंस्टालमेंट",
    "रिन्यू|नवीनीकरण",
    "हेल्थ\\s*चेक",
    "एक\\s*मुश्त",
    "सम्मान\\s*सेवा|श्रद्धा\\s*सेवा|मोक्ष\\s*संकल्प",
    "नॉमिनी|नामित\\s*(रिफंड|व्यक्ति)",
  ].join("|"),
  "i"
);

/** True when the text is about pre-booking (planning and paying ahead for one's own or a family member's last rites) */
export const aboutPreBooking = (text: string) => PRE_BOOKING_WORDS.test(text);

/* ── The master's passages ── */

/* What each section of the master is about, in the Hindi and Hinglish words visitors ask with: the master is in
   English, and without these a question such as "refund kitna milega" found the sections that only say "pre-booking"
   most often. Only for the search (each piece is embedded with its section's line); Organic Mitra never sees them. */
const SEARCH_HINTS: Record<string, string> = {
  service: "what pre-booking is, who runs it (Namo Gange Wellness), India only, billing, payment only to the verified company account, never a personal QR or UPI, receipt | pre-booking kya hai, payment kahan karein, account, bill, प्री-बुकिंग क्या है",
  summary: "what the family gets, a customised package, the yearly booking, 5% renewal, instalments, insurance separate, another city | pre-booking ka matlab, kya milta hai",
  "payment-types": "planning services, chosen services and insurance kept apart; booking steps: application, choosing services, quotation and agreement, instalment eligibility, confirmed booking; Delhi NCR first | booking kaise hoti hai, process, steps",
  "death-notice": "how the death is told and checked, activation of the service, trusted contacts, what to say on the phone | death hone par kya karein, activation, kisko batayein",
  location: "death in another city than the booking: cremation there, body brought to Delhi, or ashes later | dusre shehar mein death, Jaipur, body Delhi lana",
  transport: "moving the body by road or air cargo, police case, postmortem, death outside India not covered | body transport, flight, cargo, videsh",
  rates: "the three plans and their rates: Samman ₹29,999, Shraddha ₹69,999, Moksha Sankalp ₹1,49,999; final amount in the written quotation, GST | plans ka rate, price, kitne ka hai, kharcha, सम्मान सेवा, श्रद्धा सेवा, मोक्ष संकल्प",
  samman: "Samman Sewa, its 12 cremation-day services; single services (proposed): hearse ₹5,999, samagri ₹9,999, pandit ₹5,999; what is not included | samman sewa mein kya milta hai",
  shraddha: "Shraddha Sewa, asthi sanchayan and visarjan, ghat, boat, family vehicle, 450 km, Haridwar journey ₹29,999 | shraddha sewa mein kya hai, asthi visarjan",
  sankalp: "Moksha Sankalp Sewa, rites up to terahvi, 13 brahmins' meal, shanti path, trayodashi ₹5,999 | moksha sankalp mein kya hai, terahvi",
  "jap-katha": "Gayatri mantra jap and Garud Puran katha rates | gayatri jap, garud puran ka rate",
  term: "12-month term, 5% renewal (₹30,000 → ₹1,500), 6 to 12 interest-free instalments, EMI example ₹30,000 = 6 × ₹5,000 or 12 × ₹2,500 | EMI kitni banegi, kist, renewal, saal ke baad",
  insurance: "insurance and claims, bank, EPF, pension, help with documents; the insurer decides; Bharat Organic Expo doesn't sell insurance | bima, insurance claim",
  "family-roles": "avoiding family disputes: named person, payer, trusted contact, nominee; wishes are not a will | parivar mein vivad, kaun decide karega",
  disputes: "disputes, police holds, two people giving different orders; old bookings keep their terms (waiver, 30-day grace) | vivad, rok, purani booking",
  "G01-1": "service agreement part 1: parties, India only, what confirms a booking, price, instalments from 18 with no upper age limit after a health check-up and written approval, no medical report, full payment without check-up | agreement, contract",
  "G01-2": "service agreement part 2: term, renewal, missed instalment, family contacts, nominee, activation, another city, insurance and the instalment waiver | contract ki sharten",
  "G01-3": "service agreement part 3: change, cancellation, refund, the one-time 10% cremation fee, data, complaints | contract refund",
  "who-can-book": "who can book: adults 18+, for themselves, parents or family, senior citizens (no upper age limit), NRI, a single rite on its own (asthi visarjan, pind daan, tarpan, terahvi, shraddh, barsi); instalments from 18 with no upper age limit | kaun book kar sakta hai, umar, age limit, 70 saal, 75 saal, NRI, ek rasm",
  "docs-before": "documents before booking: only name, contact, city, for whom and what at the enquiry; age proof and the health check-up only for instalments; no medical report; signatures; never OTP, PIN or bank password, Aadhaar not the only ID | kaun se documents chahiye, kagaz, ID proof",
  "docs-after": "documents after a death: hospital, home, accident or police case, cremation or transfer order, death certificate, insurance claim | death ke baad documents, death certificate",
  signatures: "who signs what: application, agreement, instalments, a separate payer, photo and media consent | kya sign karna hoga",
  "customer-pack": "which copies the customer gets and when | kaun se kagaz milenge",
  "saumya-rules": "what Organic Mitra may answer, when the team takes over, sensitive cases, no guessing | ",
  "ready-answers": "ready answers: choosing services, a death now, booking in Delhi with death elsewhere, price, death certificate or claim, money sent but is the booking confirmed, waiver of remaining instalments, renewal amount | taiyar jawab",
  examples: "examples: a daughter planning for her mother, an NRI son paying, a 75-year-old wanting to plan ahead (instalments possible: age alone doesn't disqualify), a fixed first barsi date, a death while the application was pending | udaharan, beti maa ke liye, 75 saal",
  statuses: "application, quotation, instalment approval, receipt and confirmed booking are different; the booking reference | booking pakki kab hogi, confirmation, receipt",
  instalments: "instalment eligibility: the named person at least 18 on the application date, no upper age limit, a health check-up by a registered doctor, written approval valid when the first instalment is paid; not approved: full payment | EMI ke liye umar, kist ki eligibility, 70 se upar, 75 saal, 80 saal",
  "website-wording": "the approved customer text: pay in full or by instalments, 18 and over with no upper age limit, health check-up for instalments, no medical report, written approval, full payment without check-up | full payment ya EMI, sharten",
  "health-check": "the health check-up for instalments and the named person's consent; the doctor tells the team only the eligibility status; not wanting a check-up means full payment | health checkup kaise hoga, kaun karega, medical report",
  "application-to-confirmation": "from application to confirmation; the answers while under review, approved, not approved; a death during review; money paid while the approval was not valid (all returned in 7-10 working days) | approval ka status, kist manzoor nahi hui",
  schedules: "the agreement's schedules; the published refund rule for older bookings: full refund within 30 days of confirmation, 10% after | purani refund policy, 30 din",
  "P01-A": "cancellation and refund of a pre-booking: within 30 days of confirmation a full refund, after 30 days 10% deducted and 90% returned, some services used, after a death, at the term's end, example | cancel karne par refund, kitna paisa wapas milega, refund policy",
  "P01-B": "cancelling a scheduled service: 48 hours or more 25% deducted, 24 to 48 hours 50%, under 24 hours 100%; refunds in 7-10 working days to the original payer | refund kab milega, kitne din mein, service cancel",
  P02: "privacy: what data is taken, sharing, health data, security, your rights, privacy contact Vijay Sharma | privacy, data, gopniyata",
  P03: "renewal, term and unused money: 12 months, voluntary 5% renewal (₹30,000 → ₹1,500), no auto-renewal or auto-debit, unused money returned | renewal kitna, saal khatam hone par paisa",
  P04: "the health check-up notice: instalments only, 18 and over with no upper age limit, registered doctor, what is recorded, who sees it, validity, consent | health checkup, medical report",
  P05: "complaints: the 24x7 helpline for urgent service, grievance officer Vijay Sharma, Director, +91 96549 00525, reply within 48 hours, resolved within a month, consumer forum | shikayat kahan karein, complaint, grievance",
  P06: "instalments, missed payments and the named person's death: older bookings keep their accepted terms and waiver, a 30-day period to pay, the new plan waives the remaining instalments on death for eligible bookings that accepted it, insurance separate | kist chhoot gayi, death par baaki kist maaf, waiver",
  "F04-A": "the itemised service schedule | ",
  "F05-A": "the itemised rate schedule | ",
  "F11-A": "the written instalment eligibility decision: approved, pending, not approved or expired; pay nothing while pending | approval ka faisla",
  P07: "refund when the death is first told after a cremation done elsewhere: a one-time 10% fee on the unused cremation amount, the rest to the nominee (₹20,000 → ₹18,000), 7-10 working days | antim sanskar kahin aur ho gaya to refund, nominee ko paisa",
  "F09-A": "naming the refund nominee and the cremation refund claim | nominee form",
  "website-refund": "the website's text on the cremation refund for the named person: one-time 10% fee, nominee, 7-10 working days | refund nominee",
};

/* The topic a question names, and the sections that answer it: these come first (TOPIC_BOOST on their score). The
   embeddings alone rank the sections full of the word "pre-booking" first for almost any question with it in, e.g.
   "shikayat kahan karein pre-booking ki?" found the signature list before the complaints policy. "qa-X": the approved
   answers of category X (A who can book, B packages and costs, C booking steps, D instalments, age and health check,
   E payment, term and renewal, F after a death, G cancellation and refunds). */
const TOPIC_BOOST = 0.15;
// An approved answer named by its own topic ("PB-D02") comes before the others of its category
const NAMED_BOOST = 0.25;
const TOPICS: [RegExp, string[]][] = [
  // Instalments and the named person's age ("papa 75 saal ke hain, kist mil sakti hai?"): no upper age limit (PB-D02)
  [
    /^(?=[\s\S]*(?:\bemis?\b|\b[kq]is+h?t|instal|किस्त|किश्त))(?=[\s\S]*(?:\bage\b|umar|umr|उम्र|आयु|limit|seema|सीमा|senior|buzurg|बुज़ुर्ग|बुजुर्ग|\b[1-9]\d\s*(?:saal|sal|years?|yrs?|varsh)\b|[1-9]\d\s*(?:वर्ष|साल)))/i,
    ["PB-D02", "instalments", "who-can-book"],
  ],
  [/(pre[\s-]?book\w*|प्री[\s-]?बुकिंग|advance plan\w*)\s*(kya|क्या|ka matlab|means?)|what is (a )?pre[\s-]?book/i, ["service", "summary", "qa-A"]],
  // Their own last rites, or a parent's, arranged ahead: what it is and who can book
  [/(apn[ae]|mer[ae]|my own)\s+(hi\s+|khud\s+ke\s+)?(antim\s+sanskar|funeral|cremation|last rites)|jeete\s*ji|(अपने|मेरे)\s+(ही\s+)?अंतिम\s+संस्कार|जीते\s*जी/i, ["service", "who-can-book", "qa-A"]],
  [/shikayat|complain|grievance|शिकायत|नाराज़|naraz/i, ["P05"]],
  [/privacy|gopniy|गोपनीय|my data|mera data|personal (data|information)/i, ["P02"]],
  [/waive|maa?f|माफ|(death|dehant|maut|mrityu|guzar|निधन|मृत्यु|देहांत)[^?.!]{0,40}(kist|kisht|qist|emi|instal|किस्त|baaki|bachi|बाकी)|(kist|kisht|qist|emi|instal|किस्त)[^?.!]{0,40}(death|dehant|maut|guzar|निधन|मृत्यु|देहांत)/i, ["P06", "ready-answers", "G01-2", "qa-F"]],
  [/refund|cancel|रिफंड|रद्द|paisa wapas|paise wapas|पैसा वापस|पैसे वापस|wapas mil/i, ["P01-A", "P01-B", "schedules", "qa-G"]],
  [/nominee|nomin|नॉमिनी|नामित|kahin aur|kisi aur ne|dusri jagah|elsewhere/i, ["P07", "F09-A", "website-refund", "qa-G"]],
  [/\bage\b|umar|umr|उम्र|आयु|years? old|\b[1-9]\d\s*(saal|sal|ke|ki|ka|years?|yrs?|varsh)\b|[1-9]\d\s*(वर्ष|साल|के|की)|eligib|patrata|पात्र|who can|kaun (book|le|kar)|for my (father|mother|parents?|dad|mom|husband|wife)|(apne|mere|meri) (papa|pita|pitaji|maa|mata|mummy|dada|dadi|nana|nani)/i, ["who-can-book", "instalments", "examples", "qa-A", "qa-D"]],
  [/lump[\s-]?sum|\bek\s*mu?sht|एक\s*मुश्त|full payment|pura payment|poora payment/i, ["website-wording", "who-can-book", "instalments", "qa-D"]],
  [/health|check[\s-]?up|medical|doctor|हेल्थ|चेकअप|स्वास्थ्य|डॉक्टर|बीमारी|bimar|report|रिपोर्ट/i, ["instalments", "health-check", "P04", "qa-D"]],
  [/\bemis?\b|\b[kq]is+h?t|instal|किस्त|किश्त|monthly|mahin/i, ["term", "instalments", "website-wording", "qa-D"]],
  [/renew|रिन्यू|नवीनीकरण|term|avadhi|अवधि|saal (khatam|baad|poor)|year end|12 (mahine|months)/i, ["P03", "term", "qa-E"]],
  [/account|\bupi\b|\bqr\b|bank|pay kaise|payment kaise|kahan (pay|payment|paisa|paise)|भुगतान कैसे|खाते|receipt|रसीद|invoice|bill|screenshot/i, ["service", "statuses", "qa-E"]],
  [/confirm|pakk[ai]|पक्की|पक्का|kaise book|how (do i|to|can i) book|process|steps|प्रक्रिया|application|आवेदन|form/i, ["payment-types", "statuses", "G01-1", "qa-C"]],
  [/document|ka+gaz|दस्तावेज|aadha+r|id proof|pehchan|पहचान|certificate|प्रमाणपत्र/i, ["docs-before", "docs-after", "qa-C"]],
  [/(dusr|doosr|dusr)[ea] (shehar|shahar|city)|another city|other city|out of (city|station)|delhi (la|le aa)|body (la|transport|le ja)|दूसरे शहर|शहर में/i, ["location", "transport", "ready-answers", "qa-F"]],
  [/insurance|bima|बीमा|claim|क्लेम|दावा/i, ["insurance", "P06", "qa-F"]],
  [/rate|price|kitne k[ai]|kharch|cost|charges|कीमत|दाम|खर्च|package|पैकेज|samm?aan|shra?d+h?a sewa|shra?d+h?a seva|sankalp|सम्मान|श्रद्धा|संकल्प/i, ["rates", "samman", "shraddha", "sankalp", "qa-B"]],
  [/vivad|dispute|jhagd|झगड़|विवाद|haq|हक़|हक|kaun decide|family (disagree|fight)/i, ["family-roles", "disputes"]],
  [/ek (hi )?rasm|single (rite|ritual)|sirf (terahvi|barsi|shraddh|asthi|pind)|barsi|बरसी|swargiya|स्वर्गीय/i, ["who-can-book", "examples", "qa-A"]],
  [/activat|सक्रिय|(death|dehant|maut|मृत्यु|निधन) (hone|होने) (par|पर)|kisko (phone|call|bata)|inform/i, ["death-notice", "docs-after", "ready-answers", "qa-F"]],
  [/approv|manzoor|manjoor|मंज़ूर|मंजूर|reject|pending|lambit|लंबित/i, ["application-to-confirmation", "F11-A", "qa-D"]],
  // No relatives, someone else to perform the rites, an old-age home
  [/rishtedaar nahi|no relatives|akela|अकेल|कोई नहीं|old[\s-]?age home|vri?d+h?a?ashram|वृद्धाश्रम|care home|bacch?e[^?.!]{0,30}(na|nahi)|children[^?.!]{0,30}(not|don)/i, ["who-can-book", "family-roles", "qa-A"]],
];

export const topicsOf = (question: string) => new Set(TOPICS.flatMap(([words, sections]) => (words.test(question) ? sections : [])));

// ref: an approved answer's own id ("PB-D02")
type Piece = { id: string; kind: "master" | "answer"; ref?: string; title: string; text: string; hint: string };
type Entry = Piece & { vector: Float32Array; norm: number };
export type MasterPassage = { title: string; text: string; score: number; source: typeof SOURCE; kind: Piece["kind"] };

// Each section in pieces of about CHUNK_CHARS, cut between lines; the section's title goes with each
export const masterPieces = (): Piece[] =>
  PRE_BOOKING_MASTER.sections.flatMap((section) => {
    const pieces: string[] = [];
    let current = "";
    for (const line of section.text.split("\n")) {
      if (current && current.length + line.length + 1 > CHUNK_CHARS) {
        pieces.push(current);
        current = "";
      }
      current += `${current ? "\n" : ""}${line}`;
    }
    if (current) pieces.push(current);
    // A form without a line of its own is found by its title
    const hint = SEARCH_HINTS[section.id] ?? "";
    return pieces.map((text) => ({ id: section.id, kind: "master" as const, title: `${MASTER_TITLE} · ${section.title}`, text, hint }));
  });

// What an approved answer's kind of rule means for a particular booking
const MODE_NOTE: Record<string, string> = {
  public: "general information",
  revised_policy: "the revised domestic plan in force from 1 Dec 2026",
  approved_reference: "reference prices, switched on for this chat: give them; the total comes in the written quotation",
  contract_context: "the general rule: for a particular booking the team checks its accepted written terms",
};

/** The team's approved answers, one piece each (found by their question, Hinglish phrasings and answer); id "qa-X": the
    topic of category X */
export const answerPieces = (): Piece[] =>
  PRE_BOOKING_ANSWERS.map((a) => ({
    id: `qa-${a.category}`,
    kind: "answer" as const,
    ref: a.id,
    title: `${ANSWER_TITLE} · ${a.id}${a.urgent ? " (urgent)" : ""}`,
    text: [`Question: ${a.question.en} / ${a.question.hi}`, `Answer in Hindi: ${a.answer.hi}`, `Answer in English: ${a.answer.en}`, `(${MODE_NOTE[a.mode] || a.mode})`].join("\n"),
    hint: a.aliases.join(", "),
  }));

const inputOf = (piece: Piece) => `${piece.title}\n${piece.hint ? `${piece.hint}\n` : ""}${piece.text}`;
// A new embedding model or size makes new ones
const hashOf = (input: string) => crypto.createHash("sha1").update(`${EMBEDDING_MODEL}/${EMBEDDING_SIZE}\n${input}`).digest("hex");

let index: Entry[] | null = null;
let loading: Promise<Entry[]> | null = null;
let failedAt = 0;

const load = async (): Promise<Entry[]> => {
  const pieces = [...masterPieces(), ...answerPieces()];
  const hashes = pieces.map((piece) => hashOf(inputOf(piece)));
  const saved = await ChatKnowledgeVector.find({ source: SOURCE, hash: { $in: hashes } })
    .select("hash embedding")
    .lean<{ hash: string; embedding: number[] }[]>();
  const vectors = new Map(saved.filter((v) => v.embedding?.length === EMBEDDING_SIZE).map((v) => [v.hash, v.embedding]));
  const missing = pieces.map((piece, i) => ({ piece, hash: hashes[i] })).filter(({ hash }) => !vectors.has(hash));
  if (missing.length) {
    const made = await embed(missing.map(({ piece }) => inputOf(piece)));
    missing.forEach(({ hash }, i) => vectors.set(hash, made[i]));
    await ChatKnowledgeVector.bulkWrite(
      missing.map(({ hash }, i) => ({ updateOne: { filter: { hash }, update: { $set: { source: SOURCE, embedding: made[i] } }, upsert: true } })),
      { ordered: false }
    );
    logger.info(`Organic Mitra: ${missing.length} passages of the pre-booking master embedded and kept`);
    // Those of an older version of the master
    ChatKnowledgeVector.deleteMany({ source: SOURCE, hash: { $nin: hashes } }).catch(() => undefined);
  }
  index = pieces.map((piece, i) => {
    const embedding = vectors.get(hashes[i]) || [];
    return { ...piece, vector: Float32Array.from(embedding), norm: Math.sqrt(embedding.reduce((sum, v) => sum + v * v, 0)) || 1 };
  });
  return index;
};

const ready = (): Promise<Entry[]> => {
  if (index) return Promise.resolve(index);
  if (!loading) {
    if (Date.now() - failedAt < RETRY_MS) return Promise.reject(new Error("the pre-booking master's passages could not be loaded a moment ago"));
    loading = load()
      .catch((error) => {
        failedAt = Date.now();
        throw error;
      })
      .finally(() => {
        loading = null;
      });
  }
  return loading;
};

/** Loads (and the first time makes) the master's passages in the background at start, so no reply waits for them */
export const warmPreBooking = () => {
  ready().catch((error) => logger.warn(`Organic Mitra: the pre-booking master's passages are not ready: ${error?.message}`));
};

const inTime = <T>(work: Promise<T>, ms: number): Promise<T | null> =>
  new Promise((resolve) => {
    const timer = setTimeout(() => resolve(null), ms);
    work.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      () => {
        clearTimeout(timer);
        resolve(null);
      }
    );
  });

/** The approved answers closest to the question (up to ANSWER_PASSAGES), then the master's passages closest to it (up
    to `limit`); none until they are loaded. score: closeness, plus TOPIC_BOOST for a section or answer on the topic
    the question names */
export const preBookingPassages = async (question: string, limit = PASSAGES): Promise<MasterPassage[]> => {
  if (!question.trim()) return [];
  const items = await inTime(ready(), WAIT_MS);
  if (!items?.length) return [];
  const query = await embedQuery(question);
  const queryNorm = Math.sqrt(query.reduce((sum, v) => sum + v * v, 0)) || 1;
  const topics = topicsOf(question);
  const ranked = items
    .map((item) => {
      let dot = 0;
      for (let i = 0; i < query.length; i++) dot += query[i] * item.vector[i];
      const closeness = dot / (queryNorm * item.norm);
      const boost = (topics.has(item.id) ? TOPIC_BOOST : 0) + (item.ref && topics.has(item.ref) ? NAMED_BOOST : 0);
      return { title: item.title, text: item.text, kind: item.kind, closeness, score: closeness + boost, source: SOURCE };
    })
    .filter((p) => p.closeness >= MIN_SCORE)
    .sort((a, b) => b.score - a.score);
  return [...ranked.filter((p) => p.kind === "answer").slice(0, ANSWER_PASSAGES), ...ranked.filter((p) => p.kind === "master").slice(0, limit)].map(
    ({ title, text, score, source, kind }) => ({ title, text, score, source, kind })
  );
};

type Passage = { title: string; text: string; url?: string; source?: typeof SOURCE };

/* A death that has already happened, or a vehicle wanted now: an emergency, not pre-booking, even right after talk of it
   ("agar death hone par body dusre shehar me ho to?" is still a follow-up) */
const NEED_NOW =
  /\b(abhi|aaj|kal raat|just|right now)\b[^?.!]{0,40}\b(dehant|death|died|expired?|guzar|nidhan|maut|mrityu|passed away|nahi rahe|nahin rahe)|\b(dehant|death|nidhan|maut|mrityu)\s+(ho\s+gaya|ho\s+gayi|ho\s+gai|hua|hui)\b|\b(guzar\s+gay[ae]|passed away|has died|just died|expired|nahi rahe|nahin rahe)\b|\b(gaadi|gadi|ambulance|hearse|freezer)\b[^?.!]{0,20}\b(bhejo|bhej do|bhejiye|bhijwa|send|turant|jaldi|abhi)\b|अभी[^?.!]{0,40}(देहांत|निधन|मृत्यु|गुज़र|गुजर)|(देहांत|निधन|मृत्यु)\s+(हो\s+गया|हो\s+गई|हुआ|हुई)|(गाड़ी|गाडी|एम्बुलेंस|एंबुलेंस|शव\s+वाहन|फ्रीजर|फ़्रीज़र)[^?.!]{0,20}(भेजो|भेज\s+दो|भेजिए|भेज\s+दीजिए|तुरंत|जल्दी|अभी)/i;
const SUPPOSING = /\b(agar|agr|yadi|if|suppose|maan lo|man lo)\b|अगर|यदि|मान\s+लो/i;
const needNow = (message: string) => NEED_NOW.test(message) && !SUPPOSING.test(message);

// The master's passages first; of the team's other passages only those not about pre-booking (an older note may say
// what the master changed)
const withMaster = <T extends { title: string; text: string }>(master: MasterPassage[], others: T[]) => [
  ...master.map(({ title, text, source }) => ({ title, text, source })),
  ...others.filter((p) => !aboutPreBooking(`${p.title}\n${p.text}`)).slice(0, OTHER_PASSAGES),
];

/**
 * What goes with a visitor's message (chat.training's contextFor: the team's rules and the passages related to it), with
 * the master's passages when the message is about pre-booking, or follows talk of it (recent: the last few messages)
 */
export const knowledgeFor = async (question: string, recent = ""): Promise<{ rules: string; passages: Passage[] }> => {
  const taught = contextFor(question);
  const asked = aboutPreBooking(question);
  if (!question.trim() || (!asked && !aboutPreBooking(recent))) return taught;
  const [context, master] = await Promise.all([taught, preBookingPassages(question).catch(() => [] as MasterPassage[])]);
  // After talk of pre-booking, a message without its words gets the master's passages only when they are close to it
  // (never with a death happening now: "meri nani ka abhi dehant ho gaya, gaadi bhejo" is as close as a real follow-up)
  const best = Math.max(0, ...master.map((p) => p.score));
  const kept = asked
    ? master
    : best >= FOLLOW_UP_SCORE && !needNow(question)
      ? [...master.filter((p) => p.kind === "answer"), ...master.filter((p) => p.kind === "master").slice(0, PASSAGES - 1)]
      : [];
  if (!asked && !kept.length) return context;
  return { rules: context.rules, passages: withMaster(kept, context.passages) };
};

/** A call's search_knowledge: the team's passages, and the master's first when the search is about pre-booking */
export const searchWithPreBooking = async (query: string): Promise<{ title: string; text: string; source?: typeof SOURCE }[]> => {
  const about = aboutPreBooking(query);
  const [taught, master] = await Promise.all([
    search(query).catch(() => []),
    about ? preBookingPassages(query).catch(() => [] as MasterPassage[]) : Promise.resolve([] as MasterPassage[]),
  ]);
  return about ? withMaster(master, taught) : taught;
};

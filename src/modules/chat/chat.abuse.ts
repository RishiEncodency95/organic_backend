import Chat from "../../models/chat/Chat.model";
import ChatBlock from "../../models/chat/ChatBlock.model";
import { moderateTextContent } from "../../services/ai/contentSafety.service";
import { isAbusive } from "./chat.guards";
import { saysTeamClosing, saysTeamFinalWarning, saysTeamWarning, warningLines, withName } from "./chat.warnings";

/*
 * Abusive words in the website chat (Organic Mitra's manual): three warnings in one chat — the website filter's and Organic Mitra's own,
 * counted together on the server — then the fourth closes the chat for 24 hours, every time: it opens again by itself
 * (Organic Mitra's manual V1.4, Module 03; before 26 Nov 2026 a second block lasted until the team lifted it). The team can
 * open it earlier (admin → Chat Visitors → Unblock). Only that visitor's browser is blocked, not their IP (the team's
 * own block in Chat Visitors is the whole IP's, and lasts until they lift it).
 */

/** Abusive messages before an IP is blocked (three warnings, then the fourth), and for how long */
export const STRIKES_TO_BLOCK = 4;
export const STRIKE_BLOCK_MS = 24 * 60 * 60 * 1000;

/** Her line when the chat closes for abusive words (typed chat), with their first name when known — Organic Mitra's Behaviour
    Warning & Complaint Protocol, message 04 (24 Nov 2026); the second time, until the team opens it */
const named = (line: string, name?: string) =>
  name?.trim() ? line.split("[N]").join(name.trim()) : line.replace(/^\[N\]\s*(?:जी|ji),\s*/iu, "").replace(/^./u, (c) => c.toUpperCase());
/* Message 04 in a serious case — her final warning gave the notice for serious conduct (a threat, targeted harassment:
   the authorities, cybercrime) — carries the protocol's conditional line after its second sentence ("Apply the same
   conditional government-reporting rule to message 04", Behaviour Warning & Complaint Protocol, 24 Nov 2026). Ordinary
   repeated insults: never. */
const SERIOUS_NOTICE = {
  hi: "आवश्यकता पड़ने पर संस्था संबंधित सरकारी विभाग अथवा सक्षम प्राधिकरण से शिकायत करने का निर्णय ले सकती है।",
  en: "If necessary, our organisation may decide to file a complaint with the relevant government department or competent authorities.",
};
/** Her final warning had the notice for serious conduct */
export const SERIOUS_SAID =
  /मामले\s+की\s+गंभीरता|साइबर\s+क्राइम|depending\s+on\s+the\s+seriousness|cyber\s*crime\s+authorities|maamle\s+ki\s+gambhirta|cyber\s+crime\s+vibhag/iu;
const withNotice = (line: string, english: boolean) => {
  const notice = SERIOUS_NOTICE[english ? "en" : "hi"];
  if (line.includes(notice)) return line;
  // After its second sentence (the chat closed or the call ended, and the team told); a short line: at its end
  const ends = [...line.matchAll(/[।.!?](?=\s|$)/gu)];
  const at = ends.length >= 3 ? (ends[1].index as number) + 1 : line.length;
  return `${line.slice(0, at)} ${notice}${line.slice(at)}`.replace(/\s{2,}/g, " ").trim();
};
export const ABUSE_CLOSING = (english: boolean, permanent: boolean, name?: string, serious = false) => {
  const lines = warningLines()[english ? "en" : "hi"];
  const line = withName(permanent ? lines.blockedForever : lines.blocked, name);
  return serious ? withNotice(line, english) : line;
};

/* Back after a block (it ended, or the team lifted it): once, at the start of her next reply, a polite reminder of why the
   chat was closed and a request not to do it again — warm, so it doesn't feel like a rebuke (the team's wish, 26 Nov 2026).
   Never counted as a warning (none of the warnings' words). */
const WELCOME_BACK: Record<"hi" | "hinglish" | "en", string> = {
  hi: "{name} जी, आपका फिर से स्वागत है। पिछली बार बातचीत में कुछ अनुचित बातों के कारण आपकी चैट कुछ समय के लिए बंद करनी पड़ी थी। आपसे विनम्र अनुरोध है कि आगे ऐसी बातों या शब्दों का प्रयोग न करें, ताकि हम सम्मान के साथ बात कर सकें।",
  hinglish:
    "{name} ji, aapka phir se swagat hai. Pichhli baar baatcheet mein kuch anuchit baaton ke kaaran aapki chat kuch samay ke liye band karni padi thi. Aapse vinamra anurodh hai ki aage aisi baaton ya shabdon ka prayog na karein, taaki hum sammaan ke saath baat kar sakein.",
  en: "Welcome back, {name} Ji. Last time, the chat had to be closed for a while because of some inappropriate remarks. I'd humbly request you not to use such words or remarks again, so that we can talk with mutual respect.",
};
export const welcomeBackLine = (lang: "hi" | "hinglish" | "en", name?: string) => withName(WELCOME_BACK[lang], name);
/** Her reply's instruction for it (said right before their message, as the other notes) */
export const welcomeBackNote = (lang: "hi" | "hinglish" | "en", name?: string) =>
  `THIS VISITOR'S CHAT WAS CLOSED EARLIER (inappropriate words or behaviour) AND IS OPEN AGAIN NOW. Begin this reply with exactly this line, word for word, then answer their message as usual: "${welcomeBackLine(lang, name)}" Say it warmly, only this once; never mention the block again, and never warn them for it.`;

/** A phone call's closing line for abusive words (after the third warning the call ends) — AI Training → Warning messages */
export const ABUSE_CALL_CLOSING = (english: boolean, name?: string, serious = false) => {
  const line = withName(warningLines()[english ? "en" : "hi"].callEnded, name);
  return serious ? withNotice(line, english) : line;
};
// Her third (final) warning: the next end of the call is for abusive words, not a goodbye
const FINAL_WARNING_RE =
  /तीसरी\s+और\s+अंतिम\s+चेतावनी|third\s+and\s+final\s+warning|बातचीत\s+में\s+मर्यादा\s+बनाए\s+रखें|maintain\s+appropriate\s+and\s+respectful|maryada\s+banaye\s+rakh/iu;

/* Her own warning in a voice call's reply (rule 5c's lines, numbered: "पहली चेतावनी:"), or her closing line: counted as
   the website filter's warnings are (the call's replies carry no marker; her words are spoken) */
const WARNING_SAID_RE =
  /ऐसे\s+शब्दों\s+का\s+इस्तेमाल\s+न\s+करें|इस\s+तरह\s+की\s+भाषा\s+का\s+इस्तेमाल\s+न\s+करें|बातचीत\s+में\s+मर्यादा\s+बनाए\s+रखें|हँसी-?\s*मज़?ाक\s+अपनी\s+जगह|चैट\s+सुविधा|avoid\s+using\s+such\s+words|avoid\s+such\s+language|maintain\s+appropriate\s+and\s+respectful|every\s+conversation\s+has\s+boundaries|suspend(?:ed)?\s+your\s+chat|chat\s+access\s+has\s+now\s+been\s+suspended|aise\s+shabdo\w*\s+ka\s+istema+l\s+na|is\s+tarah\s+ki\s+bhasha\s+ka\s+istema+l\s+na|maryada\s+banaye\s+rakh|chat\s+suvidha|(?:पहली|दूसरी|तीसरी)(?:\s+और\s+अंतिम)?\s+चेतावनी|अंतिम\s+चेतावनी|सम्मान\s+से\s+बातचीत\s+करें|सम्मान\s+से\s+बात\s+करने\s+का\s+अनुरोध|(?:first|second|third(?:\s+and\s+final)?|final)\s+warning|keep\s+the\s+conversation\s+respectful|asked\s+you\s+to\s+speak\s+respectfully|24\s*घंटे\s+के\s+लिए\s+बंद|closed\s+for\s+24\s+hours|तीन\s+बार\s+चेतावनी|warned\s+three\s+times|तीन\s+बार\s+समझा|asked\s+three\s+times|after\s+three\s+warnings/iu;
// …her closing line itself (the fourth): the call ends once it has been said (the phone's too: "यह कॉल यहीं समाप्त")
const CLOSING_SAID_RE =
  /चैट\s+सुविधा\s+अब\s+(?:24\s*घंटे\s+के\s+लिए\s+)?बंद\s+कर\s+दी|chat\s+access\s+has\s+now\s+been\s+suspended|chat\s+suvidha\s+ab\s+(?:24\s*ghante\s+ke\s+liye\s+)?band\s+kar\s+di|24\s*घंटे\s+के\s+लिए\s+बंद\s+की\s+जा\s+रही|being\s+closed\s+for\s+24\s+hours|टीम\s+के\s+खोलने\s+तक|until\s+our\s+team\s+opens|तीन\s+बार\s+चेतावनी|warned\s+three\s+times|कॉल\s+यहीं\s+समाप्त\s+की\s+जा\s+रही|call\s+is\s+ending\s+here|ब्लॉक\s+कर\s+रही\s+हूँ|blocking\s+you|कॉल\s+यहीं\s+समाप्त\s+कर\s+रही|ending\s+this\s+call\s+here/iu;

/* …the same, whatever words the team chose in AI Training → Warning messages (chat.warnings): counting, blocking and
   ending the call never depend on the exact words */
export const FINAL_WARNING = { test: (text: string) => FINAL_WARNING_RE.test(text) || saysTeamFinalWarning(text) };
export const WARNING_SAID = { test: (text: string) => WARNING_SAID_RE.test(text) || saysTeamWarning(text) };
export const CLOSING_SAID = { test: (text: string) => CLOSING_SAID_RE.test(text) || saysTeamClosing(text) };

type SessionBlock = { session?: string; until?: Date | null; permanent?: boolean; blocks?: number; by?: string; reason?: string };
/* The team's block with no end (Chat Visitors → Block) is set far ahead (2100); one for some hours (Off-topic Alerts →
   Block 24 h, 26 Nov 2026) ends by itself, and the website shows when */
const ENDLESS_AFTER_MS = 50 * 365 * STRIKE_BLOCK_MS;
const endless = (at?: Date | null) => Boolean(at && new Date(at).getTime() - Date.now() > ENDLESS_AFTER_MS);
type BlockDoc = { blockedUntil?: Date | null; manual?: boolean; blockedBy?: string; reason?: string; strikeSession?: string; sessions?: SessionBlock[] } | null | undefined;
const later = (at?: Date | null) => Boolean(at && new Date(at).getTime() > Date.now());

/** The team's block of the whole IP (admin → Chat Visitors → Block) */
export const teamBlock = (b: BlockDoc) => Boolean(b?.manual && later(b.blockedUntil) && (b.blockedBy || !/^Abusive messages/.test(b.reason || "")));
/* Before 24 Nov 2026 a block for abusive words was the whole IP's — one visitor blocked everyone on the office Wi-Fi.
   Such a block now holds only the chat its warnings were given in (or the IP, when none was named) */
const oldBlock = (b: BlockDoc) => Boolean(b && !b.sessions?.length && later(b.blockedUntil) && !teamBlock(b));

/** Whether this browser's chat (`sessionId`) is blocked — by the team's block of its IP, or its own for abusive words —
    and for how long (`forMs` null: until the team lifts it) */
export const blockFor = (b: BlockDoc, sessionId?: string): { forMs: number | null } | null => {
  if (!b) return null;
  if (teamBlock(b)) return { forMs: endless(b.blockedUntil) ? null : new Date(b.blockedUntil!).getTime() - Date.now() };
  const own = sessionId ? b.sessions?.find((s) => s.session === sessionId && later(s.until)) : undefined;
  if (own) return { forMs: own.permanent ? null : new Date(own.until!).getTime() - Date.now() };
  if (oldBlock(b) && (!b.strikeSession || b.strikeSession === sessionId)) return { forMs: b.manual ? null : new Date(b.blockedUntil!).getTime() - Date.now() };
  return null;
};

/**
 * Off-topic past the number allowed in a chat (admin → Chatbot Settings → Other Questions; the team's wish, 26 Nov 2026):
 * this browser's chat closed for `minutes` — not the IP, and not counted with the warnings for abusive words. Returns how
 * long it is closed, in ms (a longer block already running stays as it is).
 */
export const blockChatFor = async (ip: string, sessionId: string, minutes: number): Promise<number> => {
  const ms = Math.round(minutes * 60_000);
  const until = new Date(Date.now() + ms);
  const block: any = (await ChatBlock.findOne({ ip })) || new ChatBlock({ ip });
  const own = (block.sessions as SessionBlock[]).find((s) => s.session === sessionId);
  if (!own) block.sessions.push({ session: sessionId, until, permanent: false, blocks: 0 });
  else if (!own.permanent && (!later(own.until) || new Date(own.until!).getTime() < until.getTime())) own.until = until;
  // (the reason shown in Chat Visitors / Off-topic Alerts, unless another block of this IP is showing)
  if (!teamBlock(block) && !(block.sessions as SessionBlock[]).some((s) => s.session !== sessionId && later(s.until))) block.reason = "Off-topic messages";
  await block.save();
  await Chat.updateMany({ sessionId }, { $set: { blocked: true } });
  const left = blockFor(block, sessionId);
  return left?.forMs ?? ms;
};

/**
 * A sexual or obscene message (chat.obscene): this browser's chat closed for 24 hours at once, with no warnings first
 * (29 Nov 2026). Shown in admin → Chat Visitors with its reason, and lifted there. Returns how long it is closed, in ms
 * (null: the team's block, until they lift it).
 */
export const blockNow = async (ip: string, sessionId: string, reason = "Obscene / sexual messages"): Promise<number | null> => {
  const block: any = (await ChatBlock.findOne({ ip })) || new ChatBlock({ ip });
  const already = blockFor(block, sessionId);
  if (already) return already.forMs;
  const until = new Date(Date.now() + STRIKE_BLOCK_MS);
  if (sessionId) {
    const own = (block.sessions as SessionBlock[]).find((s) => s.session === sessionId);
    if (own) {
      own.until = until;
      own.permanent = false;
      own.blocks = (own.blocks || 0) + 1;
    } else block.sessions.push({ session: sessionId, until, permanent: false, blocks: 1 });
    await Chat.updateMany({ sessionId }, { $set: { blocked: true } });
  } else {
    block.blockedUntil = until;
    block.manual = false;
    await Chat.updateMany({ "visitor.ip": ip }, { $set: { blocked: true } });
  }
  block.autoBlocks = (block.autoBlocks || 0) + 1;
  block.strikes = 0;
  block.reason = reason;
  await block.save();
  return STRIKE_BLOCK_MS;
};

/** Admin → Chat Visitors: the block on this IP shown now (the team's, or the latest of a browser's), or null */
export const blockShown = (b: BlockDoc) => {
  if (!b) return null;
  if (teamBlock(b) || oldBlock(b))
    return { until: new Date(b.blockedUntil!), permanent: Boolean(b.manual) && endless(b.blockedUntil), reason: b.reason || (b.manual ? "" : "Abusive messages"), by: b.blockedBy, wholeIp: teamBlock(b) };
  const active = (b.sessions || []).filter((s) => later(s.until)).sort((x, y) => new Date(y.until!).getTime() - new Date(x.until!).getTime());
  if (!active.length) return null;
  return { until: new Date(active[0].until!), permanent: Boolean(active[0].permanent), reason: b.reason || "Abusive messages", by: undefined, wholeIp: false };
};

/* The visitor says sorry ("sorry", "माफ़ कीजिए", "maaf karo", "galti ho gayi", "क्षमा"): never counted as abusive, even
   when her answer to it mentions respect or the model marks it — after three warnings a "sorry" blocked the chat
   (24 Nov 2026). Unless it insults too ("sorry but you are an idiot"). */
const APOLOGY =
  /\b(?:sorry|sorri|sory|soory|sry|apolog\w*|my\s+bad|forgive\s+me|pardon)\b|\bmaa?f(?:i|ee)?\b|\bmaa?f\s*(?:kar|kr|ki|kij|kariy|kardo|krdo)\w*|\bkshama\b|\bg(?:h)?alti\b|माफ़|माफ|क्षमा|ग़लती|गलती|सॉरी|सोरी/iu;
const INSULT =
  /\b(?:idiot|stupid|fool|bloody|damn|shut\s*up|get\s+lost|go\s+to\s+hell|pagal|bewakoof|bewkoof|bakwas|ullu|kutt\w*|kamin\w*|haram\w*|nalayak|besharam|dhakkan|gadha)\b|पागल|बेवकूफ़?|बकवास|उल्लू|कुत्त|कमीन|हरामी|नालायक|बेशर्म|ढक्कन|गधा|चुप\s+(?:कर|रह)/iu;
export const isApology = (text: string) => APOLOGY.test(text) && !INSULT.test(text);

/** The warning that blocks (after three) — or ends a phone call — is given only when the visitor's message itself is
    abusive: a word from the website's list, an insult, or OpenAI's moderation. After the final warning the model wrote
    her closing line for "sorry", "ok" or anything at all, and the chat was blocked (24 Nov 2026). */
export const reallyAbusive = async (text: string) => {
  const said = String(text || "").trim();
  if (!said || isApology(said) || isDistress(said)) return false;
  if (isAbusive(said) || INSULT.test(said)) return true;
  const verdict = await moderateTextContent(said).catch(() => ({ safe: true }));
  return !verdict.safe;
};

/** Her answer, after the final warning, to a message that wasn't abusive (the model wrote a warning or closing line) */
export const CARRY_ON = (english: boolean, name?: string) =>
  named(english ? "[N] ji, how may I help you?" : "[N] जी, बताइए, मैं आपकी क्या सहायता कर सकती हूँ?", name);

/** Her answer to an apology after warnings, when the model wrote a warning or her closing line to it instead */
export const APOLOGY_ACCEPTED = (english: boolean, name?: string) => withName(warningLines()[english ? "en" : "hi"].apology, name);

/* Distress, grief or thoughts of self-harm ("जीने का मन नहीं करता", "suicide", "ज़िंदगी से थक गया हूँ"): never a warning or a
   block — safety comes first (Emotional Support & Mental Distress Handling, 24 Nov 2026). OpenAI's moderation flags
   self-harm, so it is kept out of the abuse check too. */
const DISTRESS =
  /suicide|suicidal|khudkushi|aatmahatya|atmahatya|आत्महत्या|ख़ुदकुशी|खुदकुशी|kill\s+myself|end\s+my\s+life|want\s+to\s+die|marna\s+chah|mar\s+jau|mar\s+jaun|mar\s+jaana|jeene\s+ka\s+man|jine\s+ka\s+man|zindagi\s+se\s+thak|jindagi\s+se\s+thak|khud\s+ko\s+(?:nuksan|nuksaan|khatam)|depress|मरना\s+चाह|मर\s+जा|जीने\s+का\s+मन|ज़िंदगी\s+से\s+थक|जिंदगी\s+से\s+थक|खुद\s+को\s+(?:नुकसान|ख़त्म|खत्म)|डिप्रेशन|बहुत\s+परेशान|अकेला\s+महसूस|kya\s+fayda\s+jeene/iu;
export const isDistress = (text: string) => DISTRESS.test(String(text || ""));

/** The warnings this chat has had for abusive words (another chat on the same IP: none) */
export const warningsIn = async (ip: string, sessionId: string) => {
  const block = await ChatBlock.findOne({ ip }).select("strikes strikeSession").lean<{ strikes?: number; strikeSession?: string }>();
  return block && block.strikeSession === sessionId ? block.strikes || 0 : 0;
};

/** One more warning for abusive words in this chat; the fourth blocks the chat for 24 hours (each time). `blockedFor`:
    null when it is already blocked until the team lifts it (the team's own block) */
export const addStrike = async (ip: string, sessionId: string): Promise<{ blocked: boolean; blockedFor: number | null; strikes: number }> => {
  const block: any = (await ChatBlock.findOne({ ip })) || new ChatBlock({ ip });
  // A block from before browsers were blocked (the whole IP's): now its chat's own
  if (oldBlock(block) && block.strikeSession) {
    block.sessions.push({ session: block.strikeSession, until: block.blockedUntil, permanent: Boolean(block.manual), blocks: block.autoBlocks || 1 });
    block.blockedUntil = undefined;
    block.manual = false;
  }
  const already = blockFor(block, sessionId);
  if (already) return { blocked: true, blockedFor: already.forMs, strikes: STRIKES_TO_BLOCK };
  // Warnings count for the chat they were given in: another chat on the same IP starts fresh (no chat named: as before)
  if (sessionId && block.strikeSession !== sessionId) {
    block.strikes = 0;
    block.strikeSession = sessionId;
  }
  block.strikes = (block.strikes || 0) + 1;
  let blocked = false;
  if (block.strikes >= STRIKES_TO_BLOCK) {
    block.autoBlocks = (block.autoBlocks || 0) + 1;
    block.strikes = 0;
    blocked = true;
    // 24 hours, the first time and every time after (Module 03: "restore access automatically after 24 hours")
    const until = new Date(Date.now() + STRIKE_BLOCK_MS);
    if (sessionId) {
      // This browser only: others on the same IP chat on
      const own = block.sessions.find((s: SessionBlock) => s.session === sessionId);
      if (own) {
        own.until = until;
        own.permanent = false;
        own.blocks = (own.blocks || 0) + 1;
      } else block.sessions.push({ session: sessionId, until, permanent: false, blocks: 1 });
      await Chat.updateMany({ sessionId }, { $set: { blocked: true } });
    } else {
      // No chat named: the IP, as before
      block.blockedUntil = until;
      block.manual = false;
      await Chat.updateMany({ "visitor.ip": ip }, { $set: { blocked: true } });
    }
    block.reason = (block.autoBlocks || 0) > 1 ? "Abusive messages again" : "Abusive messages";
  }
  await block.save();
  return { blocked, blockedFor: blocked ? STRIKE_BLOCK_MS : 0, strikes: block.strikes };
};

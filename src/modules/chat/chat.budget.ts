/*
 * Organic Mitra's Module 31 (v2.0, 24 Nov 2026) on the server: the chatbot's monthly AI and voice budget, and each visitor's
 * fair use of the typed chat, checked before any paid reply — never left to her prompt alone. Admin → Chatbot Settings →
 * Budget & Fair Use sets the figures (until then the module's proposed pilot ones, chatbot.runtime DEFAULT_BUDGET and
 * DEFAULT_FAIR_USE).
 *
 * The month's spend is Chatbot Usage's estimate (ChatUsage: OpenAI, speech-to-text and her voice at list prices, for the
 * website's chat and calls and AI Calling's phone calls; the phone line itself, Plivo, is not in it). Inside the budget a
 * protected reserve is kept for genuine needs: at 90% of the ordinary part general questions stop; once the ordinary part
 * is used up only a need of theirs or a question about our services gets an AI reply (the rest a fixed fair-use line with
 * the helpline) and new website calls wait; once all of it is used, the chat answers in fixed words with the verified
 * helpline and the emergency numbers (no AI). The helpline, the emergency numbers, the team and a call already going on
 * are never cut off by any of it. The team is emailed as each threshold is crossed (once a month each).
 */
import ChatBudgetAlert from "../../models/chat/ChatBudgetAlert.model";
import ChatUsage from "../../models/chat/ChatUsage.model";
import { getTransporter } from "../../services/email.service";
import { usdToInr } from "../../services/currency";
import { logger } from "../../utils/logger";
import { budgetSettings, fairUseSettings } from "../chatbot/chatbot.runtime";
import { isDistress } from "./chat.abuse";
import { isUrgent } from "./chat.callback";
import { aboutOurSubjects, CONTACT } from "./chat.prompt";
import { watchCosts } from "./chat.usage";

/* ── Where the month's spend stands ── */

/**
 * off: no monthly budget set; ok: under 50% of the ordinary budget; watch: 50%; alert: 75% (the team is told); reduce:
 * 90% (general questions stop); reserve: the ordinary budget is used up and the protected reserve is in use (genuine needs
 * only, no new website calls); stopped: the whole budget is used (fixed words with the helpline, no AI, no new calls)
 */
export type BudgetLevel = "off" | "ok" | "watch" | "alert" | "reduce" | "reserve" | "stopped";

/** The level for a spend against the budget and its reserve (₹) */
export const budgetLevel = (spentInr: number, monthlyInr: number, reserveInr: number): BudgetLevel => {
  if (!(monthlyInr > 0)) return "off";
  if (spentInr >= monthlyInr) return "stopped";
  const ordinary = Math.max(1, monthlyInr - Math.max(0, reserveInr));
  if (spentInr >= ordinary) return "reserve";
  const share = spentInr / ordinary;
  return share >= 0.9 ? "reduce" : share >= 0.75 ? "alert" : share >= 0.5 ? "watch" : "ok";
};

/** From 90% on, unrelated questions are the first thing to go (Module 31 §10) */
const SAVING: BudgetLevel[] = ["reduce", "reserve", "stopped"];

const inIndia = (d = new Date()) => d.toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
const monthNow = () => inIndia().slice(0, 7);
const today = () => inIndia();

// The month's spend in US dollars: read from ChatUsage every minute, with each cost recorded meanwhile added at once
const READ_EVERY_MS = 60_000;
let spend: { month: string; usd: number; at: number } | null = null;
let reading: Promise<void> | null = null;

const readMonth = async (month: string) => {
  const rows = await ChatUsage.aggregate([{ $match: { day: { $gte: `${month}-01`, $lte: `${month}-31` } } }, { $group: { _id: null, usd: { $sum: "$costUsd" } } }]);
  spend = { month, usd: Number(rows[0]?.usd) || 0, at: Date.now() };
};

/* ₹ per US dollar: today's rate (services/currency, kept 12 hours), but a reply is never held up while it is fetched —
   after RATE_WAIT_MS the .env's USD_INR_RATE (else 88) is used for this check */
const RATE_WAIT_MS = 300;
const fallbackRate = () => (Number(process.env.USD_INR_RATE) > 1 ? Number(process.env.USD_INR_RATE) : 88);
const rateNow = () => {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<number>((resolve) => {
    timer = setTimeout(() => resolve(fallbackRate()), RATE_WAIT_MS);
  });
  return Promise.race([usdToInr().catch(() => fallbackRate()), late]).finally(() => clearTimeout(timer));
};

/** The month's spend in ₹ so far (0 when it can't be read: a visitor is never stopped because the check failed) */
export const monthSpendInr = async (): Promise<number> => {
  const month = monthNow();
  if (!spend || spend.month !== month || Date.now() - spend.at > READ_EVERY_MS) {
    reading ||= readMonth(month)
      .catch((error) => {
        logger.warn(`Chatbot budget: this month's spend couldn't be read: ${error?.message}`);
      })
      .finally(() => {
        reading = null;
      });
    // With this month's figure already known (and costs added to it as they come), a reply doesn't wait for the new one
    if (!spend || spend.month !== month) await reading;
  }
  if (!spend || spend.month !== month) return 0;
  return spend.usd * (await rateNow());
};

export type BudgetState = {
  level: BudgetLevel;
  /** YYYY-MM, in India */
  month: string;
  spentInr: number;
  monthlyInr: number;
  reserveInr: number;
  /** The budget without the reserve */
  ordinaryInr: number;
  /** spent / ordinary budget (0–1+; 0 when there is no budget) */
  ordinaryShare: number;
};

export const budgetState = async (): Promise<BudgetState> => {
  const { monthlyInr, reserveInr } = budgetSettings();
  const spentInr = await monthSpendInr().catch(() => 0);
  const ordinaryInr = monthlyInr ? Math.max(0, monthlyInr - reserveInr) : 0;
  const state: BudgetState = {
    level: budgetLevel(spentInr, monthlyInr, reserveInr),
    month: monthNow(),
    spentInr,
    monthlyInr,
    reserveInr,
    ordinaryInr,
    ordinaryShare: ordinaryInr ? spentInr / ordinaryInr : 0,
  };
  if (state.level !== "off" && state.level !== "ok") void checkAlerts(state);
  return state;
};

/** The level now; with no monthly budget set the month's spend isn't even read */
export const levelNow = async (): Promise<BudgetLevel> => (budgetSettings().monthlyInr > 0 ? (await budgetState()).level : "off");

/* ── Alerts to the team ── */

type Threshold = { key: string; reached: (s: BudgetState) => boolean; title: string; effect: string };
const THRESHOLDS: Threshold[] = [
  { key: "50", reached: (s) => s.ordinaryShare >= 0.5, title: "50% of this month's chatbot budget is used", effect: "Nothing changes for visitors. Keep an eye on admin → Chatbot Usage." },
  { key: "75", reached: (s) => s.ordinaryShare >= 0.75, title: "75% of this month's chatbot budget is used", effect: "Nothing changes for visitors yet. Please look at what is driving the cost in admin → Chatbot Usage." },
  {
    key: "90",
    reached: (s) => s.ordinaryShare >= 0.9,
    title: "90% of this month's chatbot budget is used",
    effect: "General (unrelated) questions are now politely declined to save cost. Everything about our services, and every death, emergency or complaint, goes on as usual.",
  },
  {
    key: "100",
    reached: (s) => s.spentInr >= s.ordinaryInr,
    title: "This month's ordinary chatbot budget is used up — the protected reserve is in use",
    effect:
      "Only genuine needs (a death, an emergency, a complaint, a question about our services) get AI replies; other messages get a fixed fair-use line with the helpline. New voice calls on the website are paused; phone calls go on.",
  },
  {
    key: "reserve",
    reached: (s) => s.spentInr >= s.ordinaryInr + s.reserveInr / 2,
    title: "Half of the chatbot's protected reserve is used",
    effect: "Please tell the duty manager, and raise the budget in admin → Chatbot Settings if genuine visitors still need the AI this month.",
  },
  {
    key: "total",
    reached: (s) => s.spentInr >= s.monthlyInr,
    title: "The whole monthly chatbot budget is used up",
    effect:
      "The chat now answers with the 24×7 helpline and the emergency numbers only (no AI), and no new voice or phone calls start, until the budget is raised in admin → Chatbot Settings or the month ends.",
  },
];

const recipients = () => {
  const saved = budgetSettings().alertEmails;
  if (saved.length) return saved;
  const fallback = String(process.env.CONTACT_ADMIN_EMAIL || process.env.SMTP_USER || "").trim();
  return fallback ? [fallback] : [];
};

const rupees = (n: number) => `₹${Math.round(n).toLocaleString("en-IN")}`;
const escapeHtml = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c] as string);

const sendAlert = async (t: Threshold, s: BudgetState): Promise<string> => {
  const to = recipients();
  const transporter = getTransporter();
  if (!to.length || !transporter) {
    logger.warn(`Chatbot budget: "${t.title}" — no email sent (${to.length ? "mail is not set up" : "no address: admin → Chatbot Settings → Budget alert emails"})`);
    return "";
  }
  const admin = String(process.env.ADMIN_URL || "").replace(/\/$/, "");
  const lines = [
    t.title + ".",
    `Spent so far in ${s.month}: ${rupees(s.spentInr)} of the ordinary budget of ${rupees(s.ordinaryInr)} (the monthly budget is ${rupees(s.monthlyInr)}, of which ${rupees(s.reserveInr)} is the protected reserve).`,
    t.effect,
    "The spend is the estimate shown in Chatbot Usage (OpenAI, speech-to-text and the voice, at list prices; telephony is not included).",
  ];
  try {
    await transporter.sendMail({
      from: `"${process.env.FROM_NAME || "Bharat Organic Expo"}" <${process.env.FROM_EMAIL || process.env.SMTP_USER}>`,
      to: to.join(", "),
      subject: `Organic Mitra chatbot: ${t.title}`,
      html: `${lines.map((l) => `<p>${escapeHtml(l)}</p>`).join("")}${admin ? `<p><a href="${admin}/chatbot/usage">Open Chatbot Usage</a></p>` : ""}`,
    });
    return to.join(", ");
  } catch (error: any) {
    logger.warn(`Chatbot budget alert email failed: ${error?.message}`);
    return "";
  }
};

let alertCheckAt = 0;
const ALERT_CHECK_MS = 30_000;
/** Each threshold crossed this month is noted once (whichever server gets there first); one email for the highest new one */
const checkAlerts = async (state?: BudgetState) => {
  if (Date.now() - alertCheckAt < ALERT_CHECK_MS) return;
  alertCheckAt = Date.now();
  try {
    const s = state || (await budgetState());
    if (s.level === "off") return;
    const fresh: Threshold[] = [];
    for (const t of THRESHOLDS.filter((x) => x.reached(s))) {
      const r = await ChatBudgetAlert.updateOne(
        { month: s.month, threshold: t.key },
        { $setOnInsert: { spentInr: Math.round(s.spentInr), ordinaryInr: s.ordinaryInr, monthlyInr: s.monthlyInr } },
        { upsert: true }
      );
      if (r.upsertedCount) fresh.push(t);
    }
    const top = fresh[fresh.length - 1];
    if (!top) return;
    logger.warn(`Chatbot budget: ${top.title} (${rupees(s.spentInr)} of ${rupees(s.ordinaryInr)} ordinary, ${rupees(s.monthlyInr)} in all)`);
    const emailedTo = await sendAlert(top, s);
    if (emailedTo) await ChatBudgetAlert.updateOne({ month: s.month, threshold: top.key }, { $set: { emailedTo } });
  } catch (error: any) {
    logger.warn(`Chatbot budget alerts not checked: ${error?.message}`);
  }
};

// Every cost recorded (chat.usage) counts at once, and may cross a threshold (never in the way of recording it)
watchCosts((usd) => {
  try {
    if (spend && spend.month === monthNow()) spend.usd += usd;
    if (budgetSettings().monthlyInr) void budgetState().catch(() => undefined);
  } catch {
    // the budget is checked again with the next message
  }
});

/** The thresholds crossed this month (admin → Chatbot Settings / Usage) */
export const alertsThisMonth = async () =>
  ChatBudgetAlert.find({ month: monthNow() }).sort({ createdAt: 1 }).select({ threshold: 1, spentInr: 1, emailedTo: 1, createdAt: 1, _id: 0 }).lean();

/* ── Voice calls ── */

/**
 * A new voice call may start: on the website until the ordinary budget is used up (genuine needs then carry on in the
 * typed chat, with the helpline); a phone call (someone calling our number, or our team's call) until all of it is used
 */
export const callAllowedByBudget = async (kind: "website" | "phone") => {
  const level = await levelNow().catch((): BudgetLevel => "ok");
  return kind === "website" ? level !== "reserve" && level !== "stopped" : level !== "stopped";
};

/** A call going on may be given more time (extend_call) until the whole budget is used */
export const extensionAllowedByBudget = async () => (await levelNow().catch((): BudgetLevel => "ok")) !== "stopped";

/* ── The typed chat: general questions and the visitor's day ── */

/** What this visitor has had today in the typed chat (their chat's ChatUsage row for today) */
export const visitorDay = async (sessionId: string) => {
  const row = await ChatUsage.findOne({ sessionId, day: today() }).select({ replies: 1, general: 1 }).lean<{ replies?: number; general?: number } | null>();
  return { replies: row?.replies || 0, general: row?.general || 0 };
};

/**
 * The general questions she may still answer, as the prompt's rule 4 takes them ({ used, limit }): the chat's own limit
 * (admin → Chatbot Settings), what is left of the visitor's day, and none from 90% of the budget on
 */
export const generalAllowance = (o: { chatUsed: number; chatLimit: number; dayUsed: number; dayLimit: number; level: BudgetLevel }) => {
  const used = Math.max(0, o.chatUsed);
  if (SAVING.includes(o.level)) return { used, limit: Math.min(used, o.chatLimit) };
  const dayLeft = o.dayLimit > 0 ? Math.max(0, o.dayLimit - o.dayUsed) : Number.POSITIVE_INFINITY;
  return { used, limit: Math.max(0, Math.min(o.chatLimit, used + dayLeft)) };
};

/* Words that make a message about our services or a need of theirs, beyond the religious and funeral subjects
   (aboutOurSubjects): a price, a booking, a complaint, the officers. Erring towards "theirs" is the safe side; words
   as common in idle talk as in a real need ("help", "team", "book", "free") are left to the rest of the check. */
const SERVICE =
  /\b(?:price|prices|pricing|cost|costs|charges?|rates?|package|packages|booking|bookings|quotation|quote|payment|payments|paid|refund|cancel\w*|complain\w*|invoice|receipt|officer|senior|manager|call\s*-?\s*back|callback|helpline|contact|office|hearse|freezer|document\w*|certificate|insurance|visa|embassy|charity|donat\w*|volunteer\w*|job|jobs|career\w*|vacanc\w*|partner\w*|franchise|kitna|kitne|kitni|kharcha|kharch|paisa|paise|daam|keemat|bhugtan|shikayat|sampark|urgent|turant)\b|कीमत|दाम|खर्च|पैसे|पैकेज|बुकिंग|भुगतान|रिफंड|शिकायत|अधिकारी|सीनियर|कॉल|हेल्पलाइन|संपर्क|ऑफिस|दस्तावेज|प्रमाण|नौकरी|कितना|कितने|कितनी|तुरंत/iu;

/**
 * Module 31's protected needs and service questions, never limited by the visitor's day or (until it is all used) the
 * budget: a question about our services or subjects, a death, grief, danger or distress, a complaint, the team, a step
 * already under way (a callback, contact details), or a conversation the case notes already know a need for
 */
export const protectedMessage = (o: { message: string; recent: string; need?: string; flow?: boolean }) =>
  Boolean(
    o.flow ||
      o.need?.trim() ||
      aboutOurSubjects(o.message) ||
      aboutOurSubjects(o.recent) ||
      SERVICE.test(o.message) ||
      isDistress(o.message) ||
      isUrgent(`${o.recent}\n${o.message}`)
  );

type Lang = "hi" | "en" | "hinglish";
const LINES: Record<"day" | "budget" | "stopped", Record<Lang, string>> = {
  // Module 31 §07 (12): the fair-use limit said honestly, with the way on for anything that matters
  day: {
    hi: "{name} जी, सामान्य बातचीत के लिए आज की उचित उपयोग सीमा पूरी हो गई है। भारत ऑर्गेनिक एक्सपो की सेवाओं या किसी जरूरी काम से जुड़ा कुछ भी हो, तो बेझिझक बताइए, उसमें मैं पूरी मदद करूँगी। तुरंत बात करनी हो तो हमारी 24×7 हेल्पलाइन {helpline} पर कॉल या WhatsApp कर सकते हैं।",
    hinglish:
      "{name} ji, samanya baatcheet ke liye aaj ki uchit upyog seema poori ho gayi hai. Bharat Organic Expo ki sevaon ya kisi zaroori kaam se juda kuch bhi ho, to bejhijhak batayiye, usmein main poori madad karungi. Turant baat karni ho to hamari 24×7 helpline {helpline} par call ya WhatsApp kar sakte hain.",
    en: "{name} ji, today's fair-use limit for general conversation has been reached. For anything about Bharat Organic Expo's services, or anything important, please do tell me and I'll help fully. To talk to our team right away, you can call or WhatsApp our 24×7 helpline {helpline}.",
  },
  // The ordinary budget used up: general conversation is limited for now (never a made-up reason, never the cost)
  budget: {
    hi: "{name} जी, अभी इस चैट में सामान्य बातचीत की सुविधा सीमित है। भारत ऑर्गेनिक एक्सपो की सेवाओं या किसी जरूरी काम से जुड़ा कुछ भी हो, तो बेझिझक बताइए, उसमें मैं पूरी मदद करूँगी। तुरंत बात करनी हो तो हमारी 24×7 हेल्पलाइन {helpline} पर कॉल या WhatsApp कर सकते हैं।",
    hinglish:
      "{name} ji, abhi is chat mein samanya baatcheet ki suvidha seemit hai. Bharat Organic Expo ki sevaon ya kisi zaroori kaam se juda kuch bhi ho, to bejhijhak batayiye, usmein main poori madad karungi. Turant baat karni ho to hamari 24×7 helpline {helpline} par call ya WhatsApp kar sakte hain.",
    en: "{name} ji, general conversation is limited in this chat right now. For anything about Bharat Organic Expo's services, or anything important, please do tell me and I'll help fully. To talk to our team right away, you can call or WhatsApp our 24×7 helpline {helpline}.",
  },
  // Module 31 E31 "Budget exhaustion and essential service": the verified helpline and the emergency numbers, in fixed words
  stopped: {
    hi: "{name} जी, मैं आपकी जरूरी सहायता में रुकावट नहीं आने देना चाहती। अभी इस चैट में आगे की सहायता उपलब्ध नहीं है, इसलिए कृपया हमारी 24×7 हेल्पलाइन {helpline} पर कॉल या WhatsApp कीजिए, हमारी टीम आपकी मदद करेगी। किसी आपात स्थिति में तुरंत 112 (आपातकालीन सेवा) या 108 (एम्बुलेंस) पर कॉल कीजिए।",
    hinglish:
      "{name} ji, main aapki zaroori sahayata mein rukavat nahin aane dena chahti. Abhi is chat mein aage ki sahayata uplabdh nahin hai, isliye kripya hamari 24×7 helpline {helpline} par call ya WhatsApp kijiye, hamari team aapki madad karegi. Kisi aapaat sthiti mein turant 112 (emergency) ya 108 (ambulance) par call kijiye.",
    en: "{name} ji, I don't want your essential assistance to be interrupted. Further help isn't available in this chat right now, so please call or WhatsApp our 24×7 helpline {helpline} and our team will help you. In an emergency, call 112 (emergency) or 108 (ambulance) at once.",
  },
};

/** One of those lines, with their name ("{name} जी," left out without one) and the helpline */
export const limitLine = (kind: keyof typeof LINES, lang: Lang, name = "", helpline = CONTACT.helpline) => {
  const line = LINES[kind][lang].split("{helpline}").join(helpline);
  if (name.trim()) return line.split("{name}").join(name.trim());
  const rest = line.replace(/^\{name\}\s*(?:जी|ji),\s*/u, "");
  return rest.charAt(0).toUpperCase() + rest.slice(1);
};

export type TypedGate = {
  /** Fixed words that answer this message instead of the model (the budget or their day is used up) */
  words?: string;
  /** Why, for the log */
  why?: string;
  /** General questions she may still answer (rule 4) */
  general: { used: number; limit: number };
  /** Her reply will be an ordinary one (counted against the visitor's day) */
  ordinary: boolean;
};

/**
 * Before a typed message goes to the model: whether fixed words answer it instead (the whole budget is used; or it is
 * ordinary talk and the ordinary budget or the visitor's day of ordinary replies is used up), the general questions she
 * may still answer, and whether her reply counts as an ordinary one. Any failure here lets the message through.
 */
export const typedGate = async (o: {
  sessionId: string;
  message: string;
  recent: string;
  need?: string;
  flow?: boolean;
  chatGeneral: number;
  chatLimit: number;
  lang: Lang;
  name?: string;
}): Promise<TypedGate> => {
  const fair = fairUseSettings();
  const [level, day] = await Promise.all([
    levelNow().catch((): BudgetLevel => "ok"),
    // (no daily limits set: their day isn't read)
    fair.repliesPerDay > 0 || fair.generalPerDay > 0 ? visitorDay(o.sessionId).catch(() => ({ replies: 0, general: 0 })) : { replies: 0, general: 0 },
  ]);
  const general = generalAllowance({ chatUsed: o.chatGeneral, chatLimit: o.chatLimit, dayUsed: day.general, dayLimit: fair.generalPerDay, level });
  const ordinary = !protectedMessage(o);
  const name = o.name || "";
  if (level === "stopped") return { words: limitLine("stopped", o.lang, name), why: "the whole monthly budget is used up", general, ordinary };
  if (ordinary && level === "reserve") return { words: limitLine("budget", o.lang, name), why: "the ordinary budget is used up (reserve kept for genuine needs)", general, ordinary };
  if (ordinary && fair.repliesPerDay > 0 && day.replies >= fair.repliesPerDay)
    return { words: limitLine("day", o.lang, name), why: `the visitor's ${fair.repliesPerDay} ordinary replies for today are used`, general, ordinary };
  return { general, ordinary };
};

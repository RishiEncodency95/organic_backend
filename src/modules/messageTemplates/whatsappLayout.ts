/*
 * Shared pieces of the designed WhatsApp messages sent through Opus (plain text): the chatbot enquiry, the chatbot callback
 * and the after-call messages, each to the visitor / caller and to the team. Only the Opus wording uses them; the AiSensy
 * templates (their `body` and the order of its values) are not touched.
 */
import { createHash } from "crypto";
import { Admin } from "../../models/Admin.model";
import { memberOfNumber } from "../calling/calling.team";
import { translateTexts } from "../chat/chat.translate";

/** The helpline (Call / WhatsApp), as in the messages' wording */
export const HELPLINE = "+91 96549 00525";
export const HELPLINE_WHATSAPP = "https://wa.me/919654900525";

/** "1 December 2026 at 10:21 AM IST" */
export const longIndiaDate = (at: Date | string | number) => {
  const d = new Date(at);
  const day = d.toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "long", year: "numeric" });
  const time = d.toLocaleTimeString("en-IN", { timeZone: "Asia/Kolkata", hour: "numeric", minute: "2-digit", hour12: true }).toUpperCase();
  return `${day} at ${time} IST`;
};

const TITLES = /^(mr|mrs|ms|miss|dr|shri|shree|sri|sh|smt|kumari|late|prof|er|adv|sir|madam)\.?$/i;

/** The first name only ("Manish Kumar Chaudhary" → "Manish", "Dr. Rajesh Kumar" → "Rajesh"); "" when there is none */
export const firstName = (full?: string | null) =>
  String(full || "")
    .trim()
    .split(/\s+/)
    .find((word) => word && !TITLES.test(word)) || "";

/** The language a visitor / caller gets their message in: Hindi (Devanagari) or English; any other language → English */
export type MessageLang = "hi" | "en";
export const langOfChat = (chat?: { language?: string; replyIn?: string } | null): MessageLang =>
  chat?.replyIn ? (/hindi|hinglish/i.test(chat.replyIn) ? "hi" : "en") : chat?.language === "en" ? "en" : "hi";
export const langOfName = (language?: string | null): MessageLang => (/hindi|hinglish/i.test(language || "") ? "hi" : "en");

/** The sentences of the chatbot / callback messages to a visitor, in their language (headings and labels stay English) */
export const visitorText = (lang: MessageLang, bot: string) =>
  lang === "hi"
    ? {
        thanks: "Bharat Organic Expo से जुड़ने के लिए धन्यवाद।",
        callbackThanks: "Bharat Organic Expo से जुड़ने के लिए धन्यवाद। आपका कॉल-बैक अनुरोध दर्ज हो गया है।",
        enquiry: (phone: string) => `आपकी पूछताछ हमें मिल गई है। हमारी एक्सपो टीम जल्द ही आपको ${phone} पर कॉल करेगी।`,
        callbackNext: "हमारी एक्सपो टीम आपके बताए समय पर, आपकी चुनी हुई भाषा में आपसे संपर्क करेगी।",
        earliest: "जितनी जल्दी हो सके",
        footer: `यह ${bot} की ओर से भेजा गया एक स्वचालित संदेश है। *कृपया इस संदेश का सीधा जवाब न दें।*`,
        // The callback messages (the team's designs, 2 Dec 2026): a callback, and an urgent one
        callbackReceived: "आपका कॉल-बैक अनुरोध हमें मिल गया है। आपने जो जानकारी दी है, वह नीचे है।",
        callbackPlan: "हमारी एक्सपो टीम आपके बताए समय पर ऊपर दिए नंबर पर आपसे संपर्क करेगी। इस अनुरोध से अभी कोई स्टॉल बुकिंग या रजिस्ट्रेशन कन्फ़र्म नहीं हुआ है।",
        callbackChange: `समय या जानकारी बदलनी हो तो नीचे “WhatsApp पर लिखें” पर टैप करें। जल्दी बात करनी हो तो हमारी हेल्पलाइन ${HELPLINE} पर कॉल करें (सोम–शनि, सुबह 9 – शाम 6)।`,
        urgentReceived: "आपका अर्जेंट कॉल-बैक अनुरोध हमें मिल गया है।",
        urgentNow: `*अभी बात करनी है? सीधे हमारी हेल्पलाइन ${HELPLINE} पर कॉल करें।* कृपया कॉल-बैक या WhatsApp जवाब का इंतज़ार न करें।`,
        urgentPlan: "हमारी एक्सपो टीम बताए गए समय पर ऊपर दिए नंबर पर आपसे संपर्क करेगी। स्टॉल बुकिंग या रजिस्ट्रेशन अभी कन्फ़र्म नहीं है।",
        urgentUpdate: "अपना पता या संपर्क नंबर बदलने के लिए “WhatsApp पर लिखें” चुनें।",
        // The sign-off and the two ways to reach us (the buttons of the designs)
        role: "AI सहायक, Bharat Organic Expo",
        callLabel: "हेल्पलाइन पर कॉल करें",
        callNowLabel: "हेल्पलाइन पर अभी कॉल करें",
        whatsappLabel: "WhatsApp पर लिखें",
        // The Sewa packages' details (chat.packages): where the talk was, each package's points, the charges
        packageIntro: (where: "phone" | "call" | "chat") =>
          `${where === "phone" ? "फ़ोन" : where === "call" ? "कॉल" : "चैट"} पर हुई बातचीत के अनुसार, आपने जिन पैकेज की जानकारी माँगी थी, उनका विवरण नीचे है।`,
        sammanPoints: ["अंतिम संस्कार के दिन की ज़रूरी व्यवस्था", "सेवा टीम के साथ समन्वय"],
        shraddhaPoints: ["अंतिम संस्कार के दिन सहायता", "अस्थि संचयन और कलश", "अस्थि विसर्जन के दिन सहायता", "10–13 दिन के क्रिया-कर्म की योजना", "अपग्रेडेड हर्स (अंतिम यात्रा वाहन)"],
        sankalpPoints: ["पूरे 13 दिन के क्रिया-कर्म में सहायता", "भोज की व्यवस्था", "स्थल और अन्य व्यवस्थाओं का समन्वय", "ज़रूरत के अनुसार शहर के अंदर या हरिद्वार के लिए वाहन का समन्वय"],
        // The three rates (the team's decision of 5 Dec 2026: the chat gives them, and so does this message)
        packageCharges:
          "• सम्मान सेवा — ₹29,999\n• श्रद्धा सेवा — ₹69,999\n• मोक्ष संकल्प सेवा — ₹1,49,999\nये संदर्भ दरें हैं। आपके शहर और चुनी हुई सेवाओं के अनुसार कुल रकम टीम लिखित कोटेशन में बताएगी: नीचे “WhatsApp पर लिखें” पर टैप करके पैकेज का नाम और अपना शहर बता दीजिए।",
        packageUrgent: `जल्दी बात करनी हो तो *हमारी हेल्पलाइन ${HELPLINE} पर कॉल करें।*`,
      }
    : {
        thanks: "Thank you for reaching out to Bharat Organic Expo.",
        callbackThanks: "Thank you for reaching out to Bharat Organic Expo. Your callback request has been noted.",
        enquiry: (phone: string) => `We have received your enquiry. Our expo team will call you shortly on ${phone}.`,
        callbackNext: "Our expo team will call you at the time you chose, in the language you chose.",
        earliest: "At the earliest",
        footer: `This is an automated update from ${bot}. *Please do not reply to this message directly.*`,
        callbackReceived: "We have received your callback request. Here are the details you shared with us.",
        callbackPlan: "Our expo team will call you at your preferred time on the number above. No stall booking or registration has been confirmed by this request.",
        callbackChange: `To change the time or your details, tap “Message us on WhatsApp” below. To talk sooner, call our helpline ${HELPLINE} (Mon–Sat, 9 AM – 6 PM).`,
        urgentReceived: "We’ve received your urgent callback request.",
        urgentNow: `*Need to talk now? Call our helpline ${HELPLINE} directly.* Please don’t wait for a callback or a WhatsApp reply.`,
        urgentPlan: "Our expo team will call you at the requested time on the number above. No stall booking or registration is confirmed yet.",
        urgentUpdate: "To update your address or contact number, select “Message us on WhatsApp”.",
        role: "AI Assistant, Bharat Organic Expo",
        callLabel: "Call our helpline",
        callNowLabel: "Call our helpline now",
        whatsappLabel: "Message us on WhatsApp",
        packageIntro: (where: "phone" | "call" | "chat") =>
          `As discussed ${where === "phone" ? "on the phone" : where === "call" ? "on the call" : "in the chat"}, here are the details of the packages you asked about.`,
        sammanPoints: ["Essential arrangements on the day of the cremation", "Coordination with the Sewa team"],
        shraddhaPoints: [
          "Support on the day of the cremation",
          "Asthi sanchayan and kalash",
          "Support on the day of asthi visarjan",
          "Planning of the 10th–13th day rituals",
          "Upgraded hearse (last-journey vehicle)",
        ],
        sankalpPoints: [
          "Support through all 13 days of rituals",
          "Bhoj (meal) arrangements",
          "Coordination of the venue and other arrangements",
          "Vehicle coordination within the city or to Haridwar, as needed",
        ],
        packageCharges:
          "• Samman Sewa — ₹29,999\n• Shraddha Sewa — ₹69,999\n• Moksha Sankalp Sewa — ₹1,49,999\nThese are reference rates. The total for your city and chosen services comes in the team's written quotation: tap “Message us on WhatsApp” below and tell us the package name and your city.",
        packageUrgent: `To talk right away, *call our helpline ${HELPLINE}.*`,
      };

/** "• one\n• two": a package's points as WhatsApp lines */
export const bullets = (points: string[]) => points.map((p) => `• ${p}`).join("\n");

/** A day for a visitor's message: "Thursday, 3 December 2026", in Hindi "गुरुवार, 3 दिसंबर 2026" */
export const visitorDay = (at: Date, lang: MessageLang) =>
  at.toLocaleDateString(lang === "hi" ? "hi-IN" : "en-IN", { timeZone: "Asia/Kolkata", weekday: "long", day: "numeric", month: "long", year: "numeric" });

const DEVANAGARI = /[ऀ-ॿ]/;

/**
 * Free text in a visitor's message (what the call is about, an address, a time they said) in their language: English
 * notes into Hindi (Devanagari) for a Hindi-speaking visitor, Hindi into English for an English-speaking one. As it was
 * when it can't be translated (no OpenAI key, a time-out), so the message always goes.
 */
export const inVisitorLanguage = async (texts: string[], lang: MessageLang): Promise<string[]> => {
  const wrong = texts.map((text, i) => ({ text: String(text || "").trim(), i })).filter(({ text }) => text && (lang === "hi" ? !DEVANAGARI.test(text) : DEVANAGARI.test(text)));
  if (!wrong.length) return texts;
  const all = wrong.map((w) => w.text);
  try {
    const target =
      lang === "hi"
        ? "Hindi (in Devanagari script; keep names of people, places and Bharat Organic Expo's packages as they are said)"
        : "English (translate the meaning, never just write the Hindi sounds in Roman letters: 'अभी' is 'Right now', 'कल सुबह' is 'Tomorrow morning'; keep names of people and places)";
    const key = `wa-visitor-${lang}:${createHash("sha1").update(all.join("\n")).digest("hex")}`;
    const timeUp = new Promise<never>((_, reject) => setTimeout(() => reject(new Error("time-out")), 10000).unref());
    const { texts: done } = await Promise.race([translateTexts(target, all, key), timeUp]);
    const out = [...texts];
    wrong.forEach((w, k) => {
      const t = String(done[k] || "").trim();
      if (t) out[w.i] = t;
    });
    return out;
  } catch {
    return texts;
  }
};

/** How a team number is greeted: "Vijay Ji" when its person is known (Transfer Team, else Users & Roles), else "Team" */
/**
 * Names for team numbers that aren't in the Transfer Team or Users & Roles (.env WHATSAPP_TEAM_NAMES, e.g.
 * "6396497489:Charu Saraswat,8247802033:Teja"): the number's last 10 digits → the name
 */
const namedNumbers = () =>
  new Map(
    String(process.env.WHATSAPP_TEAM_NAMES || "")
      .split(",")
      .map((pair) => pair.split(":"))
      .filter(([num, name]) => num && name)
      .map(([num, name]) => [num.replace(/\D/g, "").slice(-10), name.trim()] as const)
  );

export const teamGreeting = async (number?: string) => {
  const ten = String(number || "").replace(/\D/g, "").slice(-10);
  if (ten.length < 10) return "Team";
  const member = await memberOfNumber(ten).catch(() => null);
  const name =
    namedNumbers().get(ten) ||
    member?.name ||
    (
      await Admin.findOne({ phone: { $regex: `${ten}$` } })
        .select({ name: 1 })
        .lean<{ name?: string } | null>()
        .catch(() => null)
    )?.name;
  const first = firstName(name);
  return first ? `${first} Ji` : "Team";
};

/** A rendered message without the blank lines an empty section leaves behind */
export const tidyMessage = (text: string) =>
  text
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();

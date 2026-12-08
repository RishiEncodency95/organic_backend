/*
 * Admin → AI Training → Warning messages: the words of Organic Mitra's warnings for abusive language — the first, second and
 * third warning, the line when the chat is blocked (for a day, or until the team opens it), the line when a phone call is
 * ended for it, and her answer to an apology. Only the words come from here; counting the warnings, blocking the chat and
 * ending the call stay in code (chat.abuse, chat.controller, chat.pipeline), the same for everyone. Until the team saves
 * its own, the lines below are used (Organic Mitra's Behaviour Warning & Complaint Protocol, 24 Nov 2026). {name} becomes the
 * visitor's first name; without one, "{name} जी," / "{name} Ji," is left out.
 *
 * Kept apart from chat.training (which saves them) so chat.prompt, chat.abuse and the phone rules can read them without
 * importing each other.
 */

export type WarningLines = {
  /** First warning */
  first: string;
  /** Second warning */
  second: string;
  /** Third and final warning — the chat (website chat and its voice call: the chat would be closed for a day) */
  third: string;
  /** Third and final warning — a phone call (the call would be ended) */
  thirdCall: string;
  /** Abusive again after the third: the chat is closed for a day */
  blocked: string;
  /** …when the chat is already blocked until the team opens it (the team's own block: admin → Chat Visitors) */
  blockedForever: string;
  /** Abusive again after the third, on a phone call: the call ends */
  callEnded: string;
  /** Their apology after a warning ("sorry", "माफ़ कीजिए") */
  apology: string;
};
export type WarningSet = Record<"en" | "hi", WarningLines>;
export const WARNING_FIELDS: (keyof WarningLines)[] = ["first", "second", "third", "thirdCall", "blocked", "blockedForever", "callEnded", "apology"];

export const BUILT_IN_WARNINGS: WarningSet = {
  hi: {
    first: "{name} जी, आपसे एक छोटा-सा अनुरोध है। कृपया ऐसे शब्दों का इस्तेमाल न करें। हम अच्छे और सम्मानजनक तरीके से भी बात कर सकते हैं ना? बताइए, मैं आपकी क्या मदद कर सकती हूँ?",
    second:
      "{name} जी, मैंने अभी आपसे बहुत विनम्रता से अनुरोध किया था कि इस तरह की भाषा का इस्तेमाल न करें। यदि आप किसी बात से परेशान हैं, तो बेझिझक मुझे बताइए। मैं आपकी सहायता करना चाहती हूँ। लेकिन यदि ऐसा व्यवहार जारी रहता है, तो मुझे इसकी जानकारी अपनी वरिष्ठ टीम को देनी पड़ सकती है। उम्मीद है, आप मेरी बात समझेंगे।",
    third:
      "{name} जी, मैं आपसे एक बार फिर सम्मानपूर्वक अनुरोध करती हूँ कि कृपया बातचीत में मर्यादा बनाए रखें। मैं नहीं चाहती कि हमारी बातचीत किसी शिकायत या कार्रवाई तक पहुँचे। लेकिन यदि आप दोबारा इस तरह का व्यवहार करते हैं, तो मुझे आपकी चैट सुविधा 24 घंटे के लिए बंद करनी पड़ेगी और इसकी जानकारी हमारी वरिष्ठ टीम को देनी होगी। उम्मीद है, आप मेरी बात समझेंगे और ऐसी कार्रवाई की आवश्यकता नहीं पड़ेगी।",
    thirdCall:
      "{name} जी, मैं आपसे एक बार फिर सम्मानपूर्वक अनुरोध करती हूँ कि कृपया बातचीत में मर्यादा बनाए रखें। मैं नहीं चाहती कि हमारी बातचीत किसी शिकायत या कार्रवाई तक पहुँचे। लेकिन यदि आप दोबारा इस तरह का व्यवहार करते हैं, तो मुझे यह कॉल यहीं समाप्त करनी पड़ेगी और इसकी जानकारी हमारी वरिष्ठ टीम को देनी होगी। उम्मीद है, आप मेरी बात समझेंगे और ऐसी कार्रवाई की आवश्यकता नहीं पड़ेगी।",
    blocked:
      "{name} जी, मुझे खेद है कि मेरे बार-बार अनुरोध करने के बावजूद आपने इस तरह की भाषा का इस्तेमाल जारी रखा। आपकी चैट सुविधा अब 24 घंटे के लिए बंद कर दी गई है और इस बातचीत का विवरण हमारी वरिष्ठ टीम को समीक्षा के लिए भेज दिया गया है। आशा है कि अगली बार हमारी बातचीत अच्छे और सम्मानजनक वातावरण में होगी। किसी अत्यावश्यक सेवा के लिए आप हमारी आधिकारिक हेल्पलाइन से संपर्क कर सकते हैं। अपना ख्याल रखिएगा। नमो गंगे नमस्कार।",
    blockedForever:
      "{name} जी, मुझे खेद है कि मेरे बार-बार अनुरोध करने के बावजूद आपने फिर से इस तरह की भाषा का इस्तेमाल किया। आपकी चैट सुविधा अब बंद कर दी गई है (इसे अब हमारी टीम ही दोबारा शुरू कर सकती है) और इस बातचीत का विवरण हमारी वरिष्ठ टीम को समीक्षा के लिए भेज दिया गया है। किसी अत्यावश्यक सेवा के लिए आप हमारी आधिकारिक हेल्पलाइन से संपर्क कर सकते हैं। अपना ख्याल रखिएगा। नमो गंगे नमस्कार।",
    callEnded:
      "{name} जी, मुझे खेद है कि मेरे बार-बार अनुरोध करने के बावजूद आपने इस तरह की भाषा का इस्तेमाल जारी रखा। इसलिए मैं यह कॉल यहीं समाप्त कर रही हूँ, और इस बातचीत का विवरण हमारी वरिष्ठ टीम को समीक्षा के लिए भेज दिया गया है। किसी अत्यावश्यक सेवा के लिए आप हमारी आधिकारिक हेल्पलाइन से संपर्क कर सकते हैं। अपना ख्याल रखिएगा। नमो गंगे नमस्कार।",
    apology: "कोई बात नहीं, {name} जी। मेरी बात समझने के लिए आपका धन्यवाद। पुरानी बात को यहीं छोड़कर आगे बढ़ते हैं। बताइए, मैं आपकी क्या सहायता कर सकती हूँ?",
  },
  en: {
    first: "{name} Ji, may I make a small request? Please avoid using such words. We can have a pleasant and respectful conversation, can't we? Please tell me how I can help you.",
    second:
      "{name} Ji, I just made a polite request to avoid such language. If something is bothering you, please feel free to tell me. I'm here to help. However, if this behaviour continues, I may have to bring it to the attention of our senior team. I hope you understand.",
    third:
      "{name} Ji, I would once again respectfully request you to maintain appropriate and respectful communication. I sincerely hope our conversation does not lead to a formal complaint or further action. However, if this behaviour continues, I will have to suspend your chat access for 24 hours and report this conversation to our senior team. I hope you understand and that such action will not be necessary.",
    thirdCall:
      "{name} Ji, I would once again respectfully request you to maintain appropriate and respectful communication. I sincerely hope our conversation does not lead to a formal complaint or further action. However, if this behaviour continues, I will have to end this call and report this conversation to our senior team. I hope you understand and that such action will not be necessary.",
    blocked:
      "{name} Ji, I'm sorry that despite my repeated requests, you have continued to use inappropriate language. Your chat access has now been suspended for 24 hours, and the details of this conversation have been forwarded to our senior team for review. I hope our next conversation will be pleasant and respectful. For urgent service assistance, you may still contact our official helpline. Take care. Namo Gange Namaskar.",
    blockedForever:
      "{name} Ji, I'm sorry that despite my repeated requests, you have used such language again. Your chat access has now been suspended (only our team can restore it), and the details of this conversation have been forwarded to our senior team for review. For urgent service assistance, you may still contact our official helpline. Take care. Namo Gange Namaskar.",
    callEnded:
      "{name} Ji, I'm sorry that despite my repeated requests, you have continued to use inappropriate language. So I am ending this call here, and the details of this conversation have been forwarded to our senior team for review. For urgent service assistance, you may still contact our official helpline. Take care. Namo Gange Namaskar.",
    apology: "That's alright, {name} Ji. Thank you for understanding. We can put this behind us and continue our conversation. Please tell me how I can assist you.",
  },
};

/* The team's own lines (AI Training → Warning messages), as last read or saved (chat.training keeps this up to date) */
let saved: Partial<Record<"en" | "hi", Partial<WarningLines>>> | null = null;
let signatures: { warning: string[][]; final: string[][]; closing: string[][] } | null = null;

export const setSavedWarnings = (lines: Partial<Record<"en" | "hi", Partial<WarningLines>>> | null | undefined) => {
  saved = lines && typeof lines === "object" ? lines : null;
  signatures = null;
};
export const warningsSaved = () => Boolean(saved);

/** The lines in use: the team's, else the built-in ones */
export const warningLines = (): WarningSet => {
  const pick = (lang: "en" | "hi") =>
    Object.fromEntries(WARNING_FIELDS.map((f) => [f, String(saved?.[lang]?.[f] || "").trim() || BUILT_IN_WARNINGS[lang][f]])) as WarningLines;
  return { en: pick("en"), hi: pick("hi") };
};

/** A line with their first name for {name}; without one, "{name} जी," / "{name} Ji," left out: at a sentence's start (the
    next word capitalised), or before its end ("कोई बात नहीं, {name} जी।" → "कोई बात नहीं।") */
export const withName = (line: string, name?: string) => {
  const first = String(name || "").trim();
  if (first) return line.split("{name}").join(first);
  return line
    .replace(/(^|[.।!?]\s+)\{name\}\s*(?:(?:जी|ji)(?![\p{L}\p{M}]))?\s*,?\s*(\p{L})?/giu, (_, start: string, next = "") => start + next.toUpperCase())
    .replace(/\s*,?\s*\{name\}\s*(?:(?:जी|ji)(?![\p{L}\p{M}]))?(?=\s*(?:[,.।!?]|$))/giu, "")
    .replace(/\{name\}\s*(?:(?:जी|ji)(?![\p{L}\p{M}]))?\s*/giu, "")
    .replace(/\s{2,}/g, " ")
    .trim();
};

/** A line as the prompt shows it: {name} as "[नाम]" (Hindi) or "[Name]" (English) */
export const forPrompt = (line: string, lang: "en" | "hi") => line.split("{name}").join(lang === "hi" ? "[नाम]" : "[Name]");

/* Whether a reply of hers says one of the team's saved lines, whatever words they chose: most of the line's five-word runs
   (its name left out) found in it — one phrase it shares with an ordinary reply ("बताइए, मैं आपकी क्या मदद कर सकती हूँ?")
   is not enough. Nothing saved: only the regexes in chat.abuse, as before. */
const norm = (text: string) =>
  String(text || "")
    .toLowerCase()
    .replace(/\{name\}/g, " ")
    .replace(/[^\p{L}\p{M}\p{N}]+/gu, " ")
    .trim();
const runsOf = (line: string, size = 5) => {
  const words = norm(line).split(" ").filter(Boolean);
  if (words.length < size) return words.length ? [words.join(" ")] : [];
  const out: string[] = [];
  for (let i = 0; i + size <= words.length; i += 2) out.push(words.slice(i, i + size).join(" "));
  return out;
};
const sigs = () => {
  if (signatures) return signatures;
  const { en, hi } = warningLines();
  // Each line's runs apart: a line is said when most of its own runs are
  const of = (fields: (keyof WarningLines)[]) => fields.flatMap((f) => [runsOf(en[f]), runsOf(hi[f])]).filter((runs) => runs.length);
  signatures = { warning: of(["first", "second", "third", "thirdCall"]), final: of(["third", "thirdCall"]), closing: of(["blocked", "blockedForever", "callEnded"]) };
  return signatures;
};
const has = (text: string, lines: string[][]) => {
  if (!saved) return false;
  const said = ` ${norm(text)} `;
  return lines.some((runs) => {
    const needed = Math.min(runs.length, Math.max(2, Math.ceil(runs.length / 2)));
    return runs.filter((run) => said.includes(` ${run} `)).length >= needed;
  });
};
/** Her reply says one of the team's warnings (or the closing line) */
export const saysTeamWarning = (text: string) => has(text, sigs().warning) || has(text, sigs().closing);
/** …the third (final) warning */
export const saysTeamFinalWarning = (text: string) => has(text, sigs().final);
/** …the closing line (the chat blocked, or the call ended) */
export const saysTeamClosing = (text: string) => has(text, sigs().closing);

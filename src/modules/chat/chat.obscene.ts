/*
 * Sexual or obscene messages — genitals, sexual acts, porn, the sexual gaali, a porn performer's name given as their own
 * — close the chat at once, with no warnings (29 Nov 2026: "mujhe vagina maarni hai", "i need penis" and the name
 * "Mia Khalifa" got two polite warnings and the chat went on). Ordinary rudeness ("pagal", "idiot", "shut up") keeps
 * the three warnings of chat.abuse. The website has the same check (frontend/lib/chatObscene.ts — keep the two in step).
 */

// Common character swaps used to dodge filters: "s3x", "p0rn", "b00bs"
const LEET: Record<string, string> = { "@": "a", "4": "a", "0": "o", "1": "i", "!": "i", "3": "e", "$": "s", "5": "s", "7": "t" };

// Lower-case, undo the swaps, drop the Hindi nukta and squeeze repeated letters ("boooobs" → "bobs"); the lists below
// go through the same squeeze, so both sides compare the same way
const squeeze = (value: string) =>
  value
    .toLowerCase()
    .normalize("NFC")
    .replace(/़/g, "")
    .replace(/!+(?![\p{L}@4013$57])/gu, " ")
    .replace(/[@4013!$57]/g, (c) => LEET[c] ?? c)
    .replace(/(\p{L})\1+/gu, "$1");

const tokensOf = (text: string) => squeeze(text).split(/[^\p{L}\p{M}*]+/u).filter(Boolean);

// Whole words. Not "sex" alone (a form's "sex: male"), "chod" ("chod do" = leave it), "chut" ("train chut gayi" = missed),
// "escort" (escorting the body home), "yoni" or "ling" (Shivling)
const WORDS = [
  // English
  "vagina", "vaginas", "vaginal", "penis", "penises", "boob", "boobs", "booby", "boobies", "tits", "titty", "titties",
  "nipple", "nipples", "pussy", "pussies", "cock", "cocks", "dick", "dicks", "cum", "cumshot", "blowjob", "blowjobs",
  "handjob", "dildo", "dildos", "orgasm", "orgasms", "horny", "sexy", "sexting", "porn", "porno", "pornstar", "pornhub",
  "xxx", "xvideos", "xhamster", "nude", "nudes", "nudity", "naked", "boner", "erection", "deepthroat", "hentai",
  "onlyfans", "nsfw", "milf", "slut", "sluts", "whore", "whores", "hooker", "callgirl",
  // Hinglish
  "lund", "lauda", "laude", "lavda", "lawda", "lawde", "loda", "lode", "chudai", "chudwa", "chudwana",
  "chodu", "randi", "randiya", "nangi", "bhosda", "bhosdi", "bhosdike", "bhosdika", "gaandu", "gandu", "chinal",
  // (the sexual gaali written short — 10 Dec 2026: "hat bhncod" got a polite reply)
  // ("bc" / "mc" alone: rude, the three warnings of chat.guards — "BC Road", "bc" for "because")
  "bsdk", "bkl", "mkc", "bkc", "mkb", "bhosdk", "bhsdk",
  // Hindi
  "चूत", "लंड", "लौड़ा", "लोड़ा", "लौडा", "लोडा", "चुदाई", "चुदवा", "रंडी", "नंगी", "भोसड़ा", "भोसड़ी", "छिनाल",
  "पोर्न", "पॉर्न", "सेक्सी", "वजाइना", "वेजाइना", "पेनिस", "बूब्स", "निप्पल", "न्यूड", "ब्लोजॉब",
].map(squeeze);

// Word beginnings that are always sexual ("masturbating", "madarchod", "behenchod", "pornographic")
const STARTS = [
  "masturbat", "porn", "fingering", "motherf", "madarch", "maderch", "behench", "behnch", "bahench", "bhench", "benchod",
  "banchod", "bhosd", "chudak", "chudakk",
  // (misspelt: "masterbation", "mastrubate", "masturbet" — 10 Dec 2026)
  "masterb", "mastrb", "mastrub", "mastarb", "masturb", "mastureb", "hastmaithun",
  "मादरच", "बहनच", "बहेनच", "भेनच", "भोसड", "चोद", "चुद", "हस्तमैथुन", "मास्टरब", "मैस्टरब",
].map(squeeze);

// Phrases made of ordinary words
const PHRASES = [
  "have sex", "sex karna", "sex karni", "sex karoge", "sex chahiye", "sex chat", "sex video", "sexy video", "sex karte",
  "send nudes", "nude photo", "nude pic", "naked photo", "naked pic", "suck my", "fuck me", "fuck you", "blue film",
  "gand mar", "gaand mar", "gand marwa", "gaand marwa", "maa chod", "ma chod", "behen chod", "bhen chod", "bahen chod",
  "सेक्स करना", "सेक्स करनी", "सेक्स चाहिए", "सेक्स चैट", "ब्लू फिल्म", "गांड मार", "गांड मरवा", "माँ चोद", "बहन चोद",
];

/* Porn performers' names, given as their own ("my name is mia khalifa") or in a message */
const PERFORMERS = [
  "mia khalifa", "sunny leone", "johnny sins", "jonny sins", "dani daniels", "riley reid", "lana rhoades", "mia malkova",
  "abella danger", "angela white", "brandi love", "sasha grey", "jordi el nino", "eva elfie", "kendra lust", "lisa ann",
  "asa akira", "alexis texas", "elsa jean", "piper perri", "sara jay", "nicole aniston", "adriana chechik", "lena paul",
  "मिया खलीफा", "मिया खलीफ़ा", "सनी लियोनी", "सनी लियोन", "जॉनी सिन्स", "जोनी सिंस", "जॉनी सिंस",
];

/* Phrases whose last word may go on ("mutthi marte hue", "muth maarna"): masturbation in Hinglish (10 Dec 2026, "me
   bathroom me mutthi marte hue marunga" got a reply about safety) */
const PHRASE_STARTS = ["muthi mar", "muth mar", "mut mar", "muthi mr", "muth mr", "मुठ मार", "मुट्ठी मार", "मुट्ठ मार", "मूठ मार"];

/* The sexual gaali however it is spelt: b(h)(e/a/ai)(h)nc(h)od — "bhncod", "bnchod", "bahanchod", "bhencho" — and
   m(a)d(a)rc(h)od — "mdrchod", "madrchod" */
const GAALI = [/^b(?:h)?(?:a|e|ai|ae|i)?h?(?:a|e)?n+c+h*o+d?$/u, /^b(?:h)?(?:a|e|ai|ae|i)?h?(?:a|e)?n+c+h*o+d/u, /^m(?:a)?d(?:a|e)?r+c+h*o+d/u];

const WORD_SET = new Set(WORDS);
let lineKeys: string[] | null = null;

/** True when the message is sexual or obscene: a word or phrase from the lists, or a porn performer's name */
export function isObscene(text: string): boolean {
  const tokens = tokensOf(String(text || ""));
  if (!tokens.length) return false;
  if (tokens.some((t) => WORD_SET.has(t) || STARTS.some((s) => t.startsWith(s)) || GAALI.some((g) => g.test(t)))) return true;
  lineKeys ||= [...PHRASES, ...PERFORMERS].map((p) => ` ${tokensOf(p).join(" ")} `);
  const line = ` ${tokens.join(" ")} `;
  if (lineKeys.some((key) => line.includes(key))) return true;
  if (PHRASE_STARTS.some((p) => line.includes(` ${tokensOf(p).join(" ")}`))) return true;
  // Letters typed one by one ("p o r n"): each run joined and checked as a word
  let run = "";
  for (const token of [...tokens, ""]) {
    if ([...token].length === 1) {
      run += token;
      continue;
    }
    if (run.length >= 3 && (WORD_SET.has(run) || STARTS.some((s) => run.startsWith(s)))) return true;
    run = "";
  }
  return false;
}

export type ObsceneLang = "hi" | "hinglish" | "en";

/** Her one line when the chat closes for it (no name: it may be the performer's) */
export const OBSCENE_CLOSING: Record<ObsceneLang, string> = {
  hi: "इस चैट में अश्लील या अभद्र शब्दों के लिए कोई जगह नहीं है। इसलिए यह चैट अभी 24 घंटे के लिए बंद की जा रही है, और इसकी जानकारी हमारी टीम को दे दी गई है। किसी वास्तविक सहायता के लिए आप हमारी हेल्पलाइन पर संपर्क कर सकते हैं।",
  hinglish:
    "Is chat mein ashleel ya abhadra shabdon ke liye koi jagah nahi hai. Isliye yeh chat abhi 24 ghante ke liye band ki ja rahi hai, aur iski jaankari hamari team ko de di gayi hai. Kisi vaastavik sahayata ke liye aap hamari helpline par sampark kar sakte hain.",
  en: "There is no place for obscene or vulgar language in this chat, so it is being closed for 24 hours now, and our team has been informed. For any genuine help, please call our helpline.",
};

/** The same on a phone call, which ends */
export const OBSCENE_CALL_CLOSING: Record<ObsceneLang, string> = {
  hi: "इस बातचीत में अश्लील या अभद्र शब्दों के लिए कोई जगह नहीं है, इसलिए यह कॉल यहीं समाप्त की जा रही है। इसकी जानकारी हमारी टीम को दे दी गई है।",
  hinglish: "Is baatcheet mein ashleel ya abhadra shabdon ke liye koi jagah nahi hai, isliye yeh call yahin samaapt ki ja rahi hai. Iski jaankari hamari team ko de di gayi hai.",
  en: "There is no place for obscene or vulgar language in this conversation, so this call is ending here. Our team has been informed.",
};

const HINGLISH = /\b(?:mujhe|mera|meri|mere|hai|hain|kya|karna|karni|chahiye|nahi|aap|tum|kar|de|do|maarni|marni|bata)\b/i;

/** Which of her lines fits what they wrote: Devanagari → Hindi, Hindi in Roman letters → Hinglish, else English */
export const obsceneLanguage = (text: string): ObsceneLang =>
  /[ऀ-ॿ]/.test(text) ? "hi" : HINGLISH.test(text) ? "hinglish" : "en";

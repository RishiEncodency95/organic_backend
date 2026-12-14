/*
 * When the visitor's turn in a call is over, and what a few words mean while Avani talks (chat.pipeline.ts).
 *
 * Calls tested on 16–18 Nov 2026 showed Avani cut short or answering half a sentence: the visitor paused for breath
 * ("और आपको यह कैसे पता चला कि यह वंश चौधरी ने।" … "उन्होंने कहा पर सर।"), or read a number out in groups ("1 2 3 4" …
 * "एक दो तीन चार पाँच छः"), and each part was taken as a whole turn. These checks only read the words (no model call),
 * so they cost no time.
 */

// Words as compared here: lower case, no punctuation (Devanagari vowel signs and nukta kept)
const wordsIn = (text: string) =>
  text
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}\s'-]/gu, " ")
    .split(/\s+/)
    .filter(Boolean);

/* A sentence never ends on these: someone who stops after "ने", "और", "क्योंकि", "and", "because" is still going */
const CARRY_ON = new Set(
  (
    "ने और या कि लेकिन मगर क्योंकि बल्कि ताकि अगर जब जो तथा एवं यानी मतलब जैसे " +
    "aur ya lekin magar kyunki kyonki balki taaki agar jab yaani matlab jaise " +
    "and or but because if when which that the a an of to with my your our their"
  ).split(" ")
);
/* A short answer may end on these ("हॉस्पिटल में", "घर पर"), a long sentence hardly ever ("मुझे आपकी सर्विसेस के बारे में") */
const POSTPOSITIONS = new Set("का की के को से में मे पर तक वाला वाली वाले ka ki ke ko se mein me par tak wala wali wale".split(" "));
const LONG_SENTENCE_WORDS = 5;
// Digits said as words: in a run, they are a number being read out
const NUMBER_WORDS = new Set(
  (
    "शून्य जीरो ज़ीरो एक दो तीन चार पाँच पांच छह छः छै छे सात आठ नौ दस डबल ट्रिपल " +
    "zero oh one two three four five six seven eight nine double triple " +
    // Hindi digits in Roman letters ("aath nau saat chaar") and as Deepgram writes some of them (2 Dec 2026)
    "shunya shoonya sifar ek teen tin char chaar panch paanch chhe che chah chhah chheh saat aath aat nau nao nou सिफर नव " +
    "શૂન્ય શુન્ય ઝીરો એક બે ત્રણ ચાર પાંચ છ સાત આઠ નવ ડબલ ટ્રિપલ"
  ).split(" ")
);

/* ── Numbers in any script ── */
// The zero of each Indian script's digits (Devanagari, Bengali, Gurmukhi, Gujarati, Odia, Tamil, Telugu, Kannada, Malayalam)
const INDIC_ZEROS = [0x0966, 0x09e6, 0x0a66, 0x0ae6, 0x0b66, 0x0be6, 0x0c66, 0x0ce6, 0x0d66];
const INDIC_DIGIT = /[०-९০-৯੦-੯૦-૯୦-୯௦-௯౦-౯೦-೯൦-൯]/gu;
const asciiDigit = (c: string) => {
  const cp = c.codePointAt(0)!;
  return String(cp - (INDIC_ZEROS.find((zero) => cp >= zero && cp <= zero + 9) ?? cp));
};
// A digit said as a word: Hindi, Gujarati, English, and Hindi / Gujarati in Roman letters
const DIGIT_OF: Record<string, string> = {};
for (const [digit, words] of [
  ["0", "शून्य जीरो ज़ीरो शुन्य શૂન્ય શુન્ય ઝીરો सिफर zero oh shunya shoonya sifar"],
  ["1", "एक એક one ek"],
  ["2", "दो બે two do"],
  ["3", "तीन ત્રણ three teen tin"],
  ["4", "चार ચાર four char chaar"],
  ["5", "पाँच पांच પાંચ five panch paanch"],
  ["6", "छह छः छै छे છ six chhe che chhah chah chheh"],
  ["7", "सात સાત seven saat sat"],
  ["8", "आठ આઠ eight aath aat"],
  ["9", "नौ नव નવ nine nau nav nao nou"],
])
  for (const word of words.split(" ")) DIGIT_OF[word] = digit;
const REPEAT: Record<string, number> = { डबल: 2, ट्रिपल: 3, ડબલ: 2, ટ્રિપલ: 3, double: 2, triple: 3 };
const SEPARATOR = /^(?:\s+|[,.\-–।|]+)$/u;
// Fewest digits in a run of spoken ones for it to be a number read out (a mobile number, an OTP), not "एक दो दिन"
const FEWEST_SPOKEN_DIGITS = 4;

/**
 * The text with its numbers in 0–9: digits of any Indian script ("૯૮૭૬", "९८७६"), and a number read out digit by digit
 * in words ("નવ આઠ સાત છ…", "नौ आठ सात छह…", "double five"), so a mobile number or an OTP said or typed in Gujarati or
 * Hindi is read as one (21 Nov 2026: one said in Gujarati wasn't taken as a number). Other words stay as they are.
 */
export const withDigits = (text: string): string => {
  const parts = text.replace(INDIC_DIGIT, asciiDigit).split(/(\s+|[,.\-–।|]+)/u).filter(Boolean);
  const out: string[] = [];
  let digits: string[] = []; // the run's digits so far
  let said: string[] = []; // the run as written
  let after: string[] = []; // separators since its last digit
  let times = 1; // "double" / "triple" before the next digit
  let spoken = false; // a digit said as a word in the run (digits alone, "98765 43210", are left as written)
  const end = () => {
    const number = digits.join("");
    if (spoken && digits.length > 1 && number.length >= FEWEST_SPOKEN_DIGITS) out.push(number, ...after);
    else out.push(...said, ...after);
    digits = [];
    said = [];
    after = [];
    times = 1;
    spoken = false;
  };
  for (const part of parts) {
    if (SEPARATOR.test(part)) {
      if (said.length) after.push(part);
      else out.push(part);
      continue;
    }
    const word = part.toLowerCase();
    const digit = DIGIT_OF[word] ?? (/^\d{1,10}$/.test(word) ? word : undefined);
    if (REPEAT[word] || digit !== undefined) {
      said.push(...after, part);
      after = [];
      if (REPEAT[word] || DIGIT_OF[word] !== undefined) spoken = true;
      if (REPEAT[word]) times = REPEAT[word];
      else {
        digits.push(times > 1 && digit!.length === 1 ? digit!.repeat(times) : digit!);
        times = 1;
      }
      continue;
    }
    if (said.length) end();
    out.push(part);
  }
  if (said.length) end();
  return out.join("");
};

const NAME_COMES = /(?:^|\s)(?:(?:मेरा|हमारा|मेरी)\s+(?:शुभ\s+)?नाम(?:\s+(?:है|हैं))?|(?:mera|hamara)\s+(?:shubh\s+)?naam(?:\s+(?:hai|hain))?|my\s+name(?:\s+is)?)$/u;

/**
 * Whether what the visitor said so far sounds unfinished, so Avani waits a moment longer before answering:
 * "number" while they are reading out a number (3–9 digits so far), "sentence" when it stops on a word a sentence
 * doesn't end on, "" when it sounds complete. A question ("…?") is always complete.
 */
export const soundsUnfinished = (text: string): "number" | "sentence" | "" => {
  if (/[?？]["”')]*\s*$/u.test(text)) return "";
  const words = wordsIn(text);
  if (!words.length) return "";
  // The digits at the end ("1 2 3 4", "98765", "एक दो तीन")
  let digits = 0;
  for (let i = words.length - 1; i >= 0; i--) {
    const word = words[i];
    if (/^[\d-]+$/.test(word) && /\d/.test(word)) digits += word.replace(/\D/g, "").length;
    else if (NUMBER_WORDS.has(word)) digits += 1;
    else break;
  }
  if (digits >= 3 && digits < 10) return "number";
  // "मेरा नाम है…", "my name is…": their name comes next
  if (NAME_COMES.test(words.join(" "))) return "sentence";
  const last = words[words.length - 1];
  if (CARRY_ON.has(last)) return "sentence";
  if (words.length >= LONG_SENTENCE_WORDS && POSTPOSITIONS.has(last)) return "sentence";
  return "";
};

/* Her line asked for the OTP sent on WhatsApp (call back, call transfer, package details): its 6 digits are awaited */
export const ASKS_OTP = /\bOTP\b|ओटीपी|ओ\.?\s?टी\.?\s?पी|\bcode\b|कोड/i;
/** How many digits are in what they said, as digits or as words ("234", "दो तीन चार", "aath nau saat") */
export const digitsSaid = (text: string) =>
  wordsIn(text.replace(INDIC_DIGIT, asciiDigit)).reduce(
    (n, word) => n + (/\d/.test(word) ? word.replace(/\D/g, "").length : NUMBER_WORDS.has(word) || DIGIT_OF[word] !== undefined ? 1 : 0),
    0
  );
/**
 * The digits her last line waits for: 6 for an OTP, 10 for a mobile number, else 0. An OTP is often read out in two
 * halves ("दो तीन चार", a pause, "पाँच छह सात"): until all have come, a pause isn't the end of their answer (2 Dec 2026:
 * "234" went into the chat alone, and the rest came as a second message).
 */
export const digitsAwaited = (herLine: string) => (asksForNumber(herLine) ? 10 : ASKS_OTP.test(herLine || "") ? 6 : 0);

/* Her line about the OTP ("जी, आपके नंबर की पुष्टि के लिए आपके WhatsApp पर एक 6 अंकों का OTP भेजा गया है।") says "आपके
   नंबर" but asks for the OTP, not for their number — unless it asks for the number itself too ("अपना 10 अंकों का मोबाइल
   नंबर बताइए"). 2 Dec 2026: the OTP 849389 was answered "जी, नंबर अभी पूरा नहीं आया। कृपया अपने 10 अंक एक साथ बताइए।",
   and their number was asked for again. */
const TELL_THE_NUMBER =
  /नंबर\s+(?:अभी\s+)?(?:बताइए|बताएँ|बताएं|बताओ|बता\s+दीजिए|दीजिए|दे\s+दीजिए|लिखिए|शेयर)|10\s*(?:अंकों|अंक|digits?|ank)|\bnumber\s+(?:batao|bataiye|bata\s+dijiye|dijiye|share|likhiye)\b|\b(?:tell|share|give|type|enter)\s+(?:me\s+|us\s+)?(?:your\s+)?(?:\w+\s+)?number\b/i;
/** Whether her line asks for their mobile number (not a line about the OTP sent to it) */
export const asksForNumber = (herLine: string) => {
  const line = String(herLine || "");
  return ASKS_NUMBER.test(line) && (!ASKS_OTP.test(line) || TELL_THE_NUMBER.test(line));
};

/** Whether a number is in what they said (2 or more digits, as digits or words): a mobile number, a pincode, a date */
export const saysNumber = (text: string) =>
  wordsIn(text).reduce((n, word) => n + (/\d/.test(word) ? word.replace(/\D/g, "").length : NUMBER_WORDS.has(word) ? 1 : 0), 0) >= 2;

// Hindi numbers of two digits said as one word ("तिरसठ" = 63): a number read out in them isn't turned into digits here, but
// it is a number being read out
const TWO_DIGIT_WORDS = new Set(
  (
    "ग्यारह बारह तेरह चौदह पंद्रह पन्द्रह सोलह सत्रह अठारह उन्नीस बीस इक्कीस बाईस तेईस चौबीस पच्चीस छब्बीस सत्ताईस अट्ठाईस अठाईस उनतीस तीस " +
    "इकतीस इकत्तीस बत्तीस तैंतीस चौंतीस पैंतीस छत्तीस सैंतीस अड़तीस उनतालीस चालीस इकतालीस बयालीस तैंतालीस चवालीस पैंतालीस छियालीस " +
    "सैंतालीस अड़तालीस उनचास पचास इक्यावन बावन तिरपन चौवन पचपन छप्पन सत्तावन अट्ठावन उनसठ साठ इकसठ बासठ तिरसठ चौंसठ पैंसठ छियासठ " +
    "सड़सठ अड़सठ उनहत्तर सत्तर इकहत्तर बहत्तर तिहत्तर चौहत्तर पचहत्तर छिहत्तर सतहत्तर अठहत्तर उनासी अस्सी इक्यासी बयासी तिरासी चौरासी " +
    "पचासी छियासी सत्तासी अट्ठासी नवासी नब्बे इक्यानवे बानवे तिरानवे चौरानवे पचानवे छियानवे सत्तानवे अट्ठानवे निन्यानवे निन्यानबे सौ"
  ).split(" ")
);
const saysNumberWords = (text: string) => wordsIn(text).some((word) => NUMBER_WORDS.has(word) || TWO_DIGIT_WORDS.has(word));

/* Her line asked for their number — not any line with "number" in it: after "5000 multiplied by what number?" the sum's
   numbers were taken for a mobile number being read out ("The number isn't complete yet", 27 Nov 2026) */
export const ASKS_NUMBER =
  /मोबाइल|\bmobile\b|(?:आपका|अपना|आपके|अपने|किस|कौन\s*से|कौनसे)\s+(?:\S+\s+){0,2}?नंबर|नंबर\s+(?:अभी\s+)?(?:बताइए|बताएँ|बताएं|बताओ|बता\s+दीजिए|दीजिए|दे\s+दीजिए|लिखिए|शेयर|पूरा)|\b(?:your|the|which)\s+(?:\w+\s+){0,2}?number\b|\b(?:apna|aapka|apne|aapke|kis|kaunse|konse)\s+(?:\w+\s+){0,2}?number\b|\bnumber\s+(?:batao|bataiye|bata\s+dijiye|dijiye|share|abhi)\b|10\s*(?:अंकों|अंक|digits?|ank)/i;
/**
 * What the visitor has said since her last line that asked for their number (their lines, oldest first): a mobile number is
 * mostly read out in pieces over several turns ("63", "9649", "74"), so it is judged on all of them, not only the last. None
 * when she hasn't asked for a number lately.
 */
export const numberPieces = (history: { role: string; content?: unknown }[]): string[] => {
  for (let i = history.length - 1; i >= 0 && history.length - i <= 14; i--) {
    const m = history[i];
    // (her line about the OTP came after: what they say now is the OTP, not their number)
    if (m.role === "assistant" && !asksForNumber(String(m.content ?? "")) && ASKS_OTP.test(String(m.content ?? ""))) return [];
    if (m.role === "assistant" && asksForNumber(String(m.content ?? ""))) {
      return history
        .slice(i + 1)
        .filter((x) => x.role === "user")
        .map((x) => String(x.content ?? ""));
    }
  }
  return [];
};

/**
 * Where a mobile number being read out in pieces stands: `digits` their digits so far (the last 10 once there are more:
 * a correction comes last), `complete` a whole, valid number; `partial` they are reading one out but it isn't whole yet
 * (digits or number words in what they said, fewer than 10 digits); `problem` 10 or more digits that can't be a mobile.
 */
export const numberSoFar = (pieces: string[]) => {
  const text = pieces.join(" ");
  const all = withDigits(text).replace(/\D/g, "");
  const digits = all.length > 10 ? all.slice(-10) : all;
  const complete = /^[6-9]\d{9}$/.test(digits) && !isFakeNumber(digits);
  // (7 to 9 digits in all, after her wait for the rest: a wrong number, said so — 2 Dec 2026)
  const problem = all.length >= 10 && !complete ? numberProblem(digits) : all.length >= 7 && all.length < 10 ? { digits: all, why: "length" as const } : null;
  const partial = !complete && !problem && all.length < 10 && (all.length > 0 || saysNumberWords(text));
  return { digits, complete, partial, problem, count: all.length };
};

/* "हाँ", "जी", "हम्म", "अच्छा", "ठीक है": what people say while someone else talks, to show they are listening */
const LISTENING = new Set(
  (
    "हाँ हां हा हाँजी जी जीहाँ हम हम्म हम्मम हुम्म हूँ हूं हुं अच्छा अच्छाजी ठीक है सही बिल्कुल ओके ओक " +
    "haan han haa ha ji jee hmm hmmm hm mm mhm achha acha accha theek thik hai sahi bilkul ok okay okk yes yeah yep right sure uh-huh"
  ).split(" ")
);
const MOST_LISTENING_WORDS = 4;

/* Only "no" ("नो", "नहीं", "no", "nahi"…), and her line asking whether they need anything more. On 19 Nov a visitor said
   "नो।" just after her answer was cut off (barge-in), and she took it for a goodbye: she said the closing line and ended
   the call, though she hadn't asked whether they needed anything else. */
const NO_WORDS = new Set("नो नहीं नही ना न नाह no nope nah nahi nahin naa na जी ji".split(" "));
export const isBareNo = (text: string) => {
  const words = wordsIn(text);
  return words.length > 0 && words.length <= 3 && words.every((w) => NO_WORDS.has(w)) && words.some((w) => w !== "जी" && w !== "ji");
};
const ANYTHING_ELSE = /और\s*कुछ|कुछ\s*और|कोई\s*और|किसी\s*और|और\s*कोई|anything\s*else|something\s*else|any\s*other|aur\s*kuch|kuch\s*aur|koi\s*aur|kisi\s*aur/iu;
/** Her line asks (or offers) whether they need anything more: a "no" to it is a goodbye */
export const askedAnythingElse = (line: string) => ANYTHING_ELSE.test(line || "");

/* A typed goodbye: only words of saying no, thanks or bye ("nahi ab nahi chahiye help thank you", "नहीं, बस, धन्यवाद",
   "no that's all, thanks"), nothing asked and nothing more said */
const DONE_WORDS = new Set(
  (
    "नहीं नही ना नो बस धन्यवाद शुक्रिया थैंक थैंक्स यू अब कुछ चाहिए जी ठीक है इतना ही मदद हेल्प बाय अलविदा सब मिल गया गई और नमस्ते ओके " +
    "nahi nahin nhi nai na no nope nah bas thank thanks thankyou thanx tq ty you u dhanyavad dhanyawad dhanyavaad dhanywad " +
    "shukriya ab abhi kuch kch nothing else thats that's all ok okay okk theek thik hai h ji jee help madad chahiye chaiye " +
    "itna hi bye goodbye alvida sab mil gaya gayi aur namaste fine good"
  ).split(" ")
);
const CLOSING_WORDS = new Set(
  (
    "नहीं नही नो बस धन्यवाद शुक्रिया थैंक थैंक्स बाय अलविदा " +
    "nahi nahin nhi nai no nope nah bas thank thanks thankyou thanx tq ty dhanyavad dhanyawad dhanyavaad dhanywad shukriya bye goodbye alvida nothing"
  ).split(" ")
);
// Hindi words in Roman letters: the goodbye is Hinglish, not English
const HINGLISH_DONE = /\b(?:nahi|nahin|nhi|nai|bas|dhanya\w*|shukriya|ab|abhi|kuch|kch|theek|thik|hai|ji|jee|madad|chahiye|chaiye|itna|hi|sab|mil|gaya|gayi|aur|alvida|namaste)\b/i;
// Bye, or "that's all": a goodbye even when she asked nothing
const SURE_GOODBYE = /\b(?:bye|goodbye|alvida)\b|बाय|अलविदा|that'?s\s+all|bas\s+itna|बस\s+इतना/iu;

/** Whether their message only says they are done, after `herLast` (her last line): the language of their goodbye, or null */
export const goodbyeIn = (text: string, herLast: string): "hi" | "hinglish" | "en" | null => {
  if (/[?？]/.test(text)) return null;
  const words = wordsIn(text);
  if (!words.length || words.length > 10) return null;
  if (!words.every((w) => DONE_WORDS.has(w)) || !words.some((w) => CLOSING_WORDS.has(w))) return null;
  if (!askedAnythingElse(herLast) && !SURE_GOODBYE.test(text)) return null;
  return /[\u0900-\u097F]/.test(text) ? "hi" : HINGLISH_DONE.test(text) ? "hinglish" : "en";
};

/** Only a listening word or two ("हाँ जी", "हम्म", "ok"): not a turn of their own while Avani is talking */
export const isListeningWord = (text: string) => {
  const words = wordsIn(text);
  return words.length > 0 && words.length <= MOST_LISTENING_WORDS && words.every((w) => LISTENING.has(w));
};

/* Words that are no one's name, said alone in answer to "आपको किस नाम से संबोधित करूँ?": a greeting, yes / no, sir,
   a relation (someone starting "पापा… का देहांत हो गया"), a question or a service. Anything else that short is taken
   as their name at once (the model's check took ~1 s, and said no to a name heard slightly wrong). */
const NOT_A_NAME = new Set(
  (
    "हाँ हां हा जी हम्म नहीं ना ठीक है सही अच्छा बिल्कुल ओके हेलो हैलो हलो हाय नमस्ते नमस्कार प्रणाम धन्यवाद शुक्रिया सर " +
    "मैडम सुनिए सुनो बताइए बताओ क्या कौन कैसे कब कहाँ क्यों मैं मेरा मेरी मुझे हम आप तुम वो यह ये नाम " +
    "पापा पिताजी पिता मम्मी माँ माता माताजी भाई बहन बेटा बेटी दादा दादी नाना नानी चाचा चाची मामा मामी पति पत्नी दोस्त बाबूजी " +
    "एक्सपो स्टॉल रजिस्ट्रेशन बायर पास एम्बुलेंस पैकेज सेवा बुकिंग कॉल " +
    "haan han ha ji hmm nahi nahin na theek thik hai sahi achha acha accha bilkul ok okay hello hi hey namaste namaskar " +
    "dhanyavaad dhanyawad shukriya thanks thank you sir madam yes no sunie suno bataiye batao kya kaun kaise kab kahan kyun " +
    "main mera meri mujhe hum aap tum papa pitaji mummy maa bhai behen beta beti dada dadi nana nani dost name naam " +
    "expo stall registration buyer pass ambulance package booking call service " +
    // a greeting is no one's name either (18 Nov: "Good morning" was answered "धन्यवाद, गुड जी")
    "good morning evening afternoon night गुड मॉर्निंग इवनिंग आफ्टरनून नाइट सुप्रभात शुभ प्रभात " +
    // how someone is ("मैं परेशान हूँ" said to the question for their name is not a name: 24 Nov 2026)
    "परेशान परेशानी दुखी उदास बीमार ठीक-ठाक खुश अकेला अकेली तैयार घबराया घबराई व्यस्त बिजी थका थकी " +
    "pareshan dukhi udas bimar khush akela akeli taiyar busy fine good sad tired worried upset confused sorry " +
    // death, or an animal said as an insult, is no one's name (4 Dec 2026: "सीधे मौत", "…bola na bhains")
    "मौत मृत्यु मुर्दा लाश भैंस भैंसा गधा गधे सूअर maut mrityu murda laash lash bhains bhainsa gadha gadhe suar"
  ).split(" ")
);

/** A name-like answer is still not a name when any of its words is one of these ("सर", "पापा", "हाँ जी") */
export const notAName = (text: string) => wordsIn(text).some((word) => NOT_A_NAME.has(word));

/* Deepgram sometimes writes Hindi in the letters of another Indian script (a name "चारू" as Telugu "చారు", or Gujarati):
   the scripts share one layout (each block 0x80 apart from the next), so each letter goes to the Devanagari one in its
   place, where Devanagari has it. */
export const toDevanagariLetters = (text: string) =>
  fromUrdu(text).replace(/[ঀ-ൿ]/g, (letter) => {
    const code = letter.charCodeAt(0);
    const same = String.fromCharCode(0x0900 + ((code - 0x0900) % 0x80));
    return /\p{Script=Devanagari}/u.test(same) ? same : letter;
  });

/* Urdu letters: Deepgram writes some Hindi names in them ("हर रोज़" as "هر روز", 18 Nov: she said "धन्यवाद, هر जी" and
   then asked their name again). In Devanagari, at once (no request): Urdu leaves short vowels out, so the reading is
   close rather than exact ("رشمی" → "रशमी"), as said aloud; the name is saved in Roman letters anyway. */
const URDU: Record<string, string> = {
  "ب": "ब", "پ": "प", "ت": "त", "ٹ": "ट", "ث": "स", "ج": "ज", "چ": "च", "ح": "ह", "خ": "ख़", "د": "द", "ڈ": "ड",
  "ذ": "ज़", "ر": "र", "ڑ": "ड़", "ز": "ज़", "ژ": "झ़", "س": "स", "ش": "श", "ص": "स", "ض": "ज़", "ط": "त", "ظ": "ज़",
  "غ": "ग़", "ف": "फ़", "ق": "क़", "ک": "क", "ك": "क", "گ": "ग", "ل": "ल", "م": "म", "ن": "न", "ه": "ह", "ہ": "ह", "ة": "ह",
};
// ھ after a letter makes it aspirated (بھ → भ)
const ASPIRATED: Record<string, string> = { "ब": "भ", "प": "फ", "त": "थ", "ट": "ठ", "ज": "झ", "च": "छ", "द": "ध", "ड": "ढ", "क": "ख", "ग": "घ", "ड़": "ढ़" };
const VOWEL_SIGN: Record<string, string> = { "ा": "आ", "ि": "इ", "ी": "ई", "ु": "उ", "ू": "ऊ", "े": "ए", "ो": "ओ" };
const URDU_PUNCTUATION: Record<string, string> = { "۔": "।", "،": ",", "؟": "?", "؛": ";" };

// Words said with a name ("میرا نام … ہے"), whose vowels the letters don't tell: as written in Hindi
const URDU_WORDS: Record<string, string> = {
  "میرا": "मेरा", "میری": "मेरी", "میرے": "मेरे", "ہے": "है", "ہیں": "हैं", "ہوں": "हूँ", "ہو": "हो", "میں": "मैं", "مجھے": "मुझे",
  "آپ": "आप", "جی": "जी", "نام": "नाम", "کہیے": "कहिए", "کہئے": "कहिए", "بلائیے": "बुलाइए", "بولیے": "बोलिए", "ہاں": "हाँ",
};

const urduWord = (word: string) => {
  const bare = word.replace(/[۔،؟؛.,!?]+$/u, "");
  if (URDU_WORDS[bare]) return URDU_WORDS[bare] + [...word.slice(bare.length)].map((c) => URDU_PUNCTUATION[c] || c).join("");
  const letters = [...word];
  let out = "";
  // What came last: nothing yet, a consonant (a vowel sign may follow), or a vowel
  let last: "start" | "consonant" | "vowel" = "start";
  const vowel = (sign: string) => {
    out += last === "consonant" ? sign : VOWEL_SIGN[sign];
    last = "vowel";
  };
  letters.forEach((c, i) => {
    const next = letters[i + 1];
    const isEnd = !next || !/[؀-ۿ]/.test(next) || Boolean(URDU_PUNCTUATION[next]);
    if (URDU_PUNCTUATION[c]) {
      out += URDU_PUNCTUATION[c];
      last = "start";
    } else if (c >= "۰" && c <= "۹") out += String(c.charCodeAt(0) - 0x06f0);
    else if (c >= "٠" && c <= "٩") out += String(c.charCodeAt(0) - 0x0660);
    else if (c === "ِ") last === "consonant" && vowel("ि"); // zer
    else if (c === "ُ") last === "consonant" && vowel("ु"); // pesh
    else if (c === "ّ" && last === "consonant") {
      // shadda: the letter doubled
      const before = out.slice(-1);
      out += `्${before}`;
    } else if (c === "آ") vowel("ा");
    else if (c === "ا") {
      if (last === "consonant") vowel("ा");
      else if (last === "start" && (next === "ی" || next === "ي")) out += "ई";
      else if (last === "start" && next === "و") out += "ओ";
      else if (last === "start") out += "अ";
      else out += "आ";
      if (last === "start") last = "vowel";
    } else if (c === "و") {
      if (last === "consonant") vowel(isEnd ? "ू" : "ो");
      else if (last === "vowel" && out.endsWith("ओ")) return; // "او" at the start: ओ
      else {
        out += "व";
        last = "consonant";
      }
    } else if (c === "ی" || c === "ي" || c === "ى") {
      if (last === "consonant" && (isEnd || (next !== "ا" && next !== "و"))) vowel("ी");
      else if (last === "vowel" && out.endsWith("ई")) return; // "ای" at the start: ई
      else {
        out += "य";
        last = "consonant";
      }
    } else if (c === "ے") vowel("े");
    else if (c === "ئ") vowel("ि");
    else if (c === "ع") {
      if (last === "start") {
        out += "अ";
        last = "vowel";
      }
    } else if (c === "ں") out += "ं";
    else if (c === "ھ") {
      const before = Object.keys(ASPIRATED).find((k) => out.endsWith(k));
      out = before ? out.slice(0, -before.length) + ASPIRATED[before] : `${out}ह`;
      last = "consonant";
    } else if ((c === "ہ" || c === "ه") && isEnd && last === "consonant" && out.length > 1) vowel("ा"); // "راجہ": राजा
    else if (c === "ن" && last !== "start" && next && URDU[next] && next !== "ہ" && next !== "ه") out += "ं"; // "ونش": वंश
    else if (URDU[c]) {
      out += URDU[c];
      last = "consonant";
    } else if (!/[؀-ۿ]/.test(c)) {
      out += c;
      last = "start";
    }
  });
  return out;
};

/** Text with Urdu letters, in Devanagari; any other text as it is */
const fromUrdu = (text: string) => (/[؀-ۿ]/.test(text) ? text.split(/(\s+)/).map((part) => (/[؀-ۿ]/.test(part) ? urduWord(part) : part)).join("") : text);

const HELLO = "(?:hello|hallo|helo|hi|hey|हेलो|हैलो|हलो|हेल्लो|हल्लो|हाय)";
/* The little words people end it with ("सुन रही हो ना?", "आवाज़ आ रही है क्या?", "हो क्या?"): before 28 Nov 2026 any of
   them made it a new question, and her "जी, मैं सुन रही हूँ" came only now and then */
const TAIL = "(?:\\s+(?:जी|ji|ना|न|na|ना\\s+जी|क्या|kya|ma'am|madam|मैडम|ok|okay|ओके))*";
// Her name before or after it ("अवनी, सुन रही हो?", "सुन रही हो अवनी जी?"), as Deepgram writes it
// (and as callers say it: "सुम्या", "सोमिया", "सौमया", "Sumya", "Soumiya" — 28 Nov 2026)
const HER_NAME =
  "(?:अवनी|अवनि|अवानी|आवनी|अबनी|avani|avni|awani|abni|ऑर्गेनिक मित्र|ऑर्गनिक मित्र|आर्गेनिक मित्र|organic mitra|organic mitr|mitra ji|saumya|somya|soumya|somiya|sumya|soumiya|saumiya|somaya|saumaya)(?:\\s+(?:जी|ji))?";
// (…in Roman letters too: "sun rahi ho", "awaaz aa rahi hai", "sunai de raha hai")
const ROMAN = "(?:kya\\s+)?(?:aap\\s+|tum\\s+)?(?:mujhe\\s+)?sun\\s+(?:pa\\s+)?(?:rahi|rhi|rahe|rhe)\\s+(?:ho|hai|hain|h)|(?:kya\\s+)?(?:meri\\s+)?(?:awaaz|awaz|aawaz|aawaaz)\\s+aa\\s+(?:rahi|rhi)\\s+(?:hai|h)|sunai\\s+de\\s+(?:raha|rha|rahi|rhi)\\s+(?:hai|h)";
const CHECKING_IN = [
  // "Hello", "hello hello", "हेलो जी", "हैलो अवनी"
  new RegExp(`^(?:${HELLO}\\s*){1,3}(?:जी|ji|मैडम|madam|maam|ma'am|अवनी|अवनि|अवानी|आवनी|अबनी|avani|avni|awani|abni|organic mitra|saumya)?${TAIL}$`, "u"),
  // "सुन रही हो?", "क्या आप मुझे सुन पा रही हैं", "आवाज़ आ रही है?", "सुनाई दे रहा है?", "आप हैं?", "are you there", "can you hear me"
  new RegExp(
    `^(?:${HELLO}\\s*){0,3}(?:${HER_NAME}\\s+)?(?:${ROMAN}|(?:क्या\\s+)?(?:आप\\s+|तुम\\s+)?(?:मुझे\\s+|मेरी\\s+बात\\s+|मेरी\\s+आवाज़\\s+|मेरी\\s+आवाज\\s+)?सुन\\s+(?:पा\\s+)?(?:रही|रहे|रहीं)\\s+(?:हो|हैं|है|हों)|(?:क्या\\s+)?(?:मेरी\\s+|आपको\\s+|तुम्हें\\s+)?(?:आवाज़|आवाज)\\s+आ\\s+रही\\s+(?:है|हैं)|(?:क्या\\s+)?(?:आपको\\s+|तुम्हें\\s+)?(?:मेरी\\s+)?(?:बात\\s+|आवाज़\\s+|आवाज\\s+)?सुनाई\\s+(?:दे|पड़)\\s+(?:रहा|रही)\\s+(?:है|हैं)|(?:क्या\\s+)?(?:आप|तुम)\\s+(?:वहाँ\\s+|वहां\\s+|लाइन\\s+पर\\s+)?(?:हो|हैं)|हो\\s+क्या|कहाँ\\s+(?:गई|गईं|गए|हो)|कहां\\s+(?:गई|गईं|गए|हो)|कोई\\s+है|are\\s+you\\s+(?:there|listening|hearing\\s+me)|you\\s+there|can\\s+you\\s+hear\\s+me|do\\s+you\\s+hear\\s+me)${TAIL}$`,
    "u"
  ),
];
const NAME_AROUND = new RegExp(`^${HER_NAME}\\s*|\\s*${HER_NAME}$`, "gu");

/** Only "hello" / "are you there?" / her name: checking she is still on the line (she went quiet), not a new conversation */
export const isCheckingIn = (text: string) => {
  const said = wordsIn(text).join(" ");
  if (!said) return false;
  const plain = said.replace(NAME_AROUND, "").trim();
  // Only her name ("अवनी?", "अवनी जी"): checking she is there too
  if (!plain) return true;
  return CHECKING_IN.some((pattern) => pattern.test(said) || pattern.test(plain));
};

/* A mobile number that can't be anyone's: one digit over and over (9999999999), a run (6789012345, 9876543210), a
   pair or half repeated (9898989898, 9876598765), pairs in a run (9988776655), or only two digits (9999900000) */
export const isFakeNumber = (digits: string) => {
  const d = digits.replace(/\D/g, "");
  if (d.length < 10) return false;
  const up = "01234567890123456789";
  const down = "98765432109876543210";
  if (up.includes(d) || down.includes(d)) return true;
  if (/^(\d)\1+$/.test(d) || /^(\d\d)\1+$/.test(d) || /^(\d{5})\1$/.test(d)) return true;
  if (/^(?:(\d)\1)+$/.test(d)) {
    const heads = d.replace(/(\d)\1/g, "$1");
    if (up.includes(heads) || down.includes(heads)) return true;
  }
  return new Set(d).size <= 2;
};

/** Digits said or typed as a mobile number that isn't one (24 Nov 2026): not 10 digits, not starting 6–9, or a series */
export const numberProblem = (said: string): { digits: string; why: "length" | "start" | "series" } | null => {
  // (7 to 9 digits too: "5673299", "097654321" — a wrong number, said so, 2 Dec 2026)
  const run = withDigits(said).match(/(?:\+?91[\s-]?)?\d[\d\s-]{5,}\d/);
  if (!run) return null;
  let digits = run[0].replace(/\D/g, "");
  if (digits.length < 7) return null;
  if (digits.length === 12 && digits.startsWith("91")) digits = digits.slice(2);
  else if (digits.length === 11 && digits.startsWith("0")) digits = digits.slice(1);
  if (digits.length !== 10) return { digits, why: "length" };
  if (!/^[6-9]/.test(digits)) return { digits, why: "start" };
  return isFakeNumber(digits) ? { digits, why: "series" } : null;
};

/** What she says to a number that isn't one (typed chat; in a call the same, spoken) */
export const wrongNumberWords = (p: { digits: string; why: "length" | "start" | "series" }, lang: "hi" | "hinglish" | "en") => {
  const reason = {
    hi: { length: `इसमें 10 नहीं, ${p.digits.length} अंक हैं`, start: "भारत का मोबाइल नंबर 6, 7, 8 या 9 से शुरू होता है", series: "यह एक सीरीज़ जैसा है" },
    hinglish: { length: `ismein 10 nahi, ${p.digits.length} ank hain`, start: "Bharat ka mobile number 6, 7, 8 ya 9 se shuru hota hai", series: "yeh ek series jaisa hai" },
    en: { length: `it has ${p.digits.length} digits, not 10`, start: "an Indian mobile number starts with 6, 7, 8 or 9", series: "it looks like a series" },
  }[lang][p.why];
  return {
    hi: `माफ़ कीजिए, यह नंबर सही नहीं है — मैंने जाँचा, ऐसा कोई मोबाइल नंबर नहीं होता (${reason})। कृपया अपना सही 10 अंकों का मोबाइल नंबर बताइए।`,
    hinglish: `Maaf kijiye, yeh number sahi nahi hai — maine check kiya, aisa koi mobile number nahi hota (${reason}). Kripya apna sahi 10 ankon ka mobile number bataiye.`,
    en: `Sorry, this number isn't right — I checked, there is no such mobile number (${reason}). Please give your correct 10-digit mobile number.`,
  }[lang];
};

/* ── Waiting on hold for the senior (a 3-way call being connected) ──
   The caller may change their mind while the music plays: "कॉल मत मिलाओ" (stop: clearly about connecting the call), or
   a request for her ("एम्बुलेंस भेज दो", "आप ही बता दो", "अब कॉल मत करो"), which she checks with them first. Anything
   else they say then (to someone near them, to the music) isn't for her: she stays quiet. (26 Nov 2026) */
const CONNECT = String.raw`(?:मिलाओ|मिलाइए|मिलाइये|मिलाना|मिलाएँ|मिलाएं|मिलवाओ|मिलवाइए|मिला|जोड़ो|जोड़िए|जोड़िये|जोड़ना|जोड़|कनेक्ट|ट्रांसफ़र|ट्रांसफर|milao|milaiye|milana|milwao|mila|jodo|jodiye|jodna|connect|transfer)`;
/* Clearly "don't connect it": "मत / ना / न मिलाओ", "मिलाओ मत / नहीं", "नहीं मिलाना / जोड़ना", "customer care से बात नहीं". Never
   "नहीं नहीं, मिलाओ" or "मिला दो ना" — those mean connect it (so "नहीं" before an order, and "ना" after one, don't count) */
const WAIT_STOP = new RegExp(
  [
    String.raw`(?:^|[\s,।])(?:मत|ना|न|mat|na|don'?t|do\s+not)\s+(?:\S+\s+){0,2}?${CONNECT}`,
    String.raw`(?:^|[\s,।])(?:नहीं|नही|nahi|nahin|nhi)\s+(?:मिलाना|मिलानी|जोड़ना|जोड़नी|milana|milani|jodna|connect|transfer)`,
    String.raw`${CONNECT}\s+(?:\S+\s+)?(?:मत|नहीं|नही|mat|nahi|nahin|nhi)(?![\p{L}\p{M}])`,
    String.raw`(?:कस्टमर\s*केयर|सीनियर|अधिकारी|customer\s*care|senior|officer)\s+(?:से|se)\s+(?:\S+\s+){0,2}?(?:बात\s+)?(?:नहीं|नही|mat|nahi|nahin|nhi)`,
    String.raw`(?:कॉल|call)\s+(?:कैंसल|cancel|रद्द)`,
    String.raw`(?:cancel|stop)\s+(?:the\s+)?(?:call|transfer)`,
  ].join("|"),
  "iu"
);
const WAIT_ASK =
  /(?:कॉल|call)\s+(?:अब\s+|ab\s+)?(?:मत|mat|nahi|नहीं)|रहने\s+दो|rehne\s+do|रहने\s+दीजिए|नहीं\s+चाहिए|nahi\s+chahiye|इंतज़ार\s+नहीं|इंतजार\s+नहीं|wait\s+nahi|एम्बुलेंस|एंबुलेंस|ambulance|शव\s*वाहन|(?:भेज|बता|कर|करवा|बुला)\s+(?:दो|दीजिए|दीजिये|दें|दे)|(?:bhej|bata|kar|karwa|bula)\s+(?:do|dijiye|de|dena)|(?:आप|तुम|aap|tum)\s+(?:ही\s+|hi\s+)?(?:बताओ|बताइए|बताइये|बता|batao|bataiye|bata)|you\s+(?:tell|do|help)|tell\s+me|send\s+(?:an?\s+)?(?:ambulance|hearse)/iu;
/** "stop": they asked not to connect the call; "ask": they may want her help instead (she checks first); "": neither */
export const waitingRequest = (text: string): "stop" | "ask" | "" => (WAIT_STOP.test(text) ? "stop" : WAIT_ASK.test(text) ? "ask" : "");

/* The language they ASKED for ("speak in English", "English only", "Can u speak Kannada", "English mein baat karo", "हिंदी
   में बोलो"): kept on the chat until they ask for another (26 Nov 2026: after "Speak in English please", every "Yes" was
   answered in Hinglish — five times — and she promised "Roman letters"). Not a complaint ("u keep speaking in hindi").
   The voice chat and phone calls too (27 Nov 2026: "Can you speak in English rather?" in a Hindi voice chat — six English
   words, so taken as "a few English words" — was answered "मैं अंग्रेज़ी में नहीं बोलूँगी"). Said aloud, it may be written
   down in Devanagari ("स्पीक इन इंग्लिश", "इंग्लिश प्लीज़"). */
const LANGUAGE_NAMES: Record<string, string> = {
  english: "English", angrezi: "English", angreji: "English", hindi: "Hindi", hinglish: "Hinglish", kannada: "Kannada", tamil: "Tamil",
  telugu: "Telugu", malayalam: "Malayalam", marathi: "Marathi", gujarati: "Gujarati", punjabi: "Punjabi", bengali: "Bengali", bangla: "Bengali",
  odia: "Odia", oriya: "Odia", urdu: "Urdu", assamese: "Assamese", nepali: "Nepali", haryanvi: "Haryanvi", bhojpuri: "Bhojpuri",
  rajasthani: "Rajasthani", marwari: "Rajasthani", "राजस्थानी": "Rajasthani", "मारवाड़ी": "Rajasthani", "मारवाडी": "Rajasthani",
  spanish: "Spanish", espanol: "Spanish", "español": "Spanish", "स्पैनिश": "Spanish", "हरियाणवी": "Haryanvi", "भोजपुरी": "Bhojpuri",
  "अंग्रेज़ी": "English", "अंग्रेजी": "English", "इंग्लिश": "English", "हिंदी": "Hindi", "हिन्दी": "Hindi", "कन्नड़": "Kannada", "तमिल": "Tamil",
  "तेलुगु": "Telugu", "मराठी": "Marathi", "गुजराती": "Gujarati", "पंजाबी": "Punjabi", "बंगाली": "Bengali", "बांग्ला": "Bengali", "उर्दू": "Urdu",
};
/* How a dialect asked for is spoken — every sentence in it, not standard Hindi with one dialect word in it (as Moksha
   Voyage's, 11 Dec 2026: "हरियाणवी में बात करो" got one "सै" and then standard Hindi). The chat (replyLanguage) and the
   calls (ASKED_OTHER). */
export const DIALECT_STYLE: Record<string, string> = {
  Haryanvi:
    "HARYANVI in Devanagari, in EVERY sentence of EVERY reply — never standard Hindi with one Haryanvi word in it: 'सै/सैं' for 'है/हैं', 'थम/थमनै/थारा' for 'आप/आपने/आपका', 'म्हारा/म्हारी' for 'हमारा/हमारी', 'के' for 'क्या', 'घणा' for 'बहुत', 'कोन्या' for 'नहीं', 'बेरा' for 'पता', 'म्ह' for 'में', 'करवा द्यांगे' for 'करवा देंगे', 'बता दयो' for 'बता दीजिए'. For example: 'हाँ जी, भारत मंडपम म्ह एक्सपो म्ह स्टॉल की बुकिंग म्हारी टीम करवा द्यैगी। थमनै के-के चाहिए, बता दयो।' Respectful (जी) and warm.",
  Rajasthani:
    "RAJASTHANI (Marwari) in Devanagari, in EVERY sentence of EVERY reply — never standard Hindi: 'है' as 'है/छै', 'आप' as 'आप/थे', 'आपको' as 'थाने', 'मुझे' as 'म्हने', 'क्या' as 'कांई', 'बहुत' as 'घणो', 'नहीं' as 'कोनी', 'का/की' as 'रो/री', 'करवा देंगे' as 'करवा देस्यां', 'चाहिए' as 'चाईजे'. For example: 'हाँ सा, एक्सपो में थारो स्टॉल म्हे बुक करवा देस्यां। थाने कांई-कांई चाईजे, बता दो सा।' Respectful (सा, जी) and warm.",
  Bhojpuri:
    "BHOJPURI in Devanagari, in EVERY sentence of EVERY reply — never standard Hindi: 'बा/बानी' for 'है/हूँ', 'रउआ' for 'आप', 'राउर' for 'आपका', 'हमार' for 'हमारा', 'का' for 'क्या', 'ना' for 'नहीं', 'करवा देब' for 'करवा देंगे'. For example: 'जी, भारत मंडपम में एक्सपो खातिर राउर स्टॉल हमनी के बुक करवा देब। रउआ के का-का चाहीं, बता दीं।' Respectful and warm.",
};

const LANG_WORDS = Object.keys(LANGUAGE_NAMES).filter((w) => /^[a-z]+$/.test(w)).join("|");
const LANG_WORDS_HI = Object.keys(LANGUAGE_NAMES).filter((w) => !/^[a-z]+$/.test(w)).join("|");
const ASKED_LANGUAGE = [
  new RegExp(`\\b(?:speak|talk|reply|respond|answer|write|chat|continue|switch\\s+to|converse|text)\\b[^.?!\\n]{0,20}?\\b(${LANG_WORDS})\\b`, "i"),
  new RegExp(`\\b(${LANG_WORDS})\\s+(?:only|please|pls|plz|plzz)\\b`, "i"),
  new RegExp(`\\b(${LANG_WORDS})\\s+(?:mein|me|main|mai|m)\\s+(?:hi\\s+)?(?:baat|bolo|bol|boliye|bolna|likho|likhiye|likhna|reply|jawab|karo|kariye|kijiye|samjhao|batao|bataiye|chat)\\b`, "i"),
  new RegExp(`\\bin\\s+(${LANG_WORDS})\\s*(?:please|pls|plz|only)?\\s*[.!]*\\s*$`, "i"),
  new RegExp(`(${LANG_WORDS_HI})\\s+में\\s+(?:ही\\s+)?(?:बात|बोल|लिख|जवाब|बताइए|बताओ|समझाइए|समझाओ)`, "u"),
  // (English said aloud, written down in Devanagari: "कैन यू स्पीक इन इंग्लिश", "इंग्लिश प्लीज़", "ओनली इंग्लिश")
  new RegExp(`(?:स्पीक|टॉक|रिप्लाई|आंसर|ओनली)\\s+(?:\\S+\\s+){0,2}?(${LANG_WORDS_HI})|(${LANG_WORDS_HI})\\s+(?:प्लीज़|प्लीज|ओनली)`, "u"),
];
// (not "na": "English mein baat karo na" asks for English)
const NEGATED = /\b(?:don'?t|do\s+not|dont|never|stop|mat|nahi|nahin)\b|मत|नहीं|डोंट/i;
/** The language they ask her to reply in, by its English name ("English", "Kannada"), or "" */
export const askedLanguage = (message: string) => {
  const text = String(message || "");
  for (const re of ASKED_LANGUAGE) {
    const m = text.match(re);
    if (!m) continue;
    // "…in hindi" at the end of a complaint ("u keep speaking in hindi") isn't a request for it
    if (re === ASKED_LANGUAGE[3] && /\b(?:keep|keeps|still|speaking|talking|replying|writing|again|why)\b/i.test(text)) continue;
    const word = (m.slice(1).find(Boolean) || "").toLowerCase();
    const name = LANGUAGE_NAMES[word] || LANGUAGE_NAMES[m.slice(1).find(Boolean) || ""] || "";
    if (!name) continue;
    // "don't speak Hindi" / "हिंदी में मत बोलो": the other one
    if (NEGATED.test(text.slice(Math.max(0, (m.index || 0) - 12), (m.index || 0) + m[0].length + 6)))
      return name === "Hindi" ? "English" : name === "English" ? "Hindi" : "";
    return name;
  }
  return "";
};

/* The language they are SPEAKING now, when it is neither Hindi nor English: by its script (Gurmukhi, Gujarati, Tamil…),
   or by words only that language uses — in Devanagari (as the voice writes them down) or in Roman letters (as typed).
   2 Dec 2026: a visitor in a Hindi chat switched to Punjabi and was still answered in Hindi. Words shared with Hindi
   ("sadi", "nahi", "mare") don't count; in Roman letters two of a language's own words are needed. */
const SCRIPTS: [RegExp, string][] = [
  [/\p{Script=Gurmukhi}/u, "Punjabi"],
  [/\p{Script=Gujarati}/u, "Gujarati"],
  [/\p{Script=Tamil}/u, "Tamil"],
  [/\p{Script=Telugu}/u, "Telugu"],
  [/\p{Script=Bengali}/u, "Bengali"],
  [/\p{Script=Kannada}/u, "Kannada"],
  [/\p{Script=Malayalam}/u, "Malayalam"],
  [/\p{Script=Oriya}/u, "Odia"],
];
const wordSet = (words: string) => new Set(words.split(" "));
// In Devanagari: [the language, its own words, how many it takes]
const DEVANAGARI_WORDS: [string, Set<string>, number][] = [
  ["Punjabi", wordSet("तुसीं तुसी तुहाडा तुहाडे तुहाडी तुहानूं तुहानु मैनूं मैंनूं सानूं असीं साडा साडे किद्दां किवें कित्थे चाहीदा चाहीदी हैगा हैगी दस्सो विच्च नूं"), 2],
  ["Marathi", wordSet("आहे आहेत मला तुम्हाला तुम्ही माझे माझा माझी आमचे आमच्या पाहिजे नाही सांगा करायचे करायचा झाले झाला कुठे तुमचे तुमची"), 2],
  ["Haryanvi", wordSet("सै सैं मन्नै म्हारा म्हारी म्हारे म्हनै थारा थारी थारे थमनै कोन्या घणा घणी घणे बेरा करणा करवाणा होग्या"), 2],
  ["Bhojpuri", wordSet("बानी बाड़े बाड़ी बाटे हमार हमनी रउआ राउर भइल कइसे कइल करब जाइब"), 2],
];
// The Punjabi words that are enough on their own (no Hindi has them)
const PUNJABI_SURE = wordSet("तुसीं तुहाडा तुहाडी तुहानूं मैनूं सानूं किद्दां tusi tussi tuhada tuhadi tuhanu mainu saanu kiddan");
// In Roman letters
const ROMAN_WORDS: [string, Set<string>][] = [
  ["Punjabi", wordSet("tusi tussi tuhada tuhadi tuhade tuhanu tuhannu sanu saanu sadda saddi assi kithe kitthe kiven kivein kiddan kidda mainu mennu naal chahida chaida hega haiga ohnu ehnu tenu tennu karange karaange dasso daso gall vich")],
  ["Gujarati", wordSet("chhe tame tamne tamaru tamara maru mane shu kem nathi joie joiye karvu karvanu aavjo majama kevi")],
  ["Marathi", wordSet("aahe ahe aahet tumhala majhe majha mazha maza pahije sanga karaycha karayche zala kuthe tumcha tumchi amcha amchi")],
  ["Tamil", wordSet("vanakkam enna eppadi ungal ungalukku illai illa venum vendum sollunga irukku irukken panna pannunga romba")],
  ["Telugu", wordSet("namaskaram meeru nenu ela undi kavali cheppandi ledu chesi chestanu meeku naaku enti")],
  ["Haryanvi", wordSet("mhara mhari mhare thara thari thare ghana ghani konya bera manne thamne horya")],
  ["Bhojpuri", wordSet("bani baani baate hamaar hamni raua raur bhail karab jaib kaisan")],
  ["Spanish", wordSet("hola gracias por favor necesito quiero ayuda como cómo que qué donde dónde usted tengo puedo hablar buenos dias días señor senor muchas estoy murió madre padre")],
];
/** The language of what they said, by its English name ("Punjabi", "Spanish"), when it is clearly one other than Hindi or English; else "" */
export const spokenLanguage = (text: string): string => {
  const said = String(text || "");
  for (const [script, name] of SCRIPTS) if (script.test(said)) return name;
  const words = wordsIn(said);
  if (words.some((w) => PUNJABI_SURE.has(w))) return "Punjabi";
  if (/[ऀ-ॿ]/.test(said)) {
    for (const [name, own, needed] of DEVANAGARI_WORDS) if (new Set(words.filter((w) => own.has(w))).size >= needed) return name;
    return "";
  }
  if (/[¿¡ñ]/.test(said)) return "Spanish";
  for (const [name, own] of ROMAN_WORDS) if (new Set(words.filter((w) => own.has(w))).size >= 2) return name;
  return "";
};

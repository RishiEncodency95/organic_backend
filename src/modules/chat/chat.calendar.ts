/*
 * Today's date and the Hindu festival dates, as Organic Mitra is told them with every reply, so she never guesses a date or a
 * year: "kab tha" gets this year's date that has passed, "kab hai / kab aayega" the next one. The model's own idea of
 * festival dates is often wrong (a festival that has passed told as coming, the wrong year), so only these dates count.
 *
 * Dates: New Delhi panchang (checked against Drik Panchang, HinduPad and Hindu Blog, November 2026). A tithi can fall a
 * day apart by region or panchang: those carry a `note`. Non-developers can add next years' dates here (keep the order).
 */

type Festival = {
  /** YYYY-MM-DD (the first day, for a period) */
  date: string;
  /** YYYY-MM-DD, the last day of a period (Pitru Paksha, Navratri) */
  end?: string;
  name: string;
  /** the name in Hindi, as she says it */
  hi: string;
  note?: string;
};

export const FESTIVALS: Festival[] = [
  // 2026 (Adhik Maas 17 May – 15 June: the later festivals came about 20 days later than in 2025)
  { date: "2026-01-14", name: "Makar Sankranti", hi: "मकर संक्रांति" },
  { date: "2026-01-23", name: "Vasant Panchami", hi: "वसंत पंचमी" },
  { date: "2026-02-15", name: "Maha Shivaratri", hi: "महाशिवरात्रि" },
  { date: "2026-03-03", name: "Holika Dahan", hi: "होलिका दहन" },
  { date: "2026-03-04", name: "Holi (Dhulandi)", hi: "होली (धुलंडी)" },
  { date: "2026-03-19", end: "2026-03-27", name: "Chaitra Navratri", hi: "चैत्र नवरात्रि" },
  { date: "2026-03-27", name: "Ram Navami", hi: "राम नवमी" },
  { date: "2026-04-02", name: "Hanuman Jayanti", hi: "हनुमान जयंती" },
  { date: "2026-04-19", name: "Akshaya Tritiya", hi: "अक्षय तृतीया" },
  { date: "2026-05-01", name: "Buddha Purnima", hi: "बुद्ध पूर्णिमा" },
  { date: "2026-05-17", end: "2026-06-15", name: "Adhik Maas (Purushottam Maas)", hi: "अधिक मास (पुरुषोत्तम मास)" },
  { date: "2026-07-29", name: "Guru Purnima", hi: "गुरु पूर्णिमा" },
  { date: "2026-08-17", name: "Nag Panchami", hi: "नाग पंचमी" },
  { date: "2026-08-28", name: "Raksha Bandhan", hi: "रक्षा बंधन" },
  { date: "2026-09-04", name: "Krishna Janmashtami", hi: "कृष्ण जन्माष्टमी" },
  { date: "2026-09-14", name: "Ganesh Chaturthi", hi: "गणेश चतुर्थी" },
  { date: "2026-09-25", name: "Anant Chaturdashi", hi: "अनंत चतुर्दशी" },
  {
    date: "2026-09-26",
    end: "2026-10-10",
    name: "Pitru Paksha (Shraddh)",
    hi: "पितृ पक्ष (श्राद्ध)",
    note: "some panchangs start it on 27 Sep with Pratipada; it ends with Sarva Pitru Amavasya on 10 Oct",
  },
  { date: "2026-10-10", name: "Sarva Pitru Amavasya (Mahalaya)", hi: "सर्व पितृ अमावस्या (महालया)" },
  { date: "2026-10-11", end: "2026-10-19", name: "Sharad Navratri", hi: "शारदीय नवरात्रि" },
  { date: "2026-10-19", name: "Durga Ashtami", hi: "दुर्गा अष्टमी" },
  { date: "2026-10-20", name: "Dussehra (Vijayadashami)", hi: "दशहरा (विजयादशमी)" },
  { date: "2026-10-29", name: "Karwa Chauth", hi: "करवा चौथ" },
  { date: "2026-11-06", name: "Dhanteras", hi: "धनतेरस" },
  { date: "2026-11-08", name: "Diwali (Lakshmi Puja)", hi: "दीपावली (लक्ष्मी पूजा)" },
  { date: "2026-11-09", name: "Govardhan Puja", hi: "गोवर्धन पूजा" },
  { date: "2026-11-11", name: "Bhai Dooj", hi: "भाई दूज", note: "some panchangs give 10 Nov" },
  { date: "2026-11-15", name: "Chhath Puja (evening arghya)", hi: "छठ पूजा (संध्या अर्घ्य)" },
  { date: "2026-11-21", name: "Dev Uthani Ekadashi", hi: "देवउठनी एकादशी", note: "some panchangs give 20 Nov" },
  { date: "2026-11-24", name: "Kartik Purnima (Dev Deepawali)", hi: "कार्तिक पूर्णिमा (देव दीपावली)" },
  // 2027
  { date: "2027-01-14", name: "Makar Sankranti", hi: "मकर संक्रांति", note: "some panchangs give 15 Jan" },
  { date: "2027-02-11", name: "Vasant Panchami", hi: "वसंत पंचमी" },
  { date: "2027-03-06", name: "Maha Shivaratri", hi: "महाशिवरात्रि" },
  { date: "2027-03-21", name: "Holika Dahan", hi: "होलिका दहन" },
  { date: "2027-03-22", name: "Holi (Dhulandi)", hi: "होली (धुलंडी)" },
  { date: "2027-04-07", end: "2027-04-15", name: "Chaitra Navratri", hi: "चैत्र नवरात्रि" },
  { date: "2027-04-15", name: "Ram Navami", hi: "राम नवमी" },
  { date: "2027-04-20", name: "Hanuman Jayanti", hi: "हनुमान जयंती" },
  { date: "2027-05-09", name: "Akshaya Tritiya", hi: "अक्षय तृतीया" },
  { date: "2027-05-20", name: "Buddha Purnima", hi: "बुद्ध पूर्णिमा" },
  { date: "2027-07-18", name: "Guru Purnima", hi: "गुरु पूर्णिमा" },
  { date: "2027-08-06", name: "Nag Panchami", hi: "नाग पंचमी" },
  { date: "2027-08-17", name: "Raksha Bandhan", hi: "रक्षा बंधन" },
  { date: "2027-08-25", name: "Krishna Janmashtami", hi: "कृष्ण जन्माष्टमी", note: "some panchangs give 24 Aug" },
  { date: "2027-09-04", name: "Ganesh Chaturthi", hi: "गणेश चतुर्थी" },
  { date: "2027-09-14", name: "Anant Chaturdashi", hi: "अनंत चतुर्दशी" },
  { date: "2027-09-16", end: "2027-09-29", name: "Pitru Paksha (Shraddh)", hi: "पितृ पक्ष (श्राद्ध)", note: "ends with Sarva Pitru Amavasya on 29 Sep" },
  { date: "2027-09-29", name: "Sarva Pitru Amavasya (Mahalaya)", hi: "सर्व पितृ अमावस्या (महालया)" },
  { date: "2027-09-30", end: "2027-10-08", name: "Sharad Navratri", hi: "शारदीय नवरात्रि", note: "some panchangs start it on 1 Oct" },
  { date: "2027-10-07", name: "Durga Ashtami", hi: "दुर्गा अष्टमी" },
  { date: "2027-10-09", name: "Dussehra (Vijayadashami)", hi: "दशहरा (विजयादशमी)" },
  { date: "2027-10-18", name: "Karwa Chauth", hi: "करवा चौथ" },
  { date: "2027-10-27", name: "Dhanteras", hi: "धनतेरस" },
  { date: "2027-10-29", name: "Diwali (Lakshmi Puja)", hi: "दीपावली (लक्ष्मी पूजा)" },
  { date: "2027-10-30", name: "Govardhan Puja", hi: "गोवर्धन पूजा" },
  { date: "2027-10-31", name: "Bhai Dooj", hi: "भाई दूज" },
  { date: "2027-11-04", name: "Chhath Puja (evening arghya)", hi: "छठ पूजा (संध्या अर्घ्य)" },
  { date: "2027-11-14", name: "Kartik Purnima (Dev Deepawali)", hi: "कार्तिक पूर्णिमा (देव दीपावली)" },
];

const TZ = "Asia/Kolkata";
/** "2026-11-14": a calendar day in India */
const indiaDay = (at: Date) => at.toLocaleDateString("en-CA", { timeZone: TZ });
/** "Friday, 28 August 2026" for a YYYY-MM-DD (noon UTC, so the day never shifts) */
const spell = (day: string) =>
  new Date(`${day}T12:00:00Z`).toLocaleDateString("en-GB", { timeZone: "UTC", weekday: "long", day: "numeric", month: "long", year: "numeric" });
const line = (f: Festival) =>
  `- ${f.name} / ${f.hi}: ${spell(f.date)}${f.end ? ` to ${spell(f.end)}` : ""}${f.note ? ` (${f.note})` : ""}`;

/** The usual month of each festival, for a year with no date listed ("Ram Navami 2028": usually March–April) */
const USUAL_MONTH: Record<string, string> = {
  "Makar Sankranti": "14–15 January",
  "Vasant Panchami": "January–February",
  "Maha Shivaratri": "February–March",
  "Holika Dahan": "March",
  "Holi (Dhulandi)": "March",
  "Chaitra Navratri": "March–April",
  "Ram Navami": "March–April",
  "Hanuman Jayanti": "March–April",
  "Akshaya Tritiya": "April–May",
  "Buddha Purnima": "April–May",
  "Guru Purnima": "July",
  "Nag Panchami": "July–August",
  "Raksha Bandhan": "August",
  "Krishna Janmashtami": "August–September",
  "Ganesh Chaturthi": "August–September",
  "Anant Chaturdashi": "September",
  "Pitru Paksha (Shraddh)": "September–October",
  "Sarva Pitru Amavasya (Mahalaya)": "September–October",
  "Sharad Navratri": "September–October",
  "Durga Ashtami": "September–October",
  "Dussehra (Vijayadashami)": "October",
  "Karwa Chauth": "October–November",
  Dhanteras: "October–November",
  "Diwali (Lakshmi Puja)": "October–November",
  "Govardhan Puja": "October–November",
  "Bhai Dooj": "October–November",
  "Chhath Puja (evening arghya)": "October–November",
  "Dev Uthani Ekadashi": "November",
  "Kartik Purnima (Dev Deepawali)": "November",
};

const when = (f: Festival) => `${spell(f.date)}${f.end ? ` to ${spell(f.end)}` : ""}${f.note ? ` (${f.note})` : ""}`;

/**
 * What Organic Mitra is told about today and the festivals. For each festival its LAST date (passed) and its NEXT one are
 * worked out here, so she never has to pick from a list (she used to give this year's passed date as "coming").
 */
/* Each festival's own dates aren't listed here (that was ~2,000 tokens with every message): the ones the visitor names
   come with their message (festivalFacts, below), so the prompt stays short and fast. */
export const calendarBlock = (now = new Date()) => {
  const today = indiaDay(now);
  const year = today.slice(0, 4);
  const known = [...new Set(FESTIVALS.map((f) => f.date.slice(0, 4)))].join(", ");
  const current = FESTIVALS.filter((f) => f.date <= today && (f.end || f.date) >= today).map((f) => `${f.name} (${when(f)})`);
  const upcoming = FESTIVALS.filter((f) => f.date > today)
    .slice(0, 8)
    .map((f) => `${f.name} (${spell(f.date)})`)
    .join("; ");
  // Bharat Organic Expo 2027: 19–21 February 2027 (chat.prompt KNOWLEDGE)
  const expoDays = Math.round((Date.parse("2027-02-19") - Date.parse(today)) / 86400000);
  const expo =
    expoDays > 0
      ? `- Bharat Organic Expo 2027 opens on ${spell("2027-02-19")} — ${expoDays} day${expoDays === 1 ? "" : "s"} from today; it runs to ${spell("2027-02-21")}.`
      : expoDays >= -2
        ? `- Bharat Organic Expo 2027 is ON NOW (19–21 February 2027, Hall 12, Bharat Mandapam).`
        : `- Bharat Organic Expo 2027 (19–21 February 2027) is over; the next edition's dates come from the team.`;
  return `TODAY'S DATE, THE EXPO'S DATES AND FESTIVAL DATES (the only dates to use; New Delhi panchang for festivals)
- TODAY is ${spell(today)} (India). Use it for "aaj", "kal", "is saal" (${year}), "agle mahine".
${expo}
${current.length ? `- Going on now: ${current.join("; ")}.\n` : ""}- The next festivals in order: ${upcoming || "none listed"}.
- A festival the visitor asks about: its exact dates (this year's, the last and the next) come with their message under
  "FESTIVAL DATES FOR THIS QUESTION"; use only those. None given for it: never guess a date; say it is usually in its month and the exact
  date is best checked in the local panchang.
- How to answer, exactly from those facts:
  - "kab hai / kab aayega / agla kab / kab padega": its NEXT date, with the day and the year. If NEXT is in a later year
    than ${year}, say first that this year's has passed (its LAST date), then the NEXT one.
  - "kab tha / kab gaya / is saal kab tha / pichhli baar": its LAST date, saying it has passed.
  - A year asked for that isn't in its line (dates are known only for ${known}): never make up a date; say it is
    usually in its month (from the line) and the exact date is best checked in the local panchang.
  - Say dates in the visitor's language ("17 अगस्त 2027, मंगलवार"). Briefly, where it helps: a tithi can differ by a day
    by region.
- Any date before TODAY is over. Never offer, recommend, book or note a passed date as if it were coming: a festival,
  a registration deadline, a camp, an event or an offer. Anything below (notes, website, approved answers, sources, case
  notes, the earlier conversation) marked "(already passed)" is over: say it was then, never that it is coming. A date
  the visitor names that has passed: say so and ask for an upcoming one (see DATES THE VISITOR NAMED, when given).
  Offer only upcoming dates; when no upcoming date is known, say plainly that none is known yet (the team will confirm
  it) instead of giving an old one.
  - A festival's date on its own is a general question (rule 4); a festival that falls near the expo, asked about for
    travel to it, is not.`;
};

/* ── The facts for the festival asked about, given with the visitor's message ── */

// How visitors write each festival (Hinglish, Hindi, English), by its name in FESTIVALS
const ALIASES: [string[], RegExp][] = [
  [["Raksha Bandhan"], /rakhi|raksha ?bandhan|rakshabandhan|रक्षा ?बंधन|राखी/i],
  [["Pitru Paksha (Shraddh)", "Sarva Pitru Amavasya (Mahalaya)"], /shra+d+h|sharadh|shradh|pit(?:r|ri|ra|ru) ?paksh|kanagat|श्राद्ध|श्राध|सराध|पितृ ?पक्ष|पितर ?पक्ष|कनागत/i],
  [["Sarva Pitru Amavasya (Mahalaya)"], /mahalaya|sarva ?pitr|सर्व ?पितृ|महालया/i],
  [["Diwali (Lakshmi Puja)"], /diwali|deep(?:a|aw|av)ali|दिवाली|दीवाली|दीपावली|लक्ष्मी पूजा/i],
  [["Holika Dahan", "Holi (Dhulandi)"], /\bholi\b|holika|dhulandi|होली|होलिका|धुलंडी/i],
  [["Dussehra (Vijayadashami)"], /dussehra|dasara|dashehra|dussera|vijaya ?dashami|दशहरा|विजयादशमी/i],
  [["Sharad Navratri", "Chaitra Navratri"], /navrat(?:ri|ra)|नवरात्र/i],
  [["Durga Ashtami"], /durga ?ashtami|दुर्गा ?अष्टमी/i],
  [["Krishna Janmashtami"], /janma?sht?ami|janmasthami|जन्माष्टमी/i],
  [["Ganesh Chaturthi"], /ganesh ?chaturthi|ganpati|ganesh ?utsav|गणेश ?चतुर्थी|गणपति/i],
  [["Anant Chaturdashi"], /anant ?chaturdashi|अनंत ?चतुर्दशी/i],
  [["Chhath Puja (evening arghya)"], /chh?ath|छठ/i],
  [["Karwa Chauth"], /kar[wv]a ?chau?th|करवा ?चौथ/i],
  [["Ram Navami"], /ram ?navami|राम ?नवमी|रामनवमी/i],
  [["Maha Shivaratri"], /shiv ?ra?atri|शिवरात्रि/i],
  [["Makar Sankranti"], /sankranti|संक्रांति/i],
  [["Dhanteras"], /dhanteras|धनतेरस/i],
  [["Bhai Dooj"], /bha(?:i|iya|iyya) ?d[ou]+j|भाई ?दूज|भैया ?दूज/i],
  [["Govardhan Puja"], /govardhan|गोवर्धन/i],
  [["Guru Purnima"], /guru ?purnima|गुरु ?पूर्णिमा/i],
  [["Hanuman Jayanti"], /hanuman ?jayanti|हनुमान ?जयंती/i],
  [["Akshaya Tritiya"], /akshay[a]? ?tritiya|akha ?teej|अक्षय ?तृतीया/i],
  [["Buddha Purnima"], /buddha? ?purnima|बुद्ध ?पूर्णिमा/i],
  [["Vasant Panchami"], /[bv]asant ?panchami|[बव]संत ?पंचमी/i],
  [["Nag Panchami"], /nag ?panchami|नाग ?पंचमी/i],
  [["Dev Uthani Ekadashi"], /dev ?uth(?:a|h)ni|prabodhini|देव ?उठनी|देवउठनी/i],
  [["Kartik Purnima (Dev Deepawali)"], /kartik ?purnima|dev ?deep(?:a|aw)ali|कार्तिक ?पूर्णिमा|देव ?दीपावली/i],
  [["Adhik Maas (Purushottam Maas)"], /adhik ?maa?s|purushottam|अधिक ?मास|पुरुषोत्तम/i],
];
const NEXT_FESTIVAL = /agla (?:festival|tyohar|tyohaar|tehwar)|next (?:hindu )?festival|aane wala (?:festival|tyohar)|अगला त्योहार|आने वाला त्योहार|upcoming festival/i;

/**
 * The exact dates for the festival(s) the visitor asks about, worked out here (last, next, a year they named), to put
 * right before their message: the model follows a fact given there far better than one picked from the long list.
 * Undefined when no festival is named.
 */
export const festivalFacts = (message: string, now = new Date()): string | undefined => {
  const today = indiaDay(now);
  const year = today.slice(0, 4);
  const asked = [...new Set((message.match(/\b20\d\d\b/g) || []).filter((y) => y !== year))];
  const names = [...new Set(ALIASES.filter(([, re]) => re.test(message)).flatMap(([n]) => n))];
  const lines: string[] = [];
  for (const name of names) {
    const all = FESTIVALS.filter((f) => f.name === name);
    if (!all.length) continue;
    const thisYear = all.find((f) => f.date.startsWith(year));
    const passed = thisYear && (thisYear.end || thisYear.date) < today;
    const current = all.find((f) => f.date <= today && (f.end || f.date) >= today);
    const next = all.find((f) => f.date > today);
    const parts = [
      current ? `it is going on now: ${when(current)}` : "",
      thisYear && !current ? `this year's (${year}) ${passed ? `was ${when(thisYear)}, ALREADY PASSED` : `is ${when(thisYear)}, still to come`}` : "",
      next && next !== thisYear ? `the next one is ${when(next)}` : !next ? `no later date is known yet (usually ${USUAL_MONTH[name] || "the same season"})` : "",
      ...asked.map((y) => {
        const inYear = all.find((f) => f.date.startsWith(y));
        return inYear ? `in ${y}: ${when(inYear)}` : `for ${y} no date is known: don't give one; usually ${USUAL_MONTH[name] || "the same season"}, the exact date from the local panchang`;
      }),
    ].filter(Boolean);
    lines.push(`- ${name} (${all[0].hi}): ${parts.join("; ")}.`);
  }
  if (!lines.length && NEXT_FESTIVAL.test(message)) {
    const upcoming = FESTIVALS.filter((f) => f.date > today).slice(0, 3);
    if (upcoming.length) lines.push(`- The next festivals: ${upcoming.map((f) => `${f.name} (${f.hi}) on ${when(f)}`).join("; ")}.`);
  }
  if (!lines.length) return undefined;
  return `FESTIVAL DATES FOR THIS QUESTION (today is ${spell(today)}). Use exactly these, no other date or year; when this year's has passed, say so first, then give the next one:\n${lines.join("\n")}`;
};

/* ── Any other date: one the visitor names, and dates in the knowledge ── */

/* The model doesn't check a date against today on its own: asked for a havan on "बारह November" on 19 November 2026,
   she noted it ("12 नवंबर की तारीख नोट कर ली गई है"). Dates are worked out here instead: one the visitor names is given
   to her as passed or coming (dateFacts), and one in the team's notes, the website or an approved answer that is before
   today is marked as over before she reads it (markPastDates), so nothing that has passed is offered as coming. */

const MONTH_WORDS: Record<string, number> = {
  january: 1, jan: 1, जनवरी: 1,
  february: 2, feb: 2, फरवरी: 2, "फ़रवरी": 2,
  march: 3, mar: 3, मार्च: 3,
  april: 4, apr: 4, अप्रैल: 4, अप्रेल: 4,
  may: 5, मई: 5,
  june: 6, jun: 6, जून: 6,
  july: 7, jul: 7, जुलाई: 7,
  august: 8, aug: 8, अगस्त: 8,
  september: 9, sep: 9, sept: 9, सितंबर: 9, सितम्बर: 9,
  october: 10, oct: 10, अक्टूबर: 10, अक्तूबर: 10,
  november: 11, nov: 11, नवंबर: 11, नवम्बर: 11,
  december: 12, dec: 12, दिसंबर: 12, दिसम्बर: 12,
};
// A day said in words ("बारह November", "barah november"), as the speech is written down
const DAY_WORDS: Record<string, number> = {
  एक: 1, ek: 1, दो: 2, do: 2, तीन: 3, teen: 3, चार: 4, char: 4, chaar: 4, पांच: 5, पाँच: 5, panch: 5, paanch: 5, छह: 6, "छः": 6, छे: 6,
  chhe: 6, chhah: 6, सात: 7, saat: 7, आठ: 8, aath: 8, नौ: 9, nau: 9, दस: 10, das: 10, ग्यारह: 11, gyarah: 11, gyaarah: 11, बारह: 12,
  barah: 12, baarah: 12, तेरह: 13, terah: 13, चौदह: 14, chaudah: 14, पंद्रह: 15, पन्द्रह: 15, pandrah: 15, सोलह: 16, solah: 16,
  सत्रह: 17, satrah: 17, अठारह: 18, atharah: 18, उन्नीस: 19, unnees: 19, unnis: 19, बीस: 20, bees: 20, इक्कीस: 21, ikkees: 21,
  बाईस: 22, baees: 22, baais: 22, तेईस: 23, teis: 23, चौबीस: 24, chaubees: 24, पच्चीस: 25, pachchees: 25, pachees: 25, छब्बीस: 26,
  chhabbees: 26, सत्ताईस: 27, sattaees: 27, अट्ठाईस: 28, अठ्ठाईस: 28, atthaees: 28, उनतीस: 29, उन्तीस: 29, untees: 29, तीस: 30,
  tees: 30, इकतीस: 31, इकत्तीस: 31, iktees: 31,
};
const alternatives = (words: string[]) => [...words].sort((a, b) => b.length - a.length).join("|");
const B = "(?<![\\p{L}\\p{M}\\p{N}])";
const E = "(?![\\p{L}\\p{M}\\p{N}])";
const MONTH = `(${alternatives(Object.keys(MONTH_WORDS))})`;
const DAY = `(\\d{1,2}(?:st|nd|rd|th)?|${alternatives(Object.keys(DAY_WORDS))})`;
const YEAR = "((?:19|20)\\d{2})";
const TARIKH = "(?:tarikh|tareekh|tarik|तारीख़|तारीख|तरीख)";
/* One date in a text: day month [year] ("12 November", "बारह नवंबर 2026", "12th of Nov"), month day [year] ("November
   12, 2026"), dd/mm/yyyy, yyyy-mm-dd, month year ("सितंबर 2025"), or a day of this month ("12 तारीख") */
const DATE = new RegExp(
  [
    `${B}${DAY}\\s*(?:of\\s+)?${MONTH}${E}(?:[\\s,]+${YEAR}${E})?`,
    `${B}${MONTH}\\s+(\\d{1,2})(?:st|nd|rd|th)?${E}(?:[\\s,]+${YEAR}${E})?`,
    `${B}(\\d{1,2})[/.-](\\d{1,2})[/.-]((?:19|20)?\\d{2})${E}`,
    `${B}((?:19|20)\\d{2})-(\\d{1,2})-(\\d{1,2})${E}`,
    `${B}${MONTH}[\\s,]+${YEAR}${E}`,
    `${B}(\\d{1,2})\\s*${TARIKH}${E}`,
  ].join("|"),
  "giu"
);

// `ofThisMonth`: a day said without its month ("15 तारीख"): this month's
type FoundDate = { said: string; at: number; end: number; year?: number; month: number; day?: number; ofThisMonth?: boolean };

const numberOf = (word: string) => DAY_WORDS[word.toLowerCase()] ?? parseInt(word, 10);
const toAscii = (text: string) => text.replace(/[०-९]/g, (d) => String(d.charCodeAt(0) - 0x0966));

/** The dates in a text, as said (Devanagari digits read as digits) */
const datesIn = (text: string, thisMonth: number): FoundDate[] => {
  const found: FoundDate[] = [];
  for (const m of toAscii(text).matchAll(DATE)) {
    const g = m.slice(1);
    const at = m.index ?? 0;
    const said = text.slice(at, at + m[0].length);
    const month = (word?: string) => (word ? MONTH_WORDS[word.toLowerCase()] : undefined);
    let date: Omit<FoundDate, "said" | "at" | "end"> | null = null;
    if (g[0] && g[1]) date = { day: numberOf(g[0].replace(/(st|nd|rd|th)$/i, "")), month: month(g[1])!, year: g[2] ? +g[2] : undefined };
    else if (g[3] && g[4]) date = { month: month(g[3])!, day: +g[4], year: g[5] ? +g[5] : undefined };
    else if (g[6]) date = { day: +g[6], month: +g[7], year: g[8].length === 2 ? 2000 + +g[8] : +g[8] };
    else if (g[9]) date = { year: +g[9], month: +g[10], day: +g[11] };
    else if (g[12]) date = { month: month(g[12])!, year: +g[13] };
    else if (g[14]) date = { day: +g[14], month: thisMonth, ofThisMonth: true };
    if (!date || !date.month || date.month > 12) continue;
    if (date.day !== undefined && !(date.day >= 1 && date.day <= 31)) continue;
    found.push({ ...date, said, at, end: at + m[0].length });
  }
  return found;
};

const pad = (n: number) => String(n).padStart(2, "0");
/** "2026-11-12", or null for a day the month doesn't have (31 February) */
const dayOf = (year: number, month: number, day: number) => {
  const d = new Date(Date.UTC(year, month - 1, day));
  return d.getUTCMonth() === month - 1 ? `${year}-${pad(month)}-${pad(day)}` : null;
};
const daysBetween = (from: string, to: string) => Math.round((Date.parse(to) - Date.parse(from)) / 86400000);
const MONTH_NAMES = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const daysWord = (n: number) => `${n} day${n === 1 ? "" : "s"}`;

/**
 * What a date the visitor named is, worked out against today (India): passed or coming, with the weekday and the year
 * ("बारह November" on 19 November 2026: 12 November 2026, passed 7 days ago; the next 12 November is in 2027). Given
 * right before their message, like festivalFacts. Undefined when they named no date.
 */
export const dateFacts = (message: string, now = new Date()): string | undefined => {
  const today = indiaDay(now);
  const [year, month] = today.split("-").map(Number);
  const lines: string[] = [];
  const seen = new Set<string>();
  for (const d of datesIn(message, month)) {
    let line = "";
    if (d.day === undefined) {
      // A month ("सितंबर 2025")
      const key = `${d.year}-${pad(d.month)}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const current = today.slice(0, 7);
      line = `"${d.said}": ${MONTH_NAMES[d.month - 1]} ${d.year}, ${key < current ? "ALREADY PASSED" : key === current ? "this month" : "still to come"}`;
    } else {
      // No year said: this year's, and if it has passed, the next one
      const day = dayOf(d.year || year, d.month, d.day);
      if (!day || seen.has(day)) continue;
      seen.add(day);
      const days = daysBetween(today, day);
      // The next one: next month's for a day of this month ("15 तारीख"), else next year's
      const next =
        days >= 0 || d.year ? null : d.ofThisMonth ? dayOf(month === 12 ? year + 1 : year, month === 12 ? 1 : month + 1, d.day) : dayOf(year + 1, d.month, d.day);
      line = `"${d.said}": ${spell(day)}, ${
        days < 0 ? `ALREADY PASSED (${daysWord(-days)} ago)${next ? `; the next one is ${spell(next)}` : ""}` : days === 0 ? "TODAY" : `still to come (in ${daysWord(days)})`
      }`;
    }
    lines.push(`- ${line}.`);
  }
  if (!lines.length) return undefined;
  return `DATES THE VISITOR NAMED, worked out against today (${spell(today)}, India). Use exactly these. A date that has ALREADY PASSED can't be booked, noted or planned for: say plainly that it has passed and ask which upcoming date they would like (never note it or carry on as if it were coming):\n${lines.join("\n")}`;
};

const PASSED_MARK = " (already passed)";

/** Whether a date found in the knowledge is before today: only a date with its year (a day, or a whole month) */
const isPast = (d: FoundDate, today: string) => {
  if (!d.year) return false;
  if (d.day === undefined) return `${d.year}-${pad(d.month)}` < today.slice(0, 7);
  const day = dayOf(d.year, d.month, d.day);
  return Boolean(day && day < today);
};

/**
 * The text with each date in it that is before today marked "(already passed)": the team's notes, the website, an
 * approved answer or a knowledge source may give an event, a seva date or an offer that is over. Only dates with their
 * year are judged (a day and month alone may be any year).
 */
export const markPastDates = (text: string, now = new Date()): string => {
  if (!text || !/\d|[०-९]/.test(text)) return text;
  const today = indiaDay(now);
  const past = datesIn(text, Number(today.slice(5, 7))).filter((d) => isPast(d, today));
  let out = text;
  for (const d of past.reverse()) {
    if (out.slice(d.end, d.end + PASSED_MARK.length) === PASSED_MARK) continue;
    out = out.slice(0, d.end) + PASSED_MARK + out.slice(d.end);
  }
  return out;
};

/** Whether the text gives a date (with its year) that is before today */
export const hasPastDate = (text: string, now = new Date()) => {
  if (!text || !/\d|[०-९]/.test(text)) return false;
  const today = indiaDay(now);
  return datesIn(text, Number(today.slice(5, 7))).some((d) => isPast(d, today));
};

import { Request, Response } from "express";
import Chat from "../../models/chat/Chat.model";
import ChatUsage from "../../models/chat/ChatUsage.model";
import PhoneCall from "../../models/calling/PhoneCall.model";
import { env } from "../../config/env";
import { usdToInr } from "../../services/currency";
import asyncHandler from "../../utils/asyncHandler";
import { ApiError } from "../../utils/ApiError";
import { ApiResponse } from "../../utils/ApiResponse";
import { priceList } from "./chat.usage";

/*
 * Cost Analytics (admin → AI Chatbot → Cost Analytics, 26 Nov 2026): what the website chatbot and the AI phone calls cost,
 * service by service — OpenAI (her replies, and any speech-to-text or voice it stood in for), Deepgram (speech-to-text),
 * Sarvam (speech-to-text and voice), ElevenLabs (voice) and Plivo (the phone line) — day by day for a period, with what
 * each one did (tokens, minutes heard, characters spoken, calls), its rate in rupees, today / yesterday / this month, and
 * the chats that cost the most. The AI services' cost comes from what was used at their list prices (chat.usage, kept per
 * chat and day since 17 Nov 2026; by service since 26 Nov 2026 — `older` is the speech and voice from before); Plivo's
 * is its own charge for each call. In rupees: the AI services at today's rate, Plivo at its call's day.
 */

const SERVICES = ["openai", "deepgram", "sarvam", "elevenlabs", "cartesia", "plivo", "older"] as const;
type Service = (typeof SERVICES)[number];
type Split = Record<Service, number> & { total: number };
const zero = (): Split => ({ openai: 0, deepgram: 0, sarvam: 0, elevenlabs: 0, cartesia: 0, plivo: 0, older: 0, total: 0 });
const add = (a: Split, b: Partial<Split>) => {
  for (const s of SERVICES) a[s] += b[s] || 0;
  a.total = SERVICES.reduce((sum, s) => sum + a[s], 0);
  return a;
};
const paise = (n: number) => Math.round(n * 100) / 100;
const fine = (n: number) => Math.round(n * 10000) / 10000;
const tenth = (n: number) => Math.round(n * 10) / 10;
const rounded = (c: Split): Split => Object.fromEntries(Object.entries(c).map(([k, v]) => [k, paise(v)])) as Split;

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const MAX_DAYS = 400;
const istDay = (d: Date) => d.toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
const daysFrom = (from: string, to: string) => {
  const out: string[] = [];
  for (let at = Date.parse(`${from}T00:00:00Z`), end = Date.parse(`${to}T00:00:00Z`); at <= end && out.length <= MAX_DAYS; at += 86_400_000)
    out.push(new Date(at).toISOString().slice(0, 10));
  return out;
};
const dayBefore = (day: string) => new Date(Date.parse(`${day}T00:00:00Z`) - 86_400_000).toISOString().slice(0, 10);
const callsIn = (from: string, to: string) => ({ createdAt: { $gte: new Date(`${from}T00:00:00+05:30`), $lte: new Date(`${to}T23:59:59.999+05:30`) } });
// A call's Plivo charge in rupees: at its day's rate when kept, else its dollars at today's
const plivoInr = (rate: number) => ({ $ifNull: ["$cost.inr", { $multiply: [{ $ifNull: ["$cost.amount", 0] }, rate] }] });

/* A usage row's AI services in US dollars: the speech and voice cost kept by service since 26 Nov 2026, the rest of it
   (from before) as `older` */
const USAGE_GROUP = {
  llm: { $sum: "$llmUsd" },
  stt: { $sum: "$sttUsd" },
  tts: { $sum: "$ttsUsd" },
  sttDeepgram: { $sum: { $ifNull: ["$sttUsdBy.deepgram", 0] } },
  sttSarvam: { $sum: { $ifNull: ["$sttUsdBy.sarvam", 0] } },
  sttOpenai: { $sum: { $ifNull: ["$sttUsdBy.openai", 0] } },
  ttsElevenlabs: { $sum: { $ifNull: ["$ttsUsdBy.elevenlabs", 0] } },
  ttsSarvam: { $sum: { $ifNull: ["$ttsUsdBy.sarvam", 0] } },
  ttsOpenai: { $sum: { $ifNull: ["$ttsUsdBy.openai", 0] } },
  ttsCartesia: { $sum: { $ifNull: ["$ttsUsdBy.cartesia", 0] } },
};
type UsageSums = Record<keyof typeof USAGE_GROUP, number>;
const splitOf = (u: UsageSums, rate: number): Split => {
  const kept = u.sttDeepgram + u.sttSarvam + u.sttOpenai + u.ttsElevenlabs + u.ttsSarvam + u.ttsOpenai + u.ttsCartesia;
  return add(zero(), {
    openai: (u.llm + u.sttOpenai + u.ttsOpenai) * rate,
    deepgram: u.sttDeepgram * rate,
    sarvam: (u.sttSarvam + u.ttsSarvam) * rate,
    elevenlabs: u.ttsElevenlabs * rate,
    cartesia: u.ttsCartesia * rate,
    older: Math.max(0, u.stt + u.tts - kept) * rate,
  });
};
// …and what each service did: tokens, OpenAI replies, seconds heard and characters spoken by service, website calls
const AMOUNTS_GROUP = {
  llmIn: { $sum: "$llmIn" },
  llmCached: { $sum: "$llmCached" },
  llmOut: { $sum: "$llmOut" },
  llmCalls: { $sum: { $ifNull: ["$llmCalls", 0] } },
  // (the replies' cost where they were counted, for the cost of one reply)
  llmUsdCounted: { $sum: { $cond: [{ $gt: [{ $ifNull: ["$llmCalls", 0] }, 0] }, "$llmUsd", 0] } },
  sttSeconds: { $sum: "$sttSeconds" },
  ttsChars: { $sum: "$ttsChars" },
  secDeepgram: { $sum: { $ifNull: ["$sttSecondsBy.deepgram", 0] } },
  secSarvam: { $sum: { $ifNull: ["$sttSecondsBy.sarvam", 0] } },
  secOpenai: { $sum: { $ifNull: ["$sttSecondsBy.openai", 0] } },
  charsElevenlabs: { $sum: { $ifNull: ["$ttsCharsBy.elevenlabs", 0] } },
  charsSarvam: { $sum: { $ifNull: ["$ttsCharsBy.sarvam", 0] } },
  charsOpenai: { $sum: { $ifNull: ["$ttsCharsBy.openai", 0] } },
  charsCartesia: { $sum: { $ifNull: ["$ttsCharsBy.cartesia", 0] } },
  calls: { $sum: "$calls" },
  callSeconds: { $sum: "$callSeconds" },
};
type AmountSums = Record<keyof typeof AMOUNTS_GROUP, number>;

/** Everything in a period, in rupees (the AI services and Plivo) — for today, yesterday and this month at the top */
const totalOf = async (from: string, to: string, rate: number) => {
  const [[usage], [calls]] = await Promise.all([
    ChatUsage.aggregate([{ $match: { day: { $gte: from, $lte: to } } }, { $group: { _id: null, usd: { $sum: "$costUsd" } } }]),
    PhoneCall.aggregate([{ $match: callsIn(from, to) }, { $group: { _id: null, inr: { $sum: plivoInr(rate) } } }]),
  ]);
  return paise((usage?.usd || 0) * rate + (calls?.inr || 0));
};

// GET /api/admin/chatbot/costs?from=YYYY-MM-DD&to=YYYY-MM-DD — days in India; this month when not given
export const getCosts = asyncHandler(async (req: Request, res: Response) => {
  const today = istDay(new Date());
  const from = DAY.test(String(req.query.from || "")) ? String(req.query.from) : `${today.slice(0, 8)}01`;
  const to = DAY.test(String(req.query.to || "")) ? String(req.query.to) : today;
  if (from > to) throw ApiError.badRequest("The start date is after the end date.");
  const days = daysFrom(from, to);
  if (days.length > MAX_DAYS) throw ApiError.badRequest(`Choose at most ${MAX_DAYS} days.`);
  const rate = await usdToInr();
  const yesterday = dayBefore(today);

  const [usageByDay, callsByDay, perChat, quickToday, quickYesterday, quickMonth] = await Promise.all([
    // The AI services, by day and by where (the website or a phone call), with what was used
    ChatUsage.aggregate([{ $match: { day: { $gte: from, $lte: to } } }, { $group: { _id: { day: "$day", source: "$source" }, ...USAGE_GROUP, ...AMOUNTS_GROUP } }]),
    // Plivo: each call's own charge
    PhoneCall.aggregate([
      { $match: callsIn(from, to) },
      {
        $group: {
          _id: { $dateToString: { format: "%Y-%m-%d", date: "$createdAt", timezone: "Asia/Kolkata" } },
          inr: { $sum: plivoInr(rate) },
          calls: { $sum: 1 },
          seconds: { $sum: "$durationSec" },
          billedSeconds: { $sum: { $ifNull: ["$billedSec", 0] } },
        },
      },
    ]),
    // Each chat's AI services in the period (the most costly are listed)
    ChatUsage.aggregate([
      { $match: { day: { $gte: from, $lte: to }, sessionId: { $ne: "" } } },
      { $group: { _id: "$sessionId", ...USAGE_GROUP, cost: { $sum: "$costUsd" }, source: { $first: "$source" } } },
      { $sort: { cost: -1 } },
    ]),
    totalOf(today, today, rate),
    totalOf(yesterday, yesterday, rate),
    totalOf(`${today.slice(0, 8)}01`, today, rate),
  ]);

  // Day by day, every day of the period (none used: zero)
  const byDay = new Map(days.map((d) => [d, zero()]));
  const sources = { website: 0, phone: 0 };
  // …and service by service there (28 Nov 2026: the two totals alone didn't say what they were made of)
  const bySource = { website: zero(), phone: zero() };
  const sum: AmountSums = Object.fromEntries(Object.keys(AMOUNTS_GROUP).map((k) => [k, 0])) as AmountSums;
  let websiteCalls = 0;
  let websiteCallSeconds = 0;
  for (const r of usageByDay) {
    const split = splitOf(r as UsageSums, rate);
    add(byDay.get(r._id.day) || byDay.set(r._id.day, zero()).get(r._id.day)!, split);
    sources[r._id.source === "phone" ? "phone" : "website"] += split.total;
    add(bySource[r._id.source === "phone" ? "phone" : "website"], split);
    for (const k of Object.keys(AMOUNTS_GROUP) as (keyof AmountSums)[]) sum[k] += r[k] || 0;
    if (r._id.source !== "phone") {
      websiteCalls += r.calls || 0;
      websiteCallSeconds += r.callSeconds || 0;
    }
  }
  const phone = { calls: 0, seconds: 0, billedSeconds: 0, inr: 0 };
  for (const r of callsByDay) {
    add(byDay.get(r._id) || byDay.set(r._id, zero()).get(r._id)!, { plivo: r.inr || 0 });
    sources.phone += r.inr || 0;
    add(bySource.phone, { plivo: r.inr || 0 });
    phone.calls += r.calls || 0;
    phone.seconds += r.seconds || 0;
    phone.billedSeconds += r.billedSeconds || 0;
    phone.inr += r.inr || 0;
  }
  const totals = [...byDay.values()].reduce((s, d) => add(s, d), zero());

  // The chats that cost the most, with who they were
  const top = perChat.slice(0, 10);
  const chats = top.length
    ? await Chat.find({ sessionId: { $in: top.map((t) => t._id) } }).select({ sessionId: 1, visitorName: 1, "lead.name": 1, "lead.phone": 1, "visitor.ip": 1, source: 1 }).lean<any[]>()
    : [];
  const chatOf = new Map(chats.map((c) => [c.sessionId, c]));
  const aiTotal = perChat.reduce((s, c) => s + (c.cost || 0), 0) * rate;

  // Each service's rate in rupees (at today's rate for the dollar ones)
  const p = priceList(env.OPENAI_MODEL);
  const phoneMinutes = phone.seconds / 60;

  res.status(200).json(
    ApiResponse.ok("Cost Analytics", {
      from,
      to,
      usdInr: paise(rate),
      totals: rounded(totals),
      days: [...byDay.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([day, split]) => ({ day, ...rounded(split) })),
      // Today, yesterday and this month, whatever the period
      quick: { today: quickToday, yesterday: quickYesterday, month: quickMonth },
      sources: { website: paise(sources.website), phone: paise(sources.phone) },
      sourceSplit: { website: rounded(bySource.website), phone: rounded(bySource.phone) },
      // What each service did in the period
      used: {
        openai: {
          tokensIn: sum.llmIn,
          tokensCached: sum.llmCached,
          tokensOut: sum.llmOut,
          replies: sum.llmCalls,
          sttMinutes: tenth(sum.secOpenai / 60),
          ttsChars: sum.charsOpenai,
        },
        deepgram: { minutes: tenth(sum.secDeepgram / 60) },
        sarvam: { minutes: tenth(sum.secSarvam / 60), chars: sum.charsSarvam },
        elevenlabs: { chars: sum.charsElevenlabs },
        cartesia: { chars: sum.charsCartesia },
        plivo: { calls: phone.calls, minutes: tenth(phoneMinutes), billedMinutes: tenth(phone.billedSeconds / 60) },
        older: {
          minutes: tenth(Math.max(0, sum.sttSeconds - sum.secDeepgram - sum.secSarvam - sum.secOpenai) / 60),
          chars: Math.max(0, sum.ttsChars - sum.charsElevenlabs - sum.charsSarvam - sum.charsOpenai - sum.charsCartesia),
        },
        website: { calls: websiteCalls, minutes: tenth(websiteCallSeconds / 60) },
      },
      // Each service's rate, in rupees
      rates: {
        openai: {
          model: p.openai.model,
          inPer1M: paise(p.openai.inPerM * rate),
          cachedPer1M: paise(p.openai.cachedPerM * rate),
          outPer1M: paise(p.openai.outPerM * rate),
          sttPerMin: fine(p.openai.sttPerMin * rate),
          ttsPer1KChars: fine((p.openai.ttsPerMChars * rate) / 1000),
        },
        deepgram: { perMin: fine(p.deepgram.sttPerMin * rate) },
        sarvam: { sttPerMin: fine(p.sarvam.sttPerMinInr), ttsPer1KChars: fine(p.sarvam.ttsPerMCharsInr / 1000) },
        elevenlabs: { ttsPer1KChars: fine((p.elevenlabs.ttsPerMChars * rate) / 1000) },
        cartesia: { ttsPer1KChars: fine((p.cartesia.ttsPerMChars * rate) / 1000) },
        // Plivo bills each call itself: its average a minute in this period
        plivo: { perMin: phoneMinutes > 0 ? fine(phone.inr / phoneMinutes) : null },
      },
      // One OpenAI reply on average (from the replies counted, since 26 Nov 2026)
      perReply: sum.llmCalls > 0 ? fine((sum.llmUsdCounted * rate) / sum.llmCalls) : null,
      // Chats and phone calls that used the AI services in the period, and what one cost on average
      chats: perChat.length,
      avgPerChat: perChat.length ? paise(aiTotal / perChat.length) : 0,
      top: top.map((t) => {
        const c = chatOf.get(t._id);
        const name = c?.lead?.name && c.lead.name !== "Visitor" ? c.lead.name : c?.visitorName && c.visitorName !== "Visitor" ? c.visitorName : "";
        return {
          sessionId: t._id,
          chatId: c?._id ? String(c._id) : null,
          name: name || (t.source === "phone" ? "Phone caller" : "Website visitor"),
          phone: c?.lead?.phone || "",
          ip: c?.visitor?.ip || "",
          source: t.source === "phone" ? "phone" : "website",
          ...rounded(splitOf(t as UsageSums, rate)),
        };
      }),
    })
  );
});

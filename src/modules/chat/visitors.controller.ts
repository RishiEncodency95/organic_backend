import { Request, Response } from "express";
import { markRemoved } from "./chat.removed";
import Chat from "../../models/chat/Chat.model";
import ChatBlock from "../../models/chat/ChatBlock.model";
import { blockFor, blockShown, teamBlock } from "./chat.abuse";
import asyncHandler from "../../utils/asyncHandler";
import { ApiError } from "../../utils/ApiError";
import { ApiResponse } from "../../utils/ApiResponse";
import { adminName } from "./inbox.controller";
import { addCosts, costsBySession, inRupees, NO_COST } from "./chat.usage";
import { usdToInr } from "../../services/currency";

/*
 * Admin → Chatbot → Chat Visitors: one row per visitor — their browser (the id the website keeps in it), so people on
 * one IP (a home or office Wi-Fi) are each their own row with their own name (5 Dec 2026; before, one row per IP). A
 * chat from before then, with no browser saved, is its own visitor. Each row shows its IP and how many visitors share
 * it. The team can block this visitor or the whole IP, close the chat, clear or delete chats — of this visitor only.
 */

const BLOCK_FOREVER = new Date("2100-01-01");
const isIpBlocked = (block?: any) => Boolean(blockShown(block));
// An IP rather than a visitor's key (Off-topic Alerts, and a blocked IP whose chats were all deleted, pass one)
const isIp = (key: string) => /^[\d.]+$/.test(key) || key.includes(":");
const keyParam = (req: Request) => {
  const key = String(req.params.key || "").trim();
  if (!key || key.length > 80) throw ApiError.badRequest("Invalid visitor");
  return key;
};
/** The chats of a visitor (their browser, or the one chat of an older visitor), or of every visitor on an IP */
const chatsOf = (key: string) => (isIp(key) ? { "visitor.ip": key } : { $or: [{ "visitor.browser": key }, { sessionId: key }] });
/** The visitor a chat belongs to */
const visitorKey = (chat: { browser?: string; sessionId?: string; ip?: string }) => chat.browser || chat.sessionId || chat.ip || "";

type Msg = { role: string; content: string; createdAt?: Date };
// The last thing said in a chat
const lastWords = (messages: Msg[] = []) => {
  for (let i = messages.length - 1; i >= 0; i -= 1) {
    const m = messages[i];
    if (m.content) return { role: m.role, content: m.content.slice(0, 300), createdAt: m.createdAt };
  }
  return undefined;
};

// GET /api/admin/chats/visitors?search&status=all|active|blocked|open|closed
export const listVisitors = asyncHandler(async (req: Request, res: Response) => {
  /* A period (28 Nov 2026: Today, Yesterday, Last 7 days, This month, Custom): the visitors who chatted in it — their
     chats that went on in it — and what those cost on its days */
  const when = (v: unknown) => {
    const d = typeof v === "string" && v ? new Date(v) : null;
    return d && !isNaN(d.getTime()) ? d : null;
  };
  const from = when(req.query.from);
  const to = when(req.query.to);
  const indiaDay = (d: Date) => d.toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
  const sessions = await Chat.aggregate([
    // The website's visitors (phone callers are in AI Calling)
    {
      $match: {
        "visitor.ip": { $nin: ["", null] },
        source: { $nin: ["manual", "phone"] },
        ...(from ? { updatedAt: { $gte: from } } : {}),
        ...(to ? { createdAt: { $lte: to } } : {}),
        /* Opening the website chat starts the voice call, which makes its chat at once: one closed before a word was
           said (no message, no name or number) isn't a visitor who chatted, so it isn't listed or counted (25 Nov 2026).
           Chats the team cleared stay (their visitor is still listed). */
        $or: [
          { "messages.0": { $exists: true } },
          { "lead.name": { $nin: [null, "", "Visitor"] } },
          { "lead.phone": { $nin: [null, ""] } },
          { "lead.email": { $nin: [null, ""] } },
          { clearedAt: { $exists: true } },
        ],
      },
    },
    { $sort: { updatedAt: -1 } },
    { $limit: 5000 },
    {
      $project: {
        sessionId: 1,
        lead: 1,
        ip: "$visitor.ip",
        browser: "$visitor.browser",
        userAgent: "$visitor.userAgent",
        pageUrl: 1,
        language: 1,
        closed: 1,
        closedAt: 1,
        clearedAt: 1,
        createdAt: 1,
        updatedAt: 1,
        messageCount: { $size: { $ifNull: ["$messages", []] } },
        tail: { $slice: [{ $ifNull: ["$messages", []] }, -6] },
      },
    },
  ]);

  const byKey = new Map<string, any>();
  for (const s of sessions) {
    const key = visitorKey(s);
    const row = byKey.get(key);
    if (!row) {
      // Sessions come newest first, so the first one seen is the visitor's latest chat
      byKey.set(key, {
        key,
        ip: s.ip,
        name: s.lead?.name === "Visitor" ? "" : s.lead?.name || "",
        phone: s.lead?.phone || "",
        email: s.lead?.email || "",
        userAgent: s.userAgent || "",
        language: s.language,
        pageUrl: s.pageUrl || "",
        chats: 1,
        messages: s.messageCount,
        firstAt: s.createdAt,
        lastAt: s.updatedAt,
        lastChatId: s._id,
        lastMessage: lastWords(s.tail),
        chatOpen: !s.closed,
        closedAt: s.closed ? s.closedAt : undefined,
        clearedAt: s.messageCount === 0 ? s.clearedAt : undefined,
      });
    } else {
      row.chats += 1;
      row.messages += s.messageCount;
      if (s.createdAt < row.firstAt) row.firstAt = s.createdAt;
      if (!row.name && s.lead?.name && s.lead.name !== "Visitor") row.name = s.lead.name;
      if (!row.phone && s.lead?.phone) row.phone = s.lead.phone;
      if (!row.email && s.lead?.email) row.email = s.lead.email;
      if (!row.language && s.language) row.language = s.language;
    }
  }

  // A blocked IP whose chats were all deleted is still listed, so the team can see the block and lift it
  // (in a period: only a block made or changed in it)
  const ipsListed = [...new Set([...byKey.values()].map((r) => r.ip))];
  const blockedOnly = await ChatBlock.find({
    ip: { $nin: ipsListed },
    ...(from || to ? { updatedAt: { ...(from ? { $gte: from } : {}), ...(to ? { $lte: to } : {}) } } : {}),
  }).lean<any[]>();
  for (const block of blockedOnly) {
    if (!isIpBlocked(block)) continue;
    byKey.set(block.ip, {
      key: block.ip,
      ip: block.ip,
      name: "",
      phone: "",
      email: "",
      userAgent: "",
      pageUrl: "",
      chats: 0,
      messages: 0,
      firstAt: block.createdAt,
      lastAt: block.updatedAt,
      chatOpen: false,
    });
  }

  const blocks = await ChatBlock.find({ ip: { $in: [...new Set([...byKey.values()].map((r) => r.ip))] } }).lean<any[]>();
  const blockByIp = new Map(blocks.map((b) => [b.ip, b]));
  /* What each visitor's chats cost (26 Nov 2026): OpenAI, Deepgram, Sarvam and ElevenLabs together, from what was used
     (tokens, seconds, characters) at the services' list prices, in rupees at today's rate */
  const sessionsByKey = new Map<string, string[]>();
  for (const s of sessions) sessionsByKey.set(visitorKey(s), [...(sessionsByKey.get(visitorKey(s)) || []), s.sessionId]);
  // How many visitors each IP has (one Wi-Fi, several people)
  const visitorsOnIp = new Map<string, number>();
  for (const row of byKey.values()) if (row.chats) visitorsOnIp.set(row.ip, (visitorsOnIp.get(row.ip) || 0) + 1);
  // (in a period: what was used on its days only)
  const days = { ...(from ? { from: indiaDay(from) } : {}), ...(to ? { to: indiaDay(to) } : {}) };
  const [costs, rate] = await Promise.all([costsBySession(sessions.map((s) => String(s.sessionId || "")), days), usdToInr()]);
  const costOf = (key: string) => inRupees((sessionsByKey.get(key) || []).reduce((sum, id) => addCosts(sum, costs.get(id) || NO_COST), NO_COST), rate);
  let rows = [...byKey.values()].map((row) => {
    const block = blockByIp.get(row.ip);
    const shown = row.chats ? visitorBlock(block, sessionsByKey.get(row.key) || []) : ipBlockShown(block);
    return {
      ...row,
      sameIp: visitorsOnIp.get(row.ip) || 0,
      cost: costOf(row.key),
      status: shown ? "blocked" : "active",
      blockedUntil: shown ? shown.until : undefined,
      blockedForever: Boolean(shown?.permanent),
      // The whole IP (everyone on it), or this visitor's browser only (others on the IP still chat)
      blockScope: shown ? (shown.wholeIp ? "ip" : "visitor") : undefined,
      blockReason: shown ? `${shown.reason}${shown.wholeIp ? " (whole IP)" : " (this visitor only)"}` : undefined,
      blockedBy: shown ? shown.by : undefined,
      strikes: block?.strikes || 0,
    };
  });

  const today = new Date().toDateString();
  /* New in the period: their first chat ever was in it (an earlier chat outside the period makes them a returning
     visitor), 28 Nov 2026 */
  const firstEver = from
    ? new Map(
        (
          await Chat.aggregate([
            { $match: { $or: [{ "visitor.browser": { $in: rows.map((r) => r.key) } }, { sessionId: { $in: rows.map((r) => r.key) } }], source: { $nin: ["manual", "phone"] } } },
            { $group: { _id: { $ifNull: ["$visitor.browser", "$sessionId"] }, first: { $min: "$createdAt" } } },
          ])
        ).map((r: { _id: string; first: Date }) => [r._id, r.first])
      )
    : null;
  // A name saved in the chat (the customer told Organic Mitra): "named"; else only their IP is known
  const named = rows.filter((r) => Boolean(r.name)).length;
  const counts = {
    all: rows.length,
    active: rows.filter((r) => r.status === "active").length,
    blocked: rows.filter((r) => r.status === "blocked").length,
    open: rows.filter((r) => r.chatOpen).length,
    closed: rows.filter((r) => r.chats && !r.chatOpen).length,
    today: rows.filter((r) => new Date(r.lastAt).toDateString() === today).length,
    named,
    unnamed: rows.length - named,
    newVisitors: rows.filter((r) => r.chats > 0 && (!firstEver || new Date(firstEver.get(r.key) || r.firstAt) >= from!)).length,
    // All visitors' AI cost (₹), on average per visitor who chatted, and the dollar's rate it was worked out at
    costInr: Math.round(rows.reduce((sum, r) => sum + r.cost.total, 0) * 100) / 100,
    avgCostInr: (() => {
      const chatted = rows.filter((r) => r.chats > 0);
      return chatted.length ? Math.round((chatted.reduce((sum, r) => sum + r.cost.total, 0) / chatted.length) * 100) / 100 : 0;
    })(),
    usdInr: Math.round(rate * 100) / 100,
  };

  const status = String(req.query.status || "all");
  if (status === "active" || status === "blocked") rows = rows.filter((r) => r.status === status);
  if (status === "open") rows = rows.filter((r) => r.chatOpen);
  if (status === "named") rows = rows.filter((r) => Boolean(r.name));
  if (status === "unnamed") rows = rows.filter((r) => !r.name);
  if (status === "closed") rows = rows.filter((r) => r.chats && !r.chatOpen);
  const search = typeof req.query.search === "string" ? req.query.search.trim().toLowerCase() : "";
  if (search) rows = rows.filter((r) => [r.name, r.phone, r.email, r.ip, r.lastMessage?.content].some((v) => String(v || "").toLowerCase().includes(search)));

  res.status(200).json(ApiResponse.ok("Chat visitors", { visitors: rows, counts }));
});

// GET /api/admin/chats/visitors/:key — the visitor's chats, newest first, with every message
export const getVisitor = asyncHandler(async (req: Request, res: Response) => {
  const key = keyParam(req);
  const chats = await Chat.find({ ...chatsOf(key), source: { $nin: ["manual", "phone"] } }).sort({ updatedAt: -1 }).limit(30).lean<any[]>();
  const ip = isIp(key) ? key : String(chats[0]?.visitor?.ip || "");
  const block = ip ? await ChatBlock.findOne({ ip }).lean<any>() : null;
  // A blocked IP with no chats left is still shown (with its block), so it can be unblocked
  if (!chats.length && !isIpBlocked(block)) throw ApiError.notFound("No chats from this visitor");
  // What each chat cost, and the visitor in all (every chat of theirs, not only the 30 shown), by service, in rupees
  const all = await Chat.find({ ...chatsOf(key), source: { $nin: ["manual", "phone"] } }).select("sessionId").lean<any[]>();
  const shown = chats.length ? visitorBlock(block, all.map((c) => String(c.sessionId))) : ipBlockShown(block);
  const [costs, rate] = await Promise.all([costsBySession(all.map((c) => String(c.sessionId || ""))), usdToInr()]);
  const cost = inRupees(all.reduce((sum, c) => addCosts(sum, costs.get(c.sessionId) || NO_COST), NO_COST), rate);
  res.status(200).json(
    ApiResponse.ok("Chat visitor", {
      key,
      ip,
      status: shown ? "blocked" : "active",
      blockScope: shown ? (shown.wholeIp ? "ip" : "visitor") : undefined,
      block: block || undefined,
      cost,
      usdInr: Math.round(rate * 100) / 100,
      chats: chats.map((c) => ({
        costInr: inRupees(costs.get(c.sessionId) || NO_COST, rate).total,
        _id: c._id,
        sessionId: c.sessionId,
        lead: c.lead,
        pageUrl: c.pageUrl,
        language: c.language,
        closed: Boolean(c.closed),
        closedAt: c.closedAt,
        closedBy: c.closedBy,
        createdAt: c.createdAt,
        updatedAt: c.updatedAt,
        // (`at`: its place in the whole chat, as a translation of the chat gives each message — Translate, 27 Nov 2026)
        messages: (c.messages || [])
          .map((m: Msg, at: number) => ({ m, at }))
          .filter(({ m }: { m: Msg }) => m.content)
          .map(({ m, at }: { m: Msg; at: number }) => ({ role: m.role, content: m.content, createdAt: m.createdAt, at })),
      })),
    })
  );
});

/* A visitor's block as Chat Visitors shows it: the whole IP's (the team's), or their own browser's (abusive words, or
   the team's "Block this visitor") — not another visitor's on the same IP */
const visitorBlock = (block: any, sessions: string[]) => {
  if (!block) return null;
  if (teamBlock(block)) return ipBlockShown(block);
  const own = (block.sessions || []).filter((s: any) => sessions.includes(s.session) && s.until && new Date(s.until).getTime() > Date.now());
  if (own.length) {
    const latest = own.sort((x: any, y: any) => new Date(y.until).getTime() - new Date(x.until).getTime())[0];
    return { until: new Date(latest.until), permanent: Boolean(latest.permanent), reason: latest.reason || block.reason || "Abusive messages", by: latest.by, wholeIp: false };
  }
  // (a block from before 24 Nov 2026: the chat its warnings were in)
  return sessions.some((id) => blockFor(block, id)) ? { ...blockShown(block)!, wholeIp: false } : null;
};
const ipBlockShown = (block: any) => {
  const shown = blockShown(block);
  return shown ? { ...shown, wholeIp: teamBlock(block) || !block.sessions?.length } : null;
};

// POST /api/admin/chats/visitors/:key/block { reason?, hours?, scope? } — Organic Mitra stops answering this visitor (their
// browser: others on the same Wi-Fi chat on), or with scope "ip" (or an IP as the key) everyone on their IP
export const blockVisitor = asyncHandler(async (req: Request, res: Response) => {
  const key = keyParam(req);
  const reason = typeof req.body?.reason === "string" ? req.body.reason.trim().slice(0, 200) : "";
  // { hours }: for that long (1–720, it ends by itself — Off-topic Alerts' "Block 24 h"); none: until the team lifts it
  const hours = Number(req.body?.hours);
  const timed = Number.isFinite(hours) && hours >= 1 && hours <= 720;
  const until = timed ? new Date(Date.now() + Math.round(hours) * 3600_000) : BLOCK_FOREVER;
  if (!isIp(key) && req.body?.scope !== "ip") {
    const chats = await Chat.find(chatsOf(key)).select("sessionId visitor.ip").sort({ updatedAt: -1 }).lean<any[]>();
    if (!chats.length) throw ApiError.notFound("No chats from this visitor");
    const by = await adminName(req);
    // (their chats may be on more than one IP: each IP's record holds the block of their chats on it)
    for (const ipOfChats of new Set(chats.map((c) => String(c.visitor?.ip || "")).filter(Boolean))) {
      const block: any = (await ChatBlock.findOne({ ip: ipOfChats })) || new ChatBlock({ ip: ipOfChats });
      for (const c of chats.filter((x) => x.visitor?.ip === ipOfChats)) {
        const own = block.sessions.find((s: any) => s.session === c.sessionId);
        const entry = { session: c.sessionId, until, permanent: !timed, blocks: (own?.blocks || 0) + 1, by, reason: reason || "Blocked by the team" };
        if (own) Object.assign(own, entry);
        else block.sessions.push(entry);
      }
      block.markModified("sessions");
      await block.save();
    }
    await Chat.updateMany(chatsOf(key), { $set: { blocked: true } });
    res.status(200).json(ApiResponse.ok(timed ? `Visitor blocked for ${Math.round(hours)} hours` : "Visitor blocked", null));
    return;
  }
  const ip = isIp(key) ? key : String((await Chat.findOne(chatsOf(key)).sort({ updatedAt: -1 }).select("visitor.ip").lean<any>())?.visitor?.ip || "");
  if (!ip) throw ApiError.notFound("No chats from this visitor");
  await ChatBlock.findOneAndUpdate(
    { ip },
    { $set: { blockedUntil: until, manual: true, blockedBy: await adminName(req), reason: reason || undefined } },
    { upsert: true }
  );
  await Chat.updateMany({ "visitor.ip": ip }, { $set: { blocked: true } });
  res.status(200).json(ApiResponse.ok(timed ? `Blocked ${ip} for ${Math.round(hours)} hours` : `Blocked ${ip}`, null));
});

// POST /api/admin/chats/visitors/:key/unblock { scope? } — Organic Mitra answers this visitor again; with scope "ip" (or an IP
// as the key) the whole IP's block is lifted (warnings reset)
export const unblockVisitor = asyncHandler(async (req: Request, res: Response) => {
  const key = keyParam(req);
  if (!isIp(key) && req.body?.scope !== "ip") {
    const chats = await Chat.find(chatsOf(key)).select("sessionId visitor.ip").lean<any[]>();
    const ids = chats.map((c) => String(c.sessionId));
    for (const block of await ChatBlock.find({ ip: { $in: [...new Set(chats.map((c) => String(c.visitor?.ip || "")))] } })) {
      const b: any = block;
      b.sessions = (b.sessions || []).filter((s: any) => !ids.includes(s.session));
      // (a block from before 24 Nov 2026, on one of their chats)
      if (!b.sessions.length && !b.manual && ids.includes(b.strikeSession)) b.blockedUntil = undefined;
      if (!b.sessions.length && !b.manual && !b.blockedUntil) await b.deleteOne();
      else await b.save();
    }
    await Chat.updateMany({ ...chatsOf(key), blocked: true }, { $set: { unblockedAt: new Date() } }, { timestamps: false });
    await Chat.updateMany(chatsOf(key), { $set: { blocked: false } });
    res.status(200).json(ApiResponse.ok("Visitor unblocked", null));
    return;
  }
  const ip = isIp(key) ? key : String((await Chat.findOne(chatsOf(key)).sort({ updatedAt: -1 }).select("visitor.ip").lean<any>())?.visitor?.ip || "");
  await ChatBlock.deleteOne({ ip });
  // (the chats that were blocked: Organic Mitra reminds them politely, once, when they write again — chat.controller)
  await Chat.updateMany({ "visitor.ip": ip, blocked: true }, { $set: { unblockedAt: new Date() } }, { timestamps: false });
  await Chat.updateMany({ "visitor.ip": ip }, { $set: { blocked: false } });
  res.status(200).json(ApiResponse.ok(`Unblocked ${ip}`, null));
});

// POST /api/admin/chats/visitors/:key/close — close the visitor's open chats; their next message starts a new one
export const closeVisitorChats = asyncHandler(async (req: Request, res: Response) => {
  const key = keyParam(req);
  const result = await Chat.updateMany(
    { ...chatsOf(key), closed: { $ne: true } },
    { $set: { closed: true, closedAt: new Date(), closedBy: await adminName(req) } }
  );
  res.status(200).json(ApiResponse.ok("Chat closed", { closed: result.modifiedCount }));
});

/** This visitor's chats, by session: the website's chat open on one of them starts afresh once they are gone (chat.removed) */
const sessionsOf = async (key: string) => (await Chat.find(chatsOf(key)).select("sessionId").lean<any[]>()).map((c) => c.sessionId as string);

// POST /api/admin/chats/visitors/:key/clear?scope=last|all — empty the latest chat, or every chat (the visitor stays listed)
export const clearVisitorChats = asyncHandler(async (req: Request, res: Response) => {
  const key = keyParam(req);
  const set = { $set: { messages: [], clearedAt: new Date(), clearedBy: await adminName(req) } };
  if (req.query.scope === "last") {
    const latest = await Chat.findOne(chatsOf(key)).sort({ updatedAt: -1 }).select("_id sessionId").lean<any>();
    if (!latest) throw ApiError.notFound("No chats from this visitor");
    markRemoved([latest.sessionId]);
    await Chat.updateOne({ _id: latest._id }, set);
    res.status(200).json(ApiResponse.ok("Chat cleared", { cleared: 1 }));
    return;
  }
  markRemoved(await sessionsOf(key));
  const result = await Chat.updateMany(chatsOf(key), set);
  res.status(200).json(ApiResponse.ok("Chats cleared", { cleared: result.modifiedCount }));
});

// DELETE /api/admin/chats/visitors/:key/history?scope=last|all — delete the latest chat, or every chat
export const deleteVisitorHistory = asyncHandler(async (req: Request, res: Response) => {
  const key = keyParam(req);
  if (req.query.scope === "last") {
    const latest = await Chat.findOne(chatsOf(key)).sort({ updatedAt: -1 }).select("_id sessionId").lean<any>();
    if (!latest) throw ApiError.notFound("No chats from this visitor");
    markRemoved([latest.sessionId]);
    await Chat.deleteOne({ _id: latest._id });
    res.status(200).json(ApiResponse.ok("Last chat deleted", { deleted: 1 }));
    return;
  }
  markRemoved(await sessionsOf(key));
  const result = await Chat.deleteMany(chatsOf(key));
  res.status(200).json(ApiResponse.ok("Chat history deleted", { deleted: result.deletedCount }));
});

// POST /api/admin/chats/visitors/delete { keys } — every chat of the visitors ticked in the list, at once (25 Nov 2026;
// `ips` from an admin page older than 5 Dec 2026: everyone on those IPs)
export const deleteVisitors = asyncHandler(async (req: Request, res: Response) => {
  const raw = Array.isArray(req.body?.keys) ? req.body.keys : Array.isArray(req.body?.ips) ? req.body.ips : [];
  const keys = [...new Set(raw.map((k: unknown) => String(k || "").trim()))].filter((k): k is string => Boolean(k) && (k as string).length <= 80);
  if (!keys.length) throw ApiError.badRequest("No visitors chosen");
  if (keys.length > 500) throw ApiError.badRequest("At most 500 visitors at a time");
  const ips = keys.filter(isIp);
  const visitors = keys.filter((k) => !isIp(k));
  const filter = { $or: [{ "visitor.ip": { $in: ips } }, { "visitor.browser": { $in: visitors } }, { sessionId: { $in: visitors } }] };
  const sessions = (await Chat.find(filter).select("sessionId").lean<any[]>()).map((c) => c.sessionId as string);
  markRemoved(sessions);
  const result = await Chat.deleteMany(filter);
  res.status(200).json(ApiResponse.ok("Visitors deleted", { visitors: keys.length, deleted: result.deletedCount }));
});

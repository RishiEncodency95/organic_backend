/*
 * Cartesia Keys (admin → AI Chatbot, 28 Nov 2026): the Cartesia accounts lined up for Organic Mitra's voice, each recharged by
 * the team. The first in the line with credits speaks. The moment Cartesia says its credits are used up (or refuses its
 * key), the next one says that same line and speaks from then on (chat.voice's cartesiaOpen); and every few minutes the
 * one speaking is checked by its Admin key, so the switch comes before a line fails. Its credits back (a recharge, a new
 * month) and it is in the line again. With none listed, the key in Service Keys & Credits (or the .env) speaks, as before.
 */
import { env } from "../../config/env";
import { logger } from "../../utils/logger";
import { CartesiaAccount } from "../../models/chat/CartesiaAccount.model";
import { unseal } from "../calling/calling.secrets";

export type PoolAccount = { id: string; name: string; apiKey: string; adminKey: string; usedUp: boolean; refused: boolean };

let accounts: PoolAccount[] = [];
const listeners: (() => void)[] = [];
/** Told when the account speaking changes (Service Keys puts its keys in env.CARTESIA_API_KEY / CARTESIA_ADMIN_KEY) */
export const onCartesiaChange = (fn: () => void) => {
  listeners.push(fn);
};
const changed = () => listeners.forEach((fn) => fn());

/** India's month: "2026-11" */
export const monthNow = () => new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" }).slice(0, 7);
/** Used up this month (an account used up last month is tried again: its credits may be back) */
export const usedUpNow = (at?: Date | string | null) => Boolean(at) && new Date(at as Date).toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" }).slice(0, 7) === monthNow();

/** Fewer credits left than this (about a reply): the next account takes over */
export const LOW_CREDITS = 300;

/** The account speaking now: the first in the line with credits; null with none listed, or all used up */
export const cartesiaInUse = (): PoolAccount | null => accounts.find((a) => !a.usedUp && !a.refused) || null;

/** The list from the database (at start, every minute, and after a change in the admin) */
export const loadCartesiaPool = async () => {
  try {
    const docs = await CartesiaAccount.find({}).sort({ order: 1, createdAt: 1 }).lean<any[]>();
    const before = cartesiaInUse()?.id;
    accounts = docs.flatMap((d) => {
      try {
        return [
          {
            id: String(d._id),
            name: String(d.name || ""),
            apiKey: unseal(String(d.apiKey)),
            adminKey: d.adminKey ? unseal(String(d.adminKey)) : "",
            usedUp: usedUpNow(d.usedUpAt),
            refused: Boolean(d.refused),
          },
        ];
      } catch (error: any) {
        logger.warn(`Cartesia Keys: "${d.name}"'s key couldn't be read: ${error?.message}`);
        return [];
      }
    });
    const now = cartesiaInUse();
    if (before !== now?.id && now) logger.info(`Cartesia Keys: "${now.name}" speaks`);
    changed();
  } catch (error: any) {
    logger.warn(`Cartesia Keys could not be read: ${error?.message}`);
  }
};

/** Its credits ran out, or Cartesia refused its key: the next account speaks from now on (returned; null: none left) */
export const cartesiaUsedUp = (id: string, why: string, refused = false): PoolAccount | null => {
  const a = accounts.find((x) => x.id === id);
  if (!a || a.usedUp || a.refused) return cartesiaInUse();
  if (refused) a.refused = true;
  else a.usedUp = true;
  void CartesiaAccount.updateOne({ _id: id }, { $set: refused ? { refused: true, usedUpWhy: why } : { usedUpAt: new Date(), usedUpWhy: why } }).catch(() => {});
  const next = cartesiaInUse();
  logger.warn(`Cartesia Keys: "${a.name}" ${refused ? "refused" : "used up"} (${why}) — ${next ? `"${next.name}" speaks now` : "no account left with credits"}`);
  changed();
  return next;
};

/** Its credits are back (Cartesia's balance after a recharge): in the line again */
export const cartesiaBack = (id: string) => {
  const a = accounts.find((x) => x.id === id);
  if (a) a.usedUp = false;
  void CartesiaAccount.updateOne({ _id: id }, { $set: { usedUpAt: null, usedUpWhy: "" } }).catch(() => {});
  changed();
};

/** What it said, counted for its month (the table's "used" for an account without an Admin key) */
export const cartesiaSpent = (id: string, chars: number) => {
  void CartesiaAccount.updateOne({ _id: id }, { $inc: { [`spent.${monthNow()}`]: chars } }).catch(() => {});
};

/** Cartesia's answer says the account's credits are used up */
export const creditsGone = (status: number, body: string) => status === 402 || (status >= 400 && status < 500 && /credit|quota|insufficient|payment|billing/i.test(body));

/** Credits left, read with an Admin key (GET /balance → remaining_credits, its Subscription page's number); null: not read */
export const cartesiaBalance = async (adminKey: string): Promise<number | null> => {
  const r = await fetch(`${env.CARTESIA_BASE_URL}/balance`, {
    headers: { Authorization: `Bearer ${adminKey}`, "Cartesia-Version": env.CARTESIA_VERSION },
    signal: AbortSignal.timeout(15_000),
  });
  if (!r.ok) return null;
  const body = (await r.json().catch(() => ({}))) as { remaining_credits?: unknown };
  const n = Number(body.remaining_credits);
  return body.remaining_credits === undefined || !Number.isFinite(n) ? null : n;
};

/* The account speaking, checked by its Admin key at most every 3 minutes (from the minute's refresh): too little left
   for a reply, and the next takes over before a line fails */
let watchedAt = 0;
export const watchCartesia = async () => {
  const a = cartesiaInUse();
  if (!a?.adminKey || Date.now() - watchedAt < 3 * 60_000) return;
  watchedAt = Date.now();
  try {
    const left = await cartesiaBalance(a.adminKey);
    if (left === null) return;
    await CartesiaAccount.updateOne({ _id: a.id }, { $set: { balance: { left, at: new Date() } } });
    if (left < LOW_CREDITS) cartesiaUsedUp(a.id, `${Math.max(0, Math.round(left))} credits left`);
  } catch (error: any) {
    logger.warn(`Cartesia Keys: "${a.name}"'s balance not read: ${error?.message}`);
  }
};

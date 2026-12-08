/*
 * Rupees for costs billed in US dollars (Plivo, OpenAI, Deepgram…): the admin shows rupees at the day's rate, from
 * open.er-api.com (free, no key), kept for 12 hours. Without it: the last rate fetched, else USD_INR_RATE in the .env,
 * else 88. Each call keeps the rate of its own day (PhoneCall.cost.rate), so old calls don't change with the rate.
 */
import { logger } from "../utils/logger";

const RATE_URL = "https://open.er-api.com/v6/latest/USD";
const KEEP_MS = 12 * 60 * 60 * 1000;
const FALLBACK = 88;

let known: { rate: number; at: number } | null = null;
let asking: Promise<number> | null = null;

const configured = () => {
  const rate = Number(process.env.USD_INR_RATE);
  return rate > 1 ? rate : FALLBACK;
};

/** ₹ for one US dollar today */
export const usdToInr = async (): Promise<number> => {
  if (known && Date.now() - known.at < KEEP_MS) return known.rate;
  asking ||= fetch(RATE_URL, { signal: AbortSignal.timeout(8000) })
    .then((res) => res.json() as Promise<{ rates?: { INR?: number } }>)
    .then((data) => {
      const rate = Number(data?.rates?.INR);
      if (!(rate > 1)) throw new Error("no INR rate in the answer");
      known = { rate, at: Date.now() };
      return rate;
    })
    .catch((error) => {
      logger.warn(`USD → INR rate not fetched (${error?.message}); using ${known?.rate || configured()}`);
      return known?.rate || configured();
    })
    .finally(() => {
      asking = null;
    });
  return asking;
};

/** Rupees, to the paisa */
export const inr = (usd: number, rate: number) => Math.round(usd * rate * 100) / 100;

/** A call's cost as saved: Plivo's dollars and the rupees at today's rate */
export const costOf = async (usd: number) => {
  const rate = await usdToInr();
  return { amount: usd, currency: "USD", inr: inr(usd, rate), rate };
};

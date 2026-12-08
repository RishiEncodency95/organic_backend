/*
 * The API keys of Organic Mitra's voice services — Deepgram (hears), Sarvam (writes down, speaks), ElevenLabs (speaks) — saved
 * from the admin (Service Keys & Credits) and put in place of the .env's while the server runs: every part that reads
 * env.DEEPGRAM_API_KEY / SARVAM_API_KEY / ELEVENLABS_API_KEY uses the saved one at once, with nothing else changed.
 * Removed from the admin: the .env's again. Read at start and every minute (another server may have saved one).
 */
import { env } from "../../config/env";
import { logger } from "../../utils/logger";
import { ServiceKeys } from "../../models/chat/ServiceKeys.model";
import { masked, seal, unseal } from "../calling/calling.secrets";
import { cartesiaInUse, onCartesiaChange } from "./cartesiaPool";

// (cartesiaAdmin: Cartesia's Admin key, only to read its credits — shown on Cartesia's card, not a card of its own)
export const PROVIDERS = ["deepgram", "sarvam", "elevenlabs", "cartesia", "cartesiaAdmin"] as const;
export type KeyProvider = (typeof PROVIDERS)[number];
const VAR = {
  deepgram: "DEEPGRAM_API_KEY",
  sarvam: "SARVAM_API_KEY",
  elevenlabs: "ELEVENLABS_API_KEY",
  cartesia: "CARTESIA_API_KEY",
  cartesiaAdmin: "CARTESIA_ADMIN_KEY",
} as const;

// The .env's keys, as the server started with them
const ORIGINAL: Record<KeyProvider, string> = {
  deepgram: env.DEEPGRAM_API_KEY || "",
  sarvam: env.SARVAM_API_KEY || "",
  elevenlabs: env.ELEVENLABS_API_KEY || "",
  cartesia: env.CARTESIA_API_KEY || "",
  cartesiaAdmin: env.CARTESIA_ADMIN_KEY || "",
};
const fromAdmin: Partial<Record<KeyProvider, string>> = {};

/* Cartesia (28 Nov 2026): the account speaking from the Cartesia Keys list, when there is one with credits; else the
   key saved here, else the .env's */
const CARTESIA = ["cartesia", "cartesiaAdmin"] as const;
const cartesiaKey = (p: (typeof CARTESIA)[number]) => {
  const listed = cartesiaInUse();
  if (listed) return p === "cartesia" ? listed.apiKey : listed.adminKey;
  return fromAdmin[p] || ORIGINAL[p];
};
const applyCartesia = () => {
  for (const p of CARTESIA) (env as Record<string, unknown>)[VAR[p]] = cartesiaKey(p) || undefined;
};
onCartesiaChange(applyCartesia);

const apply = (saved: Record<string, unknown>) => {
  for (const p of PROVIDERS) {
    let key = "";
    try {
      key = typeof saved[p] === "string" && saved[p] ? unseal(String(saved[p])) : "";
    } catch (error: any) {
      logger.warn(`Service keys: the ${p} key saved in the admin couldn't be read: ${error?.message}`);
    }
    fromAdmin[p] = key;
    (env as Record<string, unknown>)[VAR[p]] = key || ORIGINAL[p] || undefined;
  }
  applyCartesia();
};

export const loadServiceKeys = async () => {
  try {
    const doc = await ServiceKeys.findOne({ key: "main" }).lean<{ keys?: Record<string, unknown> } | null>();
    apply(doc?.keys || {});
  } catch (error: any) {
    logger.warn(`Service keys could not be read: ${error?.message}`);
  }
};

/** A provider's key in use: from the Cartesia Keys list, saved in the admin, the .env's, or none — only its last letters */
export const keyInfo = (p: KeyProvider) => {
  const inUse = String((env as Record<string, unknown>)[VAR[p]] || "");
  const listed = (p === "cartesia" || p === "cartesiaAdmin") && cartesiaInUse();
  return {
    source: (listed && inUse ? "list" : fromAdmin[p] ? "admin" : inUse ? "env" : "none") as "list" | "admin" | "env" | "none",
    masked: masked(inUse),
    ...(listed ? { account: listed.name } : {}),
  };
};
export const keyOf = (p: KeyProvider) => String((env as Record<string, unknown>)[VAR[p]] || "");

/** Saves a key from the admin ("" removes it: the .env's again) and puts it in place at once */
export const saveServiceKey = async (p: KeyProvider, key: string, by: string) => {
  const doc = await ServiceKeys.findOneAndUpdate(
    { key: "main" },
    key ? { $set: { [`keys.${p}`]: seal(key), updatedBy: by } } : { $unset: { [`keys.${p}`]: "" }, $set: { updatedBy: by } },
    { upsert: true, returnDocument: "after" }
  ).lean<{ keys?: Record<string, unknown> }>();
  apply(doc?.keys || {});
  logger.info(`Service keys: ${p} ${key ? `key saved in the admin (${masked(key)})` : "key removed from the admin (the .env's is used)"} by ${by}`);
};

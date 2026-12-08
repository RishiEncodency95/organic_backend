/*
 * AI Calling — telephony accounts and numbers (admin → AI Calling → Telephony). Plivo works end to end; the other
 * providers can be saved (their fields are the ones each needs) and are marked "coming soon" until they are wired up.
 * When nothing is saved here, the server's PLIVO_* settings are used.
 */
import mongoose from "mongoose";
import { env } from "../../config/env";
import { ApiError } from "../../utils/ApiError";
import { CallNumber, TelephonyConfig, TELEPHONY_PROVIDERS, type TelephonyProvider } from "../../models/calling/Telephony.model";
import { checkAccount, createApplication, envPlivo, linkNumber, publicUrl, rentedNumbers, updateApplication, type PlivoAccount } from "./calling.plivo";
import { masked, seal, unseal } from "./calling.secrets";

type Field = { key: string; label: string; secret?: boolean; required?: boolean; placeholder?: string; help?: string; textarea?: boolean };
type ProviderSpec = { label: string; ready: boolean; docs?: string; fields: Field[] };

export const PROVIDERS: Record<TelephonyProvider, ProviderSpec> = {
  plivo: {
    label: "Plivo",
    ready: true,
    docs: "https://www.plivo.com/docs/voice/",
    fields: [
      { key: "authId", label: "Auth ID", required: true, placeholder: "MAXXXXXXXXXXXXXXXXXX" },
      { key: "authToken", label: "Auth Token", secret: true, required: true },
      { key: "applicationId", label: "Application ID (optional)", help: "Leave blank: one is created for you when you set up incoming calls on a number." },
    ],
  },
  twilio: {
    label: "Twilio",
    ready: false,
    docs: "https://www.twilio.com/docs/voice",
    fields: [
      { key: "accountSid", label: "Account SID", required: true, placeholder: "ACxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx" },
      { key: "authToken", label: "Auth Token", secret: true, required: true },
    ],
  },
  exotel: {
    label: "Exotel",
    ready: false,
    docs: "https://developer.exotel.com/",
    fields: [
      { key: "accountSid", label: "Account SID", required: true },
      { key: "apiKey", label: "API Key", required: true },
      { key: "apiToken", label: "API Token", secret: true, required: true },
      { key: "subdomain", label: "Subdomain", placeholder: "api.in.exotel.com" },
    ],
  },
  vonage: {
    label: "Vonage",
    ready: false,
    docs: "https://developer.vonage.com/en/voice/voice-api/overview",
    fields: [
      { key: "apiKey", label: "API Key", required: true },
      { key: "apiSecret", label: "API Secret", secret: true, required: true },
      { key: "applicationId", label: "Application ID" },
      { key: "privateKey", label: "Private Key", secret: true, textarea: true },
    ],
  },
  telnyx: {
    label: "Telnyx",
    ready: false,
    docs: "https://developers.telnyx.com/docs/voice",
    fields: [
      { key: "apiKey", label: "API Key", secret: true, required: true },
      { key: "connectionId", label: "Connection ID", required: true },
    ],
  },
  asterisk_ari: {
    label: "Asterisk ARI",
    ready: false,
    docs: "https://docs.asterisk.org/Configuration/Interfaces/Asterisk-REST-Interface-ARI/",
    fields: [
      { key: "baseUrl", label: "ARI base URL", required: true, placeholder: "http://asterisk.example.com:8088" },
      { key: "username", label: "ARI username", required: true, help: "Matches the section name in ari.conf." },
      { key: "password", label: "ARI password", secret: true, required: true },
      { key: "appName", label: "Stasis application name", placeholder: "bharat-organic-expo" },
      { key: "websocketName", label: "websocket_client.conf connection name", help: "Used for externalMedia." },
      {
        key: "dialString",
        label: "Dial string",
        placeholder: "PJSIP/{number}",
        help: "{number} is replaced with the number being called, e.g. PJSIP/{number}@my-trunk or Local/{number}@from-internal.",
      },
    ],
  },
};

export const providerList = () => TELEPHONY_PROVIDERS.map((id) => ({ id, ...PROVIDERS[id] }));

/** "+918031931931" from any way of writing it ("08031931931", "918031931931", "+91 80 3193 1931") */
export const e164 = (raw: string) => {
  const digits = String(raw || "").replace(/\D/g, "");
  if (!digits) return "";
  if (digits.length === 10) return `+91${digits}`;
  if (digits.length === 11 && digits.startsWith("0")) return `+91${digits.slice(1)}`;
  return `+${digits}`;
};

/** The URLs Plivo calls for this configuration (its id lets the webhook check the right account's signature) */
export const webhookUrls = (configId?: string) => {
  const q = configId ? `?cfg=${configId}` : "";
  return {
    answer: `${publicUrl()}/api/calling/plivo/answer${q}`,
    hangup: `${publicUrl()}/api/calling/plivo/hangup${q}`,
    recording: `${publicUrl()}/api/calling/plivo/recording${q}`,
  };
};

const plivoOf = (config: any): PlivoAccount => ({ authId: String(config.settings?.authId || ""), authToken: unseal(String(config.secrets?.authToken || "")) });

/** The Plivo account for a call: a configuration (by id, else the default one), else the server's settings */
export const resolvePlivo = async (configId?: string): Promise<{ account: PlivoAccount; configId?: string; applicationId?: string } | null> => {
  const config =
    configId && mongoose.isValidObjectId(configId)
      ? await TelephonyConfig.findOne({ _id: configId, provider: "plivo", active: true }).lean<any>()
      : await TelephonyConfig.findOne({ provider: "plivo", active: true }).sort({ isDefault: -1, createdAt: 1 }).lean<any>();
  if (config) return { account: plivoOf(config), configId: String(config._id), applicationId: config.settings?.applicationId || undefined };
  const fromEnv = envPlivo();
  return fromEnv ? { account: fromEnv } : null;
};

/** Whether calls can go through: a public address, and a Plivo account (saved here or on the server) */
export const telephonyReady = async () => Boolean(publicUrl() && (await resolvePlivo()));

/** The number an outgoing call shows: the one chosen, the configuration's default caller, or the server's PLIVO_NUMBER */
export const callerNumber = async (configId?: string, numberId?: string) => {
  if (numberId && mongoose.isValidObjectId(numberId)) {
    const n = await CallNumber.findOne({ _id: numberId, active: true }).lean<any>();
    if (n) return { number: n.number as string, numberId: String(n._id), configId: String(n.configId) };
  }
  if (configId) {
    const n = await CallNumber.findOne({ configId, active: true }).sort({ isDefaultCaller: -1, createdAt: 1 }).lean<any>();
    if (n) return { number: n.number as string, numberId: String(n._id), configId };
  }
  return env.PLIVO_NUMBER ? { number: e164(env.PLIVO_NUMBER), numberId: undefined, configId } : null;
};

/** The saved number a call came in on (it decides the agent that answers) */
export const numberFor = async (to: string) => {
  const number = e164(to);
  return number ? CallNumber.findOne({ number, active: true }).lean<any>() : null;
};

/* ── Admin: configurations ── */

const view = (c: any, numbers: any[] = []) => {
  const spec = PROVIDERS[c.provider as TelephonyProvider];
  const fields: Record<string, string> = {};
  for (const f of spec?.fields || []) fields[f.key] = f.secret ? masked(unseal(String(c.secrets?.[f.key] || ""))) : String(c.settings?.[f.key] || "");
  return {
    _id: String(c._id),
    name: c.name,
    provider: c.provider,
    providerLabel: spec?.label || c.provider,
    ready: Boolean(spec?.ready),
    fields,
    isDefault: Boolean(c.isDefault),
    active: c.active !== false,
    urls: publicUrl() ? webhookUrls(String(c._id)) : null,
    numbers: numbers.map((n) => ({
      _id: String(n._id),
      number: n.number,
      country: n.country,
      label: n.label || "",
      inboundAgentId: n.inboundAgentId ? String(n.inboundAgentId) : null,
      isDefaultCaller: Boolean(n.isDefaultCaller),
      active: n.active !== false,
      linked: Boolean(n.linked),
    })),
    createdAt: c.createdAt,
    updatedAt: c.updatedAt,
  };
};

export const listConfigs = async () => {
  const [configs, numbers] = await Promise.all([TelephonyConfig.find().sort({ isDefault: -1, createdAt: 1 }).lean<any[]>(), CallNumber.find().lean<any[]>()]);
  return {
    configs: configs.map((c) => view(c, numbers.filter((n) => String(n.configId) === String(c._id)))),
    // The server's own Plivo settings, used when nothing is saved here
    server: env.PLIVO_AUTH_ID ? { provider: "plivo", authId: masked(env.PLIVO_AUTH_ID), number: env.PLIVO_NUMBER || null } : null,
  };
};

export const getConfig = async (id: string) => {
  if (!mongoose.isValidObjectId(id)) throw ApiError.notFound("Configuration not found");
  const config = await TelephonyConfig.findById(id).lean<any>();
  if (!config) throw ApiError.notFound("Configuration not found");
  return view(config, await CallNumber.find({ configId: id }).sort({ createdAt: 1 }).lean<any[]>());
};

/** Creates or updates a configuration; a secret left blank on an update keeps the saved one */
export const saveConfig = async (o: { id?: string; name: string; provider: string; values: Record<string, unknown>; isDefault?: boolean; active?: boolean }, by: string) => {
  const provider = o.provider as TelephonyProvider;
  const spec = PROVIDERS[provider];
  if (!spec) throw ApiError.badRequest("Choose a provider");
  const name = String(o.name || "").trim();
  if (!name) throw ApiError.badRequest("Give the configuration a name");
  const existing = o.id ? await TelephonyConfig.findById(o.id).lean<any>() : null;
  if (o.id && !existing) throw ApiError.notFound("Configuration not found");
  if (existing && existing.provider !== provider) throw ApiError.badRequest("The provider can't be changed; add a new configuration instead");

  const settings: Record<string, string> = { ...(existing?.settings || {}) };
  const secrets: Record<string, string> = { ...(existing?.secrets || {}) };
  for (const f of spec.fields) {
    const value = String(o.values?.[f.key] ?? "").trim();
    if (f.secret) {
      if (value && !/^\*+.{0,4}$/.test(value)) secrets[f.key] = seal(value);
      if (f.required && !secrets[f.key]) throw ApiError.badRequest(`${f.label} is required`);
    } else {
      settings[f.key] = value;
      if (f.required && !value) throw ApiError.badRequest(`${f.label} is required`);
    }
  }
  if (provider === "plivo") await checkAccount({ authId: settings.authId, authToken: unseal(secrets.authToken) }).catch((e) => Promise.reject(ApiError.badRequest(e.message)));

  const fields = { name, provider, settings, secrets, active: o.active !== false, updatedBy: by };
  const saved = existing
    ? await TelephonyConfig.findByIdAndUpdate(existing._id, { $set: fields }, { returnDocument: "after" }).lean<any>()
    : await TelephonyConfig.create({ ...fields, createdBy: by, isDefault: !(await TelephonyConfig.exists({ isDefault: true })) });
  if (o.isDefault) await setDefaultConfig(String((saved as any)._id));
  // A new Plivo account: its numbers are added at once (the first becomes the default caller)
  if (!existing && provider === "plivo") await importPlivoNumbers(String((saved as any)._id)).catch(() => undefined);
  return getConfig(String((saved as any)._id));
};

export const setDefaultConfig = async (id: string) => {
  if (!mongoose.isValidObjectId(id) || !(await TelephonyConfig.exists({ _id: id }))) throw ApiError.notFound("Configuration not found");
  await TelephonyConfig.updateMany({ _id: { $ne: id } }, { $set: { isDefault: false } });
  await TelephonyConfig.updateOne({ _id: id }, { $set: { isDefault: true } });
};

export const deleteConfig = async (id: string) => {
  if (!mongoose.isValidObjectId(id)) throw ApiError.notFound("Configuration not found");
  await CallNumber.deleteMany({ configId: id });
  await TelephonyConfig.deleteOne({ _id: id });
};

/* ── Admin: numbers ── */

export const allNumbers = async () =>
  (await CallNumber.find({ active: true }).sort({ createdAt: 1 }).lean<any[]>()).map((n) => ({
    _id: String(n._id),
    number: n.number,
    label: n.label || "",
    configId: String(n.configId),
    inboundAgentId: n.inboundAgentId ? String(n.inboundAgentId) : null,
    isDefaultCaller: Boolean(n.isDefaultCaller),
  }));

type NumberInput = { number?: string; country?: string; label?: string; inboundAgentId?: string | null; isDefaultCaller?: boolean; active?: boolean };

const numberFields = (o: NumberInput) => ({
  ...(o.country !== undefined ? { country: String(o.country || "IN").toUpperCase().slice(0, 2) } : {}),
  ...(o.label !== undefined ? { label: String(o.label || "").trim().slice(0, 60) } : {}),
  ...(o.inboundAgentId !== undefined ? { inboundAgentId: o.inboundAgentId && mongoose.isValidObjectId(o.inboundAgentId) ? o.inboundAgentId : null } : {}),
  ...(o.isDefaultCaller !== undefined ? { isDefaultCaller: Boolean(o.isDefaultCaller) } : {}),
  ...(o.active !== undefined ? { active: Boolean(o.active) } : {}),
});

export const addNumber = async (configId: string, o: NumberInput) => {
  if (!mongoose.isValidObjectId(configId) || !(await TelephonyConfig.exists({ _id: configId }))) throw ApiError.notFound("Configuration not found");
  const number = e164(String(o.number || ""));
  if (!/^\+\d{8,15}$/.test(number)) throw ApiError.badRequest("Enter the number with its country code, e.g. +918031931931");
  if (await CallNumber.exists({ number })) throw ApiError.badRequest("This number is already added");
  const first = !(await CallNumber.exists({ configId }));
  const doc = await CallNumber.create({ configId, number, ...numberFields({ country: "IN", ...o, isDefaultCaller: o.isDefaultCaller ?? first }) });
  if (doc.isDefaultCaller) await CallNumber.updateMany({ configId, _id: { $ne: doc._id } }, { $set: { isDefaultCaller: false } });
  return getConfig(configId);
};

export const updateNumber = async (id: string, o: NumberInput) => {
  if (!mongoose.isValidObjectId(id)) throw ApiError.notFound("Number not found");
  const doc = await CallNumber.findByIdAndUpdate(id, { $set: numberFields(o) }, { returnDocument: "after" }).lean<any>();
  if (!doc) throw ApiError.notFound("Number not found");
  if (o.isDefaultCaller) await CallNumber.updateMany({ configId: doc.configId, _id: { $ne: doc._id } }, { $set: { isDefaultCaller: false } });
  return getConfig(String(doc.configId));
};

export const deleteNumber = async (id: string) => {
  if (!mongoose.isValidObjectId(id)) throw ApiError.notFound("Number not found");
  const doc = await CallNumber.findByIdAndDelete(id).lean<any>();
  if (!doc) throw ApiError.notFound("Number not found");
  return getConfig(String(doc.configId));
};

/** Adds the numbers rented on the Plivo account that aren't here yet */
export const importPlivoNumbers = async (configId: string) => {
  const config = mongoose.isValidObjectId(configId) ? await TelephonyConfig.findById(configId).lean<any>() : null;
  if (!config || config.provider !== "plivo") throw ApiError.badRequest("Only a Plivo configuration can import its numbers");
  for (const n of await rentedNumbers(plivoOf(config)).catch((e) => Promise.reject(ApiError.badRequest(e.message)))) {
    if (!(await CallNumber.exists({ number: n.number }))) await CallNumber.create({ configId, number: n.number, country: n.country || "IN" });
  }
  // No default caller yet: the first number is
  if (!(await CallNumber.exists({ configId, isDefaultCaller: true }))) {
    const first = await CallNumber.findOne({ configId }).sort({ createdAt: 1 }).select({ _id: 1 }).lean<any>();
    if (first) await CallNumber.updateOne({ _id: first._id }, { $set: { isDefaultCaller: true } });
  }
  return getConfig(configId);
};

/**
 * Incoming calls on a number come to this backend: the configuration's Plivo application (created the first time)
 * answers here, and the number is linked to it. This moves the number away from any other system using it.
 */
export const connectIncoming = async (numberId: string) => {
  if (!publicUrl()) throw ApiError.badRequest("CALLING_PUBLIC_URL isn't set on the server");
  const number = mongoose.isValidObjectId(numberId) ? await CallNumber.findById(numberId).lean<any>() : null;
  if (!number) throw ApiError.notFound("Number not found");
  const config = await TelephonyConfig.findById(number.configId).lean<any>();
  if (!config || config.provider !== "plivo") throw ApiError.badRequest("Incoming calls can be set up for Plivo numbers only (for now)");
  const account = plivoOf(config);
  const urls = webhookUrls(String(config._id));
  let appId = String(config.settings?.applicationId || "");
  try {
    if (appId) await updateApplication(account, appId, { answerUrl: urls.answer, hangupUrl: urls.hangup });
    else {
      appId = await createApplication(account, { name: `bharat-organic-expo-calls-${String(config._id).slice(-6)}`, answerUrl: urls.answer, hangupUrl: urls.hangup });
      await TelephonyConfig.updateOne({ _id: config._id }, { $set: { "settings.applicationId": appId } });
    }
    await linkNumber(account, number.number, appId);
  } catch (e: any) {
    throw ApiError.badRequest(e.message);
  }
  await CallNumber.updateOne({ _id: number._id }, { $set: { linked: true } });
  return getConfig(String(config._id));
};

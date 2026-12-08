/*
 * Plivo: the phone line for AI Calling. Its webhooks (a call answered, hung up, a recording ready) are checked with
 * the account's auth token (X-Plivo-Signature-V3), its XML starts the two-way audio stream, and its REST API places,
 * ends and records calls, and sets up the application that sends a number's calls here.
 * The account comes from admin → AI Calling → Telephony, or the server's PLIVO_* settings (calling.telephony).
 */
import { createHmac, timingSafeEqual } from "crypto";
import type { IncomingHttpHeaders } from "http";
import { env } from "../../config/env";
import { logger } from "../../utils/logger";

export type PlivoAccount = { authId: string; authToken: string };

/** The account in the server's settings (PLIVO_AUTH_ID / PLIVO_AUTH_TOKEN), if any */
export const envPlivo = (): PlivoAccount | null =>
  env.PLIVO_AUTH_ID && env.PLIVO_AUTH_TOKEN ? { authId: env.PLIVO_AUTH_ID, authToken: env.PLIVO_AUTH_TOKEN } : null;

/** This backend's public address, without a trailing slash ("https://…"), and its WebSocket form ("wss://…") */
export const publicUrl = () => String(env.CALLING_PUBLIC_URL || "").replace(/\/+$/, "");
export const publicWsUrl = () => publicUrl().replace(/^http/i, "ws");

/* ── Webhook signature (V3): HMAC-SHA256 of the URL Plivo called, its sorted POST params and the nonce ── */

type Params = Record<string, unknown>;

const queryMap = (query: string) => {
  const map: Record<string, string[]> = {};
  new URLSearchParams(query).forEach((value, key) => (map[key] ||= []).push(value));
  return map;
};

const sortedQuery = (params: Record<string, string[]>) =>
  Object.keys(params)
    .sort()
    .map((key) => [...params[key]].sort().map((value) => `${key}=${value}`).join("&"))
    .join("&");

const sortedParams = (params: Params): string =>
  Object.keys(params)
    .sort()
    .map((key) => {
      const value = params[key];
      if (Array.isArray(value)) return value.map(String).sort().map((item) => `${key}${item}`).join("");
      if (value && typeof value === "object") return `${key}${sortedParams(value as Params)}`;
      return `${key}${value ?? ""}`;
    })
    .join("");

const signedUrl = (url: string, params: Params) => {
  const parsed = new URL(url);
  let base = `${parsed.protocol}//${parsed.host}${parsed.pathname}`;
  const query = sortedQuery(queryMap(parsed.search.slice(1)));
  const hasParams = Object.keys(params).length > 0;
  if (query || hasParams) base += `?${query}`;
  if (query && hasParams) base += ".";
  return `${base}${sortedParams(params)}`;
};

/** Whether a webhook really comes from Plivo: `path` is the request's path with its query (req.originalUrl) */
export const fromPlivo = (path: string, params: Params, headers: IncomingHttpHeaders, authToken: string) => {
  const signature = String(headers["x-plivo-signature-v3"] || headers["x-plivo-signature-ma-v3"] || "");
  const nonce = String(headers["x-plivo-signature-v3-nonce"] || "");
  if (!authToken || !signature || !nonce || !publicUrl()) return false;
  const computed = createHmac("sha256", authToken).update(`${signedUrl(`${publicUrl()}${path}`, params)}.${nonce}`).digest();
  return signature.split(",").some((candidate) => {
    const given = Buffer.from(candidate.trim(), "base64");
    return given.length === computed.length && timingSafeEqual(given, computed);
  });
};

/* ── XML ── */

export const escapeXml = (text: string) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/**
 * A call handed to a person: their phone rings (showing our number), and `actionUrl` hears how it went. Not answered:
 * a short apology, and the team calls back.
 */
// musicUrl: an XML Plivo plays to the caller while the team's phone rings (Music while connecting), else the ring itself
// confirmUrl: the line the team member hears on picking up (press 1 to take the call: TEAM_PRESS_LINE)
export type TeamDial = { number: string; callerId: string; actionUrl: string; musicUrl?: string; confirmUrl?: string };

/* The team member picks up a transfer: a line asks them to press 1, and only then is the caller put through. Voicemail
   never presses it (5 Dec 2026: an iPhone that declines hands the call to Live Voicemail, which "answered" it — the
   caller heard "leave a voice message" and no one else was rung); its call ends, and the next one is rung. */
export const TEAM_PRESS_LINE = "नमस्ते, भारत ऑर्गेनिक एक्सपो से कॉल है। एक ग्राहक लाइन पर हैं। उनसे जुड़ने के लिए एक दबाइए।";
export const teamConfirmUrl = () => `${publicUrl()}/api/calling/plivo/team-confirm`;
/** What the team member hears for a plain transfer's <Dial confirmSound>: the line twice (only Speak / Wait / Play count there) */
export const teamConfirmXml = () =>
  `<?xml version="1.0" encoding="UTF-8"?>\n<Response>\n  <Speak language="hi-IN" voice="WOMAN">${escapeXml(TEAM_PRESS_LINE)}</Speak>\n  <Wait length="2"/>\n  <Speak language="hi-IN" voice="WOMAN">${escapeXml(TEAM_PRESS_LINE)}</Speak>\n</Response>`;
/** The confirm attributes of a team member's <Dial> (they press 1 to take the call, within 20 seconds of picking up;
    Plivo's own attribute names: a wrong one makes Plivo refuse the whole XML) */
export const confirmAttrs = (confirmUrl?: string) => (confirmUrl ? ` confirmSound="${escapeXml(confirmUrl)}" confirmKey="1" confirmTimeout="20"` : "");

/**
 * Answers the call with a two-way audio stream to `wsUrl`. With `team`, the team's number is dialled once the stream
 * ends without the call being hung up: her transfer (the stream is stopped), or her line lost (the caller isn't dropped).
 * Without, the call ends when the stream does.
 */
export const streamXml = (wsUrl: string, team?: TeamDial, noise?: { level: number }) =>
  `<?xml version="1.0" encoding="UTF-8"?>\n<Response>\n  <Stream bidirectional="true" keepCallAlive="true" contentType="audio/x-mulaw;rate=8000"${noise ? ` noiseCancellation="true" noiseCancellationLevel="${Math.round(noise.level)}"` : ""}>${escapeXml(wsUrl)}</Stream>${
    team
      ? `\n  <Dial callerId="${escapeXml(team.callerId)}" timeout="30" action="${escapeXml(team.actionUrl)}" method="POST" redirect="true"${
          team.musicUrl ? ` dialMusic="${escapeXml(team.musicUrl)}"` : ""
        }${confirmAttrs(team.confirmUrl)}>\n    <Number>${escapeXml(team.number)}</Number>\n  </Dial>`
      : ""
  }\n</Response>`;

/** When Organic Mitra can't take the call: a short line, then the call ends */
export const unavailableXml = (helpline: string) =>
  `<?xml version="1.0" encoding="UTF-8"?>\n<Response>\n  <Speak language="en-IN" voice="WOMAN">Sorry, we cannot take this call right now. Please call our helpline ${escapeXml(
    helpline.split("").join(" ")
  )}.</Speak>\n  <Hangup/>\n</Response>`;

/**
 * A call handed to the team with the agent staying on it: the caller joins a Multiparty Call (`name`); the team member
 * and the agent (an "ai-agent" participant on a WebSocket) are added to it by the API. The call ends when the caller
 * leaves. `statusUrl` hears what happens in it (who joined, who left).
 */
/* `waitMusicUrl` (Music while connecting): the call starts only when the agent joins, and until then the caller hears
   the music — there was silence for a few seconds between her line and her music (24 Nov 2026) */
export const conferenceXml = (name: string, statusUrl: string, waitMusicUrl?: string) =>
  `<?xml version="1.0" encoding="UTF-8"?>\n<Response>\n  <MultiPartyCall role="customer" maxParticipants="5" startMpcOnEnter="${waitMusicUrl ? "false" : "true"}" endMpcOnExit="true"${
    waitMusicUrl ? ` waitMusicUrl="${escapeXml(waitMusicUrl)}" waitMusicMethod="GET"` : ""
  } statusCallbackUrl="${escapeXml(statusUrl)}" statusCallbackMethod="POST" statusCallbackEvents="mpc-state-changes,participant-state-changes">${escapeXml(name)}</MultiPartyCall>\n</Response>`;

/** After a transfer: the team didn't pick up (they will call back: `said`, her line, else Plivo's voice says so), or the
    conversation with them is over */
export const afterTransferXml = (answered: boolean, said?: string) =>
  answered
    ? `<?xml version="1.0" encoding="UTF-8"?>\n<Response>\n  <Hangup/>\n</Response>`
    : `<?xml version="1.0" encoding="UTF-8"?>\n<Response>\n  ${said || `<Speak language="hi-IN" voice="WOMAN">${escapeXml(TEAM_BUSY_SPOKEN)}</Speak>`}\n  <Hangup/>\n</Response>`;

/* All seniors busy (a transfer not picked up): what the caller hears when Organic Mitra isn't on the call any more — said by
   Plivo's voice, so in plain words. (On a 3-way call Organic Mitra says it herself: calling.conference teamNotReached) */
export const TEAM_BUSY_SPOKEN =
  "माफ़ कीजिए, हमारे सभी अधिकारी अभी दूसरी कॉल पर व्यस्त हैं। आपका कॉल-बैक नोट कर लिया गया है — जैसे ही कोई अधिकारी उपलब्ध होंगे, वे आपको तुरंत कॉल करेंगे। धन्यवाद।";

/* ── REST API ── */

const api = async (account: PlivoAccount, method: "GET" | "POST" | "DELETE", path: string, body?: object) => {
  const auth = Buffer.from(`${account.authId}:${account.authToken}`).toString("base64");
  const res = await fetch(`https://api.plivo.com/v1/Account/${account.authId}${path}`, {
    method,
    headers: { Authorization: `Basic ${auth}`, "Content-Type": "application/json" },
    ...(body ? { body: JSON.stringify(body) } : {}),
    signal: AbortSignal.timeout(15000),
  });
  const text = await res.text();
  let data: any = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = text;
  }
  return { ok: res.ok, status: res.status, data };
};

const failure = (what: string, status: number, data: any) =>
  new Error(`${what} (${status}): ${typeof data === "string" ? data : data?.error ? JSON.stringify(data.error) : JSON.stringify(data)}`.slice(0, 300));

/** Digits only, with the country code (Plivo's format): "+91 98765 43210" → "919876543210" */
export const plivoNumber = (phone: string) => {
  const digits = String(phone || "").replace(/\D/g, "");
  if (/^[6-9]\d{9}$/.test(digits)) return `91${digits}`;
  if (/^0[6-9]\d{9}$/.test(digits)) return `91${digits.slice(1)}`;
  return digits;
};

/** Checks the Auth ID and Token: the account's name and balance, or an error */
export const checkAccount = async (account: PlivoAccount) => {
  const { ok, status, data } = await api(account, "GET", "/");
  if (!ok) throw failure("Plivo didn't accept these credentials", status, data);
  return { name: String(data?.name || ""), balance: data?.cash_credits ? Number(data.cash_credits) : undefined };
};

/** Places a call; Plivo then asks `answerUrl` what to do once it is answered. Returns Plivo's request id. */
export const placeCall = async (account: PlivoAccount, o: { from: string; to: string; answerUrl: string; hangupUrl: string; ringSeconds?: number }) => {
  const { ok, status, data } = await api(account, "POST", "/Call/", {
    from: plivoNumber(o.from),
    to: plivoNumber(o.to),
    answer_url: o.answerUrl,
    answer_method: "POST",
    hangup_url: o.hangupUrl,
    hangup_method: "POST",
    ring_timeout: o.ringSeconds ?? 40,
  });
  if (!ok) throw failure("Plivo couldn't place the call", status, data);
  return String(data?.request_uuid || "");
};

/** Ends a call that is still going on (no error if it has already ended) */
export const hangUp = async (account: PlivoAccount, callUuid: string) => {
  if (!callUuid) return;
  const { ok, status } = await api(account, "DELETE", `/Call/${encodeURIComponent(callUuid)}/`).catch(() => ({ ok: false, status: 0 }));
  if (!ok && status !== 404 && status !== 0) logger.warn(`AI Calling: Plivo hangup for ${callUuid} returned ${status}`);
};

/** Lets go of a call still ringing (by the request_uuid placeCall gave): the senior's phone stops ringing (no error if it
    was answered or has ended) */
export const cancelRequest = async (account: PlivoAccount, requestUuid: string) => {
  if (!requestUuid) return;
  const { ok, status } = await api(account, "DELETE", `/Request/${encodeURIComponent(requestUuid)}/`).catch(() => ({ ok: false, status: 0 }));
  if (!ok && status !== 404 && status !== 0) logger.warn(`AI Calling: Plivo couldn't let go of the ringing call ${requestUuid} (${status})`);
};

/** Starts recording the call; Plivo posts the recording to `callbackUrl` when the call ends */
export const recordCall = async (account: PlivoAccount, callUuid: string, callbackUrl: string) => {
  const { ok, status, data } = await api(account, "POST", `/Call/${encodeURIComponent(callUuid)}/Record/`, {
    time_limit: 3600,
    file_format: "mp3",
    callback_url: callbackUrl,
    callback_method: "POST",
  });
  if (!ok) logger.warn(`AI Calling: Plivo couldn't record ${callUuid} (${status}): ${JSON.stringify(data).slice(0, 200)}`);
  return ok;
};

/** Hands a live call to new XML (`url`): with stopStreams, the stream with the agent stops and the call goes on there */
export const transferCall = async (account: PlivoAccount, callUuid: string, url: string) => {
  const { ok, status, data } = await api(account, "POST", `/Call/${encodeURIComponent(callUuid)}/`, { legs: "aleg", aleg_url: url, aleg_method: "POST" });
  if (!ok) throw failure("Plivo couldn't transfer the call", status, data);
};

/** Adds someone to a Multiparty Call: a phone (role "agent") or the AI agent on a WebSocket (role "ai-agent") */
export const addMpcParticipant = async (account: PlivoAccount, mpcName: string, params: Record<string, string | number | boolean>) => {
  const { ok, status, data } = await api(account, "POST", `/MultiPartyCall/name_${encodeURIComponent(mpcName)}/Participant/`, params);
  if (!ok) throw failure(`Plivo couldn't add the ${params.role} to the conference`, status, data);
  return data;
};

/** Who is in a Multiparty Call now (Plivo's answer as it is), or null */
export const mpcParticipants = async (account: PlivoAccount, mpcName: string) => {
  const { ok, data } = await api(account, "GET", `/MultiPartyCall/name_${encodeURIComponent(mpcName)}/Participant/`).catch(() => ({ ok: false, data: null }));
  return ok ? data : null;
};

/**
 * Stops the call's audio streams. A <Stream keepCallAlive> holds the call until it ends; once stopped, the call moves on
 * to what comes after it in the answer XML (the team's <Dial>).
 */
export const stopStreams = async (account: PlivoAccount, callUuid: string) => {
  const { ok, status, data } = await api(account, "DELETE", `/Call/${encodeURIComponent(callUuid)}/Stream/`);
  if (!ok && status !== 404) throw failure("Plivo couldn't stop the audio stream", status, data);
};

/** Deletes a recording from the Plivo account (already gone: fine) */
export const deleteRecording = async (account: PlivoAccount, recordingId: string) => {
  if (!recordingId) return;
  const { ok, status, data } = await api(account, "DELETE", `/Recording/${encodeURIComponent(recordingId)}/`);
  if (!ok && status !== 404) throw failure("Plivo couldn't delete the recording", status, data);
};

/** A call's recordings on the Plivo account (the newest first) */
export const recordingsOfCall = async (account: PlivoAccount, callUuid: string) => {
  const { ok, data } = await api(account, "GET", `/Recording/?call_uuid=${encodeURIComponent(callUuid)}&limit=5`).catch(() => ({ ok: false, data: null }));
  return ok
    ? ((data?.objects || []) as any[])
        .filter((r) => r.call_uuid === callUuid && r.recording_url)
        .map((r) => ({ id: String(r.recording_id || ""), url: String(r.recording_url), seconds: Math.round(Number(r.recording_duration_ms || 0) / 1000), format: String(r.recording_format || "mp3") }))
    : [];
};

/** A recording's file from Plivo (the URL Plivo gave), for playing it in the admin without making it public */
export const fetchRecording = async (account: PlivoAccount, url: string) => {
  const auth = Buffer.from(`${account.authId}:${account.authToken}`).toString("base64");
  const res = await fetch(url, { headers: { Authorization: `Basic ${auth}` }, signal: AbortSignal.timeout(30000) });
  if (!res.ok) throw new Error(`Recording not available (${res.status})`);
  return { contentType: res.headers.get("content-type") || "audio/mpeg", data: Buffer.from(await res.arrayBuffer()) };
};

/** A call's details once it has ended (duration, cost in the account's currency, hangup cause) */
export const callDetails = async (account: PlivoAccount, callUuid: string) => {
  const { ok, data } = await api(account, "GET", `/Call/${encodeURIComponent(callUuid)}/`).catch(() => ({ ok: false, data: null }));
  return ok ? (data as Record<string, any>) : null;
};

/* ── Application and numbers: where a number's incoming calls go ── */

/** Creates the Plivo application that sends calls to this backend; returns its id */
export const createApplication = async (account: PlivoAccount, o: { name: string; answerUrl: string; hangupUrl: string }) => {
  const { ok, status, data } = await api(account, "POST", "/Application/", {
    app_name: o.name,
    answer_url: o.answerUrl,
    answer_method: "POST",
    hangup_url: o.hangupUrl,
    hangup_method: "POST",
  });
  if (!ok) throw failure("Plivo couldn't create the application", status, data);
  return String(data?.app_id || "");
};

/** Points an existing application at this backend */
export const updateApplication = async (account: PlivoAccount, appId: string, o: { answerUrl: string; hangupUrl: string }) => {
  const { ok, status, data } = await api(account, "POST", `/Application/${encodeURIComponent(appId)}/`, {
    answer_url: o.answerUrl,
    answer_method: "POST",
    hangup_url: o.hangupUrl,
    hangup_method: "POST",
  });
  if (!ok) throw failure("Plivo couldn't update the application", status, data);
};

/** Sends a number's incoming calls to an application */
export const linkNumber = async (account: PlivoAccount, number: string, appId: string) => {
  const { ok, status, data } = await api(account, "POST", `/Number/${plivoNumber(number)}/`, { app_id: appId });
  if (!ok) throw failure("Plivo couldn't link the number", status, data);
};

/** The numbers rented on the account */
export const rentedNumbers = async (account: PlivoAccount) => {
  const { ok, status, data } = await api(account, "GET", "/Number/?limit=50");
  if (!ok) throw failure("Plivo didn't list the numbers", status, data);
  return ((data?.objects || []) as any[]).map((n) => ({ number: `+${String(n.number || "").replace(/\D/g, "")}`, country: String(n.country || ""), application: String(n.application || "") }));
};

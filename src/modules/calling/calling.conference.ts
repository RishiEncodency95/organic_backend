/*
 * AI Calling — a transfer the agent stays on (Calling Settings → "stay on the call after a transfer"): a 3-way call.
 *
 * When Organic Mitra hands a call over, Plivo moves the caller into a Multiparty Call (/calling/plivo/conference). A moment
 * later she joins it again as an "ai-agent" participant — a new line with the same conversation, in which she listens
 * and answers only when someone says her name — and the team member's phone is dialled into it. What happens in it comes
 * to /calling/plivo/mpc-status: the team member joined (she introduces the case), left (she talks with the caller again)
 * or couldn't be reached (she says sorry and arranges a call back). If Plivo says nothing, the call is looked at once the
 * ring time is over. Plivo's event fields are read loosely and logged, as their exact names aren't documented.
 */
import { traceStep } from "../chat/chat.trace";
import mongoose from "mongoose";
import Chat from "../../models/chat/Chat.model";
import PhoneCall from "../../models/calling/PhoneCall.model";
import { logger } from "../../utils/logger";
import { preparePipelineCall } from "../chat/chat.call";
import { CALL_CHAT_FIELDS, callBrief } from "../chat/chat.controller";
import { loadWarnings } from "../chat/chat.training";
import { agentFor, agentRules, agentVoice } from "./calling.agents";
import { awaitLine } from "./calling.bridge";
import { conferenceLineOf } from "./calling.lines";
import { TEAM_PRESS_LINE, addMpcParticipant, conferenceXml, escapeXml, mpcParticipants, placeCall, plivoNumber, publicUrl, publicWsUrl, transferCall } from "./calling.plivo";
import { conferenceRules, phoneRules } from "./calling.prompt";
import { tenDigits } from "./calling.service";
import { callingSettings } from "./calling.settings";
import { teamMemberOf } from "./calling.aftercall";
import { HOLD_BUSY_LINE, chainNumber, chainPerson, dialMusicUrl, holdMusicForPhone } from "./calling.holdmusic";
import { resolvePlivo } from "./calling.telephony";

// (how long each level rings, and the pause before the next: Transfer Settings; these only when a call has no list)
const RING_SECONDS = 30;
// The senior's phone rang out or was cut, the caller on hold: rung again after this long (24 Nov 2026)
const RING_AGAIN_MS = 10_000;
// The caller is in the conference by then (Plivo asked for its XML a moment ago)
const JOIN_DELAY_MS = 1500;
// A team member asked to press 1 (the line said three times, 6 s to press each time): the ring check waits this long
const SCREEN_MS = 45_000;

export const conferenceName = (callId: string) => `moksha-${callId}`;

// `attempt`: the ring of the team member's phone the events are about (rung again while the caller is on hold)
const statusUrl = (callId: string, configId?: string, attempt?: number) =>
  `${publicUrl()}/api/calling/plivo/mpc-status?${new URLSearchParams({ call: callId, ...(configId ? { cfg: configId } : {}), ...(attempt ? { try: String(attempt) } : {}) })}`;

/** Her line for the 3-way call: the same conversation, with the 3-way call's rules; its WebSocket address */
const conferenceLineUrl = async (call: any, senior: string | null) => {
  const sessionId = String(call.sessionId || "");
  const chat = await Chat.findOne({ sessionId }).select({ ...CALL_CHAT_FIELDS, sessionId: 1, visitorName: 1, visitor: 1 }).lean<any>();
  const agent = await agentFor(call.direction === "outbound" ? "outbound" : "inbound", call.agentId ? String(call.agentId) : null);
  const name = chat?.lead?.name && chat.lead.name !== "Visitor" ? String(chat.lead.name) : "";
  await loadWarnings(); // the phone rules quote the team's warning lines
  const brief = await callBrief(chat, {
    extra: [
      phoneRules({ direction: call.direction, number: tenDigits(call.customer || "") || undefined, purpose: call.purpose }),
      agentRules(agent),
      conferenceRules({ caller: name ? `${name} जी` : "", senior: senior || undefined }),
    ]
      .filter(Boolean)
      .join("\n\n"),
  });
  const visitor = chat?.visitor?.ip ? chat.visitor : { ip: `phone-${call.customer || "unknown"}`, userAgent: "Phone call (Plivo, 3-way)" };
  const { token } = preparePipelineCall({ sessionId, ip: visitor.ip, instructions: brief.instructions, name: brief.name });
  awaitLine(token, {
    greeting: "",
    callUuid: String(call.callUuid || ""),
    visitor,
    visitorName: chat?.visitorName || name || "Caller",
    configId: call.configId ? String(call.configId) : undefined,
    voice: agentVoice(agent),
    docIds: (agent?.documentIds || []).map(String),
    useAiTraining: agent ? agent.useAiTraining !== false : true,
    record: false,
    transferTo: "",
    callId: String(call._id),
    ourNumber: String(call.direction === "inbound" ? call.to : call.from || "").replace(/\D/g, ""),
    conference: true,
  });
  return `${publicWsUrl()}/api/calling/plivo/ws?token=${token}`;
};

/** Plivo asks what to do with the caller now: join the conference (the music playing until she is back); the agent and
    the team member follow */
export const conferenceAnswer = async (callId: string, configId?: string) => {
  // The music made ready for her line now, so it plays as soon as she joins (there was a gap before it)
  void holdMusicForPhone().catch(() => null);
  setTimeout(() => {
    bringIn(callId, configId).catch((error) => logger.warn(`AI Calling: the 3-way call of ${callId} couldn't be set up: ${error?.message}`));
  }, JOIN_DELAY_MS).unref();
  const music = mongoose.isValidObjectId(callId) ? await dialMusicUrl(callId).catch(() => "") : "";
  return conferenceXml(conferenceName(callId), statusUrl(callId, configId), music || undefined);
};

const bringIn = async (callId: string, configId?: string) => {
  const call = mongoose.isValidObjectId(callId) ? await PhoneCall.findById(callId).lean<any>() : null;
  const plivo = await resolvePlivo(configId || (call?.configId ? String(call.configId) : undefined));
  if (!call || !plivo) throw new Error("no call or Plivo account");
  const first = chainNumber(call, 1);
  const to = first ? `+${first}` : call.transfer?.to || (await callingSettings()).transferNumber;
  const ours = plivoNumber(call.direction === "inbound" ? call.to : call.from);
  const name = conferenceName(callId);
  if (to && !call.transfer?.to) await PhoneCall.updateOne({ _id: callId }, { $set: { "transfer.to": to } }).catch(() => undefined);
  const events = statusUrl(callId, configId);
  // (who is rung first; whoever joins is named to her then: teamJoined)
  const person = chainPerson(call, 1);
  const senior = person?.name ? `${person.name}${person.designation ? `, ${person.designation}` : ""}` : await teamMemberOf(to);

  // She joins first, so she is there when the team member answers
  try {
    const ws = await conferenceLineUrl(call, senior);
    const agent = {
      role: "ai-agent",
      from: ours,
      to: ours,
      // The call starts with her (the caller hears the music until then: conferenceXml)
      start_mpc_on_enter: true,
      ai_agent_stream_service_url: ws,
      ai_agent_stream_content_type: "audio/x-mulaw;rate=8000",
      ai_agent_stream_status_callback_url: events,
      status_callback_url: events,
      status_callback_events: "participant-state-changes",
    };
    // (no ring while she is added either: the caller heard a "tru tru" over the music, 24 Nov 2026)
    const added = await addMpcParticipant(plivo.account, name, { ...agent, dial_music: "none" }).catch((error: any) => {
      if (!/dial_music/i.test(String(error?.message))) throw error;
      return addMpcParticipant(plivo.account, name, agent);
    });
    logger.info(`AI Calling: the agent joined the 3-way call of ${callId}: ${JSON.stringify(added).slice(0, 200)}`);
  } catch (error: any) {
    logger.warn(`AI Calling: the agent couldn't join the 3-way call of ${callId}: ${error?.message}`);
  }

  await PhoneCall.updateOne({ _id: callId }, { $set: { "transfer.attempt": 1 } }).catch(() => undefined);
  await ringTeam(callId, configId, 1);
};

/** The team member's phone rung into the 3-way call (ring `attempt`: again while the caller waits on hold) */
const ringTeam = async (callId: string, configId: string | undefined, attempt: number) => {
  const call = await PhoneCall.findById(callId).select({ transfer: 1, status: 1, direction: 1, to: 1, from: 1, configId: 1 }).lean<any>();
  // The caller hung up, the senior joined, a call back was noted instead — or another ring is on: none now
  if (!call || call.status !== "in-progress" || call.transfer?.status !== "connecting" || (Number(call.transfer?.attempt) || 1) !== attempt) return;
  const plivo = await resolvePlivo(configId || (call.configId ? String(call.configId) : undefined));
  // The Transfer Team's list in turn (Tier 1 → … → Admin), else the one number
  const next = chainNumber(call, attempt);
  const to = next ? `+${next}` : call.transfer?.to || (await callingSettings()).transferNumber;
  if (!plivo || !to) {
    await teamNotReached(callId, configId);
    return;
  }
  if (next) await PhoneCall.updateOne({ _id: callId }, { $set: { "transfer.to": to } }).catch(() => undefined);
  // This one's ring time (Transfer Settings, by their level)
  const settings = await callingSettings();
  const ringSeconds = settings.ringSeconds[(chainPerson(call, attempt)?.level || "tier1") as keyof typeof settings.ringSeconds] || RING_SECONDS;
  try {
    /* Their phone is rung as a call of its own, which joins the 3-way call only once they pick up (teamAnswer): the
       caller hears only the music and her lines — never the ring, the busy tone or the operator's "out of coverage",
       which came through when the conference dialled them itself (25 Nov 2026) */
    const asked = await placeCall(plivo.account, {
      from: plivoNumber(call.direction === "inbound" ? call.to : call.from),
      to: plivoNumber(to),
      answerUrl: teamCallUrl("team-answer", callId, configId, attempt),
      hangupUrl: teamCallUrl("team-hangup", callId, configId, attempt),
      ringSeconds,
    });
    logger.info(`AI Calling: ringing the team for the 3-way call of ${callId} (ring ${attempt}, its own call ${asked})`);
    // (kept, so the ringing can be let go of if the caller stops the transfer on hold)
    if (asked) await PhoneCall.updateOne({ _id: callId }, { $set: { "transfer.ringRequest": asked } }).catch(() => undefined);
    traceStep(`call-${callId}`, "phone", "ring", chainPerson(call, attempt)?.name || "the team");
  } catch (error: any) {
    logger.warn(`AI Calling: the team couldn't be rung for ${callId} (ring ${attempt}): ${error?.message}`);
    // (the next one in the list, while the hold time lasts)
    await teamMissed(callId, configId, attempt);
    return;
  }

  // No word from Plivo by the end of the ring time: who is in the call?
  setTimeout(() => {
    checkTeam(callId, configId, attempt).catch((error) => logger.warn(`AI Calling: couldn't check the 3-way call of ${callId}: ${error?.message}`));
  }, (ringSeconds + 12) * 1000).unref();
};

/**
 * The team member didn't pick up (busy, cut it, rang out). While Calling Settings' hold time lasts the caller isn't let
 * go: she says all the officers are helping other families and asks them to wait, the music plays with her waiting
 * lines, and the senior is rung again; after it, she says sorry and arranges a call back (teamNotReached).
 */
const teamMissed = async (callId: string, configId: string | undefined, attempt?: number) => {
  const call = await PhoneCall.findById(callId).select({ transfer: 1, status: 1 }).lean<any>();
  if (!call || call.transfer?.status !== "connecting") return;
  const current = Number(call.transfer?.attempt) || 1;
  // News of an earlier ring, come late
  if (attempt && attempt !== current) return;
  const { holdMinutes } = await callingSettings();
  const heldMs = call.transfer?.at ? Date.now() - new Date(call.transfer.at).getTime() : 0;
  const line = conferenceLineOf(callId);
  if (line && call.status === "in-progress" && holdMinutes > 0 && heldMs < holdMinutes * 60_000) {
    const moved = await PhoneCall.updateOne(
      { _id: callId, "transfer.status": "connecting", "transfer.attempt": current === 1 ? { $in: [1, null] } : current },
      { $set: { "transfer.attempt": current + 1 } }
    );
    if (!moved.modifiedCount) return;
    logger.info(`AI Calling: the team member didn't pick up the 3-way call of ${callId} (ring ${current}): the caller is on hold, ringing again`);
    // The first time she says so herself; then her waiting lines carry on with the music
    if (current === 1) line.hold(HOLD_BUSY_LINE);
    const gapMs = ((await callingSettings()).ringGapSeconds || RING_AGAIN_MS / 1000) * 1000;
    setTimeout(() => {
      ringTeam(callId, configId, current + 1).catch((error) => logger.warn(`AI Calling: couldn't ring the team again for ${callId}: ${error?.message}`));
    }, gapMs).unref();
    return;
  }
  await teamNotReached(callId, configId);
};

/** The team member answered: noted, and she introduces the case */
const teamJoined = async (callId: string) => {
  const updated = await PhoneCall.findOneAndUpdate(
    { _id: callId, "transfer.status": { $ne: "answered" } },
    { $set: { "transfer.status": "answered", "transfer.joinedAt": new Date() } },
    { returnDocument: "after" }
  ).lean<any>();
  if (!updated) return;
  logger.info(`AI Calling: the team member joined the 3-way call of ${callId}`);
  traceStep(`call-${callId}`, "phone", "senior", chainPerson(updated, Number(updated.transfer?.attempt) || 1)?.name || "the senior");
  const topic = updated.transfer?.topic ? ` They want to talk about: ${updated.transfer.topic}.` : "";
  // Who joined (the Transfer Team's list, the ring it was): greeted by name
  const person = chainPerson(updated, Number(updated.transfer?.attempt) || 1);
  const who = person?.name
    ? ` The senior who joined: ${person.name}${person.designation ? ` (${person.designation})` : ""} — greet them by name ("नमो गंगे नमस्कार ${person.name} जी"), and in the same reply tell the caller by name who it is ("[caller's name] जी, हमारे अधिकारी ${person.name} जी लाइन पर आ गए हैं, अब आप इनसे अपनी बात कह सकते हैं।").`
    : "";
  const recorded = updated.recordingStartedAt ? ' The call is being recorded: tell the senior so in a few words ("यह कॉल रिकॉर्ड हो रही है।").' : "";
  conferenceLineOf(callId)?.prompt(
    `THE SENIOR HAS JUST JOINED THE CALL (all three of you hear each other). Greet them and introduce the caller and what they need in one or two short sentences, as your rules say, then stay quiet and listen.${who}${topic}${recorded}`
  );
};

/** The team member left: how long they talked, and she talks with the caller again */
const teamLeft = async (callId: string) => {
  const call = await PhoneCall.findById(callId).select({ transfer: 1 }).lean<any>();
  if (!call || call.transfer?.status !== "answered") return;
  const seconds = call.transfer.joinedAt ? Math.round((Date.now() - new Date(call.transfer.joinedAt).getTime()) / 1000) : 0;
  await PhoneCall.updateOne({ _id: callId }, { $set: { "transfer.seconds": seconds } });
  logger.info(`AI Calling: the team member left the 3-way call of ${callId} after ${seconds} s`);
  const line = conferenceLineOf(callId);
  line?.listenOnly(false);
  line?.prompt(
    "THE SENIOR HAS LEFT THE CALL; only the caller is on the line with you now. Ask them warmly, in one short line, whether there is anything else you can help with; if not, say the ENDING line and end the call."
  );
};

/** The team member couldn't be reached: she says sorry and arranges a call back (without her, a call back is noted) */
const teamNotReached = async (callId: string, configId?: string) => {
  const updated = await PhoneCall.findOneAndUpdate(
    { _id: callId, "transfer.status": { $nin: ["answered", "no-answer"] } },
    { $set: { "transfer.status": "no-answer" } },
    { returnDocument: "after" }
  ).lean<any>();
  if (!updated) return;
  const waited = (Number(updated.transfer?.attempt) || 1) > 1;
  logger.info(`AI Calling: the team member couldn't be reached for the 3-way call of ${callId}${waited ? ` (rung ${updated.transfer.attempt} times while the caller waited)` : ""}`);
  const line = conferenceLineOf(callId);
  if (line) {
    line.listenOnly(false);
    line.prompt(
      `THE SENIOR COULDN'T BE REACHED (busy, or they didn't pick up${waited ? ", though they were rung again and again while the caller waited on hold" : ""}). Tell the caller kindly, in their language — "${
        waited ? "आपके इंतज़ार के लिए धन्यवाद। " : ""
      }मुझे खेद है कि इस समय कोई संबंधित अधिकारी लाइव बातचीत के लिए उपलब्ध नहीं है। मैं आपका अनुरोध तत्काल प्राथमिकता पर भेज रही हूँ। आप आधिकारिक हेल्पलाइन पर भी संपर्क कर सकते हैं।" (Organic Mitra's manual V1.4, Module 07, with their name ("[नाम] जी, ") at the start when you know it; the request goes now, so it isn't lost if they hang up) — and arrange the call back from the team now (request_callback, on their number unless they give another), then carry on helping them. Don't end the call yourself: they hang up when they like (or say goodbye).`
    );
    return;
  }
  /* She isn't on the call: it goes on as a plain transfer (transfer-done) — the caller kept on hold while the senior is
     rung again, or told the team will call back, and the call back noted there */
  if (updated.status === "in-progress") await PhoneCall.updateOne({ _id: callId }, { $set: { "transfer.status": "connecting" } }).catch(() => undefined);
  const plivo = await resolvePlivo(configId || (updated.configId ? String(updated.configId) : undefined));
  if (plivo && updated.callUuid)
    await transferCall(plivo.account, updated.callUuid, `${publicUrl()}/api/calling/plivo/transfer-done?${new URLSearchParams({ call: callId })}`).catch(
      (error) => logger.warn(`AI Calling: couldn't tell ${callId} the team will call back: ${error?.message}`)
    );
};

const teamCallUrl = (path: "team-answer" | "team-hangup" | "team-accept", callId: string, configId: string | undefined, attempt: number) =>
  `${publicUrl()}/api/calling/plivo/${path}?${new URLSearchParams({ call: callId, ...(configId ? { cfg: configId } : {}), try: String(attempt) })}`;

/**
 * The team member picked up their own call: it joins the 3-way call (as the "agent"; the call goes on if they leave).
 * The caller still waiting for someone: whoever picks up first joins, even an earlier ring answered late. The caller
 * gone, or someone already with them: a short line, and their call ends.
 */
export const teamAnswer = async (callId: string, configId?: string, attempt?: number) => {
  const call = mongoose.isValidObjectId(callId) ? await PhoneCall.findById(callId).select({ status: 1, transfer: 1 }).lean<any>() : null;
  if (!call || call.status !== "in-progress" || call.transfer?.status !== "connecting") {
    logger.info(`AI Calling: the team member picked up ring ${attempt || "?"} of ${callId}, but the caller isn't waiting any more`);
    // (the caller asked, on hold, not to connect the call: the senior is told so)
    const declined = call?.transfer?.status === "declined";
    return `<?xml version="1.0" encoding="UTF-8"?>\n<Response>\n  <Speak language="hi-IN" voice="WOMAN">${escapeXml(
      declined
        ? "नमस्ते। ग्राहक ने अभी कॉल न जोड़ने को कहा है, ऑर्गेनिक मित्र उनकी सहायता कर रही है। धन्यवाद।"
        : "नमस्ते। यह कॉल अब किसी और अधिकारी ने ले ली है, या ग्राहक ने कॉल समाप्त कर दी है। धन्यवाद।"
    )}</Speak>\n  <Hangup/>\n</Response>`;
  }
  /* They press 1 first (Transfer Settings): voicemail never does — an iPhone that declines hands the call to Live
     Voicemail, which "answered" it and joined the caller (5 Dec 2026). No 1: their call ends (teamCallEnded), the next
     one is rung. */
  if ((await callingSettings()).teamPressToJoin) {
    logger.info(`AI Calling: the team member's phone answered ring ${attempt || "?"} of ${callId}: asked to press 1`);
    await PhoneCall.updateOne({ _id: callId }, { $set: { "transfer.screening": attempt || 1, "transfer.screeningAt": new Date() } }).catch(() => undefined);
    const accept = teamCallUrl("team-accept", callId, configId, attempt || 1);
    return `<?xml version="1.0" encoding="UTF-8"?>\n<Response>\n  <GetDigits action="${escapeXml(accept)}" method="POST" timeout="6" numDigits="1" retries="2" validDigits="1" redirect="true" playBeep="false">\n    <Speak language="hi-IN" voice="WOMAN">${escapeXml(
      TEAM_PRESS_LINE
    )}</Speak>\n  </GetDigits>\n  <Hangup/>\n</Response>`;
  }
  return joinXml(callId, configId, attempt);
};

/** The team member's phone into the 3-way call (as the "agent"; the call goes on if they leave) */
const joinXml = (callId: string, configId?: string, attempt?: number) => {
  logger.info(`AI Calling: the team member picked up ring ${attempt || "?"} of ${callId}: joining the 3-way call`);
  return `<?xml version="1.0" encoding="UTF-8"?>\n<Response>\n  <MultiPartyCall role="agent" maxParticipants="5" startMpcOnEnter="true" endMpcOnExit="false" statusCallbackUrl="${escapeXml(
    statusUrl(callId, configId, attempt)
  )}" statusCallbackMethod="POST" statusCallbackEvents="participant-state-changes">${escapeXml(conferenceName(callId))}</MultiPartyCall>\n</Response>`;
};

/** What the team member pressed after picking up: 1 joins them (the caller still waiting); anything else, their call ends */
export const teamAccept = async (callId: string, digits: string, configId?: string, attempt?: number) => {
  const hangUpXml = `<?xml version="1.0" encoding="UTF-8"?>\n<Response>\n  <Hangup/>\n</Response>`;
  if (String(digits).trim() !== "1") {
    logger.info(`AI Calling: the team member's phone for ${callId} (ring ${attempt || "?"}) didn't press 1 ("${String(digits).slice(0, 4)}"): their call ends`);
    return hangUpXml;
  }
  const call = mongoose.isValidObjectId(callId) ? await PhoneCall.findById(callId).select({ status: 1, transfer: 1 }).lean<any>() : null;
  if (!call || call.status !== "in-progress" || call.transfer?.status !== "connecting") {
    logger.info(`AI Calling: the team member pressed 1 for ${callId} (ring ${attempt || "?"}), but the caller isn't waiting any more`);
    return `<?xml version="1.0" encoding="UTF-8"?>\n<Response>\n  <Speak language="hi-IN" voice="WOMAN">${escapeXml(
      call?.transfer?.status === "declined"
        ? "ग्राहक ने अभी कॉल न जोड़ने को कहा है, ऑर्गेनिक मित्र उनकी सहायता कर रही है। धन्यवाद।"
        : "यह कॉल अब किसी और अधिकारी ने ले ली है, या ग्राहक ने कॉल समाप्त कर दी है। धन्यवाद।"
    )}</Speak>\n  <Hangup/>\n</Response>`;
  }
  return joinXml(callId, configId, attempt);
};

/** The team member's own call ended: not picked up (busy, off, out of coverage, rang out) — the next one, on hold */
export const teamCallEnded = async (callId: string, p: Record<string, any>, configId?: string, attempt?: number) => {
  if (!mongoose.isValidObjectId(callId)) return;
  const cause = String(p.HangupCauseName || p.HangupCause || p.CallStatus || "");
  const call = await PhoneCall.findById(callId).select({ transfer: 1 }).lean<any>();
  logger.info(`AI Calling: the team member's call for ${callId} (ring ${attempt || "?"}) ended: ${cause || "?"} (transfer ${call?.transfer?.status || "?"})`);
  // (picked up and joined, then left: the 3-way call's own events tell that — teamLeft)
  if (call?.transfer?.status === "connecting") await teamMissed(callId, configId, attempt);
};

/** After the ring time: the team member is in the call, or wasn't reached */
const checkTeam = async (callId: string, configId: string | undefined, attempt: number) => {
  const call = await PhoneCall.findById(callId).select({ transfer: 1, status: 1, configId: 1 }).lean<any>();
  if (!call || call.transfer?.status !== "connecting" || call.status !== "in-progress" || (Number(call.transfer?.attempt) || 1) !== attempt) return;
  // Picked up and being asked to press 1: given that time (their call ends if they don't, and the next one is rung)
  const screeningAt = call.transfer?.screeningAt ? new Date(call.transfer.screeningAt).getTime() : 0;
  if (Number(call.transfer?.screening) === attempt && Date.now() - screeningAt < SCREEN_MS) {
    setTimeout(() => {
      checkTeam(callId, configId, attempt).catch((error) => logger.warn(`AI Calling: couldn't check the 3-way call of ${callId}: ${error?.message}`));
    }, 15_000).unref();
    return;
  }
  const plivo = await resolvePlivo(configId || (call.configId ? String(call.configId) : undefined));
  const people = plivo ? await mpcParticipants(plivo.account, conferenceName(callId)) : null;
  logger.info(`AI Calling: the 3-way call of ${callId} after the ring time: ${JSON.stringify(people).slice(0, 400)}`);
  const list: any[] = Array.isArray(people?.objects) ? people.objects : Array.isArray(people) ? people : [];
  const teamIn = list.some((p) => /agent/i.test(String(p.role || p.participant_role || "")) && !/ai/i.test(String(p.role || p.participant_role || "")));
  if (teamIn) await teamJoined(callId);
  else await teamMissed(callId, configId, attempt);
};

/**
 * Plivo's events from the conference (who joined, left, wasn't reached). Their fields are read loosely: the role
 * (agent / customer / ai-agent) and the event or status, whatever Plivo names them.
 */
export const conferenceStatus = async (callId: string, p: Record<string, any>, configId?: string, attempt?: number) => {
  if (!mongoose.isValidObjectId(callId)) return;
  const field = (re: RegExp) => Object.entries(p).find(([k]) => re.test(k))?.[1];
  const role = String(field(/^(participant)?role$/i) ?? field(/role/i) ?? "").toLowerCase();
  const event = String(field(/^event(name)?$/i) ?? field(/event/i) ?? "").toLowerCase();
  const status = String(field(/callstatus|participantstatus|^status$/i) ?? "").toLowerCase();
  const who = String(field(/memberaddress|^to$|participantnumber/i) ?? "").replace(/\d(?=\d{4})/g, "X");
  const problem = [field(/^error$/i), field(/terminationcause$|hangupcause|failurereason|cause$/i)].filter((v) => v !== undefined && String(v).trim()).join(" / ");
  logger.info(
    `AI Calling: 3-way call ${callId} event: ${event || "?"} / role ${role || "?"} / status ${status || "?"}${who ? ` / ${who}` : ""}${problem ? ` / ${String(problem).slice(0, 160)}` : ""}`
  );
  const team = role === "agent";
  if (!team) return;
  if (/join|enter|answer/.test(event) || /in-progress|answered|connected/.test(status)) await teamJoined(callId);
  else if (/exit|leave|left|hangup|end/.test(event) || /completed/.test(status)) {
    const call = await PhoneCall.findById(callId).select({ transfer: 1 }).lean<any>();
    if (call?.transfer?.status === "answered") await teamLeft(callId);
    else await teamMissed(callId, configId, attempt);
  } else if (/no-?answer|busy|fail|timeout|cancel/.test(`${event} ${status}`)) await teamMissed(callId, configId, attempt);
};

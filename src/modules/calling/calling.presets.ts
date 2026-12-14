/*
 * AI Calling — the ready-made agents (admin → AI Calling → Voice Agents): Bharat Organic Expo's helpline for incoming calls,
 * and the follow-up for people who filled a form on the website. Added once by themselves when the server starts (so
 * a new database, like the live one, has them too), and again by hand with "Add ready-made agents".
 * Avani's own rules (persona, Hindi style, prices, grief tone, call backs, ending) come first; these add what is
 * special about each kind of call.
 */
import { logger } from "../../utils/logger";
import { CallingSettings } from "../../models/calling/CallingSettings.model";
import { VoiceAgent } from "../../models/calling/VoiceAgent.model";

export const PRESET_AGENTS = [
  {
    preset: "helpline",
    name: "Avani — Expo Helpline",
    description: "Answers calls to the Bharat Organic Expo number: visiting, stalls, buyers, MSME support, sponsorship, call backs",
    direction: "inbound",
    greeting: "नमो गंगे नमस्कार। मैं अवनी हूँ, भारत ऑर्गेनिक एक्सपो की सहायक। आपको किस नाम से बुलाऊँ?",
    greetingAgain: "नमो गंगे नमस्कार {name} जी, मैं अवनी, भारत ऑर्गेनिक एक्सपो से। आपसे दोबारा बात करके अच्छा लगा। बताइए, आज मैं आपकी क्या सहायता कर सकती हूँ?",
    outboundGreeting: "",
    instructions: `You answer calls to Bharat Organic Expo's phone number (the helpline). People call about:
- visiting the expo: the dates (19–21 February 2027), the venue (Hall 12, Bharat Mandapam, New Delhi), free entry and the online visitor registration;
- a stall: sizes, shell scheme or bare space, rates and booking (the sales team gives the exact price);
- coming as a buyer: the buyer passes and the B2B buyer-seller meet;
- MSME support under the PMS scheme, sponsorship, partnership or e-promotion;
- the Arogya Sangoshthi conference, the awards, a registration or payment they already made, or something else.

How to run the call:
1. After the greeting, learn their name, then ask how you can help. One question at a time; every answer one or two short sentences, as people talk on the phone.
2. Find out who they are for the expo — a visitor, an exhibitor, a buyer, a sponsor or partner — then answer from the knowledge. Prices and dates only as the knowledge says them, never a guess.
3. A visitor or buyer registration is done on the website: name the page and offer to send the link on WhatsApp.
4. A stall, sponsorship or a partnership they want to go ahead with: find out the product category, the size they have in mind and their company and city, then offer to connect them to the team now (or a call back).
5. A registration, payment or booking already made: you can't see records. Take their name and what it is about, and connect them to the team or arrange a call back.
6. Never push or pressure; be a warm, well-informed host. If something urgent comes up (an accident, a medical emergency), help with that first.
7. Before ending, ask if there is anything else. Then say the ending line and end the call.`,
    useAiTraining: true,
    isDefault: true,
  },
  {
    preset: "form-followup",
    name: "Avani — Website Form Follow-up",
    description: "Calls people who filled a form on the website (an enquiry, a stall booking, a buyer or visitor registration)",
    direction: "outbound",
    greeting: "",
    greetingAgain: "",
    outboundGreeting: "नमो गंगे नमस्कार {name} जी, मैं अवनी, भारत ऑर्गेनिक एक्सपो से बात कर रही हूँ। {purpose} क्या अभी दो मिनट बात हो सकती है?",
    instructions: `You call people who filled a form on the Bharat Organic Expo website — an enquiry, a stall booking, a buyer or visitor registration, sponsorship or partnership. The call's reason says which form, and "ABOUT THIS PERSON" has what they wrote in it: use it, so they never repeat themselves. Never read the form out word for word.

How to run the call:
1. First ask whether it is a good time. If not, ask when to call back, note it with request_callback (that time) and end politely. If it is the wrong person or they aren't interested, say sorry for the trouble and end the call.
2. If yes: in one line, say what they asked about in the form ("आपने <the stall / the buyer pass> के बारे में पूछा था"), then ask what they would like to know.
3. Answer from the knowledge; prices and dates only as the knowledge says them. Find out what is still missing: their role (visitor, exhibitor, buyer), the product category, the stall size, the company and city.
4. To book a stall, sponsor or for an exact quote, offer a call back from the team ("क्या टीम आपको इसी नंबर पर कॉल करे?") and request_callback, with the time they prefer.
5. Never push or pressure, never sound like a hard sales call. Keep the call short (about three or four minutes). Thank them, say the ending line and end the call.`,
    useAiTraining: true,
    isDefault: false,
  },
] as const;

const DEFAULT_PURPOSE = "आपने भारत ऑर्गेनिक एक्सपो की वेबसाइट पर जानकारी माँगी थी, उसी के लिए कॉल किया है।";
export const presetPurpose = DEFAULT_PURPOSE;

/** Adds the ready-made agents that aren't there yet; returns how many were added */
export const seedPresetAgents = async (by = "System") => {
  let added = 0;
  const anyDefault = await VoiceAgent.exists({ isDefault: true });
  for (const p of PRESET_AGENTS) {
    if (await VoiceAgent.exists({ preset: p.preset })) continue;
    await VoiceAgent.create({ ...p, documentIds: [], voice: { provider: "chatbot" }, active: true, isDefault: p.isDefault && !anyDefault, createdBy: by, updatedBy: by });
    added++;
  }
  return added;
};

/* The two agents first added with the wording of the chatbot this one was copied from (Moksha Voyage's funeral
   helpline): moved to the expo's wording, only while an agent still has that old text (an agent the team edited keeps
   theirs) */
const OLD_TEXT = /asthi visarjan|antim sanskar|Moksha Helpline|Pre-Booking form|ghat\)/i;
const upgradeOldPresets = async () => {
  for (const p of PRESET_AGENTS) {
    const agent = await VoiceAgent.findOne({ preset: p.preset }).select({ name: 1, instructions: 1 }).lean<any>();
    if (!agent || !OLD_TEXT.test(`${agent.name}\n${agent.instructions}`)) continue;
    const { isDefault: _isDefault, ...wording } = p;
    await VoiceAgent.updateOne({ _id: agent._id }, { $set: { ...wording, updatedBy: "System" } });
    logger.info(`AI Calling: the ready-made agent "${p.name}" moved to the expo's wording`);
  }
};

/* The assistant's name was "Organic Mitra" until 14 Dec 2026, now "Avani" (the name she gives in her video): put right
   in every agent's own words, whatever else the team changed there ("आपकी ऑर्गेनिक मित्र", her tagline, stays) */
const OLD_NAME = /(?<!आपकी )ऑर्गेनिक मित्र|(?<!your )Organic Mitra/;
const OLD_NAMES = new RegExp(OLD_NAME.source, "g");
const renameAgents = async () => {
  const agents = await VoiceAgent.find({}).lean<any>();
  for (const agent of agents) {
    const $set: Record<string, string> = {};
    for (const [key, value] of Object.entries(agent)) {
      if (typeof value === "string" && OLD_NAME.test(value)) $set[key] = value.replace(OLD_NAMES, (m) => (m === "Organic Mitra" ? "Avani" : "अवनी"));
    }
    if (!Object.keys($set).length) continue;
    await VoiceAgent.updateOne({ _id: agent._id }, { $set: { ...$set, updatedBy: "System" } });
    logger.info(`AI Calling: the agent "${agent.name}" now calls her Avani`);
  }
};

/** On the server's start: the ready-made agents, the first time only (an agent deleted later isn't added back) */
export const seedPresetAgentsOnce = async () => {
  try {
    await upgradeOldPresets();
    await renameAgents();
    const settings = await CallingSettings.findOne({ key: "calling" }).select({ agentsSeeded: 1 }).lean<any>();
    if (settings?.agentsSeeded) return;
    const added = await seedPresetAgents();
    await CallingSettings.updateOne({ key: "calling" }, { $set: { agentsSeeded: true } }, { upsert: true });
    if (added) logger.info(`AI Calling: added ${added} ready-made voice agent(s)`);
  } catch (error: any) {
    logger.warn(`AI Calling: couldn't add the ready-made agents: ${error?.message}`);
  }
};

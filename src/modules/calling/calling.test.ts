/*
 * AI Calling — a voice agent's test chat (admin → Voice Agents → an agent → Test Chat): the team types what a caller
 * would say and the agent answers as it would on the phone — the same instructions as a real call (Organic Mitra's rules, the
 * phone rules, the agent's own), with what its files and the AI Training have on the question. Uses what is on the
 * screen, saved or not. Tools aren't run here: the agent says in brackets what would happen.
 */
import { env } from "../../config/env";
import { ApiError } from "../../utils/ApiError";
import { getOpenAI } from "../chatbot/chatbot.service";
import { callBrief } from "../chat/chat.controller";
import { contextFor } from "../chat/chat.training";
import { agentDraft, agentRules, fillGreeting, searchDocs, type AgentInput } from "./calling.agents";
import { presetPurpose } from "./calling.presets";
import { outboundGreeting, phoneRules } from "./calling.prompt";
import { callingSettings } from "./calling.settings";

import { transferReady } from "./calling.team";

const TEST_RULES = `THIS IS A TEST IN THE ADMIN, NOT A REAL CALL: the Bharat Organic Expo team types what a caller would say. Answer exactly as you would speak on the phone call (short spoken sentences, in the caller's language). No tools can run here: where you would call one, add at the end in square brackets what would happen, e.g. [call back request saved], [connecting the call to the team], [call ended].`;

type Turn = { role: "user" | "assistant"; content: string };

export const testAgentChat = async (o: { agent: AgentInput; direction?: string; purpose?: string; context?: string; message?: string; history?: Turn[] }) => {
  const agent = { ...agentDraft(o.agent || {}), name: String(o.agent?.name || "").trim() || "This agent" };
  const direction: "inbound" | "outbound" = o.direction === "outbound" ? "outbound" : "inbound";
  const purpose = String(o.purpose || "").trim().slice(0, 300);
  const context = String(o.context || "").trim().slice(0, 1500);
  const settings = await callingSettings();

  const own = direction === "outbound" ? agent.outboundGreeting : agent.greeting;
  const greeting = own ? (called: string) => fillGreeting(own, called, purpose || presetPurpose) : direction === "outbound" ? outboundGreeting(purpose) : undefined;
  // As on a call: the caller's number is known (the call's own)
  const brief = await callBrief({ lead: { phone: "9876543210" } }, {
    extra: [
      phoneRules({
        direction,
        number: "9876543210",
        purpose: purpose || undefined,
        transfer: await transferReady(),
        stay: settings.stayOnTransfer,
        askToRecord: settings.recordCalls && settings.recordingConsent,
      }),
      context ? `ABOUT THIS PERSON (what the Bharat Organic Expo team knows, e.g. the website form they filled; use it, don't read it out): ${context}` : "",
      agentRules(agent),
      TEST_RULES,
    ]
      .filter(Boolean)
      .join("\n\n"),
    ...(greeting ? { greeting } : {}),
  });

  const message = String(o.message || "").trim().slice(0, 1500);
  // No message yet: the call starts with the greeting
  if (!message) return { text: brief.greeting, greeting: true, looked: { files: [] as string[], training: 0 } };

  const client = getOpenAI();
  if (!client) throw ApiError.badRequest("No OpenAI key is configured on the server");
  const history = (Array.isArray(o.history) ? o.history : [])
    .filter((m) => (m?.role === "user" || m?.role === "assistant") && typeof m.content === "string")
    .slice(-16)
    .map((m) => ({ role: m.role, content: m.content.slice(0, 1500) }));

  // What search_knowledge would find on a call: the agent's own files, then the AI Training (if it uses it)
  const [files, taught] = await Promise.all([
    searchDocs(agent.documentIds, message).catch(() => []),
    agent.useAiTraining ? contextFor(message) : Promise.resolve({ rules: "", passages: [] as { title: string; text: string }[] }),
  ]);
  const found = [...files.map((f) => ({ title: f.title, text: f.text })), ...(taught.passages || []).slice(0, 4).map((p: any) => ({ title: String(p.title || ""), text: String(p.text || "") }))];
  const lookup = found.length
    ? `WHAT search_knowledge FOUND FOR THIS QUESTION (use it if it answers; never invent):\n${found.map((f) => `- ${f.title}: ${f.text.slice(0, 900)}`).join("\n")}`
    : "";

  const completion = await client.chat.completions.create({
    model: env.OPENAI_MODEL,
    messages: [
      { role: "system", content: brief.instructions },
      ...(lookup ? [{ role: "system" as const, content: lookup }] : []),
      // The call opened with her greeting
      { role: "assistant", content: brief.greeting },
      ...history,
      { role: "user", content: message },
    ],
    temperature: 0.6,
    max_completion_tokens: 400,
  });
  return {
    text: completion.choices[0]?.message?.content?.trim() || "(no reply)",
    greeting: false,
    looked: { files: [...new Set(files.map((f) => f.title))], training: (taught.passages || []).length },
  };
};

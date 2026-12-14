import { traceStep } from "./chat.trace";
import { Request, Response } from "express";
import { aiOutage, noteAiDown } from "./chat.health";
import { DIALECT_STYLE, askedLanguage, goodbyeIn, isFakeNumber, numberProblem, spokenLanguage, withDigits, wrongNumberWords } from "./chat.turns";
import { wasRemoved } from "./chat.removed";
import { isValidObjectId } from "mongoose";
import Chat from "../../models/chat/Chat.model";
import Otp from "../../models/contact/otp.model";
import ContactEnquiry from "../../models/contact/contactEnquiry.model";
import asyncHandler from "../../utils/asyncHandler";
import { ApiError } from "../../utils/ApiError";
import { ApiResponse } from "../../utils/ApiResponse";
import { logger } from "../../utils/logger";
import { env } from "../../config/env";
import { otpProofRequired } from "../../utils/otpProof";
import { sendWhatsAppTemplate } from "../../services/whatsapp.service";
import { getWhatsAppTemplate } from "../messageTemplates/messageTemplates.service";
import { renderPlain } from "../messageTemplates/messageTemplates.render";
import { firstName, langOfChat, longIndiaDate, teamGreeting, tidyMessage, visitorText } from "../messageTemplates/whatsappLayout";
import {
  aboutOurSubjects,
  buildInstructions,
  callbackGuide,
  FALLBACK_REPLY,
  firstSentencesKnown,
  ABUSE_MARKER,
  CALL_OFFER_MARKER,
  CALL_NOW_ASK_MARKER,
  PACKAGE_OFFER_MARKER,
  type PackageStep,
  GENERAL_MARKER,
  NAME_FIX_STARTS,
  NAME_MARKER,
  NAME_MARKER_START,
  NO_ANSWER_MARKER,
  NO_CALL_NOW,
  NO_NAME_THIS_TIME,
  ourNames,
  fillName,
  ourSubjectNote,
  saidNameRecently,
  withBotName,
  withoutDifferentLine,
  type CallbackStep,
} from "./chat.prompt";
import { generalLimit, offTopicBlockSettings } from "../chatbot/chatbot.runtime";
import { dateFacts, festivalFacts, markPastDates } from "./chat.calendar";
import { activeCallback, applyCallback, finalizeCallback, isUrgent, readCallbackReply, startCallback, type CallbackReply } from "./chat.callback";
import { asksForDetailsWhatsApp, asksForPackagesOnWhatsApp, notePackageOffer, packageStep, typedPackageTurn } from "./chat.packages";
import { getBotContext, getBotNames, getOpenAI, routingFor } from "../chatbot/chatbot.service";
import { answerIn, exactAnswer, findApprovedAnswer, useApprovedAnswers, withApprovedNotes } from "../chatbot/chatbot.answers";
import { notifyAssignment, routeEnquiry } from "./enquiryRouting.service";
import ChatbotConfig from "../../models/chat/ChatbotConfig.model";
import { toTenDigitMobile } from "./chat.schema";
import ChatBlock from "../../models/chat/ChatBlock.model";
import { contextFor, endingFor, getSettings as getTrainingSettings } from "./chat.training";
import { knowledgeFor, searchWithPreBooking } from "./chat.preBooking";
import { nameByModel } from "./chat.names";
import { CALL_NOW_VOICE, callAvailable, callInstructions, callNowNote, endCall, EXTEND_MINUTES, extendCall, isLive, isRealName, openCall, pipelineAvailable, preparePipelineCall } from "./chat.call";
import { callAllowedByBudget, extensionAllowedByBudget, generalAllowance, levelNow, typedGate, type BudgetLevel, type TypedGate } from "./chat.budget";
import { forVoice, fromSpeech, toHinglish } from "./chat.voice";
import { MEMORY_EVERY, memoryOf, updateMemory } from "./chat.memory";
import { fromResponses, recordUsage } from "./chat.usage";
import { teamHasChat } from "./live.controller";
import { randomUUID } from "crypto";
import { emotionsFor } from "./chat.emotions";
import { NO as SAID_NO, TYPED_STEPS, YES as SAID_YES, callNowAvailable, callNowFromVoice, callNowTurn, type CallNowReply, type VoiceCallNow } from "./chat.phonecall";
import {
  countedAs,
  generalNote,
  isGeneralQuestion,
  isLoremIpsum,
  isNonsense,
  loremLine,
  leakIn,
  nonsenseLine,
  noteOffTopic,
  offTopicBlockLine,
  offTopicKind,
  offTopicLimitLine,
  offTopicLine,
  offTopicReply,
  offTopicSoFar,
  offTopicStep,
  romanceIn,
  saysGeneralLines,
  type OffTopicKind,
} from "./chat.offtopic";
import { ABUSE_CLOSING, addStrike, blockNow, APOLOGY_ACCEPTED, blockChatFor, blockFor, CARRY_ON, CLOSING_SAID, isApology, isDistress, reallyAbusive, SERIOUS_SAID, STRIKES_TO_BLOCK, WARNING_SAID, warningsIn, welcomeBackNote } from "./chat.abuse";
import { isObscene, OBSCENE_CLOSING, obsceneLanguage } from "./chat.obscene";

// The conversation the model is given with each typed message (the case notes carry what came before)
const HISTORY_LIMIT = 20;
const WHATSAPP_COOLDOWN_MS = 24 * 60 * 60 * 1000;
const DUPLICATE_ENQUIRY_MS = 24 * 60 * 60 * 1000;
const CALLBACK_REPEAT_MS = 10 * 60 * 1000;
const CHATBOT_SERVICE = "Chatbot (Avani)";
const NO_QUESTION_PREFIX = "Started a chat with Avani on";
const DAY_MS = 24 * 60 * 60 * 1000;

const escapeRegex = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");


/** The visitor's IP and browser; a chat is saved as "Visitor <ip>" until the mobile number is verified */
const visitorOf = (req: Request) => {
  const raw = String(req.ip || req.socket.remoteAddress || "").replace(/^::ffff:/, "");
  const ip = raw === "::1" ? "127.0.0.1" : raw || "unknown";
  // The browser: an id the website keeps in it (X-Chat-Browser), so Chat Visitors tells apart people on one Wi-Fi
  const browser = String(req.get("x-chat-browser") || "").trim();
  return {
    visitorName: `Visitor ${ip}`,
    visitor: { ip, userAgent: String(req.get("user-agent") || "").slice(0, 300), ...(/^[\w-]{8,64}$/.test(browser) ? { browser } : {}) },
  };
};

/** Their first name (or how they like to be called) in Devanagari, for Hindi replies: "Vansh" → "वंश" (the model,
    left to it, wrote "वांश"). Never waited for: a name not written yet is made in the background (forVoice) and used
    from the next reply on, so no reply is held back by it; a name already in Devanagari is kept. */
const hindiNames = new Map<string, string>();
const nameInHindi = (lead?: { name?: string; salutation?: string } | null): string | undefined => {
  const first = String(lead?.salutation || (lead?.name && lead.name !== "Visitor" ? lead.name : "")).trim().split(/\s+/)[0];
  if (!first || !/[a-z]/i.test(first)) return undefined;
  if (hindiNames.has(first)) return hindiNames.get(first) || undefined;
  hindiNames.set(first, "");
  if (hindiNames.size > 500) hindiNames.delete(hindiNames.keys().next().value as string);
  void forVoice(first)
    .then((written) => {
      const form = written.replace(/[।.!,]+$/u, "").trim();
      if (/^[\u0900-\u097F]+$/u.test(form)) hindiNames.set(first, form);
    })
    .catch(() => undefined);
  return undefined;
};

// ─── Blocks, abuse warnings and the visitor's language ─────────────────────

// Abusive words: warnings counted and blocks made in chat.abuse (the typed chat here, and the voice call)

/** This browser's block (its chat's for abusive words, or the team's of its IP), if any: `forMs` until it ends (null:
    until the team lifts it). Someone else on the same IP — an office Wi-Fi — isn't blocked by it */
/* A sexual or obscene message (chat.obscene): saved with her one closing line, and the chat closed for 24 hours at once —
   no warnings first (29 Nov 2026). The developers' off-topic alert is sent too. Returns her line and how long. */
const closeForObscene = async (args: { sessionId: string; message: string; visitor: any; visitorName: string; pageUrl?: string; saved?: boolean }) => {
  const { sessionId, message, visitor, visitorName, pageUrl, saved } = args;
  const line = OBSCENE_CLOSING[obsceneLanguage(message)];
  const blockedFor = await blockNow(visitor.ip, sessionId);
  const now = Date.now();
  await Chat.updateOne(
    { sessionId },
    {
      $push: {
        messages: {
          $each: [...(saved ? [] : [{ role: "user", content: message, createdAt: new Date(now) }]), { role: "assistant", content: line, createdAt: new Date(now + 1) }],
        },
      },
      $set: { visitor, blocked: true, ...(pageUrl ? { pageUrl } : {}) },
      $setOnInsert: { visitorName },
    },
    { upsert: true }
  ).catch((error: any) => logger.warn(`Chatbot: couldn't save the obscene message of ${sessionId}: ${error?.message}`));
  void noteOffTopic(sessionId, ["abuse"]);
  logger.info(`Chatbot: obscene / sexual message — chat ${sessionId} (${visitor.ip}) closed for 24 hours, no warnings`);
  return { line, blockedFor };
};

const blockOf = async (ip: string, sessionId: string): Promise<{ forMs: number | null } | null> => blockFor(await ChatBlock.findOne({ ip }).lean<any>(), sessionId);

const sendBlocked = (res: Response, block: { forMs: number | null }) =>
  res.status(403).json({
    success: false,
    code: "BLOCKED",
    blockedFor: block.forMs,
    message: "This chat is blocked. For anything genuine, please call our helpline.",
  });

/** "hi" when the visitor writes Hindi (Devanagari) or Hinglish */
const languageOf = (text: string): "hi" | "en" | undefined => {
  if (/[\u0900-\u097F]/.test(text)) return "hi";
  const words = text.toLowerCase().match(/[a-z]+/g) || [];
  const hi = words.filter((w) => /^(hai|hain|kya|kaise|kab|kahan|mujhe|mera|meri|aap|aapka|kripya|nahi|chahiye|karna|batao|bataiye|ji|haan|liye|mein|hoga|sakte)$/.test(w)).length;
  const en = words.filter((w) => /^(the|is|are|what|how|please|my|you|your|can|do|does|need|want|for|of|to|and|with|when|where)$/.test(w)).length;
  if (hi >= 2 && hi > en) return "hi";
  if (en >= 2 && en > hi) return "en";
  /* An English sentence of three or more words with English's own small words and no Hindi ones at all ("Which framework
     this website is built", "Ok wait.. which modal u using for this chat", "Check metadata code and share here"): English
     (26 Nov 2026: they were answered in Hinglish). Hinglish always has some ("ka", "ki", "se", "hai"…). */
  const hindiMarks = words.filter((w) =>
    // (also "ek", "likh", "kar"…: "ek love letter likh do" is Hinglish, not English — 26 Nov 2026)
    /^(hai|hain|kya|kaise|kab|kahan|kyun|kyu|mujhe|mera|meri|mere|aap|aapka|aapki|aapke|tum|tumhara|kripya|nahi|nahin|chahiye|karna|karo|kariye|kijiye|karwa|batao|bataiye|bata|ji|haan|liye|mein|hoga|sakte|sakta|sakti|ka|ki|ke|ko|se|hum|ham|tha|thi|raha|rahi|wala|wali|kuch|sab|bhi|toh|aur|yeh|ye|woh|wo|apna|apni|accha|achha|theek|thik|bhai|yaar|yr|ek|likh|likho|likhna|likhke|likhkar|likhdo|banao|banado|kar|kr|krdo|kardo|karke|krke|dedo|dena|lena|hoon|hu|hun|mai|maine|unka|unki|unke|iska|iski|iske|uska|uski|uske|kitna|kitne|kitni|kaun|kaunsa|konsa|yahan|wahan|abhi|phir|saath|sath|bahut|bohot|sirf|matlab|nhi|chalo|bolo|sunao|dikhao|bhejo|aaj|wale)$/.test(w)
  ).length;
  const englishMarks = words.filter((w) =>
    /^(the|is|are|what|which|who|why|how|please|my|you|u|ur|your|can|do|does|need|want|for|of|and|with|when|where|this|that|it|i|we|our|will|would|should|could|have|has|was|were|be|am|an|on|at|from|about|tell|give|share|check|using|use|any|all|only|again|told|speak|write|wait)$/.test(w)
  ).length;
  if (words.length >= 3 && englishMarks >= 1 && hindiMarks === 0 && !/[^\p{Script=Latin}\p{N}\p{P}\p{S}\p{M}\s]/u.test(text)) return "en";
  return undefined;
};

/* The language of a typed reply: the visitor's own language and the way they wrote it — English for English, Hindi
   (or their dialect) in Devanagari when they wrote Devanagari, Hinglish in Roman letters when they typed Hindi in Roman
   letters, and any other language in its own script. (The voice reads Roman Hinglish too: forVoice writes it in
   Devanagari before it is spoken.) */
// Haryanvi and Bhojpuri words (in Devanagari) that standard Hindi doesn't use: the reply is then in that dialect
const HARYANVI = /(?:^|[\s,।])(?:सै|सैं|मन्नै|म्हारा|म्हारी|म्हारे|म्हनै|थारा|थारी|थारे|थमनै|कोन्या|घणा|घणी|घणे|बेरा|करणा|करवाणा|होग्या|होगी\s+सै|के\s+हाल)(?=[\s,।?!.]|$)/u;
const BHOJPURI = /(?:^|[\s,।])(?:बानी|बाड़े|बाड़ी|बाटे|हमार|हमनी|रउआ|राउर|भइल|कइसे|कइल|करे\s+के|बा)(?=[\s,।?!.]|$)/u;

/* A few English words inside a Hindi conversation ("I love you", "thank you", "ok", "yes please") don't switch it: the reply
   stays in the conversation's language (25 Nov 2026: "I love you" in a Hindi chat was answered in English). Only a longer
   English message, or a chat that has been in English, gets English. `earlier`: their messages before this one. */
const SHORT_ENGLISH = 6;
// Whether a typed message is a general question (chat.offtopic isGeneralQuestion): the reply waits for it at most this long
const TYPED_GENERAL_WAIT_MS = 2500;
const conversationLanguage = (earlier: string[]) => {
  for (const said of [...earlier].reverse().slice(0, 4)) {
    if (/[ऀ-ॿ]/.test(said)) return "devanagari" as const;
    if (languageOf(said) === "en") return "english" as const;
    if (languageOf(said) === "hi") return "hinglish" as const;
  }
  return null;
};
/** The language of the fixed lines in a typed reply (the same choice as replyLanguage), for the lines kept in Hindi,
    Hinglish and English */
export const fixedLineLanguage = (text: string, earlier: string[] = [], asked = ""): "hi" | "en" | "hinglish" => {
  if (asked && asked !== "Hindi" && asked !== "Hinglish") return "en";
  if (/[ऀ-ॿ]/.test(text)) return "hi";
  if (asked === "Hindi" || asked === "Hinglish") return "hinglish";
  if (languageOf(text) === "en") return "en";
  const fewEnglish = /^[\p{Script=Latin}\p{N}\p{P}\p{S}\p{M}\s]+$/u.test(text) && text.trim().split(/\s+/).length <= SHORT_ENGLISH;
  const stayed = fewEnglish ? conversationLanguage(earlier) : null;
  return stayed === "english" ? "en" : stayed === "devanagari" ? "hi" : "hinglish";
};

// Indian languages with a script of their own (the reply is in it when they write it, else in the letters they write)
const OWN_SCRIPT: Record<string, string> = {
  Punjabi: "Gurmukhi", Gujarati: "Gujarati script", Tamil: "Tamil script", Telugu: "Telugu script", Bengali: "Bengali script",
  Kannada: "Kannada script", Malayalam: "Malayalam script", Odia: "Odia script", Urdu: "Devanagari",
};
/** Which letters a reply in `language` is written in, as the visitor writes */
const scriptFor = (language: string, text: string) => {
  if (language === "Spanish" || language === "English") return "";
  if (/^[\p{Script=Latin}\p{N}\p{P}\p{S}\p{M}\s]*$/u.test(text))
    return `Write it in Roman letters, as the visitor types (e.g. "Haanji, main tuhade naal Punjabi vich gall karaangi" for Punjabi): no other script.`;
  // (Punjabi, Marathi… written in Devanagari: read and answered in Devanagari)
  if (/[ऀ-ॿ]/.test(text)) return "Write it in Devanagari.";
  return OWN_SCRIPT[language] ? `Write it in ${OWN_SCRIPT[language]}.` : "Write it in the script the visitor uses.";
};

export const replyLanguage = (text: string, earlier: string[] = [], asked = ""): string => {
  // The language they asked for, kept until they ask for another
  if (asked === "English")
    return 'LANGUAGE FOR THIS REPLY: English only — the visitor asked you to speak English. Keep to English in every reply until they ask for another language, even when their message is short ("yes", "ok", a number) or has Hindi words in it: no Hindi or Hinglish words, no Devanagari. Never say you will reply "in Roman letters".';
  if (asked === "Hindi")
    return /[ऀ-ॿ]/.test(text)
      ? "LANGUAGE FOR THIS REPLY: Hindi in Devanagari — the visitor asked you to speak Hindi, and writes Devanagari. Never English."
      : "LANGUAGE FOR THIS REPLY: Hindi — the visitor asked you to speak Hindi, and types in Roman letters: Hindi in Roman letters (Hinglish), as they type. Never English.";
  if (asked === "Hinglish") return "LANGUAGE FOR THIS REPLY: Hinglish — the visitor asked for it: Hindi in Roman letters, every reply, never English and no Devanagari.";
  // A dialect asked for: how it is spoken, every reply until they ask for another (as Moksha Voyage's, 11 Dec 2026)
  if (DIALECT_STYLE[asked]) return `LANGUAGE FOR THIS REPLY: the visitor asked you to speak ${asked}. ${DIALECT_STYLE[asked]} Keep to it in every reply until they ask for another language, even when their message is in Hindi.`;
  if (asked)
    return `LANGUAGE FOR THIS REPLY: ${asked} only, in its own script — the visitor asked you to speak ${asked}. This reply too, from its first word (agree in ${asked} itself, e.g. that you will gladly talk in ${asked}), and every reply until they ask for another language, even when their message is short ("yes", "ok", a number) or in English or Hindi.`;
  /* The language they are writing now, when it is clearly one other than Hindi or English (Punjabi, Gujarati, Marathi,
     Tamil, Telugu, Spanish, Haryanvi, Bhojpuri…): answered in it, even if the chat was in Hindi until now (2 Dec 2026).
     A short message ("ok", "haan ji", a number) keeps the language of their last one or two messages. */
  const short = text.trim().split(/\s+/).length <= SHORT_ENGLISH;
  const writing = spokenLanguage(text) || (short ? earlier.slice(-2).reverse().map(spokenLanguage).find(Boolean) || "" : "");
  if (writing && !(/[ऀ-ॿ]/.test(text) && (writing === "Haryanvi" || writing === "Bhojpuri")))
    return `LANGUAGE FOR THIS REPLY: ${writing} — the visitor is writing ${writing} now (even if the conversation was in Hindi or English before). Reply in ${writing} as a native speaker would — not in Hindi, not in English. ${scriptFor(writing, text)}`;
  // (a few Latin-letter words that aren't clearly Hindi, such as "I love you", whose language languageOf can't tell)
  const fewEnglish = languageOf(text) !== "hi" && /^[\p{Script=Latin}\p{N}\p{P}\p{S}\p{M}\s]+$/u.test(text) && text.trim().split(/\s+/).length <= SHORT_ENGLISH;
  const stayed = fewEnglish ? conversationLanguage(earlier) : null;
  if (stayed === "english") return "LANGUAGE FOR THIS REPLY: English only (the conversation is in English): no Hindi or Hinglish words, no Devanagari.";
  if (stayed === "devanagari")
    return "LANGUAGE FOR THIS REPLY: Hindi in Devanagari. The visitor's message is only a few English words inside a conversation that has been in Hindi, so keep the conversation's language: Hindi in Devanagari, never English (any line of your rules written in English is said in Hindi). English words inside it as Indians say them, in Devanagari.";
  if (stayed === "hinglish")
    return "LANGUAGE FOR THIS REPLY: Hinglish — the visitor's message is only a few English words inside a conversation that has been in Hindi typed in Roman letters, so keep the conversation's language: Hindi in Roman letters, never English (any line of your rules written in English is said in Hindi, in Roman letters).";
  return replyLanguageOf(text);
};
const replyLanguageOf = (text: string) =>
  languageOf(text) === "en"
    ? "LANGUAGE FOR THIS REPLY: English only (the visitor wrote in English): no Hindi or Hinglish words, no Devanagari."
    : HARYANVI.test(text)
      ? "LANGUAGE FOR THIS REPLY: HARYANVI — the visitor writes Haryanvi. Reply in Haryanvi as a Haryanvi speaker would, in Devanagari, never in standard Hindi: 'सै' for 'है', 'थम/थमनै' for 'आप/आपने', 'के' for 'क्या', 'घणा' for 'बहुत', 'कोन्या' for 'नहीं', 'करवा द्यांगे' for 'करवा देंगे', 'म्ह' for 'में'. For example: 'हाँ जी, हरिद्वार म्ह अस्थि विसर्जन की सारी व्यवस्था हम करवा द्यांगे। थमनै कोई तारीख सोच राखी सै के?' Respectful (जी) and warm."
      : BHOJPURI.test(text)
        ? "LANGUAGE FOR THIS REPLY: BHOJPURI — the visitor writes Bhojpuri. Reply in Bhojpuri as a Bhojpuri speaker would, in Devanagari, never in standard Hindi: 'बा/बानी' for 'है/हूँ', 'रउआ' for 'आप', 'हमार' for 'हमारा', 'करवा देब' for 'करवा देंगे'. For example: 'जी, हरिद्वार में अस्थि विसर्जन के पूरा व्यवस्था हमनी के करवा देब। रउआ कवनो तारीख सोचले बानी?'"
        : /[\u0900-\u097F]/.test(text)
      ? "LANGUAGE FOR THIS REPLY: what the visitor wrote, in Devanagari: Hindi, or their own dialect in its own words when they wrote one (Haryanvi such as 'के हाल सै', 'मन्नै', 'सै', 'कोन्या' → reply in Haryanvi: 'घणा बढ़िया सवाल सै, बताओ…'; Bhojpuri, Rajasthani, Awadhi… the same). English words inside it as Indians say them, in Devanagari."
      : /^[\p{Script=Latin}\p{N}\p{P}\p{S}\p{M}\s]*$/u.test(text)
        ? "LANGUAGE FOR THIS REPLY: Hinglish — Hindi (or the visitor's dialect or language) typed in Roman letters, the way they wrote it ('Ji, aapko kis shehar mein sahayata chahiye?'). Every word in Roman letters: no Devanagari anywhere in this reply, even where an example in your rules is written in Devanagari."
        : "LANGUAGE FOR THIS REPLY: the visitor's own language, in the script they used.";

// POST /api/chat/abuse { sessionId } — the website's filter caught an abusive message (it is never sent to the AI).
// The fourth in one chat (with Avani's own warnings, see sendChatMessage) blocks the IP for a day (admin → Chat
// Visitors shows and lifts blocks).
export const reportAbuse = asyncHandler(async (req: Request, res: Response) => {
  const { visitor } = visitorOf(req);
  const sessionId = String(req.body?.sessionId || "").trim().slice(0, 100);
  // (the website sends the message when it is sexual or obscene: closed at once, checked here again)
  const message = String(req.body?.message || "").trim().slice(0, 1000);
  if (message && isObscene(message)) {
    const { visitorName } = visitorOf(req);
    const { line, blockedFor } = await closeForObscene({ sessionId, message, visitor, visitorName });
    res.status(200).json(ApiResponse.ok("Blocked", { blocked: true, blockedFor, strikes: 0, obscene: true, line }));
    return;
  }
  const result = await addStrike(visitor.ip, sessionId);
  // (an off-topic message for the developers' alert too)
  void noteOffTopic(sessionId, ["abuse"]);
  res.status(200).json(ApiResponse.ok(result.blocked ? "Blocked" : "Warning", result));
});

// POST /api/chat/track — saves what a visitor does before the details form (topic / option
// clicks, scripted replies, a waiting question) and the 👍 / 👎 feedback, under the visitor's IP
export const trackChat = asyncHandler(async (req: Request, res: Response) => {
  const sessionId = String(req.body.sessionId).trim();
  const pageUrl = req.body.pageUrl ? String(req.body.pageUrl).slice(0, 500) : "";
  const messages: { role: "user" | "assistant"; content: string }[] = req.body.messages || [];
  const { visitorName, visitor } = visitorOf(req);
  const now = Date.now();

  await Chat.updateOne(
    { sessionId },
    {
      $setOnInsert: { visitorName },
      $set: {
        visitor,
        ...(pageUrl ? { pageUrl } : {}),
        ...(req.body.feedback ? { feedback: req.body.feedback } : {}),
      },
      ...(messages.length
        ? { $push: { messages: { $each: messages.map((m, i) => ({ ...m, createdAt: new Date(now + i) })) } } }
        : {}),
    },
    { upsert: true }
  );

  res.status(200).json(ApiResponse.ok("Saved", null));
});

type ChatRequest = { type: string; stallSize?: string; company?: string; preferredTime?: string };

/** One line for the WhatsApp templates: "Chat enquiry", "Quotation request – Acme", "Callback request – Morning" */
const describeEnquiry = (request: ChatRequest | null): string => {
  if (!request) return "Chat enquiry";
  const parts =
    request.type === "sales-callback"
      ? ["Callback request", request.stallSize, request.preferredTime]
      : ["Quotation request", request.stallSize, request.company];
  return parts.filter(Boolean).join(" – ");
};

/**
 * Sent once the mobile number is verified with the WhatsApp OTP: a confirmation with the
 * visitor's details to the visitor, plus an enquiry copy to the admin number.
 * Template variables — visitor: {{1}} name, {{2}} mobile, {{3}} enquiry;
 * admin: {{1}} name, {{2}} mobile, {{3}} enquiry, {{4}} page.
 * A plain chat start notifies at most once per number per 24 hours; quotation and callback
 * requests always notify.
 */
const notifyOnWhatsApp = async (
  sessionId: string,
  lead: { name: string; phone: string },
  pageUrl: string,
  request: ChatRequest | null
) => {
  if (!request) {
    const recentlySent = await Chat.exists({
      "lead.phone": lead.phone,
      whatsappSentAt: { $gte: new Date(Date.now() - WHATSAPP_COOLDOWN_MS) },
    });
    if (recentlySent) return;
  }

  // Campaigns, the admin's number and the order of the values: admin Message Templates (the .env values until saved there)
  const [visitorTemplate, adminTemplate] = await Promise.all([getWhatsAppTemplate("chatbot.whatsapp-visitor"), getWhatsAppTemplate("chatbot.whatsapp-admin")]);
  const adminNumber = adminTemplate.recipient;
  if (adminTemplate.enabled && !adminNumber) {
    logger.warn("Chatbot WhatsApp to admin skipped: no admin number (Message Templates or ADMIN_WHATSAPP_NUMBER)");
  }

  const enquiry = describeEnquiry(request);
  const values: Record<string, string> = { name: lead.name, phone: `+91 ${lead.phone}`, enquiry, page_url: pageUrl || "Website" };
  const paramsOf = (names: string[]) => names.map((n) => values[n] ?? "");
  // Values only the Opus wording uses (the AiSensy values above stay as they are)
  const [chatDoc, botNames, recipient] = await Promise.all([
    Chat.findOne({ sessionId }).select("_id language replyIn").lean<{ _id?: unknown; language?: string; replyIn?: string } | null>(),
    getBotNames().catch(() => ({ en: "Avani" })),
    teamGreeting(adminNumber),
  ]);
  // The visitor's message in their language (Hindi, else English); the admin's in English; first names only
  const bot = botNames.en || "Avani";
  const words = visitorText(langOfChat(chatDoc), bot);
  const opusValues: Record<string, string> = {
    ...values,
    first_name: firstName(lead.name) || lead.name,
    bot_name: bot,
    thanks_line: words.thanks,
    enquiry_text: words.enquiry(values.phone),
    footer: words.footer,
    signature_role: words.role,
    call_label: words.callLabel,
    whatsapp_label: words.whatsappLabel,
    recipient,
    received_at: longIndiaDate(new Date()),
    crm_link: `${(process.env.ADMIN_URL || "https://admin.bharatorganicexpo.com").replace(/\/+$/, "")}/chatbot/conversations${chatDoc?._id ? `?id=${chatDoc._id}` : ""}`,
  };
  // Opus (plain text) first; when it cannot send (no key / rejected) the same message goes through the AiSensy campaign
  const [userSent] = await Promise.all([
    visitorTemplate.enabled
      ? sendWhatsAppTemplate({
          campaignName: visitorTemplate.campaignName,
          phone: lead.phone,
          userName: lead.name,
          templateParams: paramsOf(visitorTemplate.params),
          source: "website-chatbot",
          opusText: tidyMessage(renderPlain(visitorTemplate.opusBody, opusValues, true)),
        })
      : Promise.resolve(false),
    adminTemplate.enabled && adminNumber
      ? sendWhatsAppTemplate({
          campaignName: adminTemplate.campaignName,
          phone: adminNumber,
          userName: "Admin",
          templateParams: paramsOf(adminTemplate.params),
          source: "website-chatbot-admin",
          opusText: tidyMessage(renderPlain(adminTemplate.opusBody, opusValues, true)),
        })
      : Promise.resolve(false),
  ]);

  if (userSent) {
    await Chat.updateOne({ sessionId }, { $set: { whatsappSentAt: new Date() } });
  }
};

/**
 * Sends a quotation / callback request to the team set in the Manager's Forms & Routing, with its
 * priority and a first follow-up due by the form's response target. Notification Settings (once
 * saved) pick the team and, for an enquiry nobody owns yet, the employee.
 */
const routeRequest = async (sessionId: string, lead: { name: string; phone: string }, request: ChatRequest) => {
  const route = await routingFor(request.type);
  const routed = await Chat.findOne({ sessionId }).select("workflow.status workflow.assignedTo").lean<any>();
  const reopen = !routed?.workflow?.status || routed.workflow.status === "Resolved";
  const owner = routed?.workflow?.assignedTo || "Unassigned";
  const rule = await routeEnquiry({ text: request.type === "sales-callback" ? "callback request" : "quotation request", phone: lead.phone, chatId: routed?._id });
  const team = rule?.team || route.team;
  const assign = reopen && owner === "Unassigned" && rule && rule.owner !== "Unassigned" ? rule.owner : null;
  await Chat.updateOne(
    { sessionId },
    {
      $set: {
        "workflow.team": team,
        "workflow.priority": route.priority,
        "workflow.followUpKind": "date",
        "workflow.followUpAt": route.followUpAt,
        "workflow.updatedAt": new Date(),
        ...(rule?.rule ? { "workflow.rule": rule.rule } : {}),
        ...(reopen ? { "workflow.status": assign ? "Assigned" : "New", "workflow.assignedTo": assign || owner } : {}),
      },
      $unset: { "workflow.resolvedAt": "", "workflow.escalatedAt": "" },
      $push: {
        "workflow.activity": {
          $each: [
            { kind: "event", text: `${route.form} from the website — routed to ${team} (${route.priority}, reply within ${route.target})`, by: "Avani", at: new Date() },
            ...(assign ? [{ kind: "event", text: `Assigned to ${assign} (${rule?.note})`, by: "Notification Settings", at: new Date() }] : []),
          ],
          $slice: -200,
        },
      },
    },
    { timestamps: false }
  );
  if (assign) notifyAssignment(assign, { name: lead.name, phone: lead.phone, topic: rule?.rule || route.form }, { sessionId }).catch(() => {});
};

/** Must match LEAD_OTP_PROFILE in the website's chat panel */
export const CHAT_LEAD_OTP_PROFILE = "CHAT_LEAD";

// POST /api/chat/lead — visitor details collected before the chat starts
export const startChat = asyncHandler(async (req: Request, res: Response) => {
  const sessionId = String(req.body.sessionId).trim();
  const pageUrl = String(req.body.pageUrl || "").slice(0, 500);
  const lead = {
    name: String(req.body.name).trim().replace(/\s+/g, " "),
    phone: toTenDigitMobile(String(req.body.phone)),
    ...(req.body.email ? { email: String(req.body.email).trim().toLowerCase() } : {}),
  };
  const request = req.body.enquiryType
    ? {
        type: req.body.enquiryType,
        stallSize: req.body.stallSize || undefined,
        company: req.body.company || undefined,
        preferredTime: req.body.preferredTime || undefined,
      }
    : null;

  const existing = await Chat.findOne({ sessionId }).select("enquiryId lead.phone phoneVerifiedAt").lean();

  // The details, quotation and callback forms prove the visitor owns this number with a WhatsApp
  // OTP, verified in the browser; here the server confirms (and consumes) the verified record.
  // Not asked again when this chat already has the same number. Only when otpProofRequired()
  // (see otpProof.ts).
  // A number only typed in the chat (not verified) still needs the OTP proof
  const newNumber = existing?.lead?.phone !== lead.phone || !existing?.phoneVerifiedAt;
  // Used up only after the lead is saved, so a retry after a failed save still works
  const proof = newNumber ? await Otp.findOne({ phone: lead.phone, isVerified: true, profile: CHAT_LEAD_OTP_PROFILE }).select("_id").lean() : null;
  if (newNumber) {
    if (!proof && otpProofRequired()) {
      throw ApiError.badRequest("Please verify your mobile number with the WhatsApp OTP.");
    }
  }
  const { visitorName, visitor } = visitorOf(req);

  // Shows up in the admin panel's Contact Enquiries list. The same phone number within
  // 24 hours (e.g. a new chat after the old one expired) reuses its enquiry instead of a duplicate.
  let enquiryId = existing?.enquiryId;
  if (!enquiryId) {
    const recent = await ContactEnquiry.findOne({
      phone: lead.phone,
      service: CHATBOT_SERVICE,
      createdAt: { $gte: new Date(Date.now() - DUPLICATE_ENQUIRY_MS) },
    })
      .sort({ createdAt: -1 })
      .select("_id")
      .lean();
    enquiryId = recent?._id;
  }
  if (!enquiryId) {
    const enquiry = await ContactEnquiry.create({
      ...lead,
      subject: "Chatbot enquiry",
      service: CHATBOT_SERVICE,
      message: `${NO_QUESTION_PREFIX} ${pageUrl || "the website"}.`,
    });
    enquiryId = enquiry._id;
  }

  await Chat.updateOne(
    { sessionId },
    {
      $set: { lead, pageUrl, enquiryId, visitor, ...(newNumber ? { phoneVerifiedAt: new Date() } : {}) },
      $setOnInsert: { visitorName },
      ...(request ? { $push: { requests: request } } : {}),
    },
    { upsert: true }
  );
  if (proof) await Otp.deleteOne({ _id: proof._id });

  // A quotation / callback request goes to the team set in the Manager's Forms & Routing
  if (request) await routeRequest(sessionId, lead, request);

  notifyOnWhatsApp(sessionId, lead, pageUrl, request).catch((error) =>
    logger.warn(`Chatbot WhatsApp notification failed: ${error?.message}`)
  );

  res.status(201).json(ApiResponse.created("Chat started", { sessionId }));
});

/** How far back a returning visitor's chat (same IP + same name) is picked up again */
const RESUME_WITHIN_DAYS = 90;
/** Messages sent back to show the earlier conversation */
const RESTORE_MESSAGES = 40;

// POST /api/chat/start — the name the visitor gives first (and how they like to be addressed). The chat is saved
// under that name; if the same IP chatted under the same name before (and that chat has no verified number from
// another device), the team sees it as the same chat. Its earlier messages are shown again only in the same browser
// (same session): a matching name alone is not enough to reveal someone's history (Avani's script, privacy).
export const startByName = asyncHandler(async (req: Request, res: Response) => {
  const sessionId = String(req.body.sessionId).trim();
  const pageUrl = String(req.body.pageUrl || "").slice(0, 500);
  const name = String(req.body.name).trim().replace(/\s+/g, " ");
  const salutation = String(req.body.salutation || "").trim().replace(/\s+/g, " ");
  const { visitor, visitorName } = visitorOf(req);
  const block = await blockOf(visitor.ip, sessionId);
  if (block) {
    sendBlocked(res, block);
    return;
  }
  // A porn performer's name, or an obscene one, given as their own: the chat closes at once (29 Nov 2026)
  if (isObscene(name) || isObscene(salutation)) {
    const { blockedFor } = await closeForObscene({ sessionId, message: name, visitor, visitorName, pageUrl });
    sendBlocked(res, { forMs: blockedFor });
    return;
  }

  let current = await Chat.findOne({ sessionId }).select("lead messages closed").lean<any>();
  let target = sessionId;
  let resumed = false;
  // The team closed this chat (admin → Chat Visitors): carry on in a new one
  if (current?.closed) {
    target = randomUUID();
    current = null;
  }

  // A page reload of the same chat keeps it; otherwise look for this visitor's earlier (open) chat
  const sameChat = current?.lead?.name && current.lead.name.toLowerCase() === name.toLowerCase();
  if (!sameChat && !current?.lead?.phone) {
    const previous = await Chat.findOne({
      sessionId: { $ne: target },
      closed: { $ne: true },
      source: { $ne: "manual" },
      "visitor.ip": visitor.ip,
      "lead.name": { $regex: `^${escapeRegex(name)}$`, $options: "i" },
      "workflow.spam": { $ne: true },
      updatedAt: { $gte: new Date(Date.now() - RESUME_WITHIN_DAYS * DAY_MS) },
    })
      .sort({ updatedAt: -1 })
      .select("sessionId")
      .lean<any>();
    if (previous) {
      target = previous.sessionId;
      resumed = true;
      // Anything this browser saved before the name was given joins the earlier chat
      if (current?.messages?.length) await Chat.updateOne({ sessionId: target }, { $push: { messages: { $each: current.messages } } });
      if (current) await Chat.deleteOne({ sessionId });
    }
  }

  await Chat.updateOne(
    { sessionId: target },
    { $set: { "lead.name": name, visitorName: name, visitor, ...(salutation ? { "lead.salutation": salutation } : {}), ...(pageUrl ? { pageUrl } : {}) } },
    { upsert: true }
  );

  // Picked up by name from another browser: the visitor is welcomed back, but the earlier messages stay with the team
  const chat = resumed ? null : await Chat.findOne({ sessionId: target }).select({ messages: { $slice: -RESTORE_MESSAGES } }).lean<any>();
  const messages = restoredMessages(chat?.messages);

  res.status(200).json(ApiResponse.ok(resumed ? "Welcome back" : "Chat started", { sessionId: target, name, resumed, messages }));
});

/** A chat's messages as the website shows them again (the team's with who wrote them and their files) */
const restoredMessages = (messages: { role: string; content: string; createdAt?: Date; by?: string; event?: string; files?: unknown[] }[] = []) =>
  messages.map((m) => ({
    role: m.role,
    content: m.content,
    createdAt: m.createdAt,
    ...(m.role === "agent" ? { by: m.by, event: m.event, files: m.files?.length ? m.files : undefined } : {}),
  }));

/* POST /api/chat/resume { sessionId } — this browser's conversation as it was left (a reload, another page, the chat
   opened again later), as soon as the page loads: its last messages and the name the visitor gave, so the chat shows it
   and carries on from its last words without greeting them or asking their name again. Read only: nothing is saved, and
   no other chat is looked up (only the one this browser's own session id names, so conversations never mix). Nothing
   for a chat the team closed: a new one starts, as before. */
export const resumeChat = asyncHandler(async (req: Request, res: Response) => {
  const sessionId = String(req.body.sessionId).trim();
  // The team deleted or emptied this chat (admin → Chat Visitors): the browser forgets it, the name given in it too
  if (wasRemoved(sessionId)) {
    res.status(200).json(ApiResponse.ok("Deleted by the team", { found: false, forget: true, name: "", salutation: "", messages: [] }));
    return;
  }
  const chat = await Chat.findOne({ sessionId, source: { $ne: "manual" } })
    .select({ lead: 1, closed: 1, messages: { $slice: -RESTORE_MESSAGES } })
    .lean<any>();
  if (!chat || chat.closed || !chat.messages?.length) {
    res.status(200).json(ApiResponse.ok("Nothing to resume", { found: false, name: "", salutation: "", messages: [] }));
    return;
  }
  // "Visitor": they chose not to give a name (it isn't asked again either)
  const name = chat.lead?.name ? String(chat.lead.name) : "";
  res.status(200).json(
    ApiResponse.ok("Conversation", { found: true, name, salutation: name && name !== "Visitor" ? chat.lead?.salutation || "" : "", messages: restoredMessages(chat.messages) })
  );
});

// ─── Contact details typed in the chat ───────────────────────────────────────

/** "Call me" / "mujhe call karo" / "baat karni hai" / "फोन करें" … */
// …and booking something, or an ambulance / a hearse van: the team does it on a call back
// The visitor's yes at the callback's review, and words that mean something should change instead
const REVIEW_YES =
  /^(?:haan|haa|han|ha|hn|ji|jee|yes|yeah|yep|yup|ok|okay|okk|theek|thik|thick|sahi|avashya|awashya|avasya|aavashyak|bilkul|zaroor|jaroor|jarur|confirm|done|darj|kar\s*do|kardo|हाँ|हां|हा|जी|ठीक|सही|अवश्य|आवश्य|बिल्कुल|बिलकुल|ज़रूर|जरूर|कन्फर्म|दर्ज)(?![\p{L}\p{M}])/iu;
const REVIEW_NO = /नहीं|नही|\bnahi\b|\bnahin\b|\bno\b|galat|गलत|badal|बदल|change|cancel|\bmat\b|मत/iu;

/** The callback's review, word for word: what the team will get, for the visitor to check ("क्या यह सब सही है?") */
const callbackReview = (o: { name?: string; last4: string; verified: boolean; topic: string; time?: string; language?: string; lang: "en" | "hinglish" | "hi"; after?: string }) => {
  const lines =
    o.lang === "en"
      ? [
          o.after === "otp_verified" ? "Thank you, your number is confirmed." : "",
          "Please check your call back request once:",
          o.name ? `• Name: ${o.name}` : "",
          `• Mobile: XXXXXX${o.last4}${o.verified ? " ✓ (verified)" : ""}`,
          `• About: ${o.topic}`,
          `• Time: ${o.time || "As soon as possible"}`,
          `• Language: ${o.language || "Any"}`,
          'Is all of this correct? Type "yes" and I will register your call back, or tell me what to change.',
        ]
      : o.lang === "hinglish"
        ? [
            o.after === "otp_verified" ? "Dhanyavaad, aapka number confirm ho gaya hai." : "",
            "Kripya apni call-back request ek baar dekh lijiye:",
            o.name ? `• Naam: ${o.name}` : "",
            `• Mobile: XXXXXX${o.last4}${o.verified ? " ✓ (verified)" : ""}`,
            `• Vishay: ${o.topic}`,
            `• Samay: ${o.time || "Jitni jaldi ho sake"}`,
            `• Bhasha: ${o.language || "Koi bhi"}`,
            'Kya yeh sab sahi hai? "Haan" likhiye toh main aapka call-back darj kar doon, ya bataiye kya badalna hai.',
          ]
        : [
            o.after === "otp_verified" ? "धन्यवाद, आपका नंबर कन्फर्म हो गया है।" : "",
            "कृपया अपनी कॉल-बैक रिक्वेस्ट एक बार देख लीजिए:",
            o.name ? `• नाम: ${o.name}` : "",
            `• मोबाइल: XXXXXX${o.last4}${o.verified ? " ✓ (वेरिफ़ाइड)" : ""}`,
            `• विषय: ${o.topic}`,
            `• समय: ${o.time || "जितनी जल्दी हो सके"}`,
            `• भाषा: ${o.language || "कोई भी"}`,
            'क्या यह सब सही है? "हाँ" लिखिए तो मैं आपका कॉल-बैक दर्ज कर दूँ, या बताइए क्या बदलना है।',
          ];
  return lines.filter(Boolean).join("\n");
};

/* Asking for a call ("call karo", "baat karao", "sampark"): a number typed then is for a call back. Booking words alone
   ("ambulance chahiye", "booking karni hai") are not: she asks first whether they want one (24 Nov 2026) */
const CALL_INTENT = /\b(call|calls|callback|ring|phone|contact me|baat|sampark)\b|कॉल|फोन|फ़ोन|बात|संपर्क/i;
// A yes to her question ("haan", "ji", "isi number par", "हाँ", "ठीक है")
// "Call me now" asked for in so many words ("abhi call karwa do", "call me now", "turant baat karao")
const CALL_NOW_ASKED =
  /(?:abhi|abi|turant|jaldi|now|right\s+now|अभी|तुरंत)\s*(?:\S+\s+){0,3}?(?:call|phone|baat|कॉल|फ़ोन|फोन|बात)|(?:call|phone)\s+(?:me|kar\w*|karwa\w*|krwa\w*|krdo|kardo)\s*(?:\S+\s+){0,2}?(?:now|abhi|turant|अभी)|call\s+me\s+now/iu;
const AGREES = /^(haan|han|haa|ha|ji|jee|yes|yeah|yep|ok|okay|theek|thik|sahi|isi|same|bilkul|zaroor|हाँ|हां|जी|ठीक|सही|इसी|बिल्कुल|ज़रूर|जरूर)(?![\p{L}\p{M}])/iu;
const MOBILE_IN_TEXT = /(?<!\d)(?:\+?91[\s-]?|0)?([6-9]\d{2}[\s-]?\d{3}[\s-]?\d{4}|[6-9]\d{4}[\s-]?\d{5})(?!\d)/;
const EMAIL_IN_TEXT = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i;

/** A 10-digit mobile number and / or an email found in the visitor's message */
const contactIn = (said: string) => {
  // (a number in Gujarati or Hindi digits or words too: "૯૮૭૬૫ ૪૩૨૧૦", "नौ आठ सात…")
  const text = withDigits(said);
  const mobile = text.match(MOBILE_IN_TEXT)?.[1]?.replace(/\D/g, "");
  const email = text.match(EMAIL_IN_TEXT)?.[0]?.toLowerCase();
  return {
    phone: mobile && /^[6-9]\d{9}$/.test(mobile) && !isFakeNumber(mobile) ? mobile : undefined,
    email: email && email.length <= 100 ? email : undefined,
  };
};

/**
 * Saves a mobile number / email the visitor typed in the chat on the chat and on its enquiry
 * (Contact Enquiries), and logs it for Inbox & Leads. A number given after asking for a call
 * becomes a callback request routed to the team. Typed numbers are not OTP-verified.
 */
const saveTypedContact = async (o: {
  sessionId: string;
  chat: any;
  phone?: string;
  email?: string;
  question: string;
  wantsCall: boolean;
  visitor: { ip: string; userAgent: string };
}) => {
  const name = o.chat?.lead?.name || "Website visitor";
  const phone = o.phone || o.chat?.lead?.phone || "";
  const email = o.email || o.chat?.lead?.email || "";
  const summary = o.wantsCall && o.phone ? "Asked for a call back in the chat" : "Shared contact details in the chat";

  let enquiryId = o.chat?.enquiryId;
  if (!enquiryId && phone) {
    const recent = await ContactEnquiry.findOne({ phone, service: CHATBOT_SERVICE, createdAt: { $gte: new Date(Date.now() - DUPLICATE_ENQUIRY_MS) } })
      .sort({ createdAt: -1 })
      .select("_id")
      .lean();
    enquiryId = recent?._id;
  }
  if (enquiryId) {
    await ContactEnquiry.updateOne(
      { _id: enquiryId },
      { $set: { name, ...(phone ? { phone } : {}), ...(email ? { email } : {}), ...(o.wantsCall && o.phone ? { subject: "Chatbot callback request" } : {}) } }
    );
  } else {
    const enquiry = await ContactEnquiry.create({
      name,
      phone,
      email,
      subject: o.wantsCall && o.phone ? "Chatbot callback request" : "Chatbot enquiry",
      service: CHATBOT_SERVICE,
      message: `${summary}: ${o.question}`.slice(0, 1000),
    });
    enquiryId = enquiry._id;
  }

  const shared = [o.phone && `mobile +91 ${o.phone}`, o.email && `email ${o.email}`].filter(Boolean).join(" and ");
  await Chat.updateOne(
    { sessionId: o.sessionId },
    {
      $set: {
        enquiryId,
        visitor: o.visitor,
        ...(o.phone ? { "lead.phone": o.phone } : {}),
        ...(o.email ? { "lead.email": o.email } : {}),
        // Shown in Inbox & Leads as a new lead until the team picks it up
        ...(!o.chat?.workflow?.status ? { "workflow.status": "New" } : {}),
        "workflow.updatedAt": new Date(),
      },
      // A different number than the one verified with the OTP is not verified
      ...(o.phone && o.phone !== o.chat?.lead?.phone ? { $unset: { phoneVerifiedAt: "" } } : {}),
      $push: {
        "workflow.activity": { $each: [{ kind: "event", text: `Visitor shared ${shared} in the chat (not verified)`, by: "Avani", at: new Date() }], $slice: -200 },
      },
      $setOnInsert: { visitorName: name },
    },
    { upsert: true }
  );

  if (!(o.wantsCall && o.phone)) return;
  // One callback request, and one message to the team, however often it is asked for within a few minutes (in a call
  // Avani saves the number and asks for the call back together); the check and the write are one step
  const added = await Chat.updateOne(
    { sessionId: o.sessionId, requests: { $not: { $elemMatch: { type: "sales-callback", createdAt: { $gte: new Date(Date.now() - CALLBACK_REPEAT_MS) } } } } },
    { $push: { requests: { type: "sales-callback", createdAt: new Date() } } }
  );
  if (added.modifiedCount) await routeRequest(o.sessionId, { name, phone: o.phone }, { type: "sales-callback" });
};

export const CHAT_HISTORY_OTP_PROFILE = "CHAT_HISTORY";
const HISTORY_RESULTS = 5;

// POST /api/chat/history — a returning visitor's previous chats, only after OTP verification
export const getChatHistory = asyncHandler(async (req: Request, res: Response) => {
  const phone = req.body.phone ? toTenDigitMobile(String(req.body.phone)) : "";
  const email = phone ? "" : String(req.body.email || "").trim().toLowerCase();

  // The OTP is verified in the browser; here the server confirms (and consumes) the verified
  // record so nobody can read someone else's chats by just posting a number. Outside production
  // the dev master OTP verifies without a record, so the check is skipped there.
  const proof = await Otp.findOneAndDelete({
    ...(phone ? { phone } : { email }),
    isVerified: true,
    profile: CHAT_HISTORY_OTP_PROFILE,
  });
  if (!proof && env.NODE_ENV === "production") {
    throw ApiError.badRequest("Please verify with OTP to view your previous enquiry.");
  }

  // Enquiries the team added by hand are internal records, not the visitor's own chats
  const chats = await Chat.find({ ...(phone ? { "lead.phone": phone } : { "lead.email": email }), source: { $ne: "manual" } })
    .sort({ updatedAt: -1 })
    .limit(HISTORY_RESULTS)
    .select("lead.name requests messages createdAt updatedAt")
    .lean();

  // Session ids stay private: they would let anyone continue the chat as this visitor
  const history = chats.map((chat) => ({
    name: chat.lead?.name || "",
    startedAt: chat.createdAt,
    updatedAt: chat.updatedAt,
    requests: (chat.requests || []).map(({ type, stallSize, preferredTime, createdAt }) => ({ type, stallSize, preferredTime, createdAt })),
    question: chat.messages?.find((m) => m.role === "user")?.content?.slice(0, 200) || "",
    messageCount: chat.messages?.length || 0,
  }));

  res.status(200).json(ApiResponse.ok("Previous chats", history));
});

/** AI questions a visitor may ask before sharing name + mobile (same as the website FREE_QUESTIONS) */
const FREE_AI_QUESTIONS = 3;

// The chat so far, for the model: the team's messages (live chat) count as said to the visitor; their joined / left notes go
type SavedMessage = { role: string; content: string; by?: string; event?: string; createdAt?: Date };
const said = (m: SavedMessage) => Boolean(m.content) && !m.event && (m.role === "user" || m.role === "assistant" || m.role === "agent");
const asTurn = (m: SavedMessage) => ({
  role: (m.role === "user" ? "user" : "assistant") as "user" | "assistant",
  content: m.role === "agent" ? `(Bharat Organic Expo team${m.by ? `, ${m.by}` : ""}, writing to the visitor themselves:) ${m.content}` : m.content,
});
const forModel = (messages: SavedMessage[]) => messages.filter(said).map(asTurn);
// What a new call is told of the chat so far (an earlier call, one that was cut, typing), each line with when it was said
const EARLIER_IN_CALL = 24;

// POST /api/chat — streams the assistant reply as Server-Sent Events
export const sendChatMessage = asyncHandler(async (req: Request, res: Response) => {
  const sessionId = String(req.body.sessionId).trim();
  const message = String(req.body.message).trim().slice(0, 1000);
  const pageUrl = req.body.pageUrl ? String(req.body.pageUrl).slice(0, 500) : undefined;

  const { visitorName, visitor } = visitorOf(req);

  // Visitors chat freely: until the mobile number is verified the chat is saved as "Visitor <ip>"
  const [block, warned] = await Promise.all([blockOf(visitor.ip, sessionId), warningsIn(visitor.ip, sessionId)]);
  if (block) {
    sendBlocked(res, block);
    return;
  }

  const chat = await Chat.findOne({ sessionId })
    // (callNow: the typed "call me now" step — without it a "haan" or the OTP typed for the call was never taken up, 26 Nov
    // 2026; offTopic: how often this chat went off-topic before, for her firmer line the second time)
    // (unblockedAt / blockReminderAt: back after a block, her polite reminder once)
    .select({ lead: 1, enquiryId: 1, aiQuestions: 1, generalQuestions: 1, language: 1, replyIn: 1, closed: 1, agent: 1, memory: 1, callback: 1, callNow: 1, packageDetails: 1,offTopic: 1, unblockedAt: 1, blockReminderAt: 1, phoneVerifiedAt: 1, "workflow.status": 1, messages: { $slice: -HISTORY_LIMIT } })
    .lean<any>();
  // The team closed this chat (admin → Chat Visitors): the website starts a new one and sends the message again
  if (chat?.closed) {
    res.status(409).json({ success: false, code: "CHAT_CLOSED", message: "This chat was closed. Starting a new one." });
    return;
  }

  // The team has taken the chat over (admin → Chat Conversations): the message is saved for them, Avani stays quiet
  if (teamHasChat(chat)) {
    const previous = chat.messages?.[chat.messages.length - 1];
    const saved = previous?.role === "user" && previous.content.trim() === message;
    const language = languageOf(message);
    await Chat.updateOne(
      { sessionId },
      {
        ...(saved ? {} : { $push: { messages: { role: "user", content: message, createdAt: new Date() } } }),
        $set: { visitor, ...(pageUrl ? { pageUrl } : {}), ...(language ? { language } : {}) },
      }
    );
    const found = contactIn(message);
    if ((found.phone && found.phone !== chat.lead?.phone) || (found.email && found.email !== chat.lead?.email)) {
      await saveTypedContact({
        sessionId,
        chat,
        phone: found.phone !== chat.lead?.phone ? found.phone : undefined,
        email: found.email !== chat.lead?.email ? found.email : undefined,
        question: message,
        wantsCall: CALL_INTENT.test(message),
        visitor,
      }).catch((error: any) => logger.error(`Could not save contact details for chat ${sessionId}: ${error?.message}`));
    }
    res.status(200).json(ApiResponse.ok("Sent to the team", { agent: true, serverTime: Date.now() }));
    return;
  }

  /* Sexual or obscene ("vagina", "porn", a porn performer's name as their own): her one line and the chat closes for 24
     hours at once, no warnings, never sent to the model (29 Nov 2026) */
  if (isObscene(message)) {
    const previous = chat?.messages?.[chat.messages.length - 1];
    const saved = previous?.role === "user" && String(previous.content || "").trim() === message;
    const { line, blockedFor } = await closeForObscene({ sessionId, message, visitor, visitorName, pageUrl, saved });
    res.setHeader("Content-Type", "text/event-stream");
    res.setHeader("Cache-Control", "no-cache");
    res.setHeader("Connection", "keep-alive");
    res.setHeader("X-Accel-Buffering", "no");
    res.flushHeaders();
    res.write(`data: ${JSON.stringify({ delta: line })}\n\n`);
    res.write(`data: ${JSON.stringify({ blocked: true, blockedFor })}\n\n`);
    res.write(`data: ${JSON.stringify({ done: true })}\n\n`);
    res.end();
    return;
  }

  // A visitor who gave their name (asked first in the chat) chats freely. Older chats without a
  // name get a few free questions; after that the website asks for name + mobile (OTP) first.
  if (!chat?.lead?.phone && !chat?.lead?.name && (chat?.aiQuestions || 0) >= FREE_AI_QUESTIONS) {
    res.status(403).json({ success: false, code: "DETAILS_REQUIRED", message: "Please share your name and mobile number to continue the chat." });
    return;
  }
  /* The AI Training search for this question (its embedding is also how an approved answer is found by meaning), made
     alongside the rest; not for a question an approved answer has in these very words (no request at all then: made
     only if the reply does go to the model after all, see knowledge) */
  // (admin → Demo Bot: a typed message reached Avani)
  traceStep(sessionId, "chat", "message", message);
  // (with the Pre-Booking Master's passages when it is about pre-booking, or follows talk of it: chat.preBooking)
  const recentTalk = ((chat?.messages || []) as { content?: string }[]).slice(-4).map((m) => String(m.content || "")).join("\n");
  let training: ReturnType<typeof knowledgeFor> | null = exactAnswer(message) ? null : knowledgeFor(message, recentTalk);
  // The team's script for the feeling in it (AI Training → Emotions), only if the model answers: the same embedding
  let feelingsAsked: Promise<string> | null = null;
  const feelings = () => (feelingsAsked ||= emotionsFor(message).catch(() => ""));
  const knowledge = () => (training ||= knowledgeFor(message, recentTalk));
  // The word that makes it a question about Bharat Organic Expo or its subjects ("" for none)
  const ours = aboutOurSubjects(message);
  const { ctx, settings } = await getBotContext("live");
  if (settings.enabled === false) {
    throw new ApiError(503, "The chat assistant is switched off right now.");
  }
  // The approved answers as approved now (AI Training → Knowledge), indexed for reuse (again only when they change)
  const liveAnswers = await withApprovedNotes(ctx.answers);
  useApprovedAnswers(liveAnswers);

  // A question already saved by trackChat (asked just before) is not saved or sent twice
  const history = chat?.messages || [];
  const last = history[history.length - 1];
  const alreadySaved = last?.role === "user" && last.content.trim() === message;
  const context = alreadySaved ? history.slice(0, -1) : history;
  // Their messages before this one (a short English remark in a Hindi chat is answered in Hindi: replyLanguage)
  const earlierSaid: string[] = context.filter((m: { role: string }) => m.role === "user").slice(-4).map((m: { content: string }) => String(m.content));
  // The language they asked her to reply in ("speak in English", "Kannada mein baat karo"), now or earlier in this chat
  const askedNow = askedLanguage(message);
  // …unless they are now writing another language than the one asked for before: what they write now comes first
  const writingNow = spokenLanguage(message);
  const replyIn: string | undefined = askedNow || (writingNow && writingNow !== chat?.replyIn ? undefined : chat?.replyIn) || undefined;

  // A mobile number / email typed in this message is saved on the enquiry before the reply, so
  // the assistant can confirm it. A number counts as a callback request when the visitor asked
  // for a call in this or their last few messages.
  const found = contactIn(message);
  const newPhone = found.phone && found.phone !== chat?.lead?.phone ? found.phone : undefined;
  const newEmail = found.email && found.email !== chat?.lead?.email ? found.email : undefined;
  const herLastSaid = String([...context].reverse().find((m: { role: string }) => m.role === "assistant")?.content || "");
  const recentAllText = [...context.slice(-6).map((m: { content: string }) => String(m.content || "")), message].join("\n");
  const askingPackageWa = asksForPackagesOnWhatsApp(message, recentAllText);
  const askingDetailWa = !askingPackageWa && asksForDetailsWhatsApp(message, herLastSaid);
  const wantsWhatsAppNow = askingPackageWa || askingDetailWa;
  const recentAsks = [...context.filter((m: { role: string }) => m.role === "user").slice(-3).map((m: { content: string }) => m.content), message].join(" \n ");
  // A callback Avani is arranging (waiting for the WhatsApp OTP, or asking the time / language): a new number typed now
  // is the number for that call
  const ongoing = activeCallback(chat);
  const wantsCall = !wantsWhatsAppNow && (CALL_INTENT.test(recentAsks) || Boolean(ongoing));

  /* "Call me now" by typing (24 Nov 2026): their choice of a call now ("abhi baat karwao", "abhi" to her offer or to the
     callback's "when?"), or her asking for the number for it ([[CALL_NOW_ASK]], an emergency): their saved number
     confirmed or a number asked for, its WhatsApp OTP unless verified or urgent, then their phone is called and handed
     to the team (chat.phonecall). It comes before the callback. */
  const choseNow = message.length <= 120 && NOW_TIME.test(message) && !NOT_NOW.test(message);
  const typedStep = TYPED_STEPS.includes(chat?.callNow?.status);
  // …or a yes to her offer of it (Module 07 asks "यदि आपकी अनुमति हो…": "haan", "ji", "theek hai", "kar do")
  const saidYes = message.length <= 60 && SAID_YES.test(message.trim()) && !SAID_NO.test(message) && NOW_OFFERED.test(herLastSaid);
  const startNow =
    !typedStep &&
    ((CALL_NOW_ASKED.test(message) && !NOT_NOW.test(message)) || saidYes || (choseNow && (NOW_OFFERED.test(herLastSaid) || (ongoing !== null && ongoing.status !== "otp"))));
  let callTurn: CallNowReply | null = null;
  if (startNow || typedStep) {
    // (her words in the language they write in: a bare number or code takes it from their earlier words)
    const worded = [message, ...context.filter((m: { role: string }) => m.role === "user").map((m: { content: string }) => m.content).reverse()].find((t: string) =>
      /\p{L}{2,}/u.test(String(t))
    );
    const lang = !worded ? (chat?.language === "en" ? "en" : "hi") : languageOf(worded) === "en" ? "en" : /[\u0900-\u097F]/.test(worded) ? "hi" : "hinglish";
    callTurn = await callNowTurn({ sessionId, chat, message, lang, start: startNow, urgent: isUrgent(recentAsks), phone: found.phone }).catch((error: any) => {
      logger.warn(`Chatbot: "call me now" by typing failed (${sessionId}): ${error?.message}`);
      return null;
    });
  }
  let callbackSaved = false;
  if (newPhone || newEmail) {
    try {
      await saveTypedContact({ sessionId, chat, phone: newPhone, email: newEmail, question: message, wantsCall: wantsCall && !callTurn, visitor });
      callbackSaved = Boolean(wantsCall && newPhone && !callTurn);
    } catch (error: any) {
      logger.error(`Could not save contact details for chat ${sessionId}: ${error?.message}`);
    }
  }
  // "Haan, isi number par" to her asking whether the team should call the number already saved (she names its last
  // four digits): that is a callback request on that number
  const savedPhone: string = chat?.lead?.phone || "";
  const lastReply = String([...context].reverse().find((m: { role: string }) => m.role === "assistant")?.content || "");
  // (not while a callback is being arranged: her questions then name the number too)
  const confirmsSaved =
    !callTurn &&
    !ongoing &&
    !wantsWhatsAppNow &&
    !chat?.packageDetails?.status &&
    !newPhone &&
    savedPhone &&
    lastReply.includes(savedPhone.slice(-4)) &&
    message.length <= 60 &&
    (AGREES.test(message.trim()) || (/call\s*-?\s*back|कॉल-?\s*बैक/i.test(message) && !NOT_NOW.test(message.replace(/call\s*-?\s*back|कॉल-?\s*बैक/gi, ""))));
  if (confirmsSaved) {
    try {
      await saveTypedContact({ sessionId, chat, phone: savedPhone, question: message, wantsCall: true, visitor });
      callbackSaved = true;
      // (Demo Bot's "Lead to team" lights up once it goes to the team: finalizeCallback)
    } catch (error: any) {
      logger.error(`Could not save the callback request for chat ${sessionId}: ${error?.message}`);
    }
  }
  // The callback: a number for it sends the WhatsApp OTP that confirms the number; while it is being arranged, the
  // visitor's words give the code (or say they'd rather not), the time and the language
  let flow: CallbackStep | undefined;
  let callbackComplete = false;
  try {
    if (callbackSaved) {
      const phone = (newPhone || savedPhone) as string;
      const verifiedAt = phone === chat?.lead?.phone && chat?.phoneVerifiedAt ? chat.phoneVerifiedAt : null;
      // An accident, an injury or a death just now: the team gets it at once, once the OTP confirms the number (no questions)
      const urgent = isUrgent(recentAsks);
      ({ step: flow, complete: callbackComplete } = await startCallback({
        sessionId,
        phone,
        name: chat?.lead?.name,
        channel: "chat",
        verifiedAt,
        existing: chat?.callback,
        urgent,
        chatLanguage: chat?.language === "en" ? "English" : "Hindi",
      }));
    } else if (ongoing && !callTurn) {
      const read = await readCallbackReply(lastReply, message, ongoing.status === "otp");
      // At the review ("क्या यह सब सही है?"): a plain yes ("haan", "theek hai", "avashya") registers the callback
      if (ongoing.status === "confirm" && REVIEW_YES.test(message.trim()) && !REVIEW_NO.test(message)) read.confirmsTopic = true;
      ({ step: flow, complete: callbackComplete } = await applyCallback(sessionId, ongoing, read, chat?.lead?.name || ""));
    }
  } catch (error: any) {
    logger.error(`Could not move the callback of chat ${sessionId} on: ${error?.message}`);
  }
  /* The Sewa packages / requested details on WhatsApp (chat.packages): either continuing an offer/number turn OR handling
     a direct request ("mujhe yeah package whatsapp krdo", "details whatsapp pe bhejo") */
  let packages: PackageStep | undefined;
  if (!flow && !callTurn && !ongoing) {
    if (chat?.packageDetails?.status && !askingDetailWa) {
      packages = await typedPackageTurn(sessionId, chat.packageDetails, message, found.phone).catch((error: any) => {
        logger.warn(`Avani: the package details step failed (${sessionId}): ${error?.message}`);
        return undefined;
      });
    }
    if (!packages && askingPackageWa) {
      packages = await packageStep({
        sessionId,
        channel: "chat",
        phone: found.phone,
        direct: true,
        resend: /dobara|fir\s*se|again|nahi\s*aaya|दोबारा/iu.test(message),
      }).catch((error: any) => {
        logger.warn(`Avani: direct package WhatsApp failed (${sessionId}): ${error?.message}`);
        return undefined;
      });
    } else if (!packages && askingDetailWa) {
      packages = await packageStep({
        sessionId,
        channel: "chat",
        phone: found.phone,
        direct: true,
        customText: herLastSaid,
      }).catch((error: any) => {
        logger.warn(`Avani: direct detail WhatsApp failed (${sessionId}): ${error?.message}`);
        return undefined;
      });
    }
  }
  /* They said no to her offer of the call now earlier in this chat ("No thanks" — 28 Nov 2026, offered again at once,
     then once more): not offered again (they can still ask for it themselves) */
  const declinedCallNow = [...context, { role: "user", content: message }].some(
    (m: { role: string; content?: unknown }, i: number, all: { role: string; content?: unknown }[]) =>
      m.role === "user" && SAID_NO.test(String(m.content ?? "")) && i > 0 && all[i - 1].role === "assistant" && offersCallNow(all[i - 1].content)
  );
  // "Call me now" can be offered (someone in the Transfer Team, the phone line, its hours): she offers it with a call back
  const callNow = !flow && !callTurn && !packages && !declinedCallNow && (await callNowAvailable().catch(() => false));
  const contact = {
    phone: newPhone || chat?.lead?.phone,
    email: newEmail || chat?.lead?.email,
    saved: [...(newPhone || confirmsSaved ? ["phone" as const] : []), ...(newEmail ? ["email" as const] : [])],
    callback: callbackSaved,
    flow,
    callNow,
    packages,
  };
  const who = { name: chat?.lead?.name || undefined, salutation: chat?.lead?.salutation || undefined, nameHi: nameInHindi(chat?.lead) };

  /* Their goodbye ("nahi ab nahi chahiye, thank you" to her "kya aur kuch madad karun?", or "bye"): the ending the team
     set (admin → AI Training → Ending), word for word, with their name — not a line of the model's own (it closed with
     "Dhanyavaad… Namo Gange Namaskar", 21 Nov 2026). After a death or a hard time the model closes (with condolence). */
  const herLast = String([...context].reverse().find((m: { role: string }) => m.role === "assistant")?.content || "");
  const grief = /देहांत|निधन|गुज़र|गुजर|मृत्यु|स्वर्गवास|नहीं\s*रहे|dehant|nidhan|guzar|gujar|swargvas|passed\s+away|\bdied\b|\bdeath\b/i.test(
    context
      .filter((m: { role: string }) => m.role === "user")
      .slice(-8)
      .map((m: { content: string }) => m.content)
      .join(" \n ")
  );
  const goodbye = !flow && !callTurn && !packages && !contact.saved.length && !grief ? goodbyeIn(message, herLast) : null;
  let closingWords: string | undefined;
  if (goodbye) {
    try {
      const { ending } = await getTrainingSettings();
      const first = (who.salutation || who.name || "").trim().split(/\s+/)[0] || "";
      const line = endingFor(goodbye === "en" ? ending.en : ending.hi, goodbye === "hi" && who.nameHi ? who.nameHi : first).trim();
      // Typed in Roman letters: the Hindi ending in Roman letters too (as in the rest of her replies), else as it is
      closingWords =
        goodbye === "hinglish"
          ? (await Promise.race([toHinglish(line).catch(() => ""), new Promise<string>((resolve) => setTimeout(() => resolve(""), 2500))])) || line
          : line;
    } catch (error: any) {
      logger.warn(`Chatbot: couldn't make the ending (${sessionId}): ${error?.message}`);
    }
  }

  // Digits typed as their number that can't be one (1234567890, 9999999999, 13 digits): said so, and asked again
  // (only as an answer to her asking for a number, or a message that is just the number: not an order id or an Aadhaar)
  const asNumber = /नंबर|number|mobile|मोबाइल/i.test(herLastSaid) || message.replace(/[\d\s+\-।.]/g, "").length <= 3;
  // (not while the OTP is awaited: those digits are the OTP, 2 Dec 2026)
  const badNumber = !callTurn && !found.phone && asNumber && ongoing?.status !== "otp" ? numberProblem(message) : null;
  const wrongNumber = badNumber
    ? wrongNumberWords(badNumber, languageOf(message) === "en" ? "en" : /[\u0900-\u097F]/.test(message) ? "hi" : chat?.language === "en" ? "en" : "hinglish")
    : undefined;

  /* The callback's review (its confirm step): name, number, topic, time and language, word for word — the visitor says
     yes before it is registered (24 Nov 2026). Built here, not left to the model, so every detail is shown as noted. */
  let reviewWords: string | undefined;
  if (flow && (flow.event === "confirm_topic" || flow.event === "confirm_waiting")) {
    try {
      const now = await Chat.findOne({ sessionId }).select({ callback: 1, memory: 1, lead: 1 }).lean<any>();
      const cb = now?.callback || {};
      const asked = [...context.filter((m: { role: string }) => m.role === "user").map((m: { content: string }) => m.content), message]
        .reverse()
        .find((t: string) => t.trim().length > 12 && !/^\d[\d\s-]*$/.test(t.trim()));
      const topic = String(cb.topic || now?.memory?.need || asked || "Bharat Organic Expo services")
        .replace(/\s+/g, " ")
        .trim()
        .slice(0, 140);
      const lang = languageOf(message) === "en" ? "en" : /[\u0900-\u097F]/.test(message) ? "hi" : "hinglish";
      const name = now?.lead?.name && now.lead.name !== "Visitor" ? String(now.lead.name) : "";
      reviewWords = callbackReview({ name, last4: flow.last4, verified: Boolean(cb.verifiedAt), topic, time: flow.preferredTime, language: flow.language, lang, after: flow.after });
    } catch (error: any) {
      logger.warn(`Chatbot: couldn't make the callback review (${sessionId}): ${error?.message}`);
    }
  }

  /* An approved answer (Chatbot Manager, published) to this very question: the team's own words, with no OpenAI reply.
     Not while a callback is being arranged or contact details have just come in: her reply then takes those steps. Its
     embedding is the one the AI Training search above has just made (cached), so this costs no extra request. */
  const approved =
    !closingWords && !flow && !callTurn && !packages && !contact.saved.length && !callbackSaved ? await findApprovedAnswer(message).catch(() => null) : null;
  const approvedWords = approved ? answerIn(approved.answer, languageOf(message) === "en" ? "en" : "hi") : undefined;

  /* Avani's Module 31, before a reply from the model: the monthly budget and the visitor's fair use of the day. A death,
     an emergency, a complaint or a question about our services is never limited (until the whole budget is used); ordinary
     talk past its limit gets fixed words with the helpline instead of a reply (chat.budget). Also how many general
     questions she may still answer (the chat's limit, the visitor's day, the budget). */
  // (the language of fixed lines: the one they asked for, else what they write — a short "yes" in an English chat: English)
  const typedLang = fixedLineLanguage(message, earlierSaid, replyIn);
  const typedFirst = (who.salutation || who.name || "").trim().split(/\s+/)[0] || "";
  /* A question about the chatbot's own system (its AI or model, keys, prompt, code, "I am the admin"), or a request to
     write code or build software (26 Nov 2026): fixed words, never the model (chat.offtopic). Not while a callback or a
     call now is being arranged. */
  /* Back after a block (her closing line is in this chat, or the team lifted its block): her next reply from the model
     begins with a polite reminder of why the chat was closed, and a request not to do it again — once (26 Nov 2026) */
  const blockedAt = Math.max(
    0,
    ...[
      [...context].reverse().find((m: { role: string; content?: string }) => m.role === "assistant" && CLOSING_SAID.test(String(m.content || "")))?.createdAt,
      chat?.unblockedAt,
    ]
      .filter(Boolean)
      .map((at) => new Date(at).getTime())
      .filter((at) => Number.isFinite(at))
  );
  const welcomeBack = blockedAt > 0 && (!chat?.blockReminderAt || new Date(chat.blockReminderAt).getTime() < blockedAt);
  const outsideSteps = !closingWords && !wrongNumber && !callTurn && !packages && !reviewWords && !approvedWords && !flow && !ongoing && !callbackSaved && !contact.saved.length;
  const offTopic = outsideSteps ? offTopicKind(message, ours) : null;
  const typedName = typedLang === "hi" ? who.nameHi || typedFirst : typedFirst;
  /* "blah blah blah" (nothing to answer), and whether the message is a general question (maths, pizza, cloud prices…),
     asked of the model while the budget is checked (27 Nov 2026: only the model's marker counted them, and it often left
     it out). Their steps, by the chat's off-topic messages so far (chat.offtopic offTopicStep): a brief answer the first
     times, then no answer and that the chat may be paused, then the pause. Never about our subjects. */
  const nonsense = outsideSteps && !offTopic && isNonsense(message);
  // Lorem ipsum: off-topic the first time (a warning), the chat paused the second (7 Dec 2026)
  const lorem = outsideSteps && isLoremIpsum(message);
  const loremBefore = Number(chat?.offTopic?.lorem) || 0;
  const generalAsked = outsideSteps && !offTopic && !ours && !nonsense ? isGeneralQuestion(message, herLastSaid, sessionId) : null;
  const [gate, generalNow]: [TypedGate, boolean] = await Promise.all([
    typedGate({
      sessionId,
      message,
      recent: [recentAsks, herLastSaid].join(" \n "),
      need: memoryOf(chat)?.need,
      flow: Boolean(flow || callbackSaved || contact.saved.length || ongoing || packages),
      chatGeneral: chat?.generalQuestions || 0,
      chatLimit: generalLimit(),
      lang: typedLang,
      name: typedLang === "hi" ? who.nameHi || typedFirst : typedFirst,
    }).catch((error: any): TypedGate => {
      logger.warn(`Chatbot: budget / fair use not checked (${sessionId}): ${error?.message}`);
      return { general: { used: chat?.generalQuestions || 0, limit: generalLimit() }, ordinary: false };
    }),
    generalAsked ? Promise.race([generalAsked, new Promise<boolean>((resolve) => setTimeout(() => resolve(false), TYPED_GENERAL_WAIT_MS))]) : Promise.resolve(false),
  ]);
  const offBefore = offTopicSoFar(chat);
  const offStep = lorem ? (loremBefore >= 1 ? "pause" : "warnLast") : offTopic || nonsense || generalNow ? offTopicStep(offBefore) : null;
  const pauseMinutes = offTopicBlockSettings().minutes;
  // (the second time the chat goes off-topic, her firmer line: "कृपया ऐसे सवाल बार-बार न पूछें", 26 Nov 2026)
  const offTopicWords =
    offStep === "pause"
      ? offTopicBlockLine(typedLang, typedName, pauseMinutes)
      : lorem
        ? loremLine(typedLang, typedName, pauseMinutes)
      : offStep === "warn" || offStep === "warnLast"
        ? offTopicLimitLine(typedLang, typedName, pauseMinutes, offStep === "warnLast")
        : nonsense
          ? nonsenseLine(typedLang, typedName)
          : offTopic
            ? offTopicReply(
                offTopic,
                typedLang,
                typedName,
                chat?.offTopic?.count || 0,
                context.filter((m: { role: string }) => m.role === "assistant").map((m: { content: string }) => String(m.content)),
                message
              )
            : undefined;
  if (offStep) logger.info(`Chatbot: off-topic (${offTopic || (generalNow ? "general question" : "nonsense")}), ${offBefore} before it in this chat: ${offStep} (${sessionId})`);
  const willAsk = !closingWords && !wrongNumber && !callTurn && !reviewWords && !approvedWords && !offTopicWords;
  const limitWords = willAsk ? gate.words : undefined;

  res.setHeader("Content-Type", "text/event-stream");
  res.setHeader("Cache-Control", "no-cache");
  res.setHeader("Connection", "keep-alive");
  res.setHeader("X-Accel-Buffering", "no");
  res.flushHeaders();

  const send = (data: Record<string, unknown>) => {
    if (!res.writableEnded) res.write(`data: ${JSON.stringify(data)}\n\n`);
  };

  // Stop paying for tokens nobody will read
  const controller = new AbortController();
  res.on("close", () => {
    if (!res.writableEnded) controller.abort();
  });

  // The model ends an unanswerable reply with NO_ANSWER_MARKER, and an answered general question with GENERAL_MARKER.
  // Text that could be the start of a marker is held back until it is clear, so the visitor never sees it.
  // …and the visitor's new name with [[NAME:…]] (saved below)
  const MARKERS = [NO_ANSWER_MARKER, GENERAL_MARKER, ABUSE_MARKER, CALL_OFFER_MARKER, CALL_NOW_ASK_MARKER, PACKAGE_OFFER_MARKER, NAME_MARKER_START];
  // (our package names spelt right: "समन सेवा" → "सम्मान सेवा", 26 Nov 2026; "[नाम]" from the manual: their name, 28 Nov)
  const theirName = { hi: who.nameHi, en: String(who.salutation || (who.name && who.name !== "Visitor" ? who.name : "")).trim().split(/\s+/)[0] || undefined };
  const unmarked = (text: string) =>
    fillName(
      ourNames([NO_ANSWER_MARKER, GENERAL_MARKER, ABUSE_MARKER, CALL_OFFER_MARKER, CALL_NOW_ASK_MARKER, PACKAGE_OFFER_MARKER].reduce((t, m) => t.split(m).join(""), text).replace(new RegExp(NAME_MARKER.source, "g"), "")),
      theirName
    );
  /* After the final warning (three in this chat) her reply is held until it is whole: abusive again, it isn't shown —
     the chat closes instead (blocked for a day, with one closing line) */
  const lastChance = warned >= STRIKES_TO_BLOCK - 1;
  let reply = "";
  let sent = 0;
  // Her reply showed code or the system's insides (it is replaced), and whether the model was asked at all
  let leaked: "coding" | "system" | null = null;
  let askedModel = false;
  // The general questions were used up, yet the model answered one: Module 31's line was shown instead
  let usedUpReplaced = false;
  // An abusive message: a warning counted (for the developers' off-topic alert too)
  let struck = false;
  // Paused for off-topic messages past the number allowed: for this long (ms)
  let offClosedMs = 0;
  const flush = (final: boolean) => {
    if (lastChance && !final) return;
    let clean = unmarked(reply);
    // About Bharat Organic Expo's subjects: no line that it is a different question (held until her first sentences are known)
    if (ours) {
      if (!final && sent === 0 && !firstSentencesKnown(clean)) return;
      clean = withoutDifferentLine(clean);
    }
    let safe = clean.length;
    if (!final) {
      // (…and the start of a misspelt package name, put right once it is whole: ourNames)
      const longest = Math.max(...[...MARKERS, ...NAME_FIX_STARTS].map((m) => m.length)) - 1;
      for (let k = Math.min(longest, clean.length); k > 0; k--) {
        const tail = clean.slice(-k);
        if (MARKERS.some((m) => m.startsWith(tail)) || NAME_FIX_STARTS.some((m) => m.startsWith(tail.toLowerCase()))) {
          safe = clean.length - k;
          break;
        }
      }
      // A name marker begun but not closed yet
      const open = clean.lastIndexOf(NAME_MARKER_START);
      if (open >= 0) safe = Math.min(safe, open);
    }
    if (safe > sent) {
      send({ delta: clean.slice(sent, safe) });
      sent = safe;
    }
  };

  try {
    if (closingWords) {
      reply = closingWords;
      logger.info(`Chatbot: their goodbye answered with the team's ending, no OpenAI reply (${sessionId})`);
    } else if (wrongNumber) {
      reply = wrongNumber;
      logger.info(`Chatbot: a number that isn't one answered (${sessionId})`);
    } else if (callTurn) {
      reply = callTurn.words;
      logger.info(`Chatbot: "call me now" step answered in fixed words (${sessionId})`);
    } else if (reviewWords) {
      reply = reviewWords;
      logger.info(`Chatbot: the callback's review shown for their yes (${sessionId})`);
    } else if (approvedWords) {
      reply = approvedWords;
      traceStep(sessionId, "chat", "approved", approved!.answer.question);
      logger.info(`Chatbot: approved answer ${approved!.answer.id ?? ""} given (${approved!.how}${approved!.how === "similar" ? ` ${approved!.score.toFixed(2)}` : ""}), no OpenAI reply`);
    } else if (offTopicWords) {
      reply = offTopicWords;
      traceStep(sessionId, "chat", "reply", `${offTopic || (generalNow ? "general" : "nonsense")} question: fixed words (${offStep})`);
      logger.info(
        `Chatbot: ${offTopic === "system" ? "a question about the chatbot's own system" : offTopic === "coding" ? "a request for code" : offTopic ? "a request to write a letter / message (or for abusive words)" : generalNow ? "a general question past the limit" : "nonsense"} — answered in fixed words, no OpenAI reply (${sessionId})`
      );
    } else if (limitWords) {
      reply = limitWords;
      logger.info(`Chatbot: fair use / budget (Module 31): ${gate.why} — answered in fixed words, no OpenAI reply (${sessionId})`);
    } else {
      const client = getOpenAI();
      if (!client) throw new Error("OPENAI_API_KEY is not configured");

      const model = env.OPENAI_MODEL;
      const [taught, feelingsNote] = await Promise.all([knowledge(), feelings()]);
      traceStep(sessionId, "chat", "knowledge", `${taught.passages.length} pieces found`);
      if (feelingsNote) traceStep(sessionId, "chat", "emotions", feelingsNote.match(/• "([^"]+)"/)?.[1]);
      const openaiAt = Date.now();
      const stream = await client.responses.create(
        {
          model,
          instructions:
            // General questions: how many this chat has had, against the limit in admin → Chatbot Settings, the visitor's day
            // and the budget (the server counts)
            buildInstructions(who, { ...ctx, answers: liveAnswers, training: taught, general: { ...gate.general, marker: true } }, contact, memoryOf(chat)) +
            // Said their name in one of her last few replies: not again now
            (saidNameRecently(
              who.salutation || who.name,
              forModel(context)
                .filter((m) => m.role === "assistant")
                .map((m) => String(m.content))
            )
              ? `\n\n${NO_NAME_THIS_TIME}`
              : "") +
            `\n\n${replyLanguage(message, earlierSaid, replyIn)}`,
          // Said again right before the message: followed far more reliably there than at the end of the long rules
          // The exact dates of a festival they ask about ("rakhi kab hai"), worked out in code, right before the message
          input: [
            ...forModel(context),
            { role: "developer" as const, content: replyLanguage(message, earlierSaid, replyIn) },
            // Abuse warnings given in this chat so far (hers and the website filter's): the next stage of rule 5c
            ...(warned
              ? [
                  {
                    role: "developer" as const,
                    content: `ABUSE WARNINGS SO FAR IN THIS CHAT: ${warned} of 3. Only if THIS message is itself abusive: give the next stage${
                      warned >= 3 ? " (the final warning was given already)" : ""
                    }. An apology ("sorry", "माफ़ कीजिए", "galti ho gayi") or any ordinary message is NOT abusive: no warning, no ${ABUSE_MARKER}, nothing about blocking — accept an apology kindly and help them.`,
                  },
                ]
              : []),
            ...(festivalFacts(message) ? [{ role: "developer" as const, content: festivalFacts(message)! }] : []),
            // …and any other date they name ("बारह November"), passed or coming, worked out in code
            ...(dateFacts(message) ? [{ role: "developer" as const, content: dateFacts(message)! }] : []),
            // About Bharat Organic Expo or its subjects (asthi visarjan, Ganga, a festival…), however indirectly: hers to answer
            ...(ours ? [{ role: "developer" as const, content: ourSubjectNote(ours) }] : []),
            // A general question she may still answer (the check above): briefly, then back to our services, marked
            ...(generalNow && offStep === "answer"
              ? [{ role: "developer" as const, content: `${generalNote(offBefore + 1, generalLimit())} End that reply with ${GENERAL_MARKER}.` }]
              : []),
            // A feeling in it: the team's script for it (AI Training → Emotions)
            ...(feelingsNote ? [{ role: "developer" as const, content: feelingsNote }] : []),
            /* A senior can be reached by phone now: the call now instead of a call back, said right before the message — in
               the long rules it lost to the call back line in the team's "Prices" instruction (26 Nov 2026: after a rate,
               only "call-back arrange karwa doon?", and no Call me now card) */
            ...(callNow ? [{ role: "developer" as const, content: callNowNote(typedLang, typedName) }] : []),
            // Back after a block: her polite reminder first, once
            ...(welcomeBack ? [{ role: "developer" as const, content: welcomeBackNote(typedLang, typedName) }] : []),
            { role: "user" as const, content: message },
          ],
          max_output_tokens: 800,
          // Reasoning models spend output tokens on thinking; keep it light for short FAQ answers.
          ...(/^(gpt-5|o\d)/.test(model) ? { reasoning: { effort: "low" as const } } : {}),
          stream: true,
        },
        { signal: controller.signal }
      );

      for await (const event of stream) {
        if (event.type === "response.output_text.delta") {
          reply += event.delta;
          // Code, or the system's insides (a backstop: such questions get fixed words before the model): never shown
          leaked = leakIn(unmarked(reply));
          if (leaked) break;
          flush(false);
        } else if (event.type === "response.completed") {
          recordUsage(sessionId, fromResponses(model, event.response?.usage));
          traceStep(sessionId, "chat", "openai", model, Date.now() - openaiAt);
        } else if (event.type === "response.failed" || event.type === "error") {
          throw new Error(`OpenAI stream failed: ${JSON.stringify(event)}`);
        }
      }
      askedModel = true;
    }

    /* Code or the system's insides in her reply: what was shown is replaced by her fixed line (the website shows an
       { error } in place of the reply so far) */
    if (leaked) {
      reply = offTopicLine(leaked, typedLang, typedName);
      send({ error: reply });
      sent = reply.length;
      logger.warn(`Chatbot: her reply showed ${leaked === "coding" ? "code" : "the system's insides"} — replaced by her fixed line (${sessionId})`);
    }
    /* The general questions are used up, yet the model answered one (marked so): her line that she won't answer such
       questions and the chat may be paused instead, as when the check catches one first (chat.offtopic offTopicStep) */
    else if (askedModel && !ours && reply.includes(GENERAL_MARKER) && gate.general.used >= gate.general.limit) {
      reply = offTopicLimitLine(typedLang, typedName, pauseMinutes, offTopicStep(offBefore) === "warnLast");
      send({ error: reply });
      sent = reply.length;
      usedUpReplaced = true;
      logger.info(`Chatbot: a general question past the limit was answered by the model — her limit line shown instead (${sessionId})`);
    }

    /* Off-topic past the number allowed in this chat (admin → Chatbot Settings → Other Questions; the team's wish, 26 Nov
       2026): her line that the chat is paused, and this browser's chat closes for the minutes set. Abusive words have their
       own warnings (not counted here, never paused here); a question about our services is never off-topic. */
    const offLimit = offTopicBlockSettings();
    const offNow =
      (askedModel || Boolean(offTopicWords)) &&
      !reply.includes(ABUSE_MARKER) &&
      !WARNING_SAID.test(reply) &&
      (Boolean(offTopicWords) ||
        Boolean(leaked) ||
        usedUpReplaced ||
        (!ours && (reply.includes(GENERAL_MARKER) || saysGeneralLines(unmarked(reply)))) ||
        romanceIn(message, unmarked(reply)));
    if ((offLimit.after > 0 && offNow && offBefore >= offLimit.after) || (lorem && loremBefore >= 1)) {
      try {
        offClosedMs = await blockChatFor(visitor.ip, sessionId, offLimit.minutes);
        reply = offTopicBlockLine(typedLang, typedName, offLimit.minutes);
        send({ error: reply });
        sent = reply.length;
        logger.info(`Chatbot: off-topic past the ${offLimit.after} allowed — chat ${sessionId} paused for ${offLimit.minutes} minutes`);
      } catch (error: any) {
        logger.warn(`Chatbot: couldn't pause chat ${sessionId} for off-topic messages: ${error?.message}`);
      }
    }

    /* An apology ("sorry", "माफ़ कीजिए") is never a warning: after three, a "sorry" closed the chat (24 Nov 2026). Her
       answer to it, held after the final warning, is a kind one if the model wrote a warning or her closing line */
    const apology = isApology(message);
    /* After the final warning only a message abusive itself closes the chat (reallyAbusive): her closing line for "ok",
       "sorry" or anything else (the model's mistake) becomes a kind answer, and nothing is counted */
    // (distress or thoughts of self-harm: never a warning or a block — safety first)
    let notAbusive = apology || isDistress(message);
    if (lastChance && (reply.includes(ABUSE_MARKER) || WARNING_SAID.test(reply) || CLOSING_SAID.test(reply))) {
      notAbusive = notAbusive || !(await reallyAbusive(message));
      if (notAbusive) {
        const english = languageOf(message) === "en";
        const first = (who.salutation || who.name || "").trim().split(/\s+/)[0];
        reply = (apology ? APOLOGY_ACCEPTED : CARRY_ON)(english, english ? first : who.nameHi || first);
        sent = 0;
        logger.info(`Chatbot: after three warnings, ${apology ? "an apology" : "a message that isn't abusive"}: not counted, not blocked (${sessionId})`);
      }
    }
    // Abusive (her reply is marked): one more warning in this chat; the fourth closes it for a day
    let closed = false;
    if (!notAbusive && !approvedWords && !closingWords && !reviewWords && !callTurn && !wrongNumber && (reply.includes(ABUSE_MARKER) || WARNING_SAID.test(reply))) {
      try {
        const strike = await addStrike(visitor.ip, sessionId);
        struck = true;
        if (strike.blocked) {
          closed = true;
          const english = languageOf(message) === "en";
          const first = (who.salutation || who.name || "").trim().split(/\s+/)[0];
          // (a serious case — her final warning gave the notice for it: message 04 carries its conditional line too)
          const serious = context.some((m: { role: string; content?: string }) => m.role === "assistant" && SERIOUS_SAID.test(String(m.content || "")));
          reply = ABUSE_CLOSING(english, strike.blockedFor === null, english ? first : who.nameHi || first, serious);
          sent = 0;
          flush(true);
          send({ blocked: true, blockedFor: strike.blockedFor });
          logger.info(`Chatbot: ${visitor.ip} blocked for a day (abusive words after three warnings)`);
        }
      } catch (error: any) {
        logger.warn(`Chatbot: couldn't count an abuse warning (${sessionId}): ${error?.message}`);
      }
    }
    if (!closed) flush(true);
    // Paused for off-topic messages: the website closes the chat for that long (her line is the reply just shown)
    if (!closed && offClosedMs) {
      send({ blocked: true, blockedFor: offClosedMs });
      closed = true;
    }
    /* Her offer of a call now ([[CALL_OFFER]]), or their asking for one ("abhi call karwa do"): the chat shows the buttons
       — on their verified number at once, else after the WhatsApp OTP (chat.phonecall) */
    if (!closed && callTurn?.offer) send({ offerCall: callTurn.offer });
    else if (!closed && callNow && reply.includes(CALL_NOW_ASK_MARKER)) {
      // She asked for (or confirmed) the number for a call now: their next message is taken as its answer
      const saved = chat?.lead?.phone ? String(chat.lead.phone) : "";
      await Chat.updateOne(
        { sessionId },
        { $set: { callNow: { status: saved ? "confirm" : "number", ...(saved ? { phone: saved } : {}), urgent: isUrgent(recentAsks), at: new Date() } } },
        { timestamps: false }
      ).catch(() => undefined);
    } else if (!closed && callNow && (reply.includes(CALL_OFFER_MARKER) || CALL_NOW_ASKED.test(message))) {
      const verified = Boolean(chat?.lead?.phone && chat?.phoneVerifiedAt);
      send({ offerCall: { verified, last4: verified ? String(chat.lead.phone).slice(-4) : "" } });
    }
    // Her offer to send the packages' details on WhatsApp: their next message is taken as the answer (chat.packages)
    if (!closed && reply.includes(PACKAGE_OFFER_MARKER)) await notePackageOffer(sessionId);
    traceStep(sessionId, "chat", "reply", reply.slice(0, 80));
    send({ done: true });
  } catch (error: any) {
    if (!controller.signal.aborted) {
      logger.error(`Chatbot reply failed: ${error?.message}`);
      // (the AI down altogether — out of credits, the key refused: the admins are told)
      const outage = aiOutage(error);
      if (outage) noteAiDown(outage);
      send({ error: FALLBACK_REPLY });
    }
  } finally {
    res.end();
  }

  // Save even a partial reply when the visitor closed the chat mid-stream
  const needsReview = reply.includes(NO_ANSWER_MARKER);
  // (a question about Bharat Organic Expo or its subjects is never counted as a general one, even if marked so)
  /* A general question answered: marked by the model, or (when it left the marker out) her reply has Module 31's lines for
     one; and a question about the system or for code, answered in fixed words (26 Nov 2026: only the marker counted, the
     model didn't mark them, and the limit of 5 never applied). Never one about Bharat Organic Expo or its subjects. */
  // (…and a general question the check found, even when it answered too late for her reply)
  const checkedGeneral = askedModel && Boolean(generalNow || (generalAsked && (await generalAsked)));
  const answeredGeneral =
    Boolean(offTopicWords) ||
    Boolean(leaked) ||
    checkedGeneral ||
    (!ours && !usedUpReplaced && (reply.includes(GENERAL_MARKER) || (askedModel && saysGeneralLines(unmarked(reply)))));
  const toldName = reply.match(NAME_MARKER)?.[1]?.trim();
  const replyText = (ours ? withoutDifferentLine(unmarked(reply)) : unmarked(reply)).trim();
  const now = new Date();
  const toSave: { role: "user" | "assistant"; content: string; createdAt: Date; needsReview?: boolean; fromAnswer?: number }[] = alreadySaved
    ? []
    : [{ role: "user", content: message, createdAt: now }];
  if (replyText)
    toSave.push({
      role: "assistant",
      content: replyText,
      createdAt: new Date(),
      ...(needsReview ? { needsReview } : {}),
      // (an approved answer: already verified, so it isn't offered for review again)
      ...(approvedWords ? { fromAnswer: Number(approved!.answer.id) || 0 } : {}),
    });

  try {
    await Chat.updateOne(
      { sessionId },
      {
        $push: { messages: { $each: toSave } },
        $set: {
          visitor,
          ...(pageUrl ? { pageUrl } : {}),
          ...(languageOf(message) ? { language: languageOf(message) } : {}),
          // The language they asked her to speak, kept for the next replies
          ...(askedNow && askedNow !== chat?.replyIn ? { replyIn: askedNow } : {}),
          // Her reminder after a block was asked for in this reply: not again
          ...(welcomeBack && askedModel ? { blockReminderAt: new Date() } : {}),
        },
        // Only an answered question uses up one of the free questions
        ...(replyText ? { $inc: { aiQuestions: 1, ...(answeredGeneral ? { generalQuestions: 1 } : {}) } } : {}),
        $setOnInsert: { visitorName },
      },
      { upsert: true }
    );
    // Put the visitor's first question on their enquiry so the team sees what they asked
    // (only while it still has no question — a reused enquiry keeps the earlier one)
    if (chat?.enquiryId) {
      await ContactEnquiry.updateOne(
        { _id: chat.enquiryId, message: { $regex: `^${NO_QUESTION_PREFIX}` } },
        { $set: { message: `Chatbot question: ${message}` } }
      );
    }
  } catch (error: any) {
    logger.error(`Could not save chat ${sessionId}: ${error?.message}`);
  }

  // Module 31 fair use: her ordinary replies and the general questions she answered count towards the visitor's day
  const fromModel = Boolean(replyText) && willAsk && !limitWords;
  if ((fromModel || offTopicWords) && (gate.ordinary || answeredGeneral)) recordUsage(sessionId, { replies: gate.ordinary ? 1 : 0, general: answeredGeneral ? 1 : 0 });

  /* Off-topic messages (code, the system, general questions, flirting, abuse): counted on the chat, and past the number set
     in admin → AI Chatbot → Off-topic Alerts the developers get a WhatsApp alert (chat.offtopic). In the background. */
  const offKinds: OffTopicKind[] = [
    ...(offTopic ? [countedAs(offTopic)] : leaked ? [leaked] : answeredGeneral || usedUpReplaced || offClosedMs ? (["general"] as const) : []),
    ...(romanceIn(message, replyText) ? (["romance"] as const) : []),
    ...(struck ? (["abuse"] as const) : []),
  ];
  if (offKinds.length) void noteOffTopic(sessionId, offKinds);
  if (lorem) void Chat.updateOne({ sessionId }, { $inc: { "offTopic.lorem": 1 } }, { timestamps: false }).catch(() => undefined);

  // They told or changed their name in the typed chat: saved on the chat and its enquiry, as the call's update_visitor does
  if (toldName) {
    try {
      const given = (await toHinglish(toldName)).replace(/[.।]+$/u, "").trim();
      if (
        given &&
        given.length <= 40 &&
        isRealName(given) &&
        /^\p{L}[\p{L}\p{M} .'-]*$/u.test(given) &&
        given !== chat?.lead?.name &&
        (await nameByModel(given, { sessionId })) !== false
      ) {
        const first = given.split(" ")[0];
        await Chat.updateOne(
          { sessionId },
          {
            $set: { "lead.name": given, visitorName: given, "lead.salutation": first },
            $push: { "workflow.activity": { $each: [{ kind: "event", text: `Visitor's name changed to ${given} in the chat`, by: "Avani", at: new Date() }], $slice: -200 } },
          },
          { timestamps: false }
        );
        if (chat?.enquiryId) await ContactEnquiry.updateOne({ _id: chat.enquiryId }, { $set: { name: given } });
      }
    } catch (error: any) {
      logger.warn(`Could not save the name told in chat ${sessionId}: ${error?.message}`);
    }
  }

  // The callback is complete: sent to the team and the visitor's WhatsApp, with the case notes refreshed from the chat so far
  if (callbackComplete) {
    void finalizeCallback(sessionId);
    return;
  }
  // The case notes are refreshed every few messages, and at once when contact details or a callback came in
  const asked = context.filter((m: { role: string }) => m.role === "user").length + 1;
  if (replyText && (asked % MEMORY_EVERY === 0 || newPhone || newEmail)) void updateMemory(sessionId);
});

// ─── Admin panel ─────────────────────────────────────────────────────────────

/** Chats started between ?from and ?to (ISO dates), optionally matching ?search. */
export const buildChatFilter = (query: Request["query"]) => {
  // The website chatbot's own chats; ?source=nophone adds the enquiries added by hand (Reports); ?source=all also the
  // phone calls with the AI Calling agents (Inbox & Leads, so their call backs are followed up there too)
  const filter: Record<string, any> =
    query.source === "all" ? {} : query.source === "nophone" ? { source: { $ne: "phone" } } : { source: { $nin: ["manual", "phone"] } };
  const from = query.from ? new Date(String(query.from)) : null;
  const to = query.to ? new Date(String(query.to)) : null;
  if ((from && Number.isNaN(from.getTime())) || (to && Number.isNaN(to.getTime()))) {
    throw ApiError.badRequest("Invalid date range");
  }
  if (from || to) {
    filter.createdAt = {};
    if (from) filter.createdAt.$gte = from;
    if (to) filter.createdAt.$lte = to;
  }
  /* Opening the website chat starts the voice call, which makes its chat at once: one closed before a word was said
     (no message, no name, no number) isn't a conversation, so it isn't listed or counted (24 Nov 2026); Chatbot Usage
     still counts it (?empty=1: the call may have used minutes) */
  if (query.empty !== "1") filter.$and = [
    {
      $or: [
        { "messages.0": { $exists: true } },
        { "lead.name": { $nin: [null, "", "Visitor"] } },
        { "lead.phone": { $nin: [null, ""] } },
        { "lead.email": { $nin: [null, ""] } },
        { source: { $in: ["manual", "phone"] } },
      ],
    },
  ];
  const search = String(query.search || "").trim().slice(0, 100);
  if (search) {
    const rx = new RegExp(escapeRegex(search), "i");
    filter.$or = [
      { "lead.name": rx },
      { "lead.email": rx },
      { "lead.phone": rx },
      { visitorName: rx },
      { "visitor.ip": rx },
      { "messages.content": rx },
    ];
  }
  return filter;
};

const userMessages = { $filter: { input: "$messages", as: "m", cond: { $eq: ["$$m.role", "user"] } } };
const assistantMessages = { $filter: { input: "$messages", as: "m", cond: { $eq: ["$$m.role", "assistant"] } } };

// GET /api/admin/chats — paginated chat list (without full transcripts)
export const getRecentChats = asyncHandler(async (req: Request, res: Response) => {
  const filter = buildChatFilter(req.query);
  const page = Math.max(1, parseInt(String(req.query.page || "1"), 10) || 1);
  const limit = Math.min(1000, Math.max(1, parseInt(String(req.query.limit || "50"), 10) || 50));

  const [result] = await Chat.aggregate([
    { $match: filter },
    { $sort: { updatedAt: -1 } },
    {
      $facet: {
        chats: [
          { $skip: (page - 1) * limit },
          { $limit: limit },
          {
            $project: {
              sessionId: 1,
              lead: 1,
              visitorName: 1,
              visitor: 1,
              phoneVerifiedAt: 1,
              feedback: 1,
              requests: 1,
              // Chatbot Leads: the callback's time, language and what it is about, and the conversation's summary
              callback: 1,
              memory: 1,
              language: 1,
              pageUrl: 1,
              enquiryId: 1,
              whatsappSentAt: 1,
              source: 1,
              manual: 1,
              workflow: 1,
              agent: 1,
              closed: 1,
              blocked: 1,
              createdAt: 1,
              updatedAt: 1,
              messageCount: { $size: "$messages" },
              questionCount: { $size: userMessages },
              firstQuestion: { $arrayElemAt: [userMessages, 0] },
              lastMessage: { $arrayElemAt: ["$messages", -1] },
            },
          },
        ],
        total: [{ $count: "count" }],
      },
    },
  ]);

  const total = result?.total?.[0]?.count || 0;
  const chats: any[] = result?.chats || [];

  res.status(200).json(
    ApiResponse.ok("Chats fetched successfully", {
      chats,
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit),
    })
  );
});

// GET /api/admin/chats/stats — totals, day-wise counts, top pages and latest questions
export const getChatStats = asyncHandler(async (req: Request, res: Response) => {
  const filter = buildChatFilter(req.query);

  const [result] = await Chat.aggregate([
    { $match: filter },
    {
      $facet: {
        totals: [
          {
            $group: {
              _id: null,
              chats: { $sum: 1 },
              leads: { $sum: { $cond: [{ $ifNull: ["$lead.phone", false] }, 1, 0] } },
              questions: { $sum: { $size: userMessages } },
              replies: { $sum: { $size: { $filter: { input: "$messages", as: "m", cond: { $eq: ["$$m.role", "assistant"] } } } } },
              whatsappSent: { $sum: { $cond: [{ $ifNull: ["$whatsappSentAt", false] }, 1, 0] } },
              engaged: { $sum: { $cond: [{ $gt: [{ $size: userMessages }, 0] }, 1, 0] } },
              verifiedLeads: { $sum: { $cond: [{ $ifNull: ["$phoneVerifiedAt", false] }, 1, 0] } },
              // Quotation / callback requests: the family support team takes these over
              handovers: { $sum: { $cond: [{ $gt: [{ $size: { $ifNull: ["$requests", []] } }, 0] }, 1, 0] } },
              feedbackYes: { $sum: { $cond: [{ $eq: ["$feedback", "yes"] }, 1, 0] } },
              feedbackNo: { $sum: { $cond: [{ $eq: ["$feedback", "no"] }, 1, 0] } },
              // Questions with no reply saved after them (AI failed, or the visitor left at the details form)
              unanswered: { $sum: { $max: [0, { $subtract: [{ $size: userMessages }, { $size: assistantMessages }] }] } },
              // Chats closed for abusive words (or by the team): Chat Visitors shows and lifts the blocks
              blocked: { $sum: { $cond: [{ $eq: ["$blocked", true] }, 1, 0] } },
            },
          },
        ],
        // Numbers that started more than one chat
        returning: [
          { $match: { "lead.phone": { $nin: [null, ""] } } },
          { $group: { _id: "$lead.phone", chats: { $sum: 1 } } },
          { $match: { chats: { $gt: 1 } } },
          { $count: "count" },
        ],
        popularQuestions: [
          { $unwind: "$messages" },
          { $match: { "messages.role": "user" } },
          { $group: { _id: { $toLower: { $trim: { input: "$messages.content" } } }, question: { $first: "$messages.content" }, count: { $sum: 1 } } },
          { $sort: { count: -1, _id: 1 } },
          { $limit: 5 },
        ],
        daily: [
          {
            $group: {
              _id: { $dateToString: { format: "%Y-%m-%d", date: "$createdAt", timezone: "Asia/Kolkata" } },
              chats: { $sum: 1 },
              questions: { $sum: { $size: userMessages } },
            },
          },
          { $sort: { _id: 1 } },
        ],
        topPages: [
          { $group: { _id: "$pageUrl", chats: { $sum: 1 } } },
          { $sort: { chats: -1 } },
          { $limit: 6 },
        ],
        latestQuestions: [
          { $unwind: "$messages" },
          { $match: { "messages.role": "user" } },
          { $sort: { "messages.createdAt": -1 } },
          { $limit: 8 },
          { $project: { chatId: "$_id", name: { $ifNull: ["$lead.name", "$visitorName"] }, content: "$messages.content", createdAt: "$messages.createdAt" } },
        ],
      },
    },
  ]);

  // Team follow-up: the current queue (every record, whatever the date range), spam left out
  const now = new Date();
  const todayStart = new Date(now);
  todayStart.setHours(0, 0, 0, 0);
  const todayEnd = new Date(todayStart.getTime() + 24 * 60 * 60 * 1000);
  const open = { "workflow.spam": { $ne: true }, "workflow.status": { $ne: "Resolved" } };
  // Filters on nested workflow paths (Mongoose types only know the top-level fields)
  const count = (where: Record<string, unknown>) => Chat.countDocuments(where as Record<string, never>);
  const [unassigned, overdue, dueToday, openComplaints, config, blockedNow] = await Promise.all([
    count({ ...open, $or: [{ "lead.phone": { $nin: [null, ""] } }, { source: "manual" }, { "requests.0": { $exists: true } }], "workflow.assignedTo": { $in: [null, "", "Unassigned"] } }),
    count({ ...open, "workflow.followUpKind": "date", "workflow.followUpAt": { $lt: now } }),
    count({ ...open, "workflow.followUpKind": "date", "workflow.followUpAt": { $gte: now, $lt: todayEnd } }),
    count({ ...open, "manual.category": "complaint" }),
    ChatbotConfig.findOne({ key: "main" }).select("versions.date updatedAt").lean<any>(),
    // Visitors (IPs) blocked right now, whatever the date range
    ChatBlock.countDocuments({ $or: [{ blockedUntil: { $gt: now } }, { "sessions.until": { $gt: now } }] }),
  ]);
  const versions = config?.versions || [];
  const contentUpdatedAt = versions.length ? versions[versions.length - 1].date : null;

  res.status(200).json(
    ApiResponse.ok("Chat stats fetched successfully", {
      followUp: { unassigned, overdue, dueToday, openComplaints },
      contentUpdatedAt,
      totals: {
        ...(result?.totals?.[0] || {
          chats: 0,
          leads: 0,
          questions: 0,
          replies: 0,
          whatsappSent: 0,
          engaged: 0,
          verifiedLeads: 0,
          handovers: 0,
          feedbackYes: 0,
          feedbackNo: 0,
          unanswered: 0,
          blocked: 0,
        }),
        returningVisitors: result?.returning?.[0]?.count || 0,
        blockedNow,
      },
      popularQuestions: (result?.popularQuestions || []).map((q: any) => ({ question: q.question, count: q.count })),
      daily: (result?.daily || []).map((d: any) => ({ date: d._id, chats: d.chats, questions: d.questions })),
      topPages: (result?.topPages || []).map((p: any) => ({ pageUrl: p._id || "", chats: p.chats })),
      latestQuestions: result?.latestQuestions || [],
    })
  );
});

// GET /api/admin/chats/:id — one chat with its full transcript
export const getChatById = asyncHandler(async (req: Request, res: Response) => {
  const id = String(req.params.id);
  if (!isValidObjectId(id)) throw ApiError.badRequest("Invalid chat id");
  const chat = await Chat.findById(id).lean();
  if (!chat) throw ApiError.notFound("Chat not found");
  res.status(200).json(ApiResponse.ok("Chat fetched successfully", chat));
});

// ─── Spoken call (Deepgram + OpenAI + Sarvam pipeline, or OpenAI Realtime over WebRTC) ──────

/* POST /api/chat/call { sdp, sessionId, pageUrl, noise } — opens a Realtime call; the browser then talks straight to OpenAI.
   POST /api/chat/call { engine: "pipeline", sessionId, pageUrl, noise } — readies a pipeline call: the answer carries a
   one-time token for the WebSocket (/api/chat/call/ws), or { engine: "realtime" } when the pipeline is off, and the
   browser then asks again with its WebRTC offer. */
/** The chat fields a spoken call needs (the website's call and AI Calling's phone calls) */
export const CALL_CHAT_FIELDS = { lead: 1, closed: 1, agent: 1, memory: 1, generalQuestions: 1, messages: { $slice: -EARLIER_IN_CALL } };

/**
 * What Avani needs to start a spoken call on a chat (loaded with CALL_CHAT_FIELDS, or null for a new one): her
 * instructions, the greeting she opens with and the name she calls them by.
 * `greeting`: another opening (a call she makes), given that name; `extra`: more rules (the phone's).
 */
export const callBrief = async (chat: any, o: { greeting?: (called: string) => string; extra?: string; website?: boolean } = {}) => {
  const [{ ctx }, training, lines] = await Promise.all([getBotContext("live"), contextFor(""), getTrainingSettings()]);
  /* The approved answers as approved now, indexed for the call to reuse (chat.pipeline) and in her rules, and their
     Hindi made ready in Devanagari for her voice now (in the background, kept), so an approved answer is said at once */
  const approved = await withApprovedNotes(ctx.answers);
  useApprovedAnswers(approved);
  for (const answer of approved) if (answer.hi) void forVoice(answer.hi).catch(() => "");
  const name = chat?.lead?.name && chat.lead.name !== "Visitor" ? (chat.lead.name as string) : undefined;
  const salutation = name ? (chat?.lead?.salutation as string) || undefined : undefined;
  const called = salutation || name || "";
  const names = { en: ctx.botName, hi: ctx.botNameHi };
  // Spoken from Devanagari, which gives the voice its natural Hindi accent (cached after the first call)
  // In the chatbot's own name (admin → Chatbot Settings), whatever the AI Training greeting says
  const opening = o.greeting ? o.greeting(called) : name ? lines.greeting.hi.callAgain.split("{name}").join(called) : lines.greeting.hi.call;
  const greeting = await forVoice(withBotName(opening, names));
  const earlier = ((chat?.messages || []) as SavedMessage[]).filter(said).map((m) => ({ ...asTurn(m), at: m.createdAt }));
  // General questions: the chat's count so far (in the call she counts on from there herself); none from 90% of the
  // monthly budget on (Avani's Module 31)
  const level = await levelNow().catch((): BudgetLevel => "ok");
  const general = generalAllowance({ chatUsed: chat?.generalQuestions || 0, chatLimit: generalLimit(), dayUsed: 0, dayLimit: 0, level });
  // (the website's call: the server checks each message for a general question and tells her — chat.pipeline)
  const instructions = callInstructions(
    { name, salutation, nameHi: nameInHindi({ name, salutation }) },
    { ...ctx, answers: approved, training, general: { ...general, server: Boolean(o.website) }, phone: true },
    { phone: chat?.lead?.phone, email: chat?.lead?.email },
    earlier,
    memoryOf(chat)
  );
  return { instructions: o.extra ? `${instructions}\n\n${withBotName(o.extra, names)}` : instructions, greeting, name: called };
};

export const startCall = asyncHandler(async (req: Request, res: Response) => {
  const pipeline = req.body.engine === "pipeline";
  const sdp = String(req.body.sdp || "").slice(0, 20000);
  if (!sdp && !pipeline) throw ApiError.badRequest("No connection offer received");
  const sessionId = String(req.body.sessionId || "").trim().slice(0, 100);
  if (!sessionId) throw ApiError.badRequest("sessionId is required");
  if (pipeline && !pipelineAvailable()) {
    res.status(200).json(ApiResponse.ok("Use the realtime call", { engine: "realtime" }));
    return;
  }
  const pageUrl = String(req.body.pageUrl || "").slice(0, 500);
  const { visitor, visitorName } = visitorOf(req);

  const block = await blockOf(visitor.ip, sessionId);
  if (block) {
    sendBlocked(res, block);
    return;
  }
  // (Avani's Module 31: no new call once the month's ordinary budget is used up; the typed chat goes on, with the helpline)
  if (!callAvailable() || !(await callAllowedByBudget("website"))) {
    res.status(503).json({ success: false, code: "CALL_UNAVAILABLE", message: "Voice calls aren't available right now. Please type your message." });
    return;
  }

  let chat = await Chat.findOne({ sessionId }).select({ lead: 1, closed: 1, agent: 1, memory: 1, generalQuestions: 1, messages: { $slice: -EARLIER_IN_CALL } }).lean<any>();
  if (teamHasChat(chat)) {
    res.status(409).json({ success: false, code: "TEAM", message: "Our team is chatting with you here. Please type your message." });
    return;
  }
  let target = sessionId;
  // The team closed this chat (admin → Chat Visitors): the call carries on in a new one
  if (chat?.closed) {
    target = randomUUID();
    chat = null;
  }
  await Chat.updateOne({ sessionId: target }, { $set: { visitor, ...(pageUrl ? { pageUrl } : {}) }, $setOnInsert: { visitorName } }, { upsert: true });

  // "Call me now" (Calling Settings): in the call too, "abhi baat karwao" has their phone called at once
  const callNow = await callNowAvailable().catch(() => false);
  // (the pipeline checks each message for a general question itself: website)
  // (no call now: a call back only, NO_CALL_NOW)
  const { instructions, greeting, name } = await callBrief(chat, { extra: callNow ? CALL_NOW_VOICE : NO_CALL_NOW, website: pipeline });
  if (pipeline) {
    const { token, maxSeconds } = preparePipelineCall({ sessionId: target, ip: visitor.ip, instructions, name, callNow });
    traceStep(target, "voice", "message", "voice call started");
    res.status(200).json(ApiResponse.ok("Call ready", { engine: "pipeline", token, sessionId: target, maxSeconds, name, greeting }));
    return;
  }
  try {
    const { sdp: answer, maxSeconds } = await openCall({ sessionId: target, ip: visitor.ip, sdp, noise: req.body.noise !== false, instructions });
    res.status(200).json(ApiResponse.ok("Call started", { sdp: answer, sessionId: target, maxSeconds, name, greeting }));
  } catch {
    res.status(503).json({ success: false, code: "CALL_UNAVAILABLE", message: "The voice call couldn't connect. Please type your message." });
  }
});

type CallTurn = { sessionId: string; role: "user" | "assistant"; heard: string; visitor: { ip: string; userAgent: string }; visitorName: string };

/* The visitor's lines in a call still being written down (fromSpeech asks the model) and saved, per chat: a tool asked
   for meanwhile (a number for a call back) waits for them, so the number they have just said is there to check */
const savingTurns = new Map<string, Promise<void>>();
const turnsSaved = async (sessionId: string, maxMs = 4000) => {
  const saving = savingTurns.get(sessionId);
  if (!saving) return;
  let timer: ReturnType<typeof setTimeout> | undefined;
  await Promise.race([saving, new Promise<void>((resolve) => (timer = setTimeout(resolve, maxMs)))]);
  clearTimeout(timer);
};

/** Saves a line said in a call (the website's or a phone call) on its chat, for the team; returns it as saved */
/* One answer of hers, once in the conversation (the team, 7 Dec 2026: Chat Conversations showed each long answer twice —
   the answer written on the screen and her spoken line "…मैंने पूरी जानकारी आपकी स्क्रीन पर लिख दी है…" — and some
   lines twice word for word). True when this line need not be saved: the same as her last line, or her spoken line for
   the answer just written; a written answer arriving after her spoken line takes its place. */
const ON_SCREEN_SAID = /स्क्रीन पर लिख दी है|full details on your screen/iu;
const SAME_ANSWER_MS = 120_000;
const firstWords = (text: string) => text.replace(/\s+/g, " ").trim().slice(0, 30);
const sameAnswerSaved = async (sessionId: string, text: string): Promise<boolean> => {
  const chat = await Chat.findOne({ sessionId }).select({ messages: { $slice: -1 } }).lean<any>();
  const last = chat?.messages?.[0];
  if (!last || last.role !== "assistant" || Date.now() - new Date(last.createdAt || 0).getTime() > SAME_ANSWER_MS) return false;
  const before = String(last.content || "").trim();
  if (before === text.trim()) return true;
  if (firstWords(before) !== firstWords(text)) return false;
  // Her spoken line after the written answer: already there
  if (ON_SCREEN_SAID.test(text) && !ON_SCREEN_SAID.test(before)) return true;
  // The written answer after her spoken line: it takes the spoken line's place
  if (ON_SCREEN_SAID.test(before) && !ON_SCREEN_SAID.test(text)) await Chat.updateOne({ sessionId }, { $pop: { messages: 1 } });
  return false;
};

const saveTurnNow = async (o: CallTurn): Promise<string> => {
  const { sessionId, role, heard, visitor, visitorName } = o;
  // Hindi (Avani's, spoken from Devanagari, and the visitor's, even when heard in Urdu letters) is shown and saved
  // as Hinglish in Roman letters (the website shows it the same way); the visitor's words misheard by the speech
  // recognizer ("Mokshabij" for Bharat Organic Expo) are put right
  const text = role === "user" ? await fromSpeech(heard) : heard;
  if (role === "user") {
    // A mobile number / email said in the call is saved on the enquiry, as in the typed chat
    const found = contactIn(text);
    if (found.phone || found.email) {
      const chat = await Chat.findOne({ sessionId }).select({ lead: 1, enquiryId: 1, "workflow.status": 1, messages: { $slice: -6 } }).lean<any>();
      const newPhone = found.phone && found.phone !== chat?.lead?.phone ? found.phone : undefined;
      const newEmail = found.email && found.email !== chat?.lead?.email ? found.email : undefined;
      if (newPhone || newEmail) {
        const recent = [...(chat?.messages || []).filter((m: { role: string }) => m.role === "user").map((m: { content: string }) => m.content), text].join(" \n ");
        await saveTypedContact({ sessionId, chat, phone: newPhone, email: newEmail, question: text, wantsCall: CALL_INTENT.test(recent), visitor }).catch((error: any) =>
          logger.error(`Could not save contact details from a call ${sessionId}: ${error?.message}`)
        );
      }
    }
  }
  const language = role === "user" ? languageOf(text) : undefined;
  if (role === "assistant" && (await sameAnswerSaved(sessionId, text))) return text;
  await Chat.updateOne(
    { sessionId },
    {
      $push: { messages: { role, content: text, createdAt: new Date() } },
      $set: { visitor, ...(language ? { language } : {}) },
      ...(role === "assistant" ? { $inc: { aiQuestions: 1 } } : {}),
      $setOnInsert: { visitorName },
    },
    { upsert: true }
  );
  return text;
};
export const saveCallTurn = (o: CallTurn): Promise<string> => {
  const job = saveTurnNow(o);
  if (o.role === "user") {
    const all = Promise.allSettled([savingTurns.get(o.sessionId), job]).then(() => undefined);
    savingTurns.set(o.sessionId, all);
    void all.then(() => {
      if (savingTurns.get(o.sessionId) === all) savingTurns.delete(o.sessionId);
    });
  }
  return job;
};

// POST /api/chat/call/turn { sessionId, role, text } — saves what was said in the call, for the team (Chat Conversations)
export const callTurn = asyncHandler(async (req: Request, res: Response) => {
  const sessionId = String(req.body.sessionId || "").trim();
  const role = req.body.role === "user" ? "user" : "assistant";
  const heard = String(req.body.text || "").trim().slice(0, 3000);
  const { visitor, visitorName } = visitorOf(req);
  if (!heard || !isLive(sessionId, visitor.ip)) {
    res.status(200).json(ApiResponse.ok("Skipped", { saved: false }));
    return;
  }
  const text = await saveCallTurn({ sessionId, role, heard, visitor, visitorName });
  res.status(200).json(ApiResponse.ok("Saved", { saved: true, text }));
});

/* Her offer of a call now: Avani's manual V1.4, Module 07 ("…यदि आपकी अनुमति हो, तो मैं अभी फ़ोन पर आपकी बात उनसे करवा
   देती हूँ…", 26 Nov 2026), or the earlier "अभी फ़ोन पर आपकी बात हमारे सीनियर अधिकारी से करवा दूँ, या कॉल-बैक…?" */
const NOW_OFFERED =
  /(?:अभी|abhi|right\s*now).{0,80}(?:करवा\s*दूँ|करवा\s*दूं|करवा\s*देती|जुड़वा\s*दूँ|जोड़\s*देती|karwa\s*doon|karwa\s*du|karwa\s*deti|judwa\s*doon|jod\s*deti|connect\s+you)|connect\s+you.{0,80}right\s*now/iu;
// …in her own words too ("main abhi team ke officer se aapki baat karwa sakti hoon"), never a call back
const OFFICER_CALL = /(?:अधिकारी|officer|सीनियर|senior).{0,40}(?:बात|baat).{0,15}(?:करवा|karwa|krwa)|(?:अभी|abhi).{0,80}(?:karwa|krwa)\s*(?:sakti|deti|doon|du)/iu;
const offersCallNow = (line: unknown) => typeof line === "string" && (NOW_OFFERED.test(line) || OFFICER_CALL.test(line)) && !/कॉल-?\s*बैक|call\s*-?\s*back/iu.test(line);
// The time they want the call back, meaning now ("abhi", "isi waqt", "turant", "now") — and words that undo that
const NOW_TIME = /abhi|abi\b|turant|foran|fauran|right\s*now|\bnow\b|immediate|asap|isi\s*wa?qt|isi\s*samay|अभी|तुरंत|फ़ौरन|फौरन|इसी\s*वक़?्?त|इसी\s*समय/iu;
const NOT_NOW = /nahi|nahin|\bnot\b|\bkal\b|baad|later|tomorrow|नहीं|नही|कल|बाद/iu;

/** What she says next for a call back in a call: the review (its confirm step) as fixed words with what was noted */
const callNext = async (sessionId: string, step: CallbackStep) => {
  if (step.event !== "confirm_topic" && step.event !== "confirm_waiting") return callbackGuide(step, true);
  const chat = await Chat.findOne({ sessionId }).select({ lead: 1, callback: 1, memory: 1 }).lean<any>();
  const cb = chat?.callback || {};
  const hindiName = nameInHindi(chat?.lead);
  const name = chat?.lead?.name && chat.lead.name !== "Visitor" ? String(chat.lead.salutation || chat.lead.name) : "";
  const topic = String(cb.topic || chat?.memory?.need || "").replace(/\s+/g, " ").trim().slice(0, 160);
  const before = step.after === "otp_verified" ? `"धन्यवाद, आपका नंबर कन्फर्म हो गया है।" then ` : "";
  return `NOTHING IS SENT YET: the request is read back for them to check before it goes to the team (24 Nov 2026). Say ${before}exactly this, filling in only the parts in < >, in Devanagari (in English if they speak English):
"कृपया एक बार अपनी कॉल-बैक की जानकारी सुन लीजिए। ${name ? `नाम: ${hindiName || `<${name}, in Devanagari>`} जी। ` : ""}मोबाइल नंबर: जो ${step.last4} पर खत्म होता है। विषय: <what the call is about, in a few Hindi words${topic ? ` (noted: ${topic})` : " (what they asked about in this conversation)"}>। समय: ${step.preferredTime ? `<${step.preferredTime}, in Hindi>` : "जितनी जल्दी हो सके"}। भाषा: ${step.language ? `<${step.language}, in Hindi>` : "कोई भी"}। क्या यह सब सही है? हाँ कहें तो मैं आपका कॉल-बैक दर्ज कर दूँ, या बताइए क्या बदलना है।"
Nothing else in this reply. Their yes ("हाँ", "ठीक है", "सही है"): callback_details with confirms_topic true. A change (the topic, time or language): callback_details with it (other_topic for the topic), then read it all back again.`;
};

/* A mobile number from the model is used only when the visitor gave it. In a call on 25 Nov 2026 she made numbers up and a
   WhatsApp OTP went to each (the example number in her rules; the visitor's "6396" padded out with its digits; eight
   digits said, made into ten), and the last was saved as theirs. Now a number must be in the visitor's own words in this
   conversation (said or typed, in digits or words, also read out across turns), or be their saved number, confirmed. */
const CALLER_LINES = 16;
const digitsIn = (texts: string[]) => texts.map((t) => withDigits(String(t || "")).replace(/\D/g, "")).join("");
/** Whether the visitor's own lines have this 10-digit number in them */
export const saidInWords = (phone: string, theirs: string[]) => /^\d{10}$/.test(phone) && digitsIn(theirs).includes(phone);
/** The visitor's last lines in this chat, and hers (once their lines still being saved are saved) */
const callerSaid = async (sessionId: string) => {
  await turnsSaved(sessionId);
  const chat = await Chat.findOne({ sessionId }).select({ messages: { $slice: -60 } }).lean<any>();
  const messages = (chat?.messages || []) as { role: string; content: string }[];
  return {
    theirs: messages.filter((m) => m.role === "user").slice(-CALLER_LINES).map((m) => String(m.content || "")),
    hers: messages.filter((m) => m.role === "assistant").slice(-6).map((m) => String(m.content || "")),
  };
};
/** The visitor said this number (a second look a moment later: their line may still be on its way from the website) */
const visitorGave = async (sessionId: string, phone: string) => {
  if (saidInWords(phone, (await callerSaid(sessionId)).theirs)) return true;
  await new Promise((resolve) => setTimeout(resolve, 800));
  return saidInWords(phone, (await callerSaid(sessionId)).theirs);
};
/** Their saved number was confirmed in this conversation: they said it, or she named its last four digits to them */
const savedConfirmed = async (sessionId: string, saved: string) => {
  const { theirs, hers } = await callerSaid(sessionId);
  const last4 = saved.slice(-4);
  return saidInWords(saved, theirs) || hers.some((t) => withDigits(t).replace(/\D/g, "").includes(last4));
};
const NUMBER_NOT_SAID = `THE VISITOR HAS NOT SAID THAT NUMBER in this conversation, so nothing was saved or sent. Never make up, guess or complete a mobile number, and never use a number from your instructions. Ask them for their full 10-digit mobile number ("कृपया अपना पूरा 10 अंकों का मोबाइल नंबर बताइए।"); once they have said it, say it back and ask if it is right, and only on their yes use exactly those digits. Never say a request is noted or an OTP was sent until a tool says so.`;
const confirmSavedFirst = (last4: string) =>
  `Their saved number hasn't been confirmed in this conversation, so nothing was sent. Ask: "क्या टीम आपको उसी नंबर पर कॉल करे जो ${last4} पर खत्म होता है?" and call request_callback (with no phone) only on their yes. Never say a request is noted or an OTP was sent before then.`;

/** What Avani asked for in a call (the website's or a phone call): `output` goes back to her; `name`: a name she saved */
export const runCallTool = async (
  sessionId: string,
  name: string,
  args: Record<string, unknown>,
  visitor: { ip: string; userAgent: string }
): Promise<{ output: unknown; name?: string }> => {
  if (name === "update_visitor") {
    const saved: string[] = [];
    // Said in Hindi it comes in Devanagari: saved (and shown) in Roman letters, like the rest of the chat
    const said = String(args.name || "").trim().replace(/\s+/g, " ");
    // (a bare word is saved only once the model finds it a name — "हवस", "King", half a sentence were saved: 2 Dec 2026;
    // no answer in time: saved, as before)
    const given = said && isRealName(said) && (await nameByModel(said, { sessionId })) !== false ? (await toHinglish(said)).replace(/[.।]+$/u, "").trim() : "";
    let savedName = "";
    if (given && given.length <= 40 && /^\p{L}[\p{L}\p{M} .'-]+$/u.test(given)) {
      await Chat.updateOne({ sessionId }, { $set: { "lead.name": given, visitorName: given } });
      savedName = given;
      saved.push("name");
    }
    // How they confirmed they like to be addressed ("Vijay" → "Vijay ji"), as in the typed chat
    const toldSalutation = String(args.salutation || "").trim().replace(/\s+/g, " ").replace(/\s+(?:ji|jee|जी)$/iu, "");
    const salutation = toldSalutation && isRealName(toldSalutation) ? (await toHinglish(toldSalutation)).replace(/[.।]+$/u, "").trim() : "";
    if (salutation && salutation.length <= 40 && /^\p{L}[\p{L}\p{M} .'-]*$/u.test(salutation)) {
      await Chat.updateOne({ sessionId }, { $set: { "lead.salutation": salutation } });
      saved.push("salutation");
    }
    const mobile = args.phone ? toTenDigitMobile(String(args.phone)) : "";
    const valid = /^[6-9]\d{9}$/.test(mobile) && !isFakeNumber(mobile) ? mobile : "";
    // (only a number they said in this conversation, or the one already saved: never one the model made up)
    const savedPhone = valid ? String((await Chat.findOne({ sessionId }).select({ "lead.phone": 1 }).lean<any>())?.lead?.phone || "") : "";
    const unsaid = Boolean(valid) && valid !== savedPhone && !(await visitorGave(sessionId, valid));
    if (unsaid) logger.warn(`Avani: update_visitor with a number the visitor didn't say (…${valid.slice(-4)}): not saved (${sessionId})`);
    const phone = valid && !unsaid ? valid : undefined;
    const emailRaw = String(args.email || "").trim().toLowerCase();
    const email = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(emailRaw) && emailRaw.length <= 100 ? emailRaw : undefined;
    if (phone || email) {
      const chat = await Chat.findOne({ sessionId }).select({ lead: 1, enquiryId: 1, "workflow.status": 1 }).lean<any>();
      await saveTypedContact({ sessionId, chat, phone, email, question: "Shared in a voice call with Avani", wantsCall: Boolean(phone), visitor });
      if (phone) saved.push("phone");
      if (email) saved.push("email");
    }
    const output = {
      saved: saved.length ? saved : "nothing valid to save",
      ...(said && !given ? { name: "not a name: ask for their name again" } : {}),
      ...(unsaid ? { phone: NUMBER_NOT_SAID } : {}),
    };
    return { output, name: savedName };
  }
  // A callback on the number she confirmed with them: the saved one, or a new one they said. The WhatsApp OTP that
  // confirms the number goes out now; she then follows the `next` she is given (the code, the time, the language).
  if (name === "request_callback") {
    const chat = await Chat.findOne({ sessionId })
      .select({ lead: 1, enquiryId: 1, callback: 1, phoneVerifiedAt: 1, language: 1, "workflow.status": 1, messages: { $slice: -8 } })
      .lean<any>();
    const said = args.phone ? toTenDigitMobile(String(args.phone)) : "";
    if (said && (!/^[6-9]\d{9}$/.test(said) || isFakeNumber(said)))
      return { output: { ok: false, next: "That number can't be a real mobile number (a series, or not 10 digits starting 6–9): say so kindly and ask for their correct 10-digit number." } };
    const saved = String(chat?.lead?.phone || "");
    const phone = /^[6-9]\d{9}$/.test(said) ? said : saved;
    if (!phone) return { output: { ok: false, next: "no mobile number saved: ask for their 10-digit number" } };
    // The OTP goes only to a number they gave: said in this conversation, or their saved one once they confirmed it
    if (phone !== saved && !(await visitorGave(sessionId, phone))) {
      logger.warn(`Avani: request_callback with a number the visitor didn't say (…${phone.slice(-4)}): no OTP sent (${sessionId})`);
      return { output: { ok: false, next: NUMBER_NOT_SAID } };
    }
    // (a phone call: the saved number is the caller's own, from the call itself, and already confirmed)
    if (phone === saved && !sessionId.startsWith("phone-") && !(await savedConfirmed(sessionId, saved))) {
      logger.info(`Avani: request_callback on the saved number before they confirmed it (…${saved.slice(-4)}): asked first (${sessionId})`);
      return { output: { ok: false, next: confirmSavedFirst(saved.slice(-4)) } };
    }
    const when = String(args.preferred_time || "").trim().slice(0, 80);
    const language = String(args.language || "").trim().slice(0, 40);
    await saveTypedContact({ sessionId, chat, phone, question: `Asked for a call back in a voice call with Avani${when ? ` (preferred time: ${when})` : ""}`, wantsCall: true, visitor });
    const verifiedAt = phone === chat?.lead?.phone && chat?.phoneVerifiedAt ? chat.phoneVerifiedAt : null;
    const { step, complete } = await startCallback({
      sessionId,
      phone,
      name: chat?.lead?.name,
      channel: "call",
      verifiedAt,
      existing: chat?.callback,
      details: { preferredTime: when || undefined, language: language || undefined },
      // An accident, an injury or a death just now, in what they said in the call: to the team at once
      urgent: isUrgent((chat?.messages || []).filter((m: { role: string }) => m.role === "user").map((m: { content: string }) => m.content).join(" \n ")),
      chatLanguage: chat?.language === "en" ? "English" : "Hindi",
    });
    if (complete) void finalizeCallback(sessionId);
    // Noted only once the number is confirmed with the OTP (26 Nov 2026)
    const waiting = step.event === "otp_sent" || step.event === "otp_waiting" || step.event === "otp_not_sent";
    return {
      output: {
        ok: true,
        noted: waiting ? "NOT YET: only once the number is confirmed with the WhatsApp OTP" : "callback request for the team",
        number_ends_in: phone.slice(-4),
        step: step.event,
        next: await callNext(sessionId, step),
      },
    };
  }
  // The code they read out from WhatsApp, or the callback's time / language / "no OTP" said in the call
  if (name === "verify_callback_otp" || name === "callback_details") {
    const chat = await Chat.findOne({ sessionId }).select({ lead: 1, callback: 1, source: 1 }).lean<any>();
    const ongoing = activeCallback(chat);
    if (!ongoing) {
      const next =
        chat?.callback?.status === "done"
          ? "The callback is already noted and sent to the team: do not ask for the OTP, time or language again."
          : "No callback is being arranged: once they want a call back and have confirmed the number, call request_callback.";
      return { output: { ok: false, next } };
    }
    const text = (value: unknown, max: number) => String(value || "").trim().slice(0, max) || undefined;
    const reply: CallbackReply =
      name === "verify_callback_otp"
        ? { code: String(args.code || "").replace(/\D/g, "") || undefined }
        : {
            declinesOtp: args.otp_declined === true,
            resendOtp: args.resend_otp === true,
            preferredTime: text(args.preferred_time, 80),
            language: text(args.language, 40),
            confirmsTopic: args.confirms_topic === true,
            otherTopic: text(args.other_topic, 200),
          };
    const { step, complete } = await applyCallback(sessionId, ongoing, reply, chat?.lead?.name || "");
    if (complete) void finalizeCallback(sessionId);
    // They want the call now ("abhi", "isi waqt"), and the team can be reached by phone: offered instead of a call back
    // (the website's call; a phone call has its own transfer)
    if (!complete && chat?.source !== "phone" && reply.preferredTime && NOW_TIME.test(reply.preferredTime) && !NOT_NOW.test(reply.preferredTime) && (await callNowAvailable().catch(() => false)))
      return {
        output: {
          ok: true,
          step: step.event,
          next: `They want the call NOW. Do not go on with the call back: call call_me_now at once (no question first), and say what its "next" tells you.`,
        },
      };
    return { output: { ok: true, step: step.event, next: await callNext(sessionId, step) } };
  }
  // "Abhi baat karwao": their phone is called now and handed to the team (the website's call ends after her line)
  if (name === "call_me_now") {
    // (a number for it: only one they said, never one the model made up)
    const asked = args.phone ? toTenDigitMobile(String(args.phone)) : "";
    if (/^[6-9]\d{9}$/.test(asked)) {
      const saved = String((await Chat.findOne({ sessionId }).select({ "lead.phone": 1 }).lean<any>())?.lead?.phone || "");
      if (asked !== saved && !(await visitorGave(sessionId, asked))) {
        logger.warn(`Avani: call_me_now with a number the visitor didn't say (…${asked.slice(-4)}): no call, no OTP (${sessionId})`);
        return { output: { ok: false, next: NUMBER_NOT_SAID } };
      }
    }
    const done = await callNowFromVoice(sessionId, {
      phone: args.phone ? String(args.phone) : undefined,
      use_saved: args.use_saved === true,
      code: args.code ? String(args.code) : undefined,
      resend: args.resend === true,
    }).catch((): VoiceCallNow => ({ ok: false as const, code: "FAILED", message: "the call couldn't be placed" }));
    if ("ask" in done) {
      const l = done.last4 || "";
      // Their "no" to the OTP: the call isn't placed without it, said kindly (26 Nov 2026)
      /* Their "no" to the OTP: said only when they refuse in words — the model said it to the code itself, three times
         (30 Nov 2026: "234348" → "मैं आपकी बात समझती हूँ…") */
      const refused = ` Digits they say (6 of them, together, spaced "2 3 4 3 4 8" or in words) ARE the OTP: call call_me_now with code at once, whatever else they say with it — never answer them with any other line. ONLY if they say in words that they won't give the OTP ("OTP nahi dunga", "nahi bataunga"): never pressure them, and never place or promise the call; say kindly: "मैं आपकी बात समझती हूँ। यह OTP सिर्फ़ यह पक्का करने के लिए है कि नंबर आपका ही है — आपकी सुरक्षा के लिए, इसके बिना मैं कॉल नहीं जोड़ पाऊँगी। जब आप तैयार हों, OTP बता दीजिए, या अभी बात करने के लिए हमारी हेल्पलाइन पर कॉल कर सकते हैं।"`;
      const next =
        done.ask === "confirm"
          ? `Ask in one short line: "जी, मैं अभी फ़ोन पर आपकी बात हमारे सीनियर अधिकारी से करवाती हूँ। क्या आपके नंबर, जो ${l} पर खत्म होता है, उसी पर कॉल करूँ?" Their yes: call_me_now with use_saved true. Another number: say it back first ("आपका नंबर … है, सही है?"), and on their yes call_me_now with phone.`
          : done.ask === "number"
            ? `Ask in one short line: "जी, मैं अभी फ़ोन पर आपकी बात हमारे सीनियर अधिकारी से करवाती हूँ। कृपया अपना 10 अंकों का मोबाइल नंबर बताइए, जिस पर कॉल आएगी।" When they say it, say it back first ("आपका नंबर … है, सही है?"); on their yes call call_me_now with phone (not request_callback).`
            : done.ask === "otp"
              ? `A 6-digit OTP has just been sent on WhatsApp to the number ending in ${l}, to confirm it is theirs. Say: "आपके WhatsApp पर, जो ${l} पर खत्म होता है, एक 6 अंकों का OTP भेजा है — कृपया वह OTP बता दीजिए, पुष्टि होते ही मैं कॉल लगवा दूँगी।" The code they say: call_me_now with code. It hasn't come: call_me_now with resend true.${refused}`
              : done.ask === "otp_resent"
                ? `A NEW OTP was just sent on WhatsApp (number ending in ${l}). Ask them to tell the latest code; then call_me_now with code.${refused}`
                : done.ask === "otp_expired"
                  ? `The code they said was right but had expired (an OTP is good for 10 minutes), so a NEW one was just sent on WhatsApp (number ending in ${l}). Never say it was wrong. Say: "वह OTP पुराना हो गया था — मैंने आपके WhatsApp पर नया OTP भेज दिया है, कृपया नया वाला बता दीजिए।" Then call_me_now with code.${refused}`
                  : `The OTP they said does NOT match. Say so gently and ask them to check the latest WhatsApp message from Bharat Organic Expo and say the code again; then call_me_now with code.${refused}`;
      return { output: { ok: true, step: done.ask, next } };
    }
    // (placed once her line has been said and this call has ended: the website asks for it then)
    if ("ready" in done)
      return {
        output: {
          ok: true,
          calling: true,
          number_ends_in: done.last4,
          next: `Their phone is being called now. Say exactly this and nothing else (the website call ends by itself after it): "ठीक है, मैं आपकी कॉल लगवा रही हूँ। आपके नंबर, जो ${done.last4} पर खत्म होता है, उस पर दस-पंद्रह सेकंड में हमारी कॉल आएगी — कृपया उसे उठाइए, वहीं मैं आपको हमारे सीनियर अधिकारी से जोड़ दूँगी। यह वेबसाइट वाली कॉल अब बंद हो रही है।" (English: "Alright, I'm placing your call. Our call will reach your number ending in ${done.last4} in ten to fifteen seconds — please pick it up, and I'll connect you to our senior officer there. This website call is ending now.")`,
        },
      };
    if ("card" in done)
      return {
        output: {
          ok: true,
          card: true,
          next: `Their number isn't verified in this chat yet: the chat shows a button for it when this call ends. Say exactly this and nothing else: "जी, मैं अभी फ़ोन पर आपकी बात हमारे सीनियर अधिकारी से करवा देती हूँ। यह वेबसाइट वाली कॉल अब बंद हो रही है। चैट में 'अभी कॉल करें' दबाकर अपना नंबर WhatsApp OTP से पक्का कर दीजिए, फिर दस-पंद्रह सेकंड में आपके फ़ोन पर हमारी कॉल आएगी।" (English: "I'll connect you with our senior officer on the phone now. This website call is ending. In the chat, tap 'Call me now' and verify your number with the WhatsApp OTP; our call will reach your phone in ten to fifteen seconds.")`,
        },
      };
    const why =
      done.code === "WAIT" || done.code === "LIMIT"
        ? "a call to them was placed just now (or several today)"
        : done.code === "UNAVAILABLE"
          ? "no one in the team can take a call right now"
          : done.code === "NOT_VERIFIED"
            ? "the number couldn't be confirmed with the WhatsApp OTP"
            : done.code === "OTP_LIMIT"
              ? "today's WhatsApp OTPs for this chat or this number are used up"
              : done.code === "CHAT_LIMIT"
                ? "several calls were placed from this chat today"
                : "the call couldn't be placed right now";
    // (without the number confirmed there is no call: and no call back either, so the helpline — no OTP left for one too)
    // (call_now_off: the website's voice call doesn't offer it again in this call — 27 Nov 2026, it was offered again at once)
    if (done.code === "NOT_VERIFIED" || done.code === "OTP_LIMIT")
      return {
        output: {
          ok: false,
          call_now_off: true,
          next: `A call now isn't possible: ${why}, and without that the call can't be connected. Say sorry kindly in one line, and that to talk right away they can call our helpline. Never promise a call.`,
        },
      };
    return {
      output: { ok: false, call_now_off: true, next: `A call now isn't possible: ${why}. Say sorry in one line and offer a call back from the team instead (request_callback), or the helpline.` },
    };
  }
  // The Sewa packages' details on WhatsApp, on their yes to her offer (chat.packages): to their confirmed number
  if (name === "send_package_details") {
    const said = args.phone ? toTenDigitMobile(String(args.phone)) : "";
    if (said && (!/^[6-9]\d{9}$/.test(said) || isFakeNumber(said)))
      return { output: { ok: false, next: "That number can't be a real mobile number (a series, or not 10 digits starting 6–9): say so kindly and ask for their correct 10-digit WhatsApp number." } };
    const saved = String((await Chat.findOne({ sessionId }).select({ "lead.phone": 1 }).lean<any>())?.lead?.phone || "");
    // (only a number they said in this conversation, never one the model made up)
    if (said && said !== saved && !(await visitorGave(sessionId, said))) {
      logger.warn(`Avani: send_package_details with a number the visitor didn't say (…${said.slice(-4)}): nothing sent (${sessionId})`);
      return { output: { ok: false, next: NUMBER_NOT_SAID } };
    }
    // (the website's call: their saved number confirmed by its last four digits first; a phone call's own number is theirs)
    if (!said && saved && !sessionId.startsWith("phone-") && !(await savedConfirmed(sessionId, saved)))
      return {
        output: {
          ok: false,
          next: `Nothing was sent: their saved number hasn't been confirmed in this conversation. Ask: "क्या मैं यह जानकारी आपके WhatsApp नंबर, जो ${saved.slice(-4)} पर खत्म होता है, उसी पर भेज दूँ?" and call send_package_details again only on their yes.`,
        },
      };
    const step = await packageStep({
      sessionId,
      channel: sessionId.startsWith("phone-") ? "phone" : "call",
      phone: said || undefined,
      code: args.code ? String(args.code) : undefined,
      resend: args.resend === true,
      direct: true,
      ...(typeof args.details === "string" && args.details.trim() ? { customText: args.details.trim() } : {}),
    });
    const l = step.last4 || "";
    const code = ` The code they read out: send_package_details with code. It hasn't come: send_package_details with resend true. They won't give it: say kindly that without it the details can't go on WhatsApp (it keeps their number safe), and name the matching pages on our website instead.`;
    const next: Record<PackageStep["event"], string> = {
      sent: `The details have just been sent on WhatsApp to the number ending in ${l}. Say: "जी, मैंने एक्सपो की जानकारी आपके WhatsApp नंबर पर (जो ${l} पर खत्म होता है) भेज दी है। आप अपना WhatsApp चेक कर लीजिए। क्या आपको कोई और सहायता चाहिए?" (English: "I've sent the full details of all three Sewa packages to your WhatsApp ending in ${l}. Please check your WhatsApp, and let me know if you need any further help.")`,
      detail_sent: `The details have just been sent on WhatsApp to the number ending in ${l}. Say: "जी, मैंने यह जानकारी आपके WhatsApp नंबर पर (जो ${l} पर खत्म होता है) भेज दी है। आप अपना WhatsApp चेक कर लीजिए। क्या आपको कोई और सहायता चाहिए?" (English: "I've sent those details to your WhatsApp ending in ${l}. Please check your WhatsApp, and let me know if you need any further help.")`,
      already_sent: `They were already sent to the number ending in ${l} a little while ago: say they are already on their WhatsApp, please check it, and ask if they need any further help.`,
      send_failed: "The WhatsApp could not be sent right now. Say sorry in one line, and name the matching pages on our website or offer a call back from the team. Never say it was sent.",
      need_number: `No mobile number is saved. Ask: "कृपया अपना 10 अंकों का WhatsApp नंबर बताइए, मैं तुरंत उसी पर जानकारी भेज दूँगी।" Say it back first ("आपका नंबर … है, सही है?"); on their yes call send_package_details with phone.`,
      otp_sent: `NOT SENT YET: a 6-digit OTP was just sent on WhatsApp to the number ending in ${l}, only to confirm the number is theirs. Say: "आपके WhatsApp पर, जो ${l} पर खत्म होता है, एक 6 अंकों का OTP भेजा है — कृपया वह बता दीजिए, पुष्टि होते ही मैं पैकेज की जानकारी भेज दूँगी।"${code}`,
      otp_resent: `A NEW OTP was just sent on WhatsApp (number ending in ${l}): ask them to say the latest code.${code}`,
      otp_expired: `The code they said was right but had expired, so a NEW one was just sent on WhatsApp (number ending in ${l}). Never say it was wrong: "वह OTP पुराना हो गया था — मैंने आपके WhatsApp पर नया OTP भेज दिया है, कृपया नया वाला बता दीजिए।"${code}`,
      otp_wrong: `The OTP they said does NOT match. Say so gently and ask them to check the latest WhatsApp message from Bharat Organic Expo and say the code again.${code}`,
      otp_failed: `The OTP was wrong too often: nothing was sent. Offer a new code (send_package_details with resend true) if they want it.`,
      otp_not_sent: "No OTP could be sent to confirm the number (or no more today), so the details can't go on WhatsApp now: say sorry in one line and name the matching pages on our website instead. Never say it was sent.",
      otp_waiting: `Still waiting for the OTP sent on WhatsApp to the number ending in ${l}: ask them gently to say it.${code}`,
    };
    return { output: { ok: step.event === "sent" || step.event === "already_sent", step: step.event, next: next[step.event] } };
  }
  if (name === "search_knowledge") {
    // (on pre-booking, the Pre-Booking Master's passages first: chat.preBooking)
    const found = await searchWithPreBooking(String(args.query || "").slice(0, 300)).catch(() => []);
    traceStep(sessionId, null, "knowledge", `${found.length} pieces found`);
    const master = found.some((p) => p.source === "pre-booking");
    // Dates in them that are before today marked "(already passed)"
    return {
      output: {
        results: found.map((p) => ({ title: p.title, text: markPastDates(p.text) })),
        ...(master
          ? { note: "The Pre-Booking Master results are the team's approved pre-booking rules: on pre-booking they win over the other results and anything older you know. Say the general rule in plain words; the amount, approval, waiver or refund for a particular booking comes from the team in writing." }
          : {}),
      },
    };
  }
  const onPhone = sessionId.startsWith("phone-");
  /* Avani's Module 31: a call with a real need or a genuine enquiry going on isn't cut off at its length — she asks for
     more time in its last minutes (the website's call and phone calls alike; the website moves its own end with it) */
  if (name === "extend_call") {
    const reason = String(args.reason || "").trim().slice(0, 80) || "-";
    const offerHelp = `Kindly tell them the call will end in a minute, and offer a call back from the team (request_callback) or the helpline${onPhone ? "" : "; they can also carry on by typing in the chat"}, so their need is still taken care of. Don't mention cost; asked about limits, the fair-use line.`;
    if (!(await extensionAllowedByBudget())) {
      logger.info(`Avani: more call time asked (${reason}), not given: the month's budget is used up (${sessionId})`);
      return { output: { ok: false, next: `No more time can be given to this call. ${offerHelp}` } };
    }
    const done = extendCall(sessionId);
    logger.info(`Avani: more call time asked (${reason}): ${done.ok ? `+${EXTEND_MINUTES} min (${done.extensions}×, ${Math.round(done.secondsLeft / 60)} min left)` : `not given (${done.why})`} (${sessionId})`);
    if (done.ok) return { output: { ok: true, seconds_left: done.secondsLeft, next: "The call goes on. Carry on helping as before, and say nothing about time." } };
    if (done.why === "early") return { output: { ok: false, seconds_left: done.secondsLeft, next: "There is still time left: carry on helping, and say nothing about time." } };
    if (done.why === "unlimited") return { output: { ok: true, next: "This call has no time limit: carry on." } };
    return { output: { ok: false, next: `No more time can be added to this call. ${offerHelp}` } };
  }
  // Details written in the chat: the website shows them itself (Chatbot.tsx); a phone call has no screen
  if (name === "show_in_chat") return { output: { ok: false, next: "There is no chat window here: say the key points briefly instead." } };
  return { output: { ok: true } };
};

// POST /api/chat/call/tool { sessionId, name, args } — what Avani asked for in the call; the result goes back to her
export const callTool = asyncHandler(async (req: Request, res: Response) => {
  const sessionId = String(req.body.sessionId || "").trim();
  const name = String(req.body.name || "");
  const args = (req.body.args && typeof req.body.args === "object" ? req.body.args : {}) as Record<string, unknown>;
  const { visitor } = visitorOf(req);
  if (!isLive(sessionId, visitor.ip)) throw ApiError.notFound("No call going on");
  res.status(200).json(ApiResponse.ok("Done", await runCallTool(sessionId, name, args, visitor)));
});

// POST /api/chat/call/end { sessionId }
export const stopCall = asyncHandler(async (req: Request, res: Response) => {
  const sessionId = String(req.body.sessionId || "").trim();
  const { visitor } = visitorOf(req);
  if (isLive(sessionId, visitor.ip)) {
    endCall(sessionId);
    // What was said in the call goes into the case notes
    void updateMemory(sessionId);
  }
  res.status(200).json(ApiResponse.ok("Call ended", null));
});

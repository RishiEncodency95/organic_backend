import { Request, Response } from "express";
import ChatbotConfig from "../../models/chat/ChatbotConfig.model";
import asyncHandler from "../../utils/asyncHandler";
import { ApiError } from "../../utils/ApiError";
import { ApiResponse } from "../../utils/ApiResponse";
import { DEFAULT_OFFTOPIC_ALERTS, alertNumbersOf, loadSiteSettings, offTopicAlertSettings } from "../chatbot/chatbot.runtime";
import { clearLiveCache, getConfigDoc } from "../chatbot/chatbot.service";
import { CHAT_OFFTOPIC_ALERT } from "../messageTemplates/messageTemplates.definitions";
import { getWhatsAppTemplate } from "../messageTemplates/messageTemplates.service";
import { recentOffTopicChats, sendOffTopicAlert } from "./chat.offtopic";

/*
 * Admin → AI Chatbot → Off-topic Alerts (developers): a WhatsApp alert once a chat has had more off-topic messages than
 * set here (coding, questions about the chatbot's own system, general questions, flirting, abuse) — chat.offtopic.
 *   GET  /admin/chatbot/offtopic-alerts        → { settings, chats, template }
 *   PUT  /admin/chatbot/offtopic-alerts        { enabled, numbers, after } → the same as GET
 *   POST /admin/chatbot/offtopic-alerts/test   { numbers? } → { sentTo, note? }  (the saved numbers when none are given)
 * The settings live with the chatbot's (ChatbotConfig.site.offTopicAlerts), saved on their own here.
 */

const view = async () => {
  const [chats, template] = await Promise.all([recentOffTopicChats(30), getWhatsAppTemplate(CHAT_OFFTOPIC_ALERT).catch(() => null)]);
  return {
    settings: offTopicAlertSettings(),
    defaults: DEFAULT_OFFTOPIC_ALERTS,
    chats,
    // The WhatsApp template (admin → Message Templates): switched on, and its AiSensy campaign ("" = sent as text by Opus)
    template: template ? { enabled: template.enabled, campaignName: template.campaignName } : null,
  };
};

export const getOffTopicAlerts = asyncHandler(async (_req: Request, res: Response) => {
  await loadSiteSettings();
  res.status(200).json(ApiResponse.ok("Off-topic alerts", await view()));
});

export const saveOffTopicAlerts = asyncHandler(async (req: Request, res: Response) => {
  const body = (req.body || {}) as Record<string, unknown>;
  const given = (Array.isArray(body.numbers) ? body.numbers : String(body.numbers ?? "").split(/[\s,;]+/)).map((n) => String(n).trim()).filter(Boolean);
  const wrong = given.find((n) => !alertNumbersOf([n]).length);
  if (wrong) throw ApiError.badRequest(`"${wrong}" isn't a WhatsApp number (10 digits, or with the country code).`);
  if (given.length > 10) throw ApiError.badRequest("Add up to 10 WhatsApp numbers.");
  const after = Number(body.after ?? DEFAULT_OFFTOPIC_ALERTS.after);
  if (!Number.isFinite(after) || after < 1 || after > 20) throw ApiError.badRequest("Alert after: a number from 1 to 20.");
  const value = { enabled: body.enabled !== false, numbers: alertNumbersOf(given), after: Math.round(after) };
  await getConfigDoc();
  await ChatbotConfig.updateOne({ key: "main" }, { $set: { "site.offTopicAlerts": value } });
  clearLiveCache();
  await loadSiteSettings();
  res.status(200).json(ApiResponse.ok("Off-topic alerts saved", await view()));
});

export const testOffTopicAlert = asyncHandler(async (req: Request, res: Response) => {
  await loadSiteSettings();
  const numbers = alertNumbersOf(Array.isArray(req.body?.numbers) && req.body.numbers.length ? req.body.numbers : offTopicAlertSettings().numbers);
  if (!numbers.length) throw ApiError.badRequest("Add a WhatsApp number first");
  const result = await sendOffTopicAlert(null, numbers);
  res.status(200).json(ApiResponse.ok(result.sentTo.length ? "Test alert sent" : "Test alert not sent", result));
});

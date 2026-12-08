import { getServiceKeys, removeServiceKeyHandler, saveServiceKeyHandler } from "./serviceKeys.controller";
import { addCartesiaKey, listCartesiaKeys, removeCartesiaKey, updateCartesiaKey } from "./cartesiaKeys.controller";
import { demoTrace } from "../chat/chat.trace";
import { separateVoicesDemo } from "../chat/voices.controller";
import { Router } from "express";
import multer from "multer";
import { protect } from "../../middlewares/auth.middleware";
import { requirePermission } from "../../middlewares/permission.middleware";
import {
  checkSources,
  createSource,
  deleteSource,
  dismissReview,
  draftAnswer,
  getManager,
  getPublicChatConfig,
  getReviewQueue,
  listSources,
  publishManager,
  restoreVersion,
  refreshSource,
  saveDraftSection,
  testBot,
  updateSource,
} from "./chatbot.controller";
import { getChatbotSettings, getVoiceCredits, listVoices, saveChatbotSettings, saveVoiceSettings, setVoiceProvider, testVoice } from "./chatbot.settings.controller";
import { getOffTopicAlerts, saveOffTopicAlerts, testOffTopicAlert } from "../chat/offtopic.controller";
import { getCosts } from "../chat/costs.controller";

const router = Router();

// Knowledge documents are read in memory and only their text is kept
const uploadKnowledge = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    if (/\.(pdf|docx|txt)$/i.test(file.originalname)) cb(null, true);
    else cb(new Error("Only PDF, DOCX or TXT files can be imported."));
  },
});

// ---- Public: website chat ----
router.get("/chat/config", getPublicChatConfig);

// ---- Admin: Chatbot Manager ----
const canView = [protect, requirePermission("perm_enquiries_view", "perm_content_view")];
const canEdit = [protect, requirePermission("perm_content_edit", "perm_settings_manage")];

// ---- Admin: Chatbot Settings (name, avatar, hold time; live at once) ----
router.get("/admin/chatbot/settings", ...canView, getChatbotSettings);
// Service Keys & Credits: only those who manage the settings
const canKeys = [protect, requirePermission("perm_settings_manage")];
router.get("/admin/service-keys", ...canKeys, getServiceKeys);
router.put("/admin/service-keys/:provider", ...canKeys, saveServiceKeyHandler);
router.delete("/admin/service-keys/:provider", ...canKeys, removeServiceKeyHandler);
// Cartesia Keys: the Cartesia accounts lined up for her voice (28 Nov 2026)
router.get("/admin/cartesia-keys", ...canKeys, listCartesiaKeys);
router.post("/admin/cartesia-keys", ...canKeys, addCartesiaKey);
router.patch("/admin/cartesia-keys/:id", ...canKeys, updateCartesiaKey);
router.delete("/admin/cartesia-keys/:id", ...canKeys, removeCartesiaKey);
router.put("/admin/chatbot/settings", ...canEdit, saveChatbotSettings);
// Developers: the off-topic WhatsApp alert (its settings are saved with the settings above)
router.get("/admin/chatbot/offtopic-alerts", ...canView, getOffTopicAlerts);
router.put("/admin/chatbot/offtopic-alerts", ...canEdit, saveOffTopicAlerts);
router.post("/admin/chatbot/offtopic-alerts/test", ...canEdit, testOffTopicAlert);
// Cost Analytics: OpenAI, Deepgram, Sarvam, ElevenLabs and Plivo, day by day for a period
router.get("/admin/chatbot/costs", ...canView, getCosts);
router.get("/admin/chatbot/settings/voices", ...canView, listVoices);
// Developers: Organic Mitra's steps as they happen (admin → AI Chatbot → Demo Bot)
router.get("/admin/chatbot/demo/trace", ...canView, demoTrace);
// Developers: a recording's voices told apart, as the website's voice call does (admin → Demo Bot → Voice separation)
const uploadDemoAudio = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 8 * 1024 * 1024, files: 1 },
  fileFilter: (_req, file, cb) => cb(null, /^audio\//.test(file.mimetype) || file.mimetype === "video/webm"),
});
router.post("/admin/chatbot/demo/voices", ...canView, uploadDemoAudio.single("audio"), separateVoicesDemo);
router.get("/admin/chatbot/voice-credits", ...canView, getVoiceCredits);
router.post("/admin/chatbot/settings/voice-test", ...canEdit, testVoice);
// Which service speaks (Service Keys & Credits' switches)
router.put("/admin/chatbot/settings/voice-provider", ...canEdit, setVoiceProvider);
// Voice Studio: the voices and how each speaks, saved on their own
router.put("/admin/chatbot/settings/voice", ...canEdit, saveVoiceSettings);
router.get("/admin/chatbot/manager", ...canView, getManager);
router.put("/admin/chatbot/manager/draft", ...canEdit, saveDraftSection);
router.post("/admin/chatbot/manager/publish", ...canEdit, publishManager);
router.post("/admin/chatbot/manager/restore", ...canEdit, restoreVersion);

router.get("/admin/chatbot/sources", ...canView, listSources);
router.post("/admin/chatbot/sources", ...canEdit, uploadKnowledge.single("file"), createSource);
router.post("/admin/chatbot/sources/check", ...canEdit, checkSources);
router.post("/admin/chatbot/sources/:id/refresh", ...canEdit, refreshSource);
router.patch("/admin/chatbot/sources/:id", ...canEdit, updateSource);
router.delete("/admin/chatbot/sources/:id", ...canEdit, deleteSource);

router.post("/admin/chatbot/test", ...canView, testBot);
// An answer for a question written by the AI from the draft knowledge, to check and approve (nothing saved)
router.post("/admin/chatbot/answers/draft", ...canEdit, draftAnswer);
router.get("/admin/chatbot/review", ...canView, getReviewQueue);
router.post("/admin/chatbot/review/dismiss", ...canEdit, dismissReview);

export default router;

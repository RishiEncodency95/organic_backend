import { translateChat } from "./chat.translate";
import * as emotions from "./chat.emotions";
import { Router } from "express";
import { getChatUsage } from "./usage.controller";
import { protect } from "../../middlewares/auth.middleware";
import { requirePermission } from "../../middlewares/permission.middleware";
import multer from "multer";
import {
  chatLimiter,
  chatLeadLimiter,
  chatHistoryLimiter,
  chatTrackLimiter,
  chatVoiceLimiter,
  chatTranscribeLimiter,
  chatCallLimiter,
  chatDuringCallLimiter,
  chatUpdatesLimiter,
} from "../../middlewares/rateLimiter.middleware";
import { validateRequest } from "../../middlewares/validate.middleware";
import { chatAbuseSchema, chatHistorySchema, chatLeadSchema, chatMessageSchema, chatResumeSchema, chatSpeakSchema, chatStartSchema, chatTrackSchema } from "./chat.schema";
import { startChat, startByName, resumeChat, trackChat, sendChatMessage, getChatHistory, getRecentChats, getChatStats, getChatById, reportAbuse, startCall, callTurn, callTool, stopCall } from "./chat.controller";
import { speakText, transcribeAudio } from "./chat.voice";
import { blockVisitor, clearVisitorChats, closeVisitorChats, deleteVisitorHistory, deleteVisitors, getVisitor, listVisitors, unblockVisitor } from "./visitors.controller";
import {
  addTraining,
  deleteTraining,
  getTraining,
  getTrainingKnowledge,
  getTrainingSettings,
  reindexTraining,
  saveTrainingSettings,
  speakTraining,
  testTraining,
  updateTraining,
  uploadTraining,
} from "./training.controller";
import { createManualEnquiry, saveInboxWorkflow } from "./inbox.controller";
import { getRoutingSettingsAdmin, saveRoutingSettings } from "./routingSettings.controller";
import { attachToChat, getLiveUpdates, releaseChat, replyToChat, takeoverChat, uploadChatFile } from "./live.controller";

import * as phonecall from "./chat.phonecall";

const router = Router();

// The visitor's voice recording (Organic Mitra's mic button): at most about a minute of speech
const uploadAudio = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 4 * 1024 * 1024, files: 1 },
  fileFilter: (_req, file, cb) => cb(null, /^audio\//.test(file.mimetype) || file.mimetype === "video/webm"),
});
// AI Training files: PDF, Word (.docx), .txt, .md or .csv
const uploadTrainingFile = multer({ storage: multer.memoryStorage(), limits: { fileSize: 20 * 1024 * 1024, files: 1 } });

// ---- Public: website chatbot (Organic Mitra) ----
router.post("/chat/lead", chatLeadLimiter, validateRequest(chatLeadSchema), startChat);
// The visitor's name (asked first in the chat); resumes their earlier chat from the same IP + name
router.post("/chat/start", chatLeadLimiter, validateRequest(chatStartSchema), startByName);
// This browser's conversation as it was left, when the page loads (read only)
router.post("/chat/resume", chatUpdatesLimiter, validateRequest(chatResumeSchema), resumeChat);
router.post("/chat/history", chatHistoryLimiter, validateRequest(chatHistorySchema), getChatHistory);
router.post("/chat/track", chatTrackLimiter, validateRequest(chatTrackSchema), trackChat);
router.post("/chat", chatLimiter, validateRequest(chatMessageSchema), sendChatMessage);
// Organic Mitra's voice: a reply read out (MP3), and what the visitor said turned into text
router.post("/chat/speak", chatVoiceLimiter, validateRequest(chatSpeakSchema), speakText);
router.post("/chat/transcribe", chatTranscribeLimiter, uploadAudio.single("audio"), transcribeAudio);
// The website's filter caught an abusive message: the fourth in one chat blocks the IP for a day
router.post("/chat/abuse", chatTrackLimiter, validateRequest(chatAbuseSchema), reportAbuse);
// A spoken call with Organic Mitra (OpenAI Realtime over WebRTC): open, save each turn, run its tools, end
router.post("/chat/call", chatCallLimiter, startCall);
router.post("/chat/call/turn", chatDuringCallLimiter, callTurn);
router.post("/chat/call/tool", chatDuringCallLimiter, callTool);
router.post("/chat/call/end", chatDuringCallLimiter, stopCall);
// Live chat: what the team wrote since then, and whether they still have the chat (asked every few seconds)
router.get("/chat/updates", chatUpdatesLimiter, getLiveUpdates);
// "Call me now": the visitor's verified mobile is called and handed to the team; the chat follows the call
router.post("/chat/call-me", chatCallLimiter, phonecall.callMeNow);
router.get("/chat/call-me/:id", chatUpdatesLimiter, phonecall.callMeStatus);

// ---- Admin ----
const canView = [protect, requirePermission("perm_enquiries_view")];
router.get("/admin/chats", ...canView, getRecentChats);
router.get("/admin/chats/stats", ...canView, getChatStats);
// Chatbot Usage: visitors, chat time, voice calls and the AI cost
router.get("/admin/chats/usage", ...canView, getChatUsage);
// Inbox & Leads: follow-up state and enquiries added by hand
const canEdit = [protect, requirePermission("perm_enquiries_reply")];
router.put("/admin/chats/workflow", ...canEdit, saveInboxWorkflow);
router.post("/admin/chats/manual", ...canEdit, createManualEnquiry);
// Notification Settings: assignment rules and team alerts
router.get("/admin/chats/routing", ...canView, getRoutingSettingsAdmin);
router.put("/admin/chats/routing", ...canEdit, saveRoutingSettings);
// Chat Visitors: one row per visitor (IP) with block / close / clear / delete
router.get("/admin/chats/visitors", ...canView, listVisitors);
// (before ":ip", so "delete" isn't taken for an address)
router.post("/admin/chats/visitors/delete", ...canEdit, deleteVisitors);
// :key — a visitor (their browser's id, or for a chat from before 5 Dec 2026 its session), or an IP (all its visitors)
router.get("/admin/chats/visitors/:key", ...canView, getVisitor);
router.post("/admin/chats/visitors/:key/block", ...canEdit, blockVisitor);
router.post("/admin/chats/visitors/:key/unblock", ...canEdit, unblockVisitor);
router.post("/admin/chats/visitors/:key/close", ...canEdit, closeVisitorChats);
router.post("/admin/chats/visitors/:key/clear", ...canEdit, clearVisitorChats);
router.delete("/admin/chats/visitors/:key/history", ...canEdit, deleteVisitorHistory);
// AI Training: instructions, notes and files Organic Mitra learns from; greeting / ending / contact details; a test chat
router.get("/admin/chats/training/emotions", ...canView, emotions.listEmotions);
router.post("/admin/chats/training/emotions/import", ...canEdit, emotions.importEmotions);
router.post("/admin/chats/training/emotions", ...canEdit, emotions.createEmotion);
router.put("/admin/chats/training/emotions/:id", ...canEdit, emotions.updateEmotion);
router.delete("/admin/chats/training/emotions/:id", ...canEdit, emotions.deleteEmotion);
router.get("/admin/chats/training", ...canView, getTraining);
router.post("/admin/chats/training", ...canEdit, addTraining);
router.post("/admin/chats/training/file", ...canEdit, uploadTrainingFile.single("file"), uploadTraining);
router.post("/admin/chats/training/test", ...canView, testTraining);
router.get("/admin/chats/training/speak", ...canView, speakTraining);
router.get("/admin/chats/training/settings", ...canView, getTrainingSettings);
router.put("/admin/chats/training/settings", ...canEdit, saveTrainingSettings);
router.get("/admin/chats/training/knowledge", ...canView, getTrainingKnowledge);
router.put("/admin/chats/training/:id", ...canEdit, updateTraining);
router.delete("/admin/chats/training/:id", ...canEdit, deleteTraining);
router.post("/admin/chats/reindex", ...canEdit, reindexTraining);
router.get("/admin/chats/:id", ...canView, getChatById);
// The whole chat in another language, to read (the chat isn't changed)
router.post("/admin/chats/:id/translate", ...canView, translateChat);
// Live chat (Chat Conversations): take the chat over from Organic Mitra, write or send a file to the visitor, hand it back
router.post("/admin/chats/:id/takeover", ...canEdit, takeoverChat);
router.post("/admin/chats/:id/release", ...canEdit, releaseChat);
router.post("/admin/chats/:id/reply", ...canEdit, replyToChat);
router.post("/admin/chats/:id/attach", ...canEdit, uploadChatFile, attachToChat);

export default router;

import { NextFunction, Request, Response, Router } from "express";
import multer from "multer";
import { protect } from "../../middlewares/auth.middleware";
import { requirePermission } from "../../middlewares/permission.middleware";
import { ApiError } from "../../utils/ApiError";
import { apiKeyAuth } from "./calling.campaigns";
import * as c from "./calling.controller";
import * as callers from "./calling.callers";
import * as bulk from "./calling.bulk";
import * as music from "./calling.holdmusic";
import * as team from "./calling.team";

const router = Router();

// ---- Plivo webhooks (checked with Plivo's signature) ----
router.post("/calling/plivo/answer", c.plivoAnswer);
router.post("/calling/plivo/hangup", c.plivoHangup);
router.post("/calling/plivo/recording", c.plivoRecording);
router.post("/calling/plivo/transfer-done", c.plivoTransferDone);
router.post("/calling/plivo/ring-team", c.plivoRingTeam);
router.post("/calling/plivo/conference", c.plivoConference);
router.post("/calling/plivo/mpc-status", c.plivoConferenceStatus);
router.post("/calling/plivo/team-answer", c.plivoTeamAnswer);
router.post("/calling/plivo/team-hangup", c.plivoTeamHangup);
router.post("/calling/plivo/team-accept", c.plivoTeamAccept);
router.all("/calling/plivo/team-confirm", c.plivoTeamConfirm);
// Music while connecting: the file (Plivo fetches it; the admin plays it to check) and the XML Plivo plays while dialling
router.get("/calling/hold-music", music.serveHoldMusic);
router.get("/calling/hold-music/:tune", music.serveTune);
router.get("/calling/plivo/dial-music", music.dialMusicXml);
// On hold for a senior: her lines (in the call's voice) and the music in parts, for Plivo to play
router.get("/calling/plivo/hold-line/:id", music.serveHoldLine);
router.get("/calling/plivo/hold-part", music.serveHoldPart);
router.post("/calling/plivo/dial-music", music.dialMusicXml);

// ---- Public API: another system asks Organic Mitra to call someone (X-API-Key from AI Calling → API Keys) ----
router.post("/calling/v1/calls", apiKeyAuth, c.apiPlaceCall);

// ---- Admin: AI Calling ----
// Users & Roles → "AI Calling" permissions; roles made before them keep working with the enquiries / settings ones
const canView = [protect, requirePermission("perm_calling_view", "perm_enquiries_view")];
const canCall = [protect, requirePermission("perm_calling_call", "perm_enquiries_reply")];
const canListen = [protect, requirePermission("perm_calling_recordings", "perm_settings_manage")];
const canManage = [protect, requirePermission("perm_calling_manage", "perm_settings_manage")];

// Knowledge files for the agents: PDF, Word (.docx), .txt or .md, up to 15 MB
const knowledgeUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 15 * 1024 * 1024, files: 1 } });
const oneFile = (req: Request, res: Response, next: NextFunction) =>
  knowledgeUpload.single("file")(req, res, (err: unknown) => {
    if (err instanceof multer.MulterError) return next(ApiError.badRequest(err.code === "LIMIT_FILE_SIZE" ? "The file must be 15 MB or smaller" : err.message));
    next(err as Error | undefined);
  });

router.get("/admin/calling/status", ...canView, c.callingStatus);
router.get("/admin/calling/overview", ...canView, c.callingOverview);
router.get("/admin/calling/reports", ...canView, c.callingReports);
router.get("/admin/calling/leads", ...canView, c.listCallLeads);
// Callers: everyone Organic Mitra has talked with on the phone; forget one (she asks their name again) or delete their data
router.get("/admin/calling/callers", ...canView, callers.listCallers);
router.post("/admin/calling/callers/delete", ...canManage, callers.deleteCallers);
router.get("/admin/calling/callers/:customer", ...canView, callers.getCaller);
router.post("/admin/calling/callers/:customer/forget", ...canManage, callers.forgetCaller);
router.delete("/admin/calling/callers/:customer", ...canManage, callers.deleteCaller);
// Transfer Team: the people calls are handed to, level by level, and their teams (Team Structure)
router.get("/admin/calling/team", ...canView, team.getTeam);
router.get("/admin/calling/team/route", ...canView, team.previewRoute);
router.post("/admin/calling/team/teams", ...canManage, team.createTeam);
router.put("/admin/calling/team/teams/:id", ...canManage, team.updateTeam);
router.delete("/admin/calling/team/teams/:id", ...canManage, team.deleteTeam);
router.post("/admin/calling/team/members", ...canManage, team.createMember);
router.put("/admin/calling/team/members/:id", ...canManage, team.updateMember);
router.delete("/admin/calling/team/members/:id", ...canManage, team.deleteMember);

// Calls: logs, inbound / outbound, recordings, call now
router.get("/admin/calling/calls", ...canView, c.listCalls);
router.get("/admin/calling/calls/:id", ...canView, c.getCall);
// What was said, in another language (to read)
router.post("/admin/calling/calls/:id/translate", ...canView, c.translateCall);
router.post("/admin/calling/calls/:id/after-call", ...canCall, c.resendCallSummary);
router.get("/admin/calling/calls/:id/recording", ...canListen, c.playRecording);
router.delete("/admin/calling/calls/:id/recording", ...canListen, c.removeRecording);
// One call out of the logs, with its recording
router.delete("/admin/calling/calls/:id", ...canManage, c.deleteCall);
router.post("/admin/calling/calls", ...canCall, c.makeCall);

// Telephony: configurations (Plivo, …) and their phone numbers
router.get("/admin/calling/telephony/providers", ...canView, c.telephonyProviders);
router.get("/admin/calling/telephony", ...canView, c.listTelephony);
router.post("/admin/calling/telephony", ...canManage, c.saveTelephony);
router.get("/admin/calling/telephony/:id", ...canView, c.getTelephony);
router.put("/admin/calling/telephony/:id", ...canManage, c.saveTelephony);
router.delete("/admin/calling/telephony/:id", ...canManage, c.deleteTelephony);
router.post("/admin/calling/telephony/:id/default", ...canManage, c.defaultTelephony);
router.post("/admin/calling/telephony/:id/numbers", ...canManage, c.addTelephonyNumber);
router.post("/admin/calling/telephony/:id/numbers/import", ...canManage, c.importTelephonyNumbers);
router.get("/admin/calling/numbers", ...canView, c.listNumbers);
router.put("/admin/calling/numbers/:numberId", ...canManage, c.updateTelephonyNumber);
router.delete("/admin/calling/numbers/:numberId", ...canManage, c.deleteTelephonyNumber);
router.post("/admin/calling/numbers/:numberId/connect", ...canManage, c.connectTelephonyNumber);

// Voice agents (who answers / calls, with what greeting, script and voice) and their knowledge files
router.get("/admin/calling/agents", ...canView, c.listAgents);
router.post("/admin/calling/agents", ...canCall, c.saveAgent);
router.post("/admin/calling/agents/test", ...canView, c.testAgent);
router.post("/admin/calling/agents/presets", ...canCall, c.addPresetAgents);
router.get("/admin/calling/agents/:id", ...canView, c.getAgent);
router.put("/admin/calling/agents/:id", ...canCall, c.saveAgent);
router.delete("/admin/calling/agents/:id", ...canCall, c.deleteAgent);
router.post("/admin/calling/agents/:id/default", ...canCall, c.defaultAgent);
router.get("/admin/calling/knowledge", ...canView, c.listKnowledge);
router.post("/admin/calling/knowledge", ...canCall, oneFile, c.uploadKnowledge);
router.delete("/admin/calling/knowledge/:id", ...canCall, c.deleteKnowledge);

// Bulk calling: lists of numbers Organic Mitra calls one by one
// …all of it in one place: progress, calls, cost, outcomes, time left; and every bulk call with its recording
router.get("/admin/calling/bulk", ...canView, bulk.bulkOverview);
router.get("/admin/calling/bulk/calls", ...canView, bulk.bulkCalls);
router.get("/admin/calling/campaigns", ...canView, c.listCampaigns);
router.post("/admin/calling/campaigns", ...canCall, c.createCampaign);
router.get("/admin/calling/campaigns/:id", ...canView, c.getCampaign);
router.get("/admin/calling/campaigns/:id/export", ...canView, c.exportCampaign);
router.post("/admin/calling/campaigns/:id/:action", ...canCall, c.campaignAction);
router.delete("/admin/calling/campaigns/:id", ...canCall, c.deleteCampaign);

// Calling Settings: transfer number, recording, calling hours
router.get("/admin/calling/settings", ...canView, c.getCallingSettings);
router.put("/admin/calling/settings", ...canManage, c.putCallingSettings);
// Music while connecting: an MP3 (or WAV) up to 5 MB
const musicUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 5 * 1024 * 1024, files: 1 } });
const oneMusicFile = (req: Request, res: Response, next: NextFunction) =>
  musicUpload.single("file")(req, res, (err: unknown) => {
    if (err instanceof multer.MulterError) return next(ApiError.badRequest(err.code === "LIMIT_FILE_SIZE" ? "The file must be 5 MB or smaller" : err.message));
    next(err as Error | undefined);
  });
router.put("/admin/calling/settings/hold-music", ...canManage, oneMusicFile, music.uploadHoldMusic);
router.delete("/admin/calling/settings/hold-music", ...canManage, music.removeHoldMusic);
router.put("/admin/calling/settings/hold-music/choice", ...canManage, music.chooseHoldMusic);

// API keys for the public API
router.get("/admin/calling/api-keys", ...canManage, c.listApiKeys);
router.post("/admin/calling/api-keys", ...canManage, c.createApiKey);
router.post("/admin/calling/api-keys/:id/archive", ...canManage, c.archiveApiKey);

export default router;

import fs from "fs";
import { wasRemoved } from "./chat.removed";
import path from "path";
import { Request, Response, NextFunction } from "express";
import multer from "multer";
import { isValidObjectId } from "mongoose";
import Chat from "../../models/chat/Chat.model";
import ChatBlock from "../../models/chat/ChatBlock.model";
import { blockFor } from "./chat.abuse";
import { clientIp } from "../../utils/clientIp";
import cloudinary, { isCloudinaryConfigured } from "../../config/cloudinary";
import asyncHandler from "../../utils/asyncHandler";
import { ApiError } from "../../utils/ApiError";
import { ApiResponse } from "../../utils/ApiResponse";
import { adminName } from "./inbox.controller";
import { getBotNames } from "../chatbot/chatbot.service";
import { withBotName } from "./chat.prompt";

/*
 * Live chat, as in the Design House admin: someone from the team takes a chat over from Organic Mitra (admin → Chat
 * Conversations), writes to the visitor, and hands it back. Organic Mitra stays quiet while the team has the chat. The
 * visitor's chat window asks every few seconds for what the team wrote (GET /api/chat/updates) and plays its chime.
 * Messages are added with $push, so a visitor's message saved at the same moment is never lost.
 */

const AGENT_NOTES = {
  joined: "Bharat Organic Expo team joined the chat",
  left: "Bharat Organic Expo team left the chat. Organic Mitra will reply from here.",
};

/** The team has taken the chat over: Organic Mitra doesn't reply and no call with Organic Mitra starts */
export const teamHasChat = (chat?: { agent?: { active?: boolean }; closed?: boolean } | null) => Boolean(chat?.agent?.active && !chat?.closed);

const agentMessage = async (req: Request, fields: Record<string, unknown>) => ({ role: "agent", by: await adminName(req), createdAt: new Date(), ...fields });

const chatDetail = async (id: string) => {
  const chat = await Chat.findById(id).lean();
  if (!chat) throw ApiError.notFound("Chat not found");
  return chat;
};

const openChat = async (id: string) => {
  if (!isValidObjectId(id)) throw ApiError.badRequest("Invalid chat id");
  const chat = await Chat.findById(id).select("agent closed").lean<any>();
  if (!chat) throw ApiError.notFound("Chat not found");
  if (chat.closed) throw ApiError.badRequest("This chat was closed. The visitor's next message starts a new chat.");
  return chat;
};

// GET /api/chat/updates?session=<id>&since=<ms> → { agent, messages, serverTime }: what the team wrote since then,
// and whether they still have the chat. The website asks every few seconds while the chat is open.
export const getLiveUpdates = asyncHandler(async (req: Request, res: Response) => {
  const sessionId = String(req.query.session || "").trim().slice(0, 64);
  const after = Number(req.query.since) || 0;
  const chat = /^[\w-]{8,64}$/.test(sessionId)
    ? await Chat.findOne({ sessionId }).select({ agent: 1, closed: 1, messages: { $slice: -60 } }).lean<any>()
    : null;
  const messages = (chat?.messages || [])
    .filter((m: any) => m.role === "agent" && (m.content || m.files?.length) && new Date(m.createdAt).getTime() > after)
    .map((m: any) => ({ text: m.content || "", by: m.by, event: m.event, files: m.files?.length ? m.files : undefined, at: new Date(m.createdAt).getTime() }));
  // Whether this browser is blocked now: a block the team lifted (admin → Chat Visitors → Unblock) ends in the chat at once
  const blocked = Boolean(blockFor(await ChatBlock.findOne({ ip: clientIp(req) }).lean<any>(), sessionId));
  res.set("Cache-Control", "no-store");
  // The team deleted or emptied this chat: the website starts a fresh one instead of showing what is gone
  res.status(200).json(ApiResponse.ok("Updates", { agent: teamHasChat(chat), messages, blocked, gone: wasRemoved(sessionId), serverTime: Date.now() }));
});

// POST /api/admin/chats/:id/takeover: Organic Mitra stops replying and the team chats with the visitor
export const takeoverChat = asyncHandler(async (req: Request, res: Response) => {
  const id = String(req.params.id);
  const chat = await openChat(id);
  if (!chat.agent?.active) {
    const by = await adminName(req);
    await Chat.updateOne(
      { _id: chat._id },
      {
        $set: { agent: { active: true, by, since: new Date() } },
        $push: { messages: await agentMessage(req, { event: "joined", content: AGENT_NOTES.joined }) },
      }
    );
  }
  res.status(200).json(ApiResponse.ok("You are now chatting with the visitor", await chatDetail(id)));
});

// POST /api/admin/chats/:id/release: Organic Mitra answers the visitor again
export const releaseChat = asyncHandler(async (req: Request, res: Response) => {
  const id = String(req.params.id);
  if (!isValidObjectId(id)) throw ApiError.badRequest("Invalid chat id");
  const chat = await Chat.findById(id).select("agent").lean<any>();
  if (!chat) throw ApiError.notFound("Chat not found");
  if (chat.agent?.active) {
    await Chat.updateOne(
      { _id: chat._id },
      { $set: { "agent.active": false }, $push: { messages: await agentMessage(req, { event: "left", content: withBotName(AGENT_NOTES.left, await getBotNames()) }) } }
    );
  }
  res.status(200).json(ApiResponse.ok("Organic Mitra is replying again", await chatDetail(id)));
});

// POST /api/admin/chats/:id/reply { text }: a message from the team to the visitor
export const replyToChat = asyncHandler(async (req: Request, res: Response) => {
  const id = String(req.params.id);
  const text = typeof req.body?.text === "string" ? req.body.text.trim().slice(0, 2000) : "";
  if (!text) throw ApiError.badRequest("Type a message");
  const chat = await openChat(id);
  if (!chat.agent?.active) throw ApiError.badRequest("Take over the chat first, so Organic Mitra stops replying");
  await Chat.updateOne({ _id: chat._id }, { $push: { messages: await agentMessage(req, { content: text }) } });
  res.status(200).json(ApiResponse.ok("Sent", await chatDetail(id)));
});

/* ── Files the team sends in a live chat: photos, PDFs, Office documents, ZIPs.
   Photos go to Cloudinary when it is set up; everything else is saved on this server (public/uploads/chat).
   The extension comes from this list, never from the file's own name, so nothing here can run in a browser. ── */
const ATTACHMENT_TYPES: Record<string, string> = {
  "image/jpeg": ".jpg",
  "image/png": ".png",
  "image/webp": ".webp",
  "image/gif": ".gif",
  "application/pdf": ".pdf",
  "application/msword": ".doc",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": ".docx",
  "application/vnd.ms-excel": ".xls",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": ".xlsx",
  "application/vnd.ms-powerpoint": ".ppt",
  "application/vnd.openxmlformats-officedocument.presentationml.presentation": ".pptx",
  "text/plain": ".txt",
  "text/csv": ".csv",
  "application/zip": ".zip",
  "application/x-zip-compressed": ".zip",
};
const MAX_ATTACHMENT_SIZE = 25 * 1024 * 1024;
const CHAT_UPLOADS = path.join(process.cwd(), "public", "uploads", "chat");

const attachmentUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_ATTACHMENT_SIZE, files: 1 },
  fileFilter: (_req, file, cb) =>
    ATTACHMENT_TYPES[file.mimetype] ? cb(null, true) : cb(ApiError.badRequest("Send a photo, PDF, Word, Excel, PowerPoint, text, CSV or ZIP file")),
});

// The team's file, with a readable error when it is too big
export const uploadChatFile = (req: Request, res: Response, next: NextFunction) =>
  attachmentUpload.single("file")(req, res, (err: unknown) => {
    if (err instanceof multer.MulterError) return next(ApiError.badRequest(err.code === "LIMIT_FILE_SIZE" ? "The file must be 25 MB or smaller" : err.message));
    next(err);
  });

const baseName = (name: string) =>
  path
    .basename(name, path.extname(name))
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40) || "file";

const saveAttachment = async (file: Express.Multer.File, req: Request): Promise<string> => {
  if (file.mimetype.startsWith("image/") && isCloudinaryConfigured()) {
    return new Promise((resolve, reject) => {
      cloudinary.uploader
        .upload_stream(
          { folder: "bharat-organic-expo/chat", resource_type: "image", use_filename: true, unique_filename: true, filename_override: baseName(file.originalname) },
          (err, result) => (err || !result ? reject(err || new Error("Upload failed")) : resolve(result.secure_url))
        )
        .end(file.buffer);
    });
  }
  await fs.promises.mkdir(CHAT_UPLOADS, { recursive: true });
  const filename = `${baseName(file.originalname)}-${Date.now()}-${Math.round(Math.random() * 1e6)}${ATTACHMENT_TYPES[file.mimetype]}`;
  await fs.promises.writeFile(path.join(CHAT_UPLOADS, filename), file.buffer);
  const origin = (process.env.BACKEND_URL || `${req.protocol}://${req.get("host")}`).replace(/\/+$/, "");
  return `${origin}/uploads/chat/${filename}`;
};

// POST /api/admin/chats/:id/attach (form: file, text?): a file from the team to the visitor, with an optional caption
export const attachToChat = asyncHandler(async (req: Request, res: Response) => {
  const id = String(req.params.id);
  const file = req.file;
  if (!file) throw ApiError.badRequest("Choose a file to send");
  const chat = await openChat(id);
  if (!chat.agent?.active) throw ApiError.badRequest("Take over the chat first, so Organic Mitra stops replying");
  const href = await saveAttachment(file, req);
  const label = path.basename(file.originalname).slice(0, 120) || `file${ATTACHMENT_TYPES[file.mimetype]}`;
  const text = typeof req.body?.text === "string" ? req.body.text.trim().slice(0, 2000) : "";
  await Chat.updateOne(
    { _id: chat._id },
    { $push: { messages: await agentMessage(req, { content: text, files: [{ href, label, type: file.mimetype, size: file.size }] }) } }
  );
  res.status(200).json(ApiResponse.ok("Sent", await chatDetail(id)));
});

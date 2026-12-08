import rateLimit from "express-rate-limit";
import { ApiError } from "../utils/ApiError";

// Rate limiter for login endpoint — protect against brute-force DDoS
export const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 30,
  message: new ApiError(429, "Too many login attempts from this network. Please try again in 15 minutes."),
  standardHeaders: true,
  legacyHeaders: false,
});

// Rate limiter for 2FA verification endpoint — 3 attempts per 5 minutes
export const twoFALimiter = rateLimit({
  windowMs: 5 * 60 * 1000, // 5 minutes
  max: 3,
  message: new ApiError(429, "Too many 2FA attempts. Try again in 5 minutes."),
  standardHeaders: true,
  legacyHeaders: false,
});

// Website chatbot — every message costs OpenAI tokens, so this also runs in development
export const chatLimiter = rateLimit({
  windowMs: 60 * 1000, // 1 minute
  max: 15,
  message: new ApiError(429, "Too many messages. Please wait a minute and try again."),
  standardHeaders: true,
  legacyHeaders: false,
});

// Chatbot details form — each submit can send WhatsApp messages
// Chat clicks and scripted replies saved before the details form
export const chatTrackLimiter = rateLimit({

  windowMs: 60 * 1000, // 1 minute

  max: 60,

  message: new ApiError(429, "Too many requests. Please wait a minute and try again."),

  standardHeaders: true,

  legacyHeaders: false,

});



export const chatLeadLimiter = rateLimit({
  windowMs: 60 * 60 * 1000, // 1 hour
  max: 10,
  message: new ApiError(429, "Too many attempts. Please try again later."),
  standardHeaders: true,
  legacyHeaders: false,
});

export const chatHistoryLimiter = rateLimit({
  windowMs: 60 * 60 * 1000, // 1 hour
  max: 10,
  message: new ApiError(429, "Too many attempts. Please try again later."),
  standardHeaders: true,
  legacyHeaders: false,
});

// General API limiter
// Skipped outside production: locally the admin, the website's server rendering and the
// browser all call the API from the same localhost IP, so one CMS save (plus the page
// loads around it) blows through 100/min and fails with 429.
export const apiLimiter = rateLimit({
  windowMs: 60 * 1000, // 1 minute
  max: 100,
  message: new ApiError(429, "Too many requests. Slow down."),
  standardHeaders: true,
  legacyHeaders: false,
  skip: () => process.env.NODE_ENV !== "production",
});

// Advisory Board nomination form — a person rarely needs more than a few submits an hour
export const nominationLimiter = rateLimit({
  windowMs: 60 * 60 * 1000, // 1 hour
  max: 10,
  message: new ApiError(429, "Too many nominations from this network. Please try again later."),
  // Only nominations that were saved count: fixing a validation mistake does not use up the limit
  skipFailedRequests: true,
  standardHeaders: true,
  legacyHeaders: false,
});

/** Website enquiry forms (partner pages, e-promotion, partnership): saved submissions per network */
export const enquiryLimiter = rateLimit({
  windowMs: 60 * 60 * 1000, // 1 hour
  max: 15,
  message: new ApiError(429, "Too many enquiries from this network. Please try again later."),
  skipFailedRequests: true,
  standardHeaders: true,
  legacyHeaders: false,
});

/** Newsletter "Subscribe" forms */
export const newsletterLimiter = rateLimit({
  windowMs: 60 * 60 * 1000, // 1 hour
  max: 20,
  message: new ApiError(429, "Too many attempts from this network. Please try again later."),
  standardHeaders: true,
  legacyHeaders: false,
});

// Pincode autofill on the registration forms — a visitor types a handful of pincodes at most
export const pincodeLimiter = rateLimit({
  windowMs: 60 * 1000, // 1 minute
  max: 30,
  message: new ApiError(429, "Too many pincode lookups. Please wait a minute and try again."),
  standardHeaders: true,
  legacyHeaders: false,
});


/** Public SEO report download links: cap requests per network */
export const reportDownloadLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 30,
  message: new ApiError(429, "Too many report downloads. Please wait a minute and try again."),
  standardHeaders: true,
  legacyHeaders: false,
});

export const notFoundReportLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 30,
  message: new ApiError(429, "Too many 404 reports."),
  standardHeaders: true,
  legacyHeaders: false,
});

export const publicSeoReadLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 120,
  message: new ApiError(429, "Too many SEO read requests."),
  standardHeaders: true,
  legacyHeaders: false,
});

// Organic Mitra's voice: replies read out (text-to-speech) and the visitor's recordings turned into text
export const chatVoiceLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 80,
  message: new ApiError(429, "Too many voice requests. Please wait a few minutes."),
  standardHeaders: true,
  legacyHeaders: false,
});

export const chatTranscribeLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 40,
  message: new ApiError(429, "Too many recordings. Please wait a few minutes or type your message."),
  standardHeaders: true,
  legacyHeaders: false,
});

// Spoken calls: opening one, and everything sent during it (turns, tools)
export const chatCallLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 12,
  message: new ApiError(429, "Too many calls. Please wait a few minutes or type your message."),
  standardHeaders: true,
  legacyHeaders: false,
});

export const chatDuringCallLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 120,
  message: new ApiError(429, "Too many requests during the call."),
  standardHeaders: true,
  legacyHeaders: false,
});

// The chat window asks every few seconds whether the team wrote (live chat)
export const chatUpdatesLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 60,
  message: new ApiError(429, "Too many requests."),
  standardHeaders: true,
  legacyHeaders: false,
});


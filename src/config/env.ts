import dotenv from "dotenv";
import { z } from "zod";

dotenv.config();

// Validate all environment variables at startup — server will exit if any required variable is missing
const envSchema = z.object({
  PORT: z.string().default("5000"),
  NODE_ENV: z.enum(["development", "production", "test"]).default("development"),
  MONGODB_URI: z.string().min(1, "MONGODB_URI is required"),
  REDIS_URL: z.string().default("redis://localhost:6379"),
  ACCESS_TOKEN_SECRET: z.string().min(1, "ACCESS_TOKEN_SECRET is required"),
  ACCESS_TOKEN_EXPIRE: z.string().default("15m"),
  REFRESH_TOKEN_SECRET: z.string().min(1, "REFRESH_TOKEN_SECRET is required"),
  REFRESH_TOKEN_EXPIRE: z.string().default("7d"),
  TOTP_APP_NAME: z.string().default("OrganicAdmin"),
  ALLOWED_ORIGIN: z.string().default("http://localhost:5173"),
  COOKIE_SECRET: z.string().min(1, "COOKIE_SECRET is required"),

  // AI Keys
  OPENAI_API_KEY: z.string().optional(),
  OPENAI_MODEL: z.string().default("gpt-5.4-mini"),
  // Organic Mitra's voice (website chat): text-to-speech and speech-to-text. "marin": a calm female voice
  OPENAI_TTS_MODEL: z.string().default("gpt-4o-mini-tts"),
  OPENAI_TTS_VOICE: z.string().default("marin"),
  // Organic Mitra's spoken call (OpenAI Realtime over WebRTC)
  OPENAI_REALTIME_MODEL: z.string().default("gpt-realtime-mini"),
  OPENAI_REALTIME_VOICE: z.string().default("marin"),
  OPENAI_TRANSCRIBE_MODEL: z.string().default("gpt-4o-mini-transcribe"),

  // Sarvam AI: Bulbul v4 Flash (text-to-speech)
  SARVAM_API_KEY: z.string().optional(),
  SARVAM_TTS_MODEL: z.string().default("bulbul:v4-flash"),
  // Sanchita, advertisement (formal): calm and low, the team's pick (28 Nov 2026; "companion" voices such as Shalini
  // sound romantic)
  SARVAM_TTS_SPEAKER: z.string().default("sanchita_hi_ads_formal"),
  SARVAM_TTS_LANGUAGE: z.string().default("hi-IN"),
  SARVAM_TTS_PACE: z.coerce.number().default(1),
  // Empty = the voice's own pitch and loudness, as in the Design House chat (a higher pitch sounds sweeter, not calmer)
  SARVAM_TTS_PITCH: z.coerce.number().optional(),
  SARVAM_TTS_LOUDNESS: z.coerce.number().optional(),
  // How much each take varies (0.01–1). Empty = Sarvam's default, as in the Design House chat (each reply is one take,
  // so there is no sentence-to-sentence change to hold down); 0.3 if a word starts being drawn out ("Namooo Gange")
  SARVAM_TTS_TEMPERATURE: z.coerce.number().optional(),
  SARVAM_TTS_SAMPLE_RATE: z.coerce.number().default(24000),
  // Sarvam Saarika: writes down each finished sentence of a call (and voice messages) far more accurately than
  // Deepgram in Hindi, Bhojpuri, Urdu, Punjabi and other Indian languages, and says which language it was.
  // Empty = Deepgram's words are used as they are.
  SARVAM_STT_MODEL: z.string().default("saarika:v2.5"),

  // Organic Mitra's voice: "elevenlabs" (below) or "sarvam" (above). Sarvam, then OpenAI, take over when ElevenLabs isn't set
  // up or fails (no credits left, a refused key).
  TTS_PROVIDER: z.enum(["sarvam", "elevenlabs", "cartesia"]).default("sarvam"),
  /* Cartesia (cartesia.ai, 27 Nov 2026): Sonic voices, Hindi ones too (Sindhu…); a key from play.cartesia.ai → API Keys.
     The voice is chosen in admin → Voice Studio. A reply is streamed as 16-bit PCM at CARTESIA_SAMPLE_RATE. */
  CARTESIA_API_KEY: z.string().optional(),
  // Its Admin key (sk_car_admin_…), only to read the credits (its balance and usage routes take no other key)
  CARTESIA_ADMIN_KEY: z.string().optional(),
  CARTESIA_VOICE_ID: z.string().default(""),
  CARTESIA_MODEL: z.string().default("sonic-3.6"),
  CARTESIA_BASE_URL: z.string().default("https://api.cartesia.ai"),
  CARTESIA_VERSION: z.string().default("2026-08-14"),
  CARTESIA_SAMPLE_RATE: z.coerce.number().int().default(24000),
  CARTESIA_SPEED: z.coerce.number().default(1),
  // How many voice requests Cartesia takes at once on the plan (2 on the free plan, 3 on Pro)
  CARTESIA_CONCURRENCY: z.coerce.number().int().min(1).default(2),
  // Its credits a month on the plan (20,000 on the free plan, 100,000 on Pro): what is left = this − what was used
  CARTESIA_MONTHLY_CREDITS: z.coerce.number().int().min(1).default(20000),
  ELEVENLABS_API_KEY: z.string().optional(),
  // Tripti, "Calm and Clear" (a Hindi voice from ElevenLabs' library: needs a paid plan)
  ELEVENLABS_VOICE_ID: z.string().default("1Z7Y8o9cvUeWq8oLKgMY"),
  // v4 Turbo: first sound in ~0.2 s (Eleven v4 ~0.9 s, its first request far longer), the same Hindi
  ELEVENLABS_MODEL: z.string().default("eleven_v4_turbo"),
  ELEVENLABS_STABILITY: z.coerce.number().default(0.5),
  ELEVENLABS_SIMILARITY: z.coerce.number().default(0.75),
  ELEVENLABS_STYLE: z.coerce.number().default(0),
  ELEVENLABS_SPEED: z.coerce.number().default(1),
  ELEVENLABS_LANGUAGE: z.string().default("hi"),
  // How many requests ElevenLabs takes at once on this plan (Starter 3, Creator 5, Pro 10); the rest wait their turn
  ELEVENLABS_CONCURRENCY: z.coerce.number().int().min(1).default(3),


  // Deepgram: Nova-3 (speech-to-text for the visitor's recordings). "multi": Hindi, English and Hinglish mixed
  DEEPGRAM_API_KEY: z.string().optional(),
  DEEPGRAM_STT_MODEL: z.string().default("nova-3"),
  DEEPGRAM_STT_LANGUAGE: z.string().default("multi"),
  // Silence (ms) after which Deepgram decides the visitor has finished speaking in a call
  DEEPGRAM_ENDPOINTING_MS: z.coerce.number().default(600),

  // Organic Mitra's spoken call: "pipeline" = Deepgram hears, OpenAI (OPENAI_MODEL) thinks, Sarvam speaks
  // (needs all three keys); "realtime" = OpenAI Realtime does everything. The pipeline falls back to realtime.
  CALL_ENGINE: z.enum(["pipeline", "realtime"]).default("pipeline"),

  // AI Calling: Organic Mitra on real phone calls through Plivo (the same pipeline as the website call)
  PLIVO_AUTH_ID: z.string().optional(),
  PLIVO_AUTH_TOKEN: z.string().optional(),
  // The Plivo number calls go out from (E.164, e.g. +918031931931)
  PLIVO_NUMBER: z.string().optional(),
  // This backend's public HTTPS address (e.g. https://api.bharatorganicexpo.com): Plivo's webhooks and its audio WebSocket
  CALLING_PUBLIC_URL: z.string().optional(),
  // Record phone calls (the recording stays with Plivo; the admin plays it through this backend)
  CALLING_RECORD: z.enum(["true", "false"]).default("true"),
  // Encrypts the telephony passwords / tokens saved in admin → AI Calling → Telephony (default: derived from ACCESS_TOKEN_SECRET)
  CALLING_SECRET_KEY: z.string().optional(),
  GEMINI_API_KEY: z.string().optional(),
  GEMINI_MODEL: z.string().default("gemini-2.5-flash"),

  // Website chatbot: comma-separated origins allowed to call /api/chat (empty = any)
  ALLOWED_ORIGINS: z.string().default(""),

  // Cloudinary
  CLOUDINARY_CLOUD_NAME: z.string().optional(),
  CLOUDINARY_API_KEY: z.string().optional(),
  CLOUDINARY_API_SECRET: z.string().optional(),

  // SMTP Email
  SMTP_HOST: z.string().optional(),
  SMTP_PORT: z.string().optional(),
  SMTP_USER: z.string().optional(),
  SMTP_PASS: z.string().optional(),
  SMTP_SECURE: z.string().optional(),
  SMTP_FROM_NAME: z.string().optional(),
  SMTP_FROM_EMAIL: z.string().optional(),
  FROM_EMAIL: z.string().optional(),
  FROM_NAME: z.string().optional(),
  // SEO & Google Keys
  PAGESPEED_API_KEY: z.string().optional(),
  PSI_API_KEY: z.string().optional(),
  GOOGLE_CSE_API_KEY: z.string().optional(),
  GOOGLE_CSE_ID: z.string().optional(),
  API_PUBLIC_URL: z.string().optional(),
  WEBSITE_BUILD_HOOK_URL: z.string().optional(),
  SEO_DEFAULT_OG_IMAGE: z.string().optional(),
  SEO_WEBHOOK_API_KEY: z.string().optional(),
  GA4_PROPERTY_ID: z.string().optional(),
  SEARCH_CONSOLE_SITE_URL: z.string().optional(),
  GSC_SITE_URL: z.string().optional(),
  GOOGLE_SERVICE_ACCOUNT_EMAIL: z.string().optional(),
  GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY: z.string().optional(),
  GSC_SERVICE_ACCOUNT_JSON: z.string().optional(),
  GSC_OAUTH_CLIENT_ID: z.string().optional(),
  GSC_OAUTH_CLIENT_SECRET: z.string().optional(),
  GSC_OAUTH_REFRESH_TOKEN: z.string().optional(),
  CLOUDFLARE_API_TOKEN: z.string().optional(),
  CLOUDFLARE_ZONE_ID: z.string().optional(),
  WEBSITE_URL: z.string().optional(),
  LIVE_SITE_URL: z.string().optional(),
  NEXT_PUBLIC_SITE_URL: z.string().optional(),

  // Website cache refresh after admin saves (frontend app/api/revalidate). Both optional:
  // without them the website picks up admin changes within its 60s cache window.
  FRONTEND_URL: z.string().optional(),
  REVALIDATE_SECRET: z.string().optional(),

  // Razorpay
  RAZORPAY_KEY_ID: z.string().optional(),
  RAZORPAY_KEY_SECRET: z.string().optional(),
  RAZORPAY_WEBHOOK_SECRET: z.string().optional(),

  // Shared secret external systems (e.g. HR-CRM) send as `x-api-key` to push a job
  // into /api/careers/integrations/jobs. Unset = that endpoint stays disabled.
  CAREER_INTEGRATION_API_KEY: z.string().optional(),
});

const parsed = envSchema.safeParse(process.env);

if (!parsed.success) {
  console.error("❌ Invalid environment variables:");
  console.error(parsed.error.format());
  process.exit(1);
}

export const env = parsed.data;


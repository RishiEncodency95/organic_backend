import app from "./src/app";
import { connectDB } from "./src/config/db";
import { connectRedis, isRedisConnected } from "./src/config/redis";
import { isCloudinaryConfigured } from "./src/config/cloudinary";
import { env } from "./src/config/env";
import { logger } from "./src/utils/logger";
import { autoSeedSuperAdmin } from "./src/utils/autoSeed";
import { seedSystemServicesIfEmpty } from "./src/modules/systemServices/systemServices.service";
import { startEnquirySweep } from "./src/modules/chat/enquiryRouting.service";
import { startWebsiteSchedule } from "./src/modules/chat/chat.website";
import { warmPassages } from "./src/modules/chat/chat.training";
import { attachCallSocket } from "./src/modules/chat/chat.pipeline";
import { startCallbackSweep } from "./src/modules/chat/chat.callback";
import { startSiteSettingsRefresh } from "./src/modules/chatbot/chatbot.runtime";
import { attachPhoneSocket } from "./src/modules/calling/calling.bridge";
import { startCampaignWorker } from "./src/modules/calling/calling.campaigns";
import { startRecordingSweep } from "./src/modules/calling/calling.settings";
import { seedPresetAgentsOnce } from "./src/modules/calling/calling.presets";

const startServer = async (): Promise<void> => {
  try {
    // Database connections pehle (with audience-strip route mounted)
    await connectDB();
    await connectRedis();
    await autoSeedSuperAdmin();
    await seedSystemServicesIfEmpty();
    // Notification Settings: reassign / report enquiries not answered in time
    startEnquirySweep();
    // Organic Mitra's callbacks left halfway (no OTP / time / language yet): sent to the team with what is known
    startCallbackSweep();
    // Admin → Chatbot Settings (voice, call limits, OTP…): read now and every minute
    startSiteSettingsRefresh();
    // Organic Mitra reads the website by herself, daily (admin → AI Training → Website)
    startWebsiteSchedule();
    // The AI Training passages, loaded now: the first question in a chat or call doesn't wait for them
    warmPassages();
    // AI Calling → Voice Agents: the ready-made agents (helpline, website form follow-up), on a new database once
    await seedPresetAgentsOnce();
    // AI Calling → Bulk Calling: Organic Mitra calls the running lists' numbers, within their calling hours
    startCampaignWorker();
    // AI Calling → Calling Settings: recordings older than the retention period are deleted (Plivo too)
    startRecordingSweep();
    // Infrastructure module (opt-in): indexes + the lease-locked background sweep
    if (process.env.INFRASTRUCTURE_ENABLED === "true") {
      await (await import("./src/modules/infrastructure/infra.init")).initInfrastructure();
    }

    const server = app.listen(env.PORT, () => {
      // ─── Startup Status ───────────────────────────────
      console.log("\n━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━");
      console.log("  🚀  Server     : http://localhost:" + env.PORT);
      console.log("  🍃  MongoDB    : ✅ Connected");

      if (isRedisConnected()) {
        console.log("  ⚡  Redis      : ✅ Connected — Cache Active");
      } else {
        console.log("  ⚡  Redis      : ❌ Not Running");
        console.log("  💡  Tip        : Run redis-server before testing data");
      }

      if (isCloudinaryConfigured()) {
        console.log("  ☁️   Cloudinary : ✅ Connected (" + (process.env.CLOUDINARY_CLOUD_NAME || "Active") + ")");
      } else {
        console.log("  ☁️   Cloudinary : ❌ Not Configured");
      }

      console.log("━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━\n");
    });

    // Organic Mitra's spoken call over a WebSocket (Deepgram hears, OpenAI thinks, Sarvam / Cartesia / ElevenLabs speak),
    // and phone calls through Plivo on the same pipeline
    attachCallSocket(server);
    attachPhoneSocket(server);

    // Graceful shutdown — Ctrl+C ya SIGTERM pe
    const shutdown = async (signal: string) => {
      logger.warn(`${signal} received — shutting down gracefully...`);
      server.close(async () => {
        logger.info("HTTP server closed");
        process.exit(0);
      });
    };

    process.on("SIGTERM", () => shutdown("SIGTERM"));
    process.on("SIGINT", () => shutdown("SIGINT"));

    // Unhandled promise rejections
    process.on("unhandledRejection", (err: Error) => {
      logger.error("UNHANDLED REJECTION:", err.message);
      server.close(() => process.exit(1));
    });
  } catch (error) {
    logger.error("Failed to start server:", error);
    process.exit(1);
  }
};

// Restart trigger: 2026-09-19
startServer();


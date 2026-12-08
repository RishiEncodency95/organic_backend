import { Router } from "express";
import rateLimit from "express-rate-limit";
import { protect } from "../../middlewares/auth.middleware";
import { requirePermission } from "../../middlewares/permission.middleware";
import { ApiError } from "../../utils/ApiError";
import * as controller from "./messageTemplates.controller";

/** Admin panel: /api/admin/message-templates — login + "System & Settings" permission */
const router = Router();

const canManage = requirePermission("perm_settings_manage");

// A test sends a real email / WhatsApp, so it is limited
const testLimiter = rateLimit({
  windowMs: 10 * 60 * 1000,
  max: 10,
  message: new ApiError(429, "Too many test messages. Please try again in a few minutes."),
  standardHeaders: true,
  legacyHeaders: false,
});

router.use(protect, canManage);

router.get("/", controller.listTemplates);
router.post("/", controller.createTemplate);
router.get("/services", controller.listServices);
router.get("/:key", controller.getTemplate);
router.delete("/:key", controller.deleteTemplate);
router.put("/:key", controller.updateTemplate);
router.post("/:key/reset", controller.resetTemplate);
router.post("/:key/preview", controller.previewTemplate);
router.post("/:key/test", testLimiter, controller.sendTest);

export default router;

import { Request, Response } from "express";
import asyncHandler from "../../utils/asyncHandler";
import { ApiResponse } from "../../utils/ApiResponse";
import { ApiError } from "../../utils/ApiError";
import { Admin } from "../../models/Admin.model";
import { sendOpusText, sendWhatsAppTemplate, whatsappRoute } from "../../services/whatsapp.service";
import { WHATSAPP_OTP, type WhatsAppTemplateDef } from "./messageTemplates.definitions";
import { renderPlain, variablesIn } from "./messageTemplates.render";
import * as service from "./messageTemplates.service";
import { tidyMessage } from "./whatsappLayout";

const keyOf = (req: Request) => String(req.params.key);

const defOrThrow = async (key: string) => {
  const def = await service.resolveDef(key);
  if (!def) throw ApiError.notFound("Template not found");
  return def;
};

const inputError = (error: unknown): never => {
  if (error instanceof service.TemplateInputError) throw ApiError.badRequest(error.message);
  throw error;
};

const adminName = async (req: Request) => {
  const id = (req.user as { id?: string } | undefined)?.id;
  const admin = id ? ((await Admin.findById(id).select("name email").lean().catch(() => null)) as { name?: string; email?: string } | null) : null;
  return admin?.name || admin?.email || "Admin";
};

export const listTemplates = asyncHandler(async (_req: Request, res: Response) => {
  res.status(200).json(ApiResponse.ok("Message templates", await service.listTemplates()));
});

export const getTemplate = asyncHandler(async (req: Request, res: Response) => {
  const template = await service.getTemplate(keyOf(req));
  if (!template) throw ApiError.notFound("Template not found");
  res.status(200).json(ApiResponse.ok("Message template", template));
});

export const updateTemplate = asyncHandler(async (req: Request, res: Response) => {
  await defOrThrow(keyOf(req));
  const template = await service.updateTemplate(keyOf(req), req.body ?? {}, await adminName(req)).catch(inputError);
  res.status(200).json(ApiResponse.ok("Template saved", template));
});

export const resetTemplate = asyncHandler(async (req: Request, res: Response) => {
  await defOrThrow(keyOf(req));
  res.status(200).json(ApiResponse.ok("Template reset to its defaults", await service.resetTemplate(keyOf(req))));
});

/** Services a new registration template can be for (the website's service pages + Contact Us) */
export const listServices = asyncHandler(async (_req: Request, res: Response) => {
  res.status(200).json(ApiResponse.ok("Services", service.registrationServices()));
});

/** Add New Template: a registration email (team or visitor) for one service */
export const createTemplate = asyncHandler(async (req: Request, res: Response) => {
  const template = await service.createTemplate(req.body ?? {}, await adminName(req)).catch(inputError);
  res.status(201).json(ApiResponse.created("Template created", template));
});

export const deleteTemplate = asyncHandler(async (req: Request, res: Response) => {
  await defOrThrow(keyOf(req));
  await service.deleteTemplate(keyOf(req)).catch(inputError);
  res.status(200).json(ApiResponse.ok("Template deleted", null));
});

/** Email: subject + HTML (pictures inlined) + plain text with sample data. WhatsApp: the values each {{n}} would get. */
export const previewTemplate = asyncHandler(async (req: Request, res: Response) => {
  const def = await defOrThrow(keyOf(req));
  const vars = service.sampleVars(def);
  // Bharat keeps only WhatsApp templates here (the chatbot and AI Calling)
  if (def.channel === "email") throw ApiError.badRequest("Email templates are not edited here");
  const { body, params, opusBody } = await whatsappDraft(def, req.body);
  const campaignName = typeof req.body?.campaignName === "string" ? req.body.campaignName : (await service.getWhatsAppTemplate(def.key)).campaignName;
  res.status(200).json(
    ApiResponse.ok("Preview", {
      campaignName,
      params: params.map((name, i) => ({ slot: `{{${i + 1}}}`, variable: name, value: vars[name] ?? "" })),
      // the message as the recipient reads it (templates whose wording is kept here)
      text: body ? renderPlain(body, vars, true) : "",
      // …and as it goes through Opus (plain text), and which of the two goes now
      opusText: opusBody ? tidyMessage(renderPlain(opusBody, vars, true)) : "",
      sendsVia: whatsappRoute(campaignName),
    }),
  );
});

/** The WhatsApp wording / values to preview or test: the editor's unsaved wording (or values' order) over the saved one,
    and the Opus wording that goes with it (its own design when it has one, else the wording itself) */
const whatsappDraft = async (def: WhatsAppTemplateDef, input: Record<string, any> | undefined) => {
  const saved = await service.getWhatsAppTemplate(def.key);
  let opusBody = saved.opusBody;
  if (def.opusBody && typeof input?.opusBody === "string" && input.opusBody.trim()) {
    opusBody = input.opusBody.replace(/\r\n/g, "\n");
    const problem = service.opusBodyProblem(def, opusBody);
    if (problem) throw ApiError.badRequest(problem);
  }
  if (def.body) {
    const body = typeof input?.body === "string" && input.body.trim() ? input.body.replace(/\r\n/g, "\n") : saved.body;
    const problem = service.whatsappBodyProblem(def, body);
    if (problem) throw ApiError.badRequest(problem);
    return { body, params: variablesIn(body), opusBody: def.opusBody ? opusBody : body };
  }
  return { body: "", params: Array.isArray(input?.params) ? (input.params as unknown[]).map(String) : saved.params, opusBody };
};

/** Sends the template with sample data to one address / number, so the admin can see it as a recipient would */
export const sendTest = asyncHandler(async (req: Request, res: Response) => {
  const def = await defOrThrow(keyOf(req));
  const to = String(req.body?.to ?? "").trim();
  const vars = service.sampleVars(def);

  if (def.channel === "email") throw ApiError.badRequest("Email templates are not edited here");

  const digits = to.replace(/\D/g, "");
  if (digits.length < 10 || digits.length > 13) throw ApiError.badRequest("Enter a valid WhatsApp number");
  const saved = await service.getWhatsAppTemplate(def.key);
  const campaignName = typeof req.body?.campaignName === "string" && req.body.campaignName.trim() ? req.body.campaignName.trim() : saved.campaignName;
  const { params, opusBody } = await whatsappDraft(def, req.body);
  const userName = String(vars.name || vars.Name || "Test");
  const templateParams = params.map((n) => String(vars[n] ?? ""));

  // With a campaign: AiSensy only, so the test shows whether that campaign works. Without one: the message goes as it would
  // live, as plain text through Opus (the wording being edited, else the template's own Opus wording).
  if (campaignName) {
    const otpButton = def.key === WHATSAPP_OTP ? String(vars.otp ?? "") : undefined;
    const sent = await sendWhatsAppTemplate({ campaignName, phone: to, userName, templateParams, source: "admin-template-test", otpButton });
    if (!sent) throw ApiError.badRequest("AiSensy did not accept the test message. Check the campaign name, that its number of values matches, and AISENSY_API_KEY on the server.");
    res.status(200).json(ApiResponse.ok(`Test WhatsApp sent to ${to} through AiSensy`, { sent: true, provider: "aisensy" }));
    return;
  }
  // (a template with its own designed Opus wording sends that — the one being edited — as it goes live)
  const opusWording = opusBody;
  if (!opusWording) throw ApiError.badRequest("Set the AiSensy campaign name first");
  const opus = await sendOpusText({ phone: to, text: tidyMessage(renderPlain(opusWording, vars, true)), label: "admin-template-test" });
  if (!opus.ok) throw ApiError.badRequest(`No AiSensy campaign is set, and Opus did not send the test message: ${opus.error}`);
  res.status(200).json(ApiResponse.ok(`Test WhatsApp sent to ${to} through Opus (no AiSensy campaign is set)`, { sent: true, provider: "opus" }));
});

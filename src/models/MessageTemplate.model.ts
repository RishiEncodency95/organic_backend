import mongoose, { Document, Schema } from "mongoose";

/**
 * An edited email or WhatsApp template (admin: Message Templates). Only what the admin changed is stored; every other value
 * comes from the template's defaults (modules/messageTemplates/messageTemplates.definitions.ts).
 */
export interface IMessageTemplate extends Document {
  key: string;
  enabled: boolean;
  /** email: the edited wording, { fieldKey: text } */
  values: Record<string, string>;
  /** WhatsApp: AiSensy campaign name */
  campaignName?: string;
  /** WhatsApp: fixed recipient number (admin alerts) */
  recipient?: string;
  /** WhatsApp: the variables that fill the approved template's {{1}}, {{2}} … in order */
  params?: string[];
  updatedBy?: string;
  /** a registration email template created in the admin (its own name, audience and service) */
  custom?: boolean;
  name?: string;
  audience?: "team" | "visitor";
  /** the service page it is for, e.g. "/services/pind-daan", or "/contact-us" */
  servicePath?: string;
  createdAt: Date;
  updatedAt: Date;
}

const MessageTemplateSchema = new Schema<IMessageTemplate>(
  {
    key: { type: String, required: true, unique: true, index: true, trim: true },
    enabled: { type: Boolean, default: true },
    values: { type: Schema.Types.Mixed, default: {} },
    campaignName: { type: String, trim: true },
    recipient: { type: String, trim: true },
    params: [{ type: String, trim: true }],
    updatedBy: { type: String, trim: true },
    custom: { type: Boolean, default: false, index: true },
    name: { type: String, trim: true },
    audience: { type: String, enum: ["team", "visitor"] },
    servicePath: { type: String, trim: true },
  },
  { timestamps: true, minimize: false },
);

export const MessageTemplate = mongoose.models.MessageTemplate || mongoose.model<IMessageTemplate>("MessageTemplate", MessageTemplateSchema);

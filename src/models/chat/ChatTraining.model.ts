import mongoose, { Schema } from "mongoose";

/**
 * Admin → Chatbot → AI Training: what the team teaches Organic Mitra. Instructions and "always" notes go into Organic Mitra's rules
 * with every reply; other notes and files are split into passages with embeddings, and the ones closest to the
 * visitor's question are given to Organic Mitra with it. Nothing here retrains the model.
 */
const chunkSchema = new Schema({ text: { type: String, required: true }, embedding: { type: [Number], default: [] } }, { _id: false });

const chatTrainingSchema = new Schema(
  {
    kind: { type: String, enum: ["instruction", "note", "file"], required: true },
    title: { type: String, default: "", trim: true },
    content: { type: String, default: "" },
    // Notes and files: always in Organic Mitra's mind, instead of found by search
    always: { type: Boolean, default: false },
    enabled: { type: Boolean, default: true },
    file: {
      name: { type: String },
      mime: { type: String },
      size: { type: Number },
      pages: { type: Number },
    },
    chunks: { type: [chunkSchema], default: [] },
    chunksHash: { type: String },
    /* A note made from an approved answer in Chatbot Manager → Questions & Answers (kept in step with it there:
       chatbot.answers syncApprovedToKnowledge): the answer as approved, by its id in that list */
    approvedAnswer: {
      type: new Schema(
        {
          id: { type: Number, required: true },
          question: { type: String },
          phrases: { type: [String], default: [] },
          en: { type: String },
          hi: { type: String },
          // The embedding of each wording (the question, then each phrase), made when it was approved: a visitor's
          // question is matched by meaning straight from these (chatbot.answers), with no request, also after a restart
          vectors: { type: [[Number]], default: undefined },
        },
        { _id: false }
      ),
      default: undefined,
    },
    createdBy: { type: String, trim: true },
    updatedBy: { type: String, trim: true },
  },
  { timestamps: true }
);

export const ChatTraining = mongoose.model("ChatTraining", chatTrainingSchema);

/** AI Training → greeting, ending message and contact details (one document, key "main") */
const chatTrainingSettingsSchema = new Schema(
  {
    key: { type: String, default: "main", unique: true },
    greeting: { type: Schema.Types.Mixed },
    ending: { type: Schema.Types.Mixed },
    contact: { type: Schema.Types.Mixed },
    updatedBy: { type: String, trim: true },
  },
  { timestamps: true }
);

export const ChatTrainingSettings = mongoose.model("ChatTrainingSettings", chatTrainingSettingsSchema);

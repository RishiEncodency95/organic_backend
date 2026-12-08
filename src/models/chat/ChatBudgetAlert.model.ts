import mongoose, { Schema } from "mongoose";

/**
 * Organic Mitra's Module 31 budget alerts (chat.budget): one row per month and threshold the chatbot's AI and voice spend
 * crossed (50 / 75 / 90 / 100 % of the ordinary budget, half the protected reserve, the whole budget), so each alert goes
 * out once a month however many servers or restarts there are, and the team can see when each was reached.
 */
const chatBudgetAlertSchema = new Schema(
  {
    // The month in India (YYYY-MM)
    month: { type: String, required: true },
    // "50", "75", "90", "100", "reserve", "total"
    threshold: { type: String, required: true },
    // What had been spent then (₹), against the ordinary budget and the whole budget
    spentInr: { type: Number, default: 0 },
    ordinaryInr: { type: Number, default: 0 },
    monthlyInr: { type: Number, default: 0 },
    // Who the email went to ("" when no mail could be sent: no address or SMTP not set up)
    emailedTo: { type: String, default: "" },
  },
  { timestamps: true }
);

chatBudgetAlertSchema.index({ month: 1, threshold: 1 }, { unique: true });

const ChatBudgetAlert = mongoose.model("OrganicChatBudgetAlert", chatBudgetAlertSchema);
export default ChatBudgetAlert;

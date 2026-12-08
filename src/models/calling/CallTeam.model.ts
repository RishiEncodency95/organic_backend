import mongoose, { Schema } from "mongoose";

/**
 * AI Calling → Transfer Team: the people calls are handed to, and the teams they work in (admin → Transfer Team, Team
 * Structure). A transfer rings them level by level — Tier 1, Tier 2, Tier 3, then the team's HOD, the Super HOD,
 * the Admin and the Super Admin — the next one when someone is busy or doesn't pick up (calling.team transferChain).
 */

/** A team, and the calls it takes ("Asthi Visarjan", "Pre-booking"): words of a call's topic that send it to this team */
const callTeamSchema = new Schema(
  {
    name: { type: String, required: true, trim: true },
    description: { type: String, trim: true },
    // Words in a call's topic that mean this team ("asthi", "visarjan", "अस्थि"): the transfer tries it first
    handles: [{ type: String, trim: true }],
    color: { type: String, trim: true },
    order: { type: Number, default: 0 },
  },
  { timestamps: true }
);

export const CALL_LEVELS = ["tier1", "tier2", "tier3", "hod", "super_hod", "admin", "super_admin"] as const;
export type CallLevel = (typeof CALL_LEVELS)[number];

/** A person calls can be handed to */
const callTeamMemberSchema = new Schema(
  {
    name: { type: String, required: true, trim: true },
    designation: { type: String, trim: true },
    // With the country code (+919876543210)
    phone: { type: String, required: true, trim: true },
    email: { type: String, trim: true, lowercase: true },
    level: { type: String, enum: CALL_LEVELS, default: "tier1" },
    // The team they work in (Tier 1–3) or head (HOD); none for the Super HOD, the Admin and the Super Admin
    teamId: { type: Schema.Types.ObjectId, ref: "OrganicCallTeam" },
    // Whom they report to (a HOD to their Super HOD, a Super HOD to the Admin, the Admin to the Super Admin); Tier 1–3
    // report to their team's HOD
    reportsTo: { type: Schema.Types.ObjectId, ref: "OrganicCallTeamMember" },
    // What else they take, besides their team's calls (a few words)
    handles: [{ type: String, trim: true }],
    // On duty: calls are handed to them (off: on leave, away)
    onDuty: { type: Boolean, default: true },
    // Within their level, who is rung first (lower first)
    order: { type: Number, default: 0 },
    notes: { type: String, trim: true },
  },
  { timestamps: true }
);

export const CallTeam = mongoose.model("OrganicCallTeam", callTeamSchema);
export const CallTeamMember = mongoose.model("OrganicCallTeamMember", callTeamMemberSchema);

/*
 * AI Calling → Transfer Team (admin) and who a call is handed to. A transfer rings the team's people level by level:
 * Tier 1, Tier 2, Tier 3, the team's HOD, then the Super HOD and the Admin — the next one each time someone is busy or
 * doesn't pick up (the caller waits on hold meanwhile: calling.conference / calling.holdmusic). The team is the one
 * whose words match the call's topic (or that Organic Mitra named); with none, everyone on duty, level by level. With no one
 * set up here, Calling Settings' transfer number is used, as before.
 */
import { Request, Response } from "express";
import mongoose from "mongoose";
import asyncHandler from "../../utils/asyncHandler";
import { ApiError } from "../../utils/ApiError";
import { ApiResponse } from "../../utils/ApiResponse";
import { CALL_LEVELS, CallTeam, CallTeamMember, type CallLevel } from "../../models/calling/CallTeam.model";
import { e164 } from "./calling.telephony";
import { callingSettings } from "./calling.settings";

export const LEVEL_LABELS: Record<CallLevel, string> = {
  tier1: "Tier 1",
  tier2: "Tier 2",
  tier3: "Tier 3",
  hod: "HOD",
  super_hod: "Super HOD",
  admin: "Admin",
  super_admin: "Super Admin",
};
const rank = (level: string) => Math.max(0, CALL_LEVELS.indexOf(level as CallLevel));

/** One person on a transfer's list, in the order they are rung */
export type ChainLink = { id: string; name: string; designation: string; phone: string; level: CallLevel; team: string };

const words = (text: string) =>
  String(text || "")
    .toLowerCase()
    .split(/[^\p{L}\p{M}\p{N}]+/u)
    .filter((w) => w.length >= 3);

/** The team a call's topic belongs to: the one Organic Mitra named, else the one with most of its words in the topic */
const teamFor = (teams: any[], topic: string, named?: string) => {
  const wanted = String(named || "").trim().toLowerCase();
  if (wanted) {
    const exact = teams.find((t) => String(t.name).toLowerCase() === wanted) || teams.find((t) => String(t.name).toLowerCase().includes(wanted) || wanted.includes(String(t.name).toLowerCase()));
    if (exact) return exact;
  }
  const said = ` ${String(topic || "").toLowerCase()} `;
  const topicWords = new Set(words(topic));
  let best: any = null;
  let bestScore = 0;
  for (const team of teams) {
    const keys = [...(team.handles || []), team.name].map((k: string) => String(k || "").toLowerCase().trim()).filter(Boolean);
    const score = keys.reduce((sum: number, key: string) => sum + (key.includes(" ") ? (said.includes(key) ? 2 : 0) : topicWords.has(key) || said.includes(key) ? 1 : 0), 0);
    if (score > bestScore) {
      best = team;
      bestScore = score;
    }
  }
  return best;
};

const linkOf = (m: any, teamName: string): ChainLink => ({
  id: String(m._id),
  name: String(m.name),
  designation: String(m.designation || LEVEL_LABELS[m.level as CallLevel] || ""),
  phone: e164(m.phone).replace(/\D/g, ""),
  level: m.level,
  team: teamName,
});

/**
 * Who a call about `topic` is handed to, in order: the team's Tier 1 → Tier 2 → Tier 3 → HOD, then the Super HOD(s)
 * and the Admin(s) — on duty, with a number. No team matched: everyone on duty, level by level. Nobody set up: Calling
 * Settings' transfer number alone (empty list when there's none either).
 */
export const transferChain = async (o: { topic?: string; team?: string } = {}): Promise<ChainLink[]> => {
  const [teams, members] = await Promise.all([
    CallTeam.find().sort({ order: 1, name: 1 }).lean<any[]>(),
    CallTeamMember.find({ onDuty: { $ne: false } }).sort({ order: 1, name: 1 }).lean<any[]>(),
  ]);
  const unique = orderChain(teams, members, o);
  if (unique.length) return unique;
  const fallback = (await callingSettings()).transferNumber;
  return fallback ? [{ id: "", name: "", designation: "", phone: e164(fallback).replace(/\D/g, ""), level: "tier1", team: "" }] : [];
};

/** The order itself, from the teams and the people on duty (no database: tested on its own) */
export const orderChain = (teams: any[], members: any[], o: { topic?: string; team?: string } = {}): ChainLink[] => {
  const usable = members.filter((m) => e164(m.phone).replace(/\D/g, "").length >= 10);
  const teamName = new Map(teams.map((t) => [String(t._id), String(t.name)]));
  const byLevel = (list: any[]) => [...list].sort((a, b) => rank(a.level) - rank(b.level) || (a.order || 0) - (b.order || 0) || String(a.name).localeCompare(String(b.name)));
  const team = teamFor(teams, o.topic || "", o.team);
  let chain: any[];
  if (team) {
    const own = usable.filter((m) => String(m.teamId || "") === String(team._id) && ["tier1", "tier2", "tier3", "hod"].includes(m.level));
    // Above the team: its HOD's Super HOD first (when set), then every Super HOD, Admin and Super Admin
    const hod = own.find((m) => m.level === "hod");
    const above = byLevel(usable.filter((m) => m.level === "super_hod" || m.level === "admin" || m.level === "super_admin")).sort(
      (a, b) => rank(a.level) - rank(b.level) || Number(String(b._id) === String(hod?.reportsTo || "")) - Number(String(a._id) === String(hod?.reportsTo || ""))
    );
    chain = [...byLevel(own), ...above];
    // Nobody in that team on duty: everyone else, level by level
    if (!own.length) chain = byLevel(usable);
  } else chain = byLevel(usable);
  const list = chain.map((m) => linkOf(m, teamName.get(String(m.teamId || "")) || ""));
  // (one number rung once, even if two entries share it)
  const seen = new Set<string>();
  return list.filter((l) => !seen.has(l.phone) && seen.add(l.phone));
};

/** Whether anyone can take a transfer (someone on duty here, or Calling Settings' number) */
export const transferReady = async () => (await transferChain()).length > 0;

/** The first number a transfer would ring with no topic (for the answer's fallback <Dial>, before a topic is known) */
export const firstTransferNumber = async () => (await transferChain())[0]?.phone || "";

/** The teams and what they take, for Organic Mitra's transfer tool (she names the team that fits) */
export const teamsForTool = async () =>
  (await CallTeam.find().sort({ order: 1, name: 1 }).select({ name: 1, handles: 1, description: 1 }).lean<any[]>()).map((t) => ({
    name: String(t.name),
    about: [t.description, (t.handles || []).join(", ")].filter(Boolean).join(" — ").slice(0, 160),
  }));

/** The person on a transfer's list by number (their name and designation, for her introduction and the call's page) */
export const memberOfNumber = async (phone?: string) => {
  const digits = String(phone || "").replace(/\D/g, "").slice(-10);
  if (digits.length < 10) return null;
  const all = await CallTeamMember.find({ phone: { $regex: `${digits}$` } }).limit(1).lean<any[]>();
  return all[0] ? { name: String(all[0].name), designation: String(all[0].designation || LEVEL_LABELS[all[0].level as CallLevel] || "") } : null;
};

/* ── Admin: Transfer Team and Team Structure ── */

const text = (value: unknown, max = 120) => String(value ?? "").trim().replace(/\s+/g, " ").slice(0, max);
const list = (value: unknown) =>
  (Array.isArray(value) ? value : String(value || "").split(","))
    .map((v) => text(v, 60))
    .filter(Boolean)
    .slice(0, 40);
const idOrNull = (value: unknown) => (value && mongoose.isValidObjectId(String(value)) ? new mongoose.Types.ObjectId(String(value)) : null);

// GET /api/admin/calling/team — the teams and the people, with the levels
export const getTeam = asyncHandler(async (_req: Request, res: Response) => {
  const [teams, members, settings] = await Promise.all([
    CallTeam.find().sort({ order: 1, name: 1 }).lean<any[]>(),
    CallTeamMember.find().sort({ order: 1, name: 1 }).lean<any[]>(),
    callingSettings(),
  ]);
  res.status(200).json(ApiResponse.ok("Transfer team", { teams, members, levels: CALL_LEVELS.map((key) => ({ key, label: LEVEL_LABELS[key] })), fallbackNumber: settings.transferNumber }));
});

// GET /api/admin/calling/team/route?topic&team — who a call about this would ring, in order
export const previewRoute = asyncHandler(async (req: Request, res: Response) => {
  const chain = await transferChain({ topic: text(req.query.topic, 200), team: text(req.query.team, 80) });
  res.status(200).json(ApiResponse.ok("Route", { chain: chain.map((c) => ({ ...c, levelLabel: LEVEL_LABELS[c.level] })) }));
});

const teamBody = (body: any) => {
  const name = text(body?.name, 60);
  if (!name) throw ApiError.badRequest("Give the team a name");
  return { name, description: text(body?.description, 300), handles: list(body?.handles), color: text(body?.color, 20), order: Number(body?.order) || 0 };
};

// POST /api/admin/calling/team/teams · PUT …/:id · DELETE …/:id
export const createTeam = asyncHandler(async (req: Request, res: Response) => {
  const team = await CallTeam.create(teamBody(req.body));
  res.status(201).json(ApiResponse.ok("Team added", { team }));
});
export const updateTeam = asyncHandler(async (req: Request, res: Response) => {
  const team = await CallTeam.findByIdAndUpdate(idOrNull(req.params.id), { $set: teamBody(req.body) }, { returnDocument: "after" }).lean();
  if (!team) throw ApiError.notFound("Team not found");
  res.status(200).json(ApiResponse.ok("Team saved", { team }));
});
export const deleteTeam = asyncHandler(async (req: Request, res: Response) => {
  const id = idOrNull(req.params.id);
  if (!id || !(await CallTeam.findByIdAndDelete(id))) throw ApiError.notFound("Team not found");
  // Its people stay, without a team
  await CallTeamMember.updateMany({ teamId: id }, { $unset: { teamId: "" } });
  res.status(200).json(ApiResponse.ok("Team deleted", null));
});

const memberBody = (body: any) => {
  const name = text(body?.name, 80);
  if (!name) throw ApiError.badRequest("Enter the person's name");
  const phone = e164(String(body?.phone || ""));
  if (!/^\+\d{10,15}$/.test(phone)) throw ApiError.badRequest("Enter the phone number with its country code, or a 10-digit Indian number");
  const level = CALL_LEVELS.includes(body?.level) ? (body.level as CallLevel) : "tier1";
  const inTeam = ["tier1", "tier2", "tier3", "hod"].includes(level);
  return {
    name,
    designation: text(body?.designation, 80),
    phone,
    email: text(body?.email, 120).toLowerCase() || undefined,
    level,
    teamId: inTeam ? idOrNull(body?.teamId) : null,
    reportsTo: level === "hod" || level === "super_hod" || level === "admin" ? idOrNull(body?.reportsTo) : null,
    handles: list(body?.handles),
    onDuty: body?.onDuty !== false,
    order: Number(body?.order) || 0,
    notes: text(body?.notes, 300),
  };
};

// POST /api/admin/calling/team/members · PUT …/:id · DELETE …/:id
export const createMember = asyncHandler(async (req: Request, res: Response) => {
  const member = await CallTeamMember.create(memberBody(req.body));
  res.status(201).json(ApiResponse.ok("Person added", { member }));
});
export const updateMember = asyncHandler(async (req: Request, res: Response) => {
  // Only on duty / off duty (the switch in the list), or every detail
  const body = req.body || {};
  const set = Object.keys(body).length === 1 && "onDuty" in body ? { onDuty: body.onDuty !== false } : memberBody(body);
  const member = await CallTeamMember.findByIdAndUpdate(idOrNull(req.params.id), { $set: set }, { returnDocument: "after" }).lean();
  if (!member) throw ApiError.notFound("Person not found");
  res.status(200).json(ApiResponse.ok("Saved", { member }));
});
export const deleteMember = asyncHandler(async (req: Request, res: Response) => {
  const id = idOrNull(req.params.id);
  if (!id || !(await CallTeamMember.findByIdAndDelete(id))) throw ApiError.notFound("Person not found");
  await CallTeamMember.updateMany({ reportsTo: id }, { $unset: { reportsTo: "" } });
  res.status(200).json(ApiResponse.ok("Person removed", null));
});

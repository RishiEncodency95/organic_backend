/*
 * Admin → AI Chatbot → Cartesia Keys (28 Nov 2026): the Cartesia accounts lined up for Avani's voice (cartesiaPool) —
 * each one's API key and Admin key, its credits (total, used, left: from Cartesia by its Admin key, else counted by this
 * app), and whether it speaks now, waits its turn or is used up. Added, edited and removed here; keys checked with
 * Cartesia before they are saved, saved encrypted, never shown in full.
 */
import { Request, Response } from "express";
import asyncHandler from "../../utils/asyncHandler";
import { ApiError } from "../../utils/ApiError";
import { ApiResponse } from "../../utils/ApiResponse";
import { env } from "../../config/env";
import { CartesiaAccount } from "../../models/chat/CartesiaAccount.model";
import { adminName } from "../chat/inbox.controller";
import { masked, seal, unseal } from "../calling/calling.secrets";
import { cartesiaCheck } from "./serviceKeys.controller";
import { voicesBack } from "../chat/chat.voice";
import { LOW_CREDITS, cartesiaBack, cartesiaBalance, cartesiaInUse, cartesiaUsedUp, loadCartesiaPool, monthNow, usedUpNow } from "./cartesiaPool";

const bad = (message: string) => ApiError.badRequest(message);
const looksLikeKey = (key: string) => key.length >= 10 && key.length <= 300 && !/\s/.test(key);

/** The API key: a standard one that Cartesia accepts, not in the list already (`except`: the account being edited) */
const checkApiKey = async (key: string, except?: string) => {
  if (!looksLikeKey(key)) throw bad("That doesn't look like a Cartesia API key. Paste it in full.");
  if (key.startsWith("sk_car_admin_")) throw bad("That's an Admin key (sk_car_admin_…) — it goes in the Admin key box.");
  const others = await CartesiaAccount.find(except ? { _id: { $ne: except } } : {}).select("apiKey name").lean<any[]>();
  const same = others.find((o) => {
    try {
      return unseal(String(o.apiKey)) === key;
    } catch {
      return false;
    }
  });
  if (same) throw bad(`This API key is in the list already (${same.name}).`);
  const check = await cartesiaCheck(key).catch(() => null);
  if (check?.invalid) throw bad("Cartesia didn't accept this API key. Check it was copied in full.");
};
/** The Admin key: one that reads the balance (it starts sk_car_admin_) */
const checkAdminKey = async (key: string) => {
  if (!looksLikeKey(key) || !key.startsWith("sk_car_admin_")) throw bad("That isn't an Admin key — Cartesia's Admin keys start sk_car_admin_.");
  const left = await cartesiaBalance(key).catch(() => null);
  if (left === null) throw bad("Cartesia didn't accept this Admin key (it couldn't read the credits with it).");
  return left;
};
const planOf = (value: unknown) => {
  if (value === undefined || value === null || value === "") return undefined;
  const n = Math.round(Number(value));
  if (!Number.isFinite(n) || n < 1000 || n > 100_000_000) throw bad("The credits in its plan must be between 1,000 and 10,00,00,000.");
  return n;
};
const nameOf = (value: unknown) => String(value ?? "").trim().slice(0, 60);

// GET /api/admin/cartesia-keys?fresh=1 — every account: its keys (last letters), credits and status
export const listCartesiaKeys = asyncHandler(async (req: Request, res: Response) => {
  const fresh = req.query.fresh === "1";
  const month = monthNow();
  const docs = await CartesiaAccount.find({}).sort({ order: 1, createdAt: 1 }).lean<any[]>();
  const rows = await Promise.all(
    docs.map(async (d) => {
      const id = String(d._id);
      let api = "";
      let admin = "";
      try {
        api = unseal(String(d.apiKey));
        admin = d.adminKey ? unseal(String(d.adminKey)) : "";
      } catch {
        // (shown as unreadable: its keys go in again by Edit)
      }
      // Credits left: Cartesia's own number by the Admin key (asked at most every 3 minutes, unless "Check again")
      let left: number | null = null;
      if (admin) {
        const at = d.balance?.at ? new Date(d.balance.at).getTime() : 0;
        if (!fresh && Date.now() - at < 3 * 60_000 && Number.isFinite(d.balance?.left)) left = Number(d.balance.left);
        else {
          left = await cartesiaBalance(admin).catch(() => null);
          if (left !== null) await CartesiaAccount.updateOne({ _id: id }, { $set: { balance: { left, at: new Date() } } });
        }
      }
      const fromCartesia = left !== null;
      const spent = Number(d.spent?.[month]) || 0;
      const plan = Number(d.planCredits) || env.CARTESIA_MONTHLY_CREDITS;
      const total = Math.max(plan, left ?? 0);
      const leftNow = Math.max(0, Math.round(left ?? plan - spent));
      // Cartesia's number decides: credits back (a recharge) → in the line again; none left → used up
      let usedUp = usedUpNow(d.usedUpAt);
      if (fromCartesia && usedUp && leftNow >= LOW_CREDITS && !d.refused) {
        cartesiaBack(id);
        usedUp = false;
      } else if (fromCartesia && !usedUp && leftNow < LOW_CREDITS) {
        cartesiaUsedUp(id, `${leftNow} credits left`);
        usedUp = true;
      }
      return {
        id,
        name: String(d.name || ""),
        apiKey: api ? masked(api) : "unreadable",
        adminKey: admin ? masked(admin) : "",
        planCredits: plan,
        total,
        used: Math.max(0, total - leftNow),
        left: leftNow,
        creditsFrom: fromCartesia ? ("cartesia" as const) : ("app" as const),
        spentThisMonth: spent,
        refused: Boolean(d.refused),
        usedUp,
        usedUpAt: usedUp ? d.usedUpAt : null,
        why: String(d.usedUpWhy || ""),
        addedAt: d.createdAt,
      };
    })
  );
  // (after the checks above: the one speaking may have changed)
  const speaking = cartesiaInUse()?.id;
  const accounts = rows.map((r) => ({ ...r, status: r.refused ? "refused" : r.usedUp ? "used_up" : r.id === speaking ? "in_use" : "queued" }));
  const sum = (k: "total" | "used" | "left", only = accounts) => only.reduce((s, r) => s + r[k], 0);
  const usable = accounts.filter((r) => r.status === "in_use" || r.status === "queued");
  res.status(200).json(
    ApiResponse.ok("Cartesia keys", {
      accounts,
      summary: {
        accounts: accounts.length,
        total: sum("total"),
        used: sum("used"),
        left: sum("left", usable),
        inUse: accounts.find((r) => r.status === "in_use")?.name || null,
        queued: accounts.filter((r) => r.status === "queued").length,
        usedUp: accounts.filter((r) => r.status === "used_up" || r.status === "refused").length,
      },
    })
  );
});

// POST /api/admin/cartesia-keys { name, apiKey, adminKey?, planCredits? } — an account added at the end of the line
export const addCartesiaKey = asyncHandler(async (req: Request, res: Response) => {
  const apiKey = String(req.body?.apiKey || "").trim();
  const adminKey = String(req.body?.adminKey || "").trim();
  await checkApiKey(apiKey);
  const left = adminKey ? await checkAdminKey(adminKey) : null;
  const count = await CartesiaAccount.countDocuments({});
  const last = await CartesiaAccount.findOne({}).sort({ order: -1 }).select("order").lean<{ order?: number } | null>();
  const by = await adminName(req);
  const doc = await CartesiaAccount.create({
    name: nameOf(req.body?.name) || `Account ${count + 1}`,
    apiKey: seal(apiKey),
    adminKey: adminKey ? seal(adminKey) : "",
    planCredits: planOf(req.body?.planCredits) ?? env.CARTESIA_MONTHLY_CREDITS,
    order: (last?.order ?? 0) + 1,
    ...(left !== null ? { balance: { left, at: new Date() } } : {}),
    createdBy: by,
    updatedBy: by,
  });
  await loadCartesiaPool();
  // (Cartesia tried again at once if it was paused for a refused key or used-up credits)
  voicesBack();
  res.status(201).json(ApiResponse.ok(`${doc.name} added to the line`, { id: String(doc._id) }));
});

// PATCH /api/admin/cartesia-keys/:id { name?, apiKey?, adminKey?, removeAdminKey?, planCredits? } — a key left empty stays
export const updateCartesiaKey = asyncHandler(async (req: Request, res: Response) => {
  const id = String(req.params.id || "");
  const doc = await CartesiaAccount.findById(id).catch(() => null);
  if (!doc) throw ApiError.notFound("That Cartesia account isn't in the list.");
  const set: Record<string, unknown> = { updatedBy: await adminName(req) };
  if (req.body?.name !== undefined) set.name = nameOf(req.body.name) || doc.name;
  const plan = planOf(req.body?.planCredits);
  if (plan !== undefined) set.planCredits = plan;
  const apiKey = String(req.body?.apiKey || "").trim();
  if (apiKey) {
    await checkApiKey(apiKey, id);
    // (a new key: tried again from the start)
    Object.assign(set, { apiKey: seal(apiKey), refused: false, usedUpAt: null, usedUpWhy: "" });
  }
  const adminKey = String(req.body?.adminKey || "").trim();
  if (adminKey) {
    const left = await checkAdminKey(adminKey);
    Object.assign(set, { adminKey: seal(adminKey), balance: { left, at: new Date() } });
  } else if (req.body?.removeAdminKey) Object.assign(set, { adminKey: "", balance: {} });
  await CartesiaAccount.updateOne({ _id: id }, { $set: set });
  await loadCartesiaPool();
  // (Cartesia tried again at once if it was paused for a refused key or used-up credits)
  voicesBack();
  res.status(200).json(ApiResponse.ok("Saved", { id }));
});

// DELETE /api/admin/cartesia-keys/:id
export const removeCartesiaKey = asyncHandler(async (req: Request, res: Response) => {
  const id = String(req.params.id || "");
  const doc = await CartesiaAccount.findByIdAndDelete(id).catch(() => null);
  if (!doc) throw ApiError.notFound("That Cartesia account isn't in the list.");
  await loadCartesiaPool();
  // (Cartesia tried again at once if it was paused for a refused key or used-up credits)
  voicesBack();
  res.status(200).json(ApiResponse.ok(`${doc.name} removed`, { id }));
});

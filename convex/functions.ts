import "./phiLogging";
import { getAuthUserId } from "@convex-dev/auth/server";
import {
  customAction,
  customCtx,
  customMutation,
  customQuery,
} from "convex-helpers/server/customFunctions";
import { internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import { action, mutation, query } from "./_generated/server";

// Authentication identifies the actor. Storage ownership remains unchanged:
// every admitted actor uses the existing shared Library, never a new silo.
export const STUDIO_EMAIL = "studio@ace-studio.local";
export const MEMBERSHIP_LEASE_MS = 6 * 60 * 1000;

export async function sharedStudioUserId(ctx: QueryCtx | MutationCtx) {
  const shared = await ctx.db
    .query("users")
    .withIndex("email", q => q.eq("email", STUDIO_EMAIL))
    .unique();
  return shared?._id ?? null;
}

export async function requireActor(ctx: { auth: QueryCtx["auth"] }) {
  const userId = await getAuthUserId(ctx);
  if (!userId) throw new Error("Not authenticated");
  return { userId };
}

export function assertMembershipLease(
  lease: { allowed: boolean; expiresAt: number } | null,
  now: number,
) {
  if (!lease?.allowed || lease.expiresAt <= now) {
    throw new Error(
      "Workspace membership must be verified. Sign in with Viktor.",
    );
  }
}

async function studioContext(ctx: QueryCtx | MutationCtx) {
  const { userId: actorUserId } = await requireActor(ctx);
  const lease = await ctx.db
    .query("studioMembership")
    .withIndex("by_user", q => q.eq("userId", actorUserId))
    .unique();
  assertMembershipLease(lease, Date.now());
  const userId = await sharedStudioUserId(ctx);
  if (!userId)
    throw new Error("Shared studio owner is missing. Contact the owner.");
  return { userId, actorUserId };
}

// Only the membership handshake uses the session-only builder. It cannot read
// the Library, create jobs, upload files, or spend the owner's GPU allowance.
export const sessionAction = customAction(action, customCtx(requireActor));
export const authenticatedQuery = customQuery(query, customCtx(studioContext));
export const authenticatedMutation = customMutation(
  mutation,
  customCtx(studioContext),
);
export const authenticatedAction = customAction(
  action,
  customCtx(
    async (ctx): Promise<{ userId: Id<"users">; actorUserId: Id<"users"> }> => {
      const { userId: actorUserId } = await requireActor(ctx);
      // Actions re-check server-to-server, not merely a browser or cached verdict.
      const result = await ctx.runAction(
        internal.viktorMembership.verifyActor,
        { userId: actorUserId },
      );
      if (result.status !== "allowed")
        throw new Error("Workspace membership required");
      const userId: Id<"users"> | null = await ctx.runQuery(
        internal.studio.sharedUserIdInternal,
        {},
      );
      if (!userId)
        throw new Error("Shared studio owner is missing. Contact the owner.");
      return { userId, actorUserId };
    },
  ),
);

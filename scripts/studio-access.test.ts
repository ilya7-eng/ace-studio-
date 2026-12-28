import { beforeEach, describe, expect, mock, test } from "bun:test";

let actor: string | null = null;
const passthrough = (definition: unknown) => definition;
mock.module("@convex-dev/auth/server", () => ({
  getAuthUserId: async () => actor,
}));
mock.module("../convex/_generated/server", () => ({
  action: passthrough,
  query: passthrough,
  mutation: passthrough,
  internalAction: passthrough,
  internalQuery: passthrough,
  internalMutation: passthrough,
}));
mock.module("../convex/_generated/api", () => ({
  internal: {
    studio: { sharedUserIdInternal: "shared" },
    viktorMembership: {
      verifyActor: "verify",
      viktorAccountsForUser: "accounts",
      recordVerdict: "record",
    },
  },
}));
type Definition = {
  handler: (ctx: unknown, args: unknown) => Promise<unknown>;
};
const functions = await import("../convex/functions");
const membership = await import("../convex/viktorMembership");
const originalFetch = globalThis.fetch;
beforeEach(() => {
  actor = null;
  globalThis.fetch = originalFetch;
});

function queryContext(lease: { allowed: boolean; expiresAt: number } | null) {
  return {
    db: {
      query: (table: string) => ({
        withIndex: () => ({
          unique: async () =>
            table === "users" ? { _id: "users:shared" } : lease,
        }),
      }),
    },
  };
}

describe("Studio backend access boundary", () => {
  test("anonymous queries, mutations, billed actions, and handshake all fail before data access", async () => {
    for (const builder of [
      functions.authenticatedQuery,
      functions.authenticatedMutation,
      functions.authenticatedAction,
      functions.sessionAction,
    ]) {
      const fn = builder({
        args: {},
        handler: async () => "unreachable",
      }) as unknown as Definition;
      await expect(fn.handler({}, {})).rejects.toThrow("Not authenticated");
    }
  });

  test("different admitted people keep the exact shared owner rather than separate Libraries", async () => {
    const fn = functions.authenticatedQuery({
      args: {},
      handler: async ctx => ({ owner: ctx.userId, actor: ctx.actorUserId }),
    }) as unknown as Definition;
    for (const id of ["users:eli", "users:other-member", "users:automation"]) {
      actor = id;
      expect(
        await fn.handler(
          queryContext({ allowed: true, expiresAt: Date.now() + 10000 }),
          {},
        ),
      ).toEqual({ owner: "users:shared", actor: id });
    }
  });

  test("a signed-in stranger with no lease is refused on the backend", async () => {
    actor = "users:stranger";
    for (const builder of [
      functions.authenticatedQuery,
      functions.authenticatedMutation,
    ]) {
      const fn = builder({
        args: {},
        handler: async () => "unreachable",
      }) as unknown as Definition;
      await expect(fn.handler(queryContext(null), {})).rejects.toThrow(
        "Workspace membership",
      );
    }
  });

  test("expired, revoked, and missing grants fail closed", () => {
    for (const lease of [
      null,
      { allowed: true, expiresAt: 10 },
      { allowed: false, expiresAt: 10000 },
    ]) {
      expect(() => functions.assertMembershipLease(lease, 10)).toThrow(
        "Workspace membership",
      );
    }
    expect(() =>
      functions.assertMembershipLease({ allowed: true, expiresAt: 11 }, 10),
    ).not.toThrow();
  });

  test("billed action rechecks membership even when the caller has a session", async () => {
    actor = "users:stranger";
    const fn = functions.authenticatedAction({
      args: {},
      handler: async () => "unreachable",
    }) as unknown as Definition;
    await expect(
      fn.handler({ runAction: async () => ({ status: "denied" }) }, {}),
    ).rejects.toThrow("Workspace membership required");
  });

  test("real membership verifier propagates a foreign-account denial", async () => {
    process.env.VIKTOR_SPACES_API_URL = "https://viktor.example";
    process.env.VIKTOR_SPACES_PROJECT_NAME = "ace-studio";
    process.env.VIKTOR_SPACES_PROJECT_SECRET = "fixture-not-a-secret";
    globalThis.fetch = mock(
      async () =>
        new Response(
          JSON.stringify({ status: "denied", reason: "not_workspace_member" }),
          { status: 200 },
        ),
    ) as unknown as typeof fetch;
    const verdict = await (
      membership.verifyActor as unknown as Definition
    ).handler(
      { runQuery: async () => ["foreign-viktor-account"] },
      { userId: "users:stranger" },
    );
    expect(verdict).toEqual({
      status: "denied",
      reason: "not_workspace_member",
    });
    globalThis.fetch = originalFetch;
  });

  test("password-only and fabricated users have no accepted Viktor identity", async () => {
    const verdict = await (
      membership.verifyActor as unknown as Definition
    ).handler({ runQuery: async () => [] }, { userId: "users:password-only" });
    expect(verdict).toEqual({
      status: "denied",
      reason: "viktor_membership_required",
    });
  });

  test("an indeterminate control-plane response cannot authorize anyone", () => {
    expect(membership.membershipResultFromResponse(500, null).status).toBe(
      "indeterminate",
    );
    expect(
      membership.membershipResultFromResponse(200, { status: "anything" })
        .status,
    ).toBe("indeterminate");
  });
});

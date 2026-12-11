import { readFileSync } from "node:fs";
import vm from "node:vm";
import ts from "typescript";
import { beforeEach, describe, expect, it, vi } from "vitest";

let handler: (request: Request) => Promise<Response>;
let count: number;
let ownershipError: boolean;
let authenticated: boolean;
let appleIdentity: boolean;
let stored: { refresh_token: string; verified_subject: string | null } | null;
let tokenError: boolean;
const deleteUser = vi.fn();
const revokeRefreshToken = vi.fn();
const exchangeAuthorizationCode = vi.fn();

async function remove(body?: unknown) {
  return handler(new Request("https://example.test/delete-account", {
    method: "POST", headers: { Authorization: "Bearer test-token", "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  }));
}

describe("account deletion ownership confirmation", () => {
  beforeEach(() => {
    count = 1;
    ownershipError = false;
    authenticated = true;
    appleIdentity = false;
    stored = null;
    tokenError = false;
    deleteUser.mockReset();
    deleteUser.mockResolvedValue({ error: null });
    revokeRefreshToken.mockReset().mockResolvedValue(undefined);
    exchangeAuthorizationCode.mockReset().mockResolvedValue({ refreshToken: "new-token", subject: "apple-sub" });
    const source = ts.transpileModule(readFileSync("supabase/functions/delete-account/index.ts", "utf8"), {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
    }).outputText;
    const environment: Record<string, string> = { SUPABASE_URL: "https://example.test", SUPABASE_ANON_KEY: "fake-anon", SUPABASE_SERVICE_ROLE_KEY: "fake-admin" };
    vm.runInNewContext(source, {
      exports: {}, Response, console,
      Deno: { env: { get: (name: string) => environment[name] }, serve: (callback: typeof handler) => { handler = callback; } },
      require: (path: string) => path.includes("_shared/apple") ? {
        appleSubjects: (identities: { identity_data: { sub: string } }[] = []) => identities.map((identity) => identity.identity_data.sub),
        getAppleConfig: () => ({}), revokeRefreshToken, exchangeAuthorizationCode,
      } : ({ createClient: (_url: string, _key: string, options?: unknown) => options ? {
        auth: { getUser: async () => ({ data: { user: authenticated ? {
          id: "caller", identities: appleIdentity ? [{ provider: "apple", identity_data: { sub: "apple-sub" } }] : [],
        } : null }, error: null }) },
      } : {
        auth: { admin: { deleteUser } },
        from: (table: string) => table === "shared_groups"
          ? { select: () => ({ eq: async () => ({ count, error: ownershipError ? { message: "offline" } : null }) }) }
          : {
            select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: stored, error: tokenError ? new Error("offline") : null }) }) }),
            upsert: async () => ({ error: tokenError ? new Error("offline") : null }),
          },
      } }),
    });
  });

  it("blocks deleting owned groups without explicit confirmation", async () => {
    expect((await remove()).status).toBe(409);
    expect((await remove({ deleteOwnedSharedGroups: "true" })).status).toBe(409);
    expect(deleteUser).not.toHaveBeenCalled();
  });

  it("deletes only the authenticated account after explicit confirmation", async () => {
    expect((await remove({ deleteOwnedSharedGroups: true, userId: "someone-else" })).status).toBe(200);
    expect(deleteUser).toHaveBeenCalledExactlyOnceWith("caller");
  });

  it("does not require group deletion confirmation when no groups are owned", async () => {
    count = 0;
    expect((await remove()).status).toBe(200);
    expect(deleteUser).toHaveBeenCalledWith("caller");
  });

  it("fails closed if ownership cannot be checked or the caller is unauthenticated", async () => {
    ownershipError = true;
    expect((await remove({ deleteOwnedSharedGroups: true })).status).toBe(503);
    ownershipError = false;
    authenticated = false;
    expect((await remove({ deleteOwnedSharedGroups: true })).status).toBe(401);
    expect(deleteUser).not.toHaveBeenCalled();
  });

  it("revokes a verified Apple token before deleting the account", async () => {
    appleIdentity = true;
    stored = { refresh_token: "saved-token", verified_subject: "apple-sub" };
    expect((await remove({ deleteOwnedSharedGroups: true })).status).toBe(200);
    expect(revokeRefreshToken).toHaveBeenCalledWith({}, "saved-token");
    expect(revokeRefreshToken.mock.invocationCallOrder[0]).toBeLessThan(deleteUser.mock.invocationCallOrder[0]);
  });

  it("requires reauthorization for missing, old, or mismatched tokens", async () => {
    appleIdentity = true;
    for (const token of [null, { refresh_token: "old", verified_subject: null }, { refresh_token: "other", verified_subject: "other" }]) {
      stored = token;
      const response = await remove({ deleteOwnedSharedGroups: true });
      expect(response.status).toBe(409);
      expect(await response.json()).toMatchObject({ code: "APPLE_REAUTH_REQUIRED" });
    }
    expect(deleteUser).not.toHaveBeenCalled();
    expect(revokeRefreshToken).not.toHaveBeenCalled();
  });

  it("reauthorizes and revokes before deletion, but stops on failures", async () => {
    appleIdentity = true;
    const body = { deleteOwnedSharedGroups: true, appleAuthorizationCode: "code" };
    exchangeAuthorizationCode.mockRejectedValueOnce(new Error("wrong Apple user"));
    expect((await remove(body)).status).toBe(503);
    revokeRefreshToken.mockRejectedValueOnce(new Error("offline"));
    const revokeFailure = await remove(body);
    expect(revokeFailure.status).toBe(503);
    expect(await revokeFailure.json()).toMatchObject({ error: expect.stringContaining("Your NUJ account hasn't been deleted") });
    expect(deleteUser).not.toHaveBeenCalled();
    expect((await remove(body)).status).toBe(200);
    expect(exchangeAuthorizationCode).toHaveBeenCalledWith({}, "code", ["apple-sub"]);
    expect(deleteUser).toHaveBeenCalledOnce();
  });
});
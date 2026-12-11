import { readFileSync } from "node:fs";
import vm from "node:vm";
import ts from "typescript";
import { beforeEach, describe, expect, it, vi } from "vitest";

let handler: (request: Request) => Promise<Response>;
let identities: { provider: string; identity_data: { sub: string } }[];
const exchangeAuthorizationCode = vi.fn();
const upsert = vi.fn();

const link = () => handler(new Request("https://example.test/apple-link", {
  method: "POST",
  headers: { Authorization: "Bearer token", "Content-Type": "application/json" },
  body: JSON.stringify({ authorizationCode: "code" }),
}));

describe("Apple credential linking", () => {
  beforeEach(() => {
    identities = [{ provider: "apple", identity_data: { sub: "subject" } }];
    exchangeAuthorizationCode.mockReset().mockResolvedValue({ refreshToken: "refresh", subject: "subject" });
    upsert.mockReset().mockResolvedValue({ error: null });
    const source = ts.transpileModule(readFileSync("supabase/functions/apple-link/index.ts", "utf8"), {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
    }).outputText;
    vm.runInNewContext(source, {
      exports: {}, Response, console,
      Deno: {
        env: { get: () => "configured" },
        serve: (callback: typeof handler) => { handler = callback; },
      },
      require: (path: string) => path.includes("_shared/apple") ? {
        appleSubjects: (values: typeof identities) => values.map((value) => value.identity_data.sub),
        exchangeAuthorizationCode, getAppleConfig: () => ({}),
      } : {
        createClient: (_url: string, _key: string, options?: unknown) => options ? {
          auth: { getUser: async () => ({ data: { user: { id: "caller", identities } }, error: null }) },
        } : { from: () => ({ upsert }) },
      },
    });
  });

  it("verifies the code against the caller's Apple identity before saving", async () => {
    expect((await link()).status).toBe(200);
    expect(exchangeAuthorizationCode).toHaveBeenCalledWith({}, "code", ["subject"]);
    expect(upsert).toHaveBeenCalledWith(expect.objectContaining({
      user_id: "caller", refresh_token: "refresh", verified_subject: "subject",
    }));
  });

  it("does not save credentials when identity verification fails", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    exchangeAuthorizationCode.mockRejectedValueOnce(new Error("wrong account"));
    expect((await link()).status).toBe(500);
    expect(upsert).not.toHaveBeenCalled();
    log.mockRestore();
  });
});

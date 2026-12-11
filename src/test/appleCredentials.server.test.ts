import { generateKeyPairSync, sign, webcrypto } from "node:crypto";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import ts from "typescript";
import { afterEach, describe, expect, it, vi } from "vitest";

const appleKey = generateKeyPairSync("rsa", { modulusLength: 2048 });
const clientKey = generateKeyPairSync("ec", { namedCurve: "P-256" });
const config = {
  teamId: "team", keyId: "key", clientId: "social.nuj.app",
  privateKey: clientKey.privateKey.export({ type: "pkcs8", format: "pem" }).toString(),
};

function identityToken(claims: Record<string, unknown> = {}, signingKey = appleKey.privateKey) {
  const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url");
  const header = encode({ alg: "RS256", kid: "apple-key" });
  const payload = encode({
    iss: "https://appleid.apple.com", aud: config.clientId,
    exp: Math.floor(Date.now() / 1000) + 300, sub: "apple-sub", ...claims,
  });
  const signature = sign("RSA-SHA256", Buffer.from(`${header}.${payload}`), signingKey).toString("base64url");
  return `${header}.${payload}.${signature}`;
}

function loadHelper(token: string) {
  const fetch = vi.fn(async (url: string) => url.endsWith("/auth/token")
    ? new Response(JSON.stringify({ refresh_token: "refresh", id_token: token }))
    : new Response(JSON.stringify({ keys: [{ ...appleKey.publicKey.export({ format: "jwk" }), kid: "apple-key", alg: "RS256" }] })));
  const exports: Record<string, unknown> = {};
  const source = ts.transpileModule(readFileSync("supabase/functions/_shared/apple.ts", "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  }).outputText;
  vm.runInNewContext(source, {
    exports, fetch, crypto: webcrypto, TextEncoder, TextDecoder, URLSearchParams, atob, btoa,
  });
  return exports.exchangeAuthorizationCode as (config: object, code: string, subjects: string[]) =>
    Promise<{ refreshToken: string; subject: string }>;
}

describe("Apple credential verification", () => {
  afterEach(() => vi.restoreAllMocks());

  it("accepts a signed Apple token for the linked identity", async () => {
    await expect(loadHelper(identityToken())(config, "code", ["apple-sub"]))
      .resolves.toMatchObject({ refreshToken: "refresh", subject: "apple-sub" });
  });

  it("rejects a different identity, bad signature, expired token and wrong audience", async () => {
    const otherKey = generateKeyPairSync("rsa", { modulusLength: 2048 });
    for (const token of [
      identityToken({ sub: "another-user" }),
      identityToken({}, otherKey.privateKey),
      identityToken({ exp: 1 }),
      identityToken({ aud: "another-app" }),
    ]) {
      await expect(loadHelper(token)(config, "code", ["apple-sub"])).rejects.toThrow();
    }
  });
});

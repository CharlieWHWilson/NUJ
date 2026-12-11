const APPLE_AUDIENCE = "https://appleid.apple.com";

const base64Url = (input: ArrayBuffer | string) => {
  const bytes = typeof input === "string" ? new TextEncoder().encode(input) : new Uint8Array(input);
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
};

export const getAppleConfig = () => {
  const teamId = Deno.env.get("APPLE_TEAM_ID");
  const keyId = Deno.env.get("APPLE_KEY_ID");
  const privateKey = Deno.env.get("APPLE_PRIVATE_KEY");
  const clientId = Deno.env.get("APPLE_CLIENT_ID") ?? "social.nuj.app";
  if (!teamId || !keyId || !privateKey) return null;
  return { teamId, keyId, privateKey: privateKey.replace(/\\n/g, "\n"), clientId };
};

type AppleConfig = NonNullable<ReturnType<typeof getAppleConfig>>;

type AppleIdentity = { provider: string; identity_data?: { sub?: unknown } };

export const appleSubjects = (identities: AppleIdentity[] | undefined): string[] =>
  (identities ?? [])
    .filter((identity) => identity.provider === "apple" && typeof identity.identity_data?.sub === "string")
    .map((identity) => identity.identity_data!.sub as string);

const decodeBase64Url = (value: string): Uint8Array => {
  const decoded = atob(value.replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(decoded, (character) => character.charCodeAt(0));
};

const verifyAppleIdentityToken = async (token: string, clientId: string): Promise<string> => {
  const parts = token.split(".");
  if (parts.length !== 3) throw new Error("Invalid Apple identity token.");
  const [headerPart, payloadPart, signaturePart] = parts;
  const header = JSON.parse(new TextDecoder().decode(decodeBase64Url(headerPart))) as { alg?: string; kid?: string };
  if (header.alg !== "RS256" || !header.kid) throw new Error("Invalid Apple identity token header.");

  const response = await fetch(`${APPLE_AUDIENCE}/auth/keys`);
  if (!response.ok) throw new Error("Unable to retrieve Apple signing keys.");
  const { keys } = await response.json() as { keys: (JsonWebKey & { kid?: string })[] };
  const jwk = keys.find((key) => key.kid === header.kid && key.kty === "RSA" && key.alg === "RS256");
  if (!jwk) throw new Error("Apple signing key not found.");
  const key = await crypto.subtle.importKey("jwk", jwk, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["verify"]);
  const valid = await crypto.subtle.verify(
    "RSASSA-PKCS1-v1_5", key, decodeBase64Url(signaturePart),
    new TextEncoder().encode(`${headerPart}.${payloadPart}`),
  );
  if (!valid) throw new Error("Invalid Apple identity token signature.");

  const payload = JSON.parse(new TextDecoder().decode(decodeBase64Url(payloadPart))) as {
    iss?: string; aud?: string; exp?: number; sub?: string;
  };
  if (payload.iss !== APPLE_AUDIENCE || payload.aud !== clientId ||
      typeof payload.exp !== "number" || payload.exp <= Math.floor(Date.now() / 1000) ||
      typeof payload.sub !== "string" || !payload.sub) {
    throw new Error("Invalid Apple identity token claims.");
  }
  return payload.sub;
};

const createClientSecret = async (config: AppleConfig) => {
  const pem = config.privateKey.replace(/-----(BEGIN|END) PRIVATE KEY-----/g, "").replace(/\s+/g, "");
  const key = await crypto.subtle.importKey(
    "pkcs8",
    Uint8Array.from(atob(pem), (char) => char.charCodeAt(0)),
    { name: "ECDSA", namedCurve: "P-256" },
    false,
    ["sign"],
  );
  const now = Math.floor(Date.now() / 1000);
  const header = base64Url(JSON.stringify({ alg: "ES256", kid: config.keyId, typ: "JWT" }));
  const payload = base64Url(JSON.stringify({
    iss: config.teamId, iat: now, exp: now + 300, aud: APPLE_AUDIENCE, sub: config.clientId,
  }));
  const signature = await crypto.subtle.sign(
    { name: "ECDSA", hash: "SHA-256" },
    key,
    new TextEncoder().encode(`${header}.${payload}`),
  );
  return `${header}.${payload}.${base64Url(signature)}`;
};

const appleRequest = async (path: string, config: AppleConfig, params: Record<string, string>) => {
  const response = await fetch(`${APPLE_AUDIENCE}/auth/${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: config.clientId,
      client_secret: await createClientSecret(config),
      ...params,
    }),
  });
  if (!response.ok) throw new Error(`Apple ${path} failed with status ${response.status}`);
  return response;
};

export const exchangeAuthorizationCode = async (config: AppleConfig, code: string, expectedSubjects: string[]) => {
  const response = await appleRequest("token", config, { grant_type: "authorization_code", code });
  const { refresh_token: refreshToken, id_token: identityToken } = await response.json() as {
    refresh_token?: string; id_token?: string;
  };
  if (!refreshToken || !identityToken) throw new Error("Apple did not return valid credentials.");
  const subject = await verifyAppleIdentityToken(identityToken, config.clientId);
  if (!expectedSubjects.includes(subject)) throw new Error("Apple account does not match the signed-in user.");
  return { refreshToken, subject };
};

export const revokeRefreshToken = async (config: AppleConfig, refreshToken: string) => {
  await appleRequest("revoke", config, { token: refreshToken, token_type_hint: "refresh_token" });
};

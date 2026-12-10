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

export const exchangeAuthorizationCode = async (config: AppleConfig, code: string) => {
  const response = await appleRequest("token", config, { grant_type: "authorization_code", code });
  const { refresh_token: refreshToken } = await response.json() as { refresh_token?: string };
  if (!refreshToken) throw new Error("Apple did not return a refresh token.");
  return refreshToken;
};

export const revokeRefreshToken = async (config: AppleConfig, refreshToken: string) => {
  await appleRequest("revoke", config, { token: refreshToken, token_type_hint: "refresh_token" });
};

import { readFileSync } from "node:fs";
import vm from "node:vm";
import ts from "typescript";
import { beforeEach, describe, expect, it, vi } from "vitest";

const alex = "11111111-1111-4111-8111-111111111111";
const jo = "33333333-3333-4333-8333-333333333333";
let handler: (request: Request) => Promise<Response>;
let dueRows: Array<{ delivery_id: string; lease_id: string; user_id: string; token_id: string; token: string; days_since_checkin: number | null; mates_around: string[]; badge_count: number }>;
const delivery = vi.fn<(_url: string, _options?: RequestInit) => Promise<Response>>(async () => new Response("", { status: 200 }));
const claimRpc = vi.fn();
const finishRpc = vi.fn();

function transpile(path: string) {
  return ts.transpileModule(readFileSync(path, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  }).outputText;
}

async function run(headers: Record<string, string>) {
  return handler(new Request("https://example.test/send-checkin-reminders", { method: "POST", headers }));
}

describe("scheduled check-in reminders", () => {
  beforeEach(() => {
    dueRows = [];
    delivery.mockClear();
    claimRpc.mockReset();
    finishRpc.mockReset().mockResolvedValue({ data: true, error: null });
    const environment: Record<string, string> = {
      SUPABASE_URL: "https://example.test", SUPABASE_SERVICE_ROLE_KEY: "fake-server-key", CHECKIN_REMINDER_CRON_SECRET: "cron-secret",
      APNS_TEAM_ID: "team", APNS_KEY_ID: "key", APNS_PRIVATE_KEY: "fake-private-key", APNS_TOPIC: "social.nuj.app", APNS_ENV: "production",
    };
    class Jwt {
      setProtectedHeader() { return this; }
      setIssuedAt() { return this; }
      setExpirationTime() { return this; }
      setAudience() { return this; }
      setIssuer() { return this; }
      async sign() { return "fake-apns-jwt"; }
    }
    const context: Record<string, unknown> = {
      exports: {}, Request, Response, AbortSignal, console, fetch: delivery, Date,
      Deno: { env: { get: (name: string) => environment[name] }, serve: (callback: typeof handler) => { handler = callback; } },
      require: (name: string) => {
        if (name.includes("supabase")) {
          return { createClient: () => ({
            rpc: (rpcName: string, parameters: unknown) => {
              if (rpcName === "finish_checkin_reminder_delivery") return finishRpc(parameters);
              claimRpc(rpcName, parameters);
              const rows = dueRows;
              dueRows = [];
              return Promise.resolve({ data: rows, error: null });
            },
          }) };
        }
        if (name.includes("jose")) return { SignJWT: Jwt, importPKCS8: async () => ({}) };
        if (name.includes("_shared/apns")) {
          const shared = { exports: {} as Record<string, unknown> };
          vm.runInNewContext(transpile("supabase/functions/_shared/apns.ts"), { ...context, exports: shared.exports, module: shared });
          return shared.exports;
        }
        throw new Error(`Unexpected import ${name}`);
      },
    };
    vm.runInNewContext(transpile("supabase/functions/send-checkin-reminders/index.ts"), context);
  });

  it("only accepts the scheduler secret or the service key", async () => {
    expect((await run({})).status).toBe(401);
    expect((await run({ Authorization: "Bearer some-user-token" })).status).toBe(401);
    expect((await run({ "x-nuj-cron-secret": "wrong" })).status).toBe(401);
    expect(claimRpc).not.toHaveBeenCalled();
    expect((await run({ "x-nuj-cron-secret": "cron-secret" })).status).toBe(200);
    expect((await run({ Authorization: "Bearer fake-server-key" })).status).toBe(200);
    expect(claimRpc).toHaveBeenCalledWith("claim_checkin_reminder_deliveries", { p_grace_minutes: 60, p_limit: 50 });
  });

  it("sends an actionable, time-sensitive reminder naming the mates who are around", async () => {
    dueRows = [
      { delivery_id: "d1", lease_id: "l1", token_id: "t1", token: "alex-device", user_id: alex, days_since_checkin: null, mates_around: ["Sam", "Jo"], badge_count: 2 },
      { delivery_id: "d2", lease_id: "l2", token_id: "t2", token: "jo-device", user_id: jo, days_since_checkin: 9, mates_around: [], badge_count: 1 },
    ];

    const response = await run({ "x-nuj-cron-secret": "cron-secret" });
    expect(await response.json()).toMatchObject({ claimed: 2, sent: 2, failed: 0 });
    expect(delivery).toHaveBeenCalledTimes(2);
    expect(finishRpc).toHaveBeenCalledWith({ p_delivery_id: "d1", p_lease_id: "l1", p_outcome: "sent", p_token: "alex-device" });

    const [alexUrl, alexOptions] = delivery.mock.calls[0];
    expect(alexUrl).toBe("https://api.push.apple.com/3/device/alex-device");
    const alexPayload = JSON.parse(String(alexOptions?.body));
    expect(alexPayload.aps.alert.body).toBe("Sam and Jo are around today. Tap to let them know you're there.");
    expect(alexPayload.aps.category).toBe("NUJ_CHECKIN_REMINDER");
    expect(alexPayload.aps["interruption-level"]).toBe("time-sensitive");
    expect(alexPayload.aps.badge).toBe(2);
    expect(alexPayload.data).toEqual({ type: "checkin_reminder" });

    const joPayload = JSON.parse(String(delivery.mock.calls[1][1]?.body));
    expect(joPayload.aps.alert.body).toMatch(/over a week/);
  });

  it("removes device tokens APNs reports as stale and keeps the rest", async () => {
    dueRows = [
      { delivery_id: "d1", lease_id: "l1", token_id: "stale", token: "old-device", user_id: alex, days_since_checkin: 1, mates_around: [], badge_count: 1 },
      { delivery_id: "d2", lease_id: "l2", token_id: "fresh", token: "new-device", user_id: alex, days_since_checkin: 1, mates_around: [], badge_count: 1 },
    ];
    delivery.mockImplementationOnce(async () => new Response(JSON.stringify({ reason: "Unregistered" }), { status: 410 }));

    const response = await run({ "x-nuj-cron-secret": "cron-secret" });
    expect(await response.json()).toMatchObject({ sent: 1, failed: 1, invalidTokens: 1, apnsFailuresByReason: { Unregistered: 1 } });
    expect(finishRpc).toHaveBeenCalledWith({ p_delivery_id: "d1", p_lease_id: "l1", p_outcome: "invalid", p_token: "old-device" });
  });

  it("releases transient APNs failures for retry and reports the failure", async () => {
    dueRows = [{ delivery_id: "d1", lease_id: "l1", token_id: "t1", token: "alex-device", user_id: alex, days_since_checkin: 1, mates_around: [], badge_count: 1 }];
    delivery.mockRejectedValueOnce(new Error("network unavailable"));
    const response = await run({ "x-nuj-cron-secret": "cron-secret" });
    expect(response.status).toBe(503);
    expect(await response.json()).toMatchObject({ sent: 0, failed: 1, retryableFailures: 1 });
    expect(finishRpc).toHaveBeenCalledWith({ p_delivery_id: "d1", p_lease_id: "l1", p_outcome: "retry", p_token: "alex-device" });
  });

  it("does not delete a token when the fallback APNs server fails without a reason", async () => {
    dueRows = [{ delivery_id: "d1", lease_id: "l1", token_id: "t1", token: "alex-device", user_id: alex, days_since_checkin: 1, mates_around: [], badge_count: 1 }];
    delivery.mockResolvedValueOnce(new Response(JSON.stringify({ reason: "BadDeviceToken" }), { status: 400 }));
    delivery.mockResolvedValueOnce(new Response("", { status: 503 }));
    const response = await run({ "x-nuj-cron-secret": "cron-secret" });
    expect(response.status).toBe(503);
    expect(finishRpc).toHaveBeenCalledWith(expect.objectContaining({ p_outcome: "retry" }));
  });

  it("reports failure to persist the delivery outcome", async () => {
    dueRows = [{ delivery_id: "d1", lease_id: "l1", token_id: "t1", token: "alex-device", user_id: alex, days_since_checkin: 1, mates_around: [], badge_count: 1 }];
    finishRpc.mockResolvedValueOnce({ data: null, error: { message: "database unavailable" } });
    const response = await run({ "x-nuj-cron-secret": "cron-secret" });
    expect(response.status).toBe(503);
    expect(await response.json()).toMatchObject({ sent: 1, completionErrors: 1 });
  });
});

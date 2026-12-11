import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { appleSubjects, exchangeAuthorizationCode, getAppleConfig } from "../_shared/apple.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const respond = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });

// Stores the Apple refresh token so delete-account can revoke it later.
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return respond({ error: "Method not allowed" }, 405);

  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    const config = getAppleConfig();
    if (!supabaseUrl || !anonKey || !serviceRoleKey || !config) {
      return respond({ error: "Apple sign-in is not configured on the server." }, 500);
    }

    const authHeader = req.headers.get("Authorization") ?? "";
    const token = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";
    if (!token) return respond({ error: "Missing bearer token" }, 401);

    const authedClient = createClient(supabaseUrl, anonKey, { global: { headers: { Authorization: `Bearer ${token}` } } });
    const { data: { user }, error: userError } = await authedClient.auth.getUser();
    if (userError || !user) return respond({ error: userError?.message ?? "Unauthorized" }, 401);
    if (!user.identities?.some((identity) => identity.provider === "apple")) {
      return respond({ error: "Account has no Apple identity." }, 400);
    }

    const body = await req.json().catch(() => null) as { authorizationCode?: unknown } | null;
    if (typeof body?.authorizationCode !== "string" || !body.authorizationCode) {
      return respond({ error: "Missing authorization code" }, 400);
    }

    const subjects = appleSubjects(user.identities);
    if (!subjects.length) return respond({ error: "Unable to verify Apple identity." }, 409);
    const { refreshToken, subject } = await exchangeAuthorizationCode(config, body.authorizationCode, subjects);
    const adminClient = createClient(supabaseUrl, serviceRoleKey);
    const { error } = await adminClient.from("apple_refresh_tokens")
      .upsert({ user_id: user.id, refresh_token: refreshToken, verified_subject: subject, updated_at: new Date().toISOString() });
    if (error) return respond({ error: "Unable to save Apple credentials." }, 503);
    return respond({ success: true });
  } catch (error) {
    console.error("Apple credential setup failed:", error);
    return respond({ error: "Unable to set up Apple credentials. Please try again." }, 500);
  }
});

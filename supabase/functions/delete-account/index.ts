import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { getAppleConfig, revokeRefreshToken } from "../_shared/apple.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  if (req.method !== "POST") {
    return new Response(JSON.stringify({ error: "Method not allowed" }), {
      status: 405,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }

  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const supabaseAnonKey = Deno.env.get("SUPABASE_ANON_KEY");
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");

    if (!supabaseUrl || !supabaseAnonKey || !serviceRoleKey) {
      return new Response(JSON.stringify({ error: "Missing required Supabase environment variables" }), {
        status: 500,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const authHeader = req.headers.get("Authorization") ?? "";
    const token = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";

    if (!token) {
      return new Response(JSON.stringify({ error: "Missing bearer token" }), {
        status: 401,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const authedClient = createClient(supabaseUrl, supabaseAnonKey, {
      global: {
        headers: {
          Authorization: `Bearer ${token}`,
        },
      },
    });

    const {
      data: { user },
      error: getUserError,
    } = await authedClient.auth.getUser();

    if (getUserError || !user) {
      return new Response(JSON.stringify({ error: getUserError?.message ?? "Unauthorized" }), {
        status: 401,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const adminClient = createClient(supabaseUrl, serviceRoleKey);
    const { count: ownedGroups, error: groupsError } = await adminClient.from("shared_groups")
      .select("id", { count: "exact", head: true }).eq("owner_id", user.id);
    if (groupsError) {
      return new Response(JSON.stringify({ error: "Unable to check group ownership. Please try again." }), {
        status: 503, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
    const confirmation = await req.json().catch(() => null) as { deleteOwnedSharedGroups?: unknown } | null;
    if ((ownedGroups ?? 0) > 0 && confirmation?.deleteOwnedSharedGroups !== true) {
      return new Response(JSON.stringify({ error: "Transfer ownership of your shared groups before deleting your account, or explicitly confirm their deletion." }), {
        status: 409, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
    if (user.identities?.some((identity) => identity.provider === "apple")) {
      const { data: stored, error: storedError } = await adminClient.from("apple_refresh_tokens")
        .select("refresh_token").eq("user_id", user.id).maybeSingle();
      if (storedError) {
        return new Response(JSON.stringify({ error: "Unable to check Apple credentials. Please try again." }), {
          status: 503, headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
      if (stored) {
        const appleConfig = getAppleConfig();
        try {
          if (!appleConfig) throw new Error("Apple is not configured");
          await revokeRefreshToken(appleConfig, stored.refresh_token);
        } catch (_error) {
          return new Response(JSON.stringify({ error: "Unable to revoke Apple sign-in. Please try again." }), {
            status: 503, headers: { ...corsHeaders, "Content-Type": "application/json" },
          });
        }
      }
    }
    const { error: deleteError } = await adminClient.auth.admin.deleteUser(user.id);

    if (deleteError) {
      return new Response(JSON.stringify({ error: deleteError.message }), {
        status: 500,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    return new Response(JSON.stringify({ success: true }), {
      status: 200,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unexpected server error";
    return new Response(JSON.stringify({ error: message }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});

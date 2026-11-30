// Nandha Music — delete-account Edge Function (Deno, Supabase).
//
// Deletes the CALLER's own account: the function verifies the JWT
// from the Authorization header, deletes the user's library rows
// (liked_tracks, followed_artists, playlists — playlist_tracks go
// away via cascade) and then the Auth user itself. The deletion is
// logged server-side in admin_audit_log ('user.delete', migration
// 020) — after the Auth row is gone that row is the only record the
// account existed.
//
// Security:
// - SUPABASE_URL / SUPABASE_ANON_KEY / SUPABASE_SERVICE_ROLE_KEY are
//   auto-injected by Supabase for Edge Functions — no manual secret
//   is needed. (Was SERVICE_ROLE_KEY, a manually-set secret whose
//   name mismatched get-audio-url's auto-injected
//   SUPABASE_SERVICE_ROLE_KEY; a misnamed secret yielded a 500
//   `misconfigured` at runtime. Standardised on the auto-injected
//   name, 28 Nov 2026.) The service_role key is NEVER hard-coded,
//   NEVER sent to the client, NEVER in the repo.
// - The caller can only delete THEMSELF: the user id comes from the
//   verified JWT (auth.getUser), never from the request body.
// - No rate-limit map here: account deletion is a rare, deliberate
//   action (the client confirms twice); a per-IP limit would only
//   add a false sense of safety on a destructive endpoint.
//
// Deploy (needs a human with Supabase dashboard access):
//   1. Dashboard -> Edge Functions -> "Create a new function",
//      name `delete-account`, paste this file. Leave "Verify JWT" ON.
//   2. No manual secret is needed: SUPABASE_SERVICE_ROLE_KEY is
//      auto-injected (SUPABASE_URL and SUPABASE_ANON_KEY likewise).
//   Or with the CLI: `supabase functions deploy delete-account`
//   (no `supabase secrets set` step any more).
//   CODE FIXED, NEEDS DEPLOY — run after this file lands:
//     supabase functions deploy delete-account
// Until deployed, the app's Profile page shows the honest "email us"
// message (deleteAccount.js returns 'not-deployed' on 404) — the
// deletion is never faked client-side.

import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.119.2";

// Production origin only. http://localhost:5173 is allowlisted ONLY
// when the function secret ALLOW_LOCAL_DEV is set to "true" (A4-1).
const ALLOW_LOCAL_DEV = Deno.env.get("ALLOW_LOCAL_DEV") === "true";
const ALLOWED_ORIGINS = new Set(
  ALLOW_LOCAL_DEV
    ? ["https://nandhamusic.pages.dev", "http://localhost:5173"]
    : ["https://nandhamusic.pages.dev"],
);

// A4-2: unknown or missing origins get NO Access-Control-Allow-Origin
// header at all (fail closed) instead of defaulting to the production
// origin.
function corsHeaders(origin: string | null) {
  const headers: Record<string, string> = {
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Vary": "Origin",
  };
  if (origin && ALLOWED_ORIGINS.has(origin)) {
    headers["Access-Control-Allow-Origin"] = origin;
  }
  return headers;
}

export async function handleRequest(req: Request): Promise<Response> {
  const origin = req.headers.get("Origin");
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders(origin) });
  }
  if (req.method !== "POST") {
    return new Response(JSON.stringify({ ok: false, error: "method_not_allowed" }), {
      status: 405,
      headers: { ...corsHeaders(origin), "Content-Type": "application/json" },
    });
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!supabaseUrl || !anonKey || !serviceRoleKey) {
    return new Response(JSON.stringify({ ok: false, error: "misconfigured" }), {
      status: 500,
      headers: { ...corsHeaders(origin), "Content-Type": "application/json" },
    });
  }

  // Verify the caller's JWT with the anon client — the user id comes
  // from this verified token, never from the request body.
  const authHeader = req.headers.get("Authorization") || "";
  const userClient = createClient(supabaseUrl, anonKey, {
    global: { headers: { Authorization: authHeader } },
    auth: { persistSession: false },
  });
  const { data: { user }, error: userError } = await userClient.auth.getUser();
  if (userError || !user) {
    return new Response(JSON.stringify({ ok: false, error: "unauthorized" }), {
      status: 401,
      headers: { ...corsHeaders(origin), "Content-Type": "application/json" },
    });
  }

  // Admin client (service_role) — deletes the user's rows, then the user.
  const admin = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false },
  });
  const userId = user.id;

  // Library rows first (playlists cascade to playlist_tracks).
  await admin.from("liked_tracks").delete().eq("user_id", userId);
  await admin.from("followed_artists").delete().eq("user_id", userId);
  await admin.from("playlists").delete().eq("owner_id", userId).eq("is_curated", false);

  const { error: deleteError } = await admin.auth.admin.deleteUser(userId);
  if (deleteError) {
    return new Response(JSON.stringify({ ok: false, error: "delete_failed" }), {
      status: 500,
      headers: { ...corsHeaders(origin), "Content-Type": "application/json" },
    });
  }

  // M2 (full audit, batch 2): the self-deletion is logged server-side
  // in admin_audit_log (migration 020 adds 'user.delete' to the
  // action CHECK). After deleteUser the auth row is gone, so this row
  // is the only record the account existed. The actor is the user
  // themselves — the id comes from the verified JWT, never the body.
  // Best-effort with a console warning: a log failure must never
  // trap the user in an account they asked to delete (the 200 is
  // returned either way).
  try {
    const { error: logError } = await admin.from("admin_audit_log").insert({
      actor_id: userId,
      actor_email: user.email ?? null,
      action: "user.delete",
      entity: "user",
      entity_id: userId,
      details: { email: user.email ?? null, via: "delete-account" },
    });
    if (logError) console.warn("delete-account: audit log failed", logError.message);
  } catch (e) {
    console.warn("delete-account: audit log failed", String(e));
  }

  return new Response(JSON.stringify({ ok: true }), {
    headers: { ...corsHeaders(origin), "Content-Type": "application/json" },
  });
}

// Exported for tests (supabase/functions/delete-account/index.test.ts):
// importing this module must NOT start a server — serve() only runs
// when the file is the Deno entrypoint.
if (import.meta.main) {
  serve(handleRequest);
}

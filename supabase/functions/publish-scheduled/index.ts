// Nandha Music — publish-scheduled Edge Function (Deno, Supabase).
//
// Flips due scheduled tracks -> published. The scheduler with no
// server is a GitHub Actions cron (see docs/release-scheduling.md):
// pg_cron is Pro-gated, so the schedule lives outside Supabase and
// calls this function — free tier only.
//
//   POST {}  -> { ok: true, published: [<slug>, ...], count: n }
//
// Due rule (mirrors src/lib/releaseScheduling.js isDueForPublish,
// which the unit tests pin with mocked time):
//   status = 'scheduled' AND (scheduled_at <= now() OR
//   (scheduled_at IS NULL AND release_date <= CURRENT_DATE))
//
// Security notes (same pattern as redis-cache / get-audio-url):
// - "Verify JWT" MUST stay ON — the gateway verifies the JWT
//   signature, and isAuthenticatedCaller() below only reads the role
//   claim from that already-verified token (N3: if the toggle were
//   ever off, a forged role claim would pass).
// - Authenticated is NOT enough: publishing is an admin action, so
//   the caller must ALSO pass the is_admin() RPC (checked with the
//   caller's own JWT through the anon-key client — auth.uid() is the
//   caller). Anonymous callers get 401, signed-in non-admins 403.
// - The write itself uses the service_role key (auto-injected env
//   vars SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY) so RLS and the
//   tracks_review_guard trigger (which skips auth.uid() IS NULL)
//   cannot block it. The service_role key is NEVER hard-coded, NEVER
//   sent to the client, and NEVER put in .env.
// - Best-effort per-IP rate limit (10/min): a scheduled publish is
//   an hourly job, not a hot path.
// - The Home Redis cache is NOT invalidated here: it self-expires in
//   600 s, so a newly published track appears on Home within 10 min
//   of the flip. The response lists the published slugs so the
//   Actions run log shows exactly what flipped.
//
// Deploy (no CLI needed): Supabase dashboard -> Edge Functions ->
// "Create a new function", name `publish-scheduled`, paste this file,
// Deploy. Leave "Verify JWT" ON (default). No extra secrets: the
// function only needs the auto-injected SUPABASE_* vars.
// CODE FIXED, NEEDS DEPLOY — run after this file lands:
//   supabase functions deploy publish-scheduled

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

// An hourly cron makes at most a few calls; 10/min stops abuse loops.
const RATE_WINDOW_MS = 60_000;
const RATE_MAX = 10;
const hits = new Map<string, { count: number; resetAt: number }>();

function rateLimited(ip: string): boolean {
  const now = Date.now();
  const entry = hits.get(ip);
  if (!entry || now >= entry.resetAt) {
    hits.set(ip, { count: 1, resetAt: now + RATE_WINDOW_MS });
    return false;
  }
  entry.count += 1;
  return entry.count > RATE_MAX;
}

// A4-2: unknown or missing origins get NO Access-Control-Allow-Origin
// header at all (fail closed) instead of defaulting to the production
// origin.
function corsHeaders(origin: string | null): Record<string, string> {
  const headers: Record<string, string> = {
    "Access-Control-Allow-Headers":
      "authorization, x-client-info, apikey, content-type",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    Vary: "Origin",
  };
  if (origin && ALLOWED_ORIGINS.has(origin)) {
    headers["Access-Control-Allow-Origin"] = origin;
  }
  return headers;
}

function json(
  body: unknown,
  status: number,
  headers: Record<string, string>,
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...headers, "Content-Type": "application/json" },
  });
}

// Is the caller's JWT a verified user session (role 'authenticated')
// rather than the public anon key (role 'anon')? Same approach as
// redis-cache's isAuthenticatedCaller: the gateway has already
// verified the JWT signature ("Verify JWT" ON); decoding the payload
// here only reads its role claim — it grants nothing by itself.
// Anything unparseable is treated as anonymous.
function isAuthenticatedCaller(req: Request): boolean {
  const [, payloadB64] = (req.headers.get("authorization") ?? "")
    .replace(/^Bearer /, "")
    .split(".");
  if (!payloadB64) return false;
  try {
    const payload = JSON.parse(
      atob(payloadB64.replace(/-/g, "+").replace(/_/g, "/")),
    ) as { role?: unknown };
    return payload.role === "authenticated";
  } catch {
    return false;
  }
}

// Exported for tests (supabase/functions/publish-scheduled/index.test.ts):
// importing this module must NOT start a server — serve() only runs
// when the file is the Deno entrypoint.
export async function handleRequest(req: Request): Promise<Response> {
  const origin = req.headers.get("origin");
  const headers = corsHeaders(origin);

  // A4-3 (accepted): preflight stays unauthenticated and
  // un-rate-limited — standard preflight behaviour, leaks nothing.
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers });
  }
  if (req.method !== "POST") {
    return json({ error: "method_not_allowed" }, 405, headers);
  }

  const ip =
    req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
  if (rateLimited(ip)) {
    return json({ error: "rate_limited" }, 429, headers);
  }

  // PR #19 pattern: anonymous callers fail closed with 401.
  if (!isAuthenticatedCaller(req)) {
    return json({ error: "unauthorized" }, 401, headers);
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!supabaseUrl || !anonKey || !serviceKey) {
    return json({ error: "server_misconfigured" }, 500, headers);
  }

  // Admin-only: the caller's own JWT (forwarded) decides is_admin()
  // via auth.uid(). A signed-in listener gets 403, never a publish.
  const userJwt = (req.headers.get("authorization") ?? "").replace(/^Bearer /, "");
  const callerClient = createClient(supabaseUrl, anonKey, {
    global: { headers: { Authorization: `Bearer ${userJwt}` } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: isAdmin, error: adminError } = await callerClient.rpc("is_admin");
  if (adminError || isAdmin !== true) {
    return json({ error: "forbidden" }, 403, headers);
  }

  // Service-role write: flips every due scheduled track in one
  // UPDATE. The tracks_review_guard trigger skips auth.uid() IS
  // NULL (service role), so the flip is never clamped back to draft.
  const serviceClient = createClient(supabaseUrl, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const nowIso = new Date().toISOString();
  const today = nowIso.slice(0, 10);
  const { data, error } = await serviceClient
    .from("tracks")
    .update({ status: "published", updated_at: nowIso })
    .eq("status", "scheduled")
    .or(`scheduled_at.lte.${nowIso},and(scheduled_at.is.null,release_date.lte.${today})`)
    .select("slug");
  if (error) {
    return json({ error: "publish_failed", detail: String(error.message).slice(0, 200) }, 502, headers);
  }
  const published = (Array.isArray(data) ? data : []).map((row) =>
    String((row as { slug?: unknown }).slug ?? "")
  ).filter(Boolean);
  return json({ ok: true, published, count: published.length }, 200, headers);
}

if (import.meta.main) {
  serve(handleRequest);
}

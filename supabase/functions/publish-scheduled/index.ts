// Nandha Music — publish-scheduled Edge Function (Deno, Supabase).
//
// Flips due scheduled tracks -> published. The scheduler with no
// server is a GitHub Actions cron (see docs/release-scheduling.md):
// pg_cron is Pro-gated, so the schedule lives outside Supabase and
// calls this function — free tier only.
//
//   POST {}  -> { ok: true, published: [<slug>, ...], count: n,
//                 remaining: <approved scheduled tracks still waiting> }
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
import { createClient } from "jsr:@supabase/supabase-js@2.119.2";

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

// The limiter is a small factory (not a bare module-level map) so the
// window and cap read as configuration at the call site below.
function createRateLimiter(windowMs: number, max: number) {
  const hits = new Map<string, { count: number; resetAt: number }>();
  return (ip: string): boolean => {
    const now = Date.now();
    const entry = hits.get(ip);
    if (!entry || now >= entry.resetAt) {
      hits.set(ip, { count: 1, resetAt: now + windowMs });
      return false;
    }
    entry.count += 1;
    return entry.count > max;
  };
}
const rateLimited = createRateLimiter(RATE_WINDOW_MS, RATE_MAX);

// One responder per request, bound to the caller's origin: it owns
// the CORS headers (A4-2: unknown origins get NO
// Access-Control-Allow-Origin header at all, fail closed) and the
// JSON envelope, so the handler reads as a flat sequence of
// ok/err returns instead of threading a headers object plus a
// separate json() helper through every branch.
function responder(origin: string | null) {
  const headers: Record<string, string> = {
    "Access-Control-Allow-Headers":
      "authorization, x-client-info, apikey, content-type",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    Vary: "Origin",
  };
  if (origin && (ALLOWED_ORIGINS.has(origin) || isPreviewOrigin(origin))) {
    headers["Access-Control-Allow-Origin"] = origin;
  }
  const send = (status: number, body: unknown): Response =>
    new Response(JSON.stringify(body), {
      status,
      headers: { ...headers, "Content-Type": "application/json" },
    });
  return {
    ok: (body: unknown): Response => send(200, body),
    err: (error: string, status: number, detail?: string): Response =>
      send(status, detail ? { error, detail } : { error }),
    plain: (status: number, text: string): Response =>
      new Response(text, { status, headers }),
  };
}

// Decode the caller's JWT payload (the gateway has already verified
// the signature — "Verify JWT" ON; decoding here only READS claims,
// it grants nothing). Returns null when the token is not a well-formed
// JWT. C-M11 (full audit, batch 2): the publish audit rows record the
// caller's `sub` as actor without an extra Auth call, and the
// rate-limit log records it too.
function jwtPayload(req: Request): { role?: unknown; sub?: unknown } | null {
  const token = (req.headers.get("authorization") ?? "").replace(/^Bearer /, "");
  const segments = token.split(".");
  if (segments.length !== 3) return null;
  try {
    const decoded = atob(
      segments[1].replace(/-/g, "+").replace(/_/g, "/"),
    );
    return JSON.parse(decoded) as { role?: unknown; sub?: unknown };
  } catch {
    return null;
  }
}

// Is the caller's JWT a verified user session (role 'authenticated')
// rather than the public anon key (role 'anon')? Same approach as
// redis-cache's isAuthenticatedCaller: the gateway has already
// verified the JWT signature ("Verify JWT" ON); decoding the payload
// here only reads its role claim — it grants nothing by itself.
// Anything unparseable is treated as anonymous.
function isAuthenticatedCaller(req: Request): boolean {
  return jwtPayload(req)?.role === "authenticated";
}

// M2 (full audit, batch 2): record a rate-limit hit in
// public.security_events (migration 020) — best-effort, raw fetch so
// the logger needs no extra dependency. A log failure must never
// change the response: the caller still gets its 429.
function isPreviewOrigin(origin: string): boolean {
  try { const u = new URL(origin); return u.protocol === 'https:' && u.hostname.endsWith('.nandhamusic.pages.dev') } catch { return false }
}
async function logRateLimited(
  functionName: string,
  ip: string,
  userId: string | null,
): Promise<void> {
  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!supabaseUrl || !serviceKey) return;
  try {
    await fetch(`${supabaseUrl}/rest/v1/security_events`, {
      method: "POST",
      headers: {
        apikey: serviceKey,
        Authorization: `Bearer ${serviceKey}`,
        "Content-Type": "application/json",
        Prefer: "return=minimal",
      },
      body: JSON.stringify({
        event_type: "rate_limited",
        function_name: functionName,
        user_id: userId,
        ip_address: ip,
        details: {},
      }),
    });
  } catch {
    // Best-effort: the 429 is the response either way.
  }
}

// 024 (P0-4): scheduler path. A GitHub Actions cron calls this function
// with the project anon key as the Bearer (so the gateway's Verify JWT
// passes) plus `x-cron-secret`, which must equal the CRON_SECRET function
// secret. Compared in constant time. No secret configured => cron path off.
function isCronCaller(req: Request): boolean {
  const expected = Deno.env.get("CRON_SECRET") ?? "";
  const given = req.headers.get("x-cron-secret") ?? "";
  if (expected.length < 24 || given.length !== expected.length) return false;
  let diff = 0;
  for (let i = 0; i < expected.length; i++) {
    diff |= expected.charCodeAt(i) ^ given.charCodeAt(i);
  }
  return diff === 0;
}

async function logCronPublish(count: number, slugs: string[]) : Promise<void> {
  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!supabaseUrl || !serviceKey) return;
  try {
    await fetch(`${supabaseUrl}/rest/v1/security_events`, {
      method: "POST",
      headers: {
        apikey: serviceKey,
        Authorization: `Bearer ${serviceKey}`,
        "Content-Type": "application/json",
        Prefer: "return=minimal",
      },
      body: JSON.stringify({
        event_type: "scheduled_publish",
        function_name: "publish-scheduled",
        user_id: null,
        ip_address: null,
        details: { count, slugs: slugs.slice(0, 50), via: "cron" },
      }),
    });
  } catch {
    // Best-effort: the publish already happened.
  }
}

// Exported for tests (supabase/functions/publish-scheduled/index.test.ts):
// importing this module must NOT start a server — serve() only runs
// when the file is the Deno entrypoint.
export async function handleRequest(req: Request): Promise<Response> {
  const res = responder(req.headers.get("origin"));

  // A4-3 (accepted): preflight stays unauthenticated and
  // un-rate-limited — standard preflight behaviour, leaks nothing.
  if (req.method === "OPTIONS") {
    return res.plain(200, "ok");
  }
  if (req.method !== "POST") {
    return res.err("method_not_allowed", 405);
  }

  const ip =
    req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
  if (rateLimited(ip)) {
    // M2: the hit is logged (best-effort) before the 429 is returned.
    const sub = jwtPayload(req)?.sub;
    await logRateLimited("publish-scheduled", ip, typeof sub === "string" ? sub : null);
    return res.err("rate_limited", 429);
  }

  // 024: scheduler path (constant-time secret) or an authenticated admin.
  const viaCron = isCronCaller(req);
  // PR #19 pattern: anonymous callers fail closed with 401.
  if (!viaCron && !isAuthenticatedCaller(req)) {
    return res.err("unauthorized", 401);
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!supabaseUrl || !anonKey || !serviceKey) {
    return res.err("server_misconfigured", 500);
  }

  // Admin-only: the caller's own JWT (forwarded) decides is_admin()
  // via auth.uid(). A signed-in listener gets 403, never a publish.
  const userJwt = (req.headers.get("authorization") ?? "").replace(/^Bearer /, "");
  const callerClient = createClient(supabaseUrl, anonKey, {
    global: { headers: { Authorization: `Bearer ${userJwt}` } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  if (!viaCron) {
    // SECURITY FIX: verify the token signature with Supabase Auth
    // (the role check above only decoded it).
    const { data: verified, error: verifyError } = await callerClient.auth
      .getUser(userJwt);
    if (verifyError || !verified?.user) {
      return res.err("unauthorized", 401);
    }
    const { data: isAdmin, error: adminError } = await callerClient.rpc("is_admin");
    if (adminError || isAdmin !== true) {
      return res.err("forbidden", 403);
    }
  }

  // Service-role write: flips every due scheduled track in one
  // UPDATE. The tracks_review_guard trigger skips auth.uid() IS
  // NULL (service role), so the flip is never clamped back to draft.
  // S12 (full audit, batch 2): review_status = 'approved' — an
  // artist-submitted track that is still pending review must never
  // go live from the cron. The default is 'approved' (013), so
  // admin-created tracks are unaffected.
  const serviceClient = createClient(supabaseUrl, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const nowIso = new Date().toISOString();
  const today = nowIso.slice(0, 10);
  const { data, error } = await serviceClient
    .from("tracks")
    .update({ status: "published", updated_at: nowIso })
    .eq("status", "scheduled")
    .eq("review_status", "approved")
    .or(`scheduled_at.lte.${nowIso},and(scheduled_at.is.null,release_date.lte.${today})`)
    .select("id, slug");
  if (error) {
    // Review #14: the PostgREST message stays in the function logs;
    // the caller (and the public CI log) only sees the error code.
    console.error("publish-scheduled: update failed", String(error.message).slice(0, 200));
    return res.err("publish_failed", 502);
  }
  const rows = Array.isArray(data) ? data : [];
  const published = rows.map((row) =>
    String((row as { slug?: unknown }).slug ?? "")
  ).filter(Boolean);
  // C-M11 (full audit, batch 2): the publish is logged server-side.
  // The cron path has no client to log it, so without these rows the
  // flip is invisible in the audit log — and a direct call to this
  // function would publish with no record at all. One row per
  // published track, actor = the admin who called the function
  // (their `sub` from the already-verified JWT — no extra Auth call).
  // Best-effort: a failed insert never hides a publish that already
  // happened. Skipped entirely when no track flipped or the actor
  // cannot be determined (actor_id is NOT NULL).
  if (viaCron && published.length > 0) {
    await logCronPublish(published.length, published);
  }
  const actorSub = viaCron ? null : jwtPayload(req)?.sub;
  if (published.length > 0 && typeof actorSub === "string" && actorSub) {
    for (const row of rows) {
      const slug = String((row as { slug?: unknown }).slug ?? "");
      const id = String((row as { id?: unknown }).id ?? "");
      if (!slug || !id) continue;
      try {
        await serviceClient.from("admin_audit_log").insert({
          actor_id: actorSub,
          action: "track.publish",
          entity: "track",
          entity_id: id,
          details: { slug, via: "publish-scheduled" },
        });
      } catch {
        // Best-effort: the track is published either way.
      }
    }
  }
  // Remaining approved scheduled tracks (future releases) so the
  // cron log shows what is still waiting. Best-effort: a failed
  // count reports null, never hides a publish that happened.
  let remaining: number | null = null;
  try {
    const { data: waiting, error: waitingError } = await serviceClient
      .from("tracks")
      .select("id")
      .eq("status", "scheduled")
      .eq("review_status", "approved");
    if (!waitingError && Array.isArray(waiting)) remaining = waiting.length;
  } catch {
    remaining = null;
  }
  return res.ok({ ok: true, published, count: published.length, remaining });
}

if (import.meta.main) {
  serve(handleRequest);
}

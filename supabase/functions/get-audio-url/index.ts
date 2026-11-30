// Nandha Music — get-audio-url Edge Function (Deno, Supabase).
//
// Mints a SHORT-LIVED signed URL for the real tracks stored in
// the PRIVATE Supabase Storage bucket "audio". The browser never sees a
// permanent audio URL: the player asks this function when playback starts,
// and the URL dies soon after, so a shared/copied link stops working.
//
// Security notes (see security-and-hardening skill):
// - The service_role key comes from the auto-injected env vars
//   SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY. It is NEVER hard-coded,
//   NEVER sent to the client, and NEVER put in .env.
// - Authorization is checked server-side on EVERY request. The track
//   must exist in the DB with status='published' and its stored audio
//   path must name the requested file (checked with the service-role
//   client, so RLS cannot be used to fake a row). Unpublishing a track
//   therefore revokes its audio, and a new track plays with no code
//   change — the old hardcoded 3-file allowlist is gone (C1/H26/M7).
// - FULL MINTS REQUIRE A VERIFIED USER JWT (PR #20, 29 Nov 2026):
//   an anonymous caller gets 401 — the old tiered expiry (anon 60 s /
//   authed 300 s) is gone, because an anonymous caller could re-mint a
//   fresh 60 s URL every 60 s and harvest the full song (C2). Guests
//   never call this function at all: they play a pre-cut 5 s preview
//   clip from the public `previews` storage bucket (migration 011),
//   served with no mint. The anon key the player sends as `apikey` /
//   Authorization is the public publishable key (safe in the client
//   by design); it only passes the Edge Function's JWT check, it
//   grants no storage access — and it is NOT a user JWT, so it now
//   fails the mint gate with 401.
// - isAuthenticatedCaller() decodes the JWT payload and reads `role`
//   WITHOUT verifying the signature — safe only because the Supabase
//   gateway's "Verify JWT" is ON (N3). If that toggle were ever
//   switched off, any caller could forge `role: 'authenticated'`.
//   Verify the toggle stays ON whenever this function is redeployed.
// - A strictly one-time token would break playback: the browser makes
//   many Range requests per play (buffering, seeks). A short-lived
//   signed URL is the correct shape — one URL per play session, dead
//   soon after.
//
// Task 3 (30 Nov 2026) — what changed and why:
// - Expiry 300 s → 90 s (SIGNED_URL_EXPIRY_AUTH_SECONDS). A 5:51
//   track still plays end to end: the player mints on demand, the
//   signed-URL cache reuses a URL until 30 s before expiry, the
//   next track's URL is prefetched at ~80% of the current track,
//   and the existing onError handler re-mints + resumes on a 403
//   (PlayerContext.jsx — not rebuilt here).
// - The per-IP in-memory rate limit is GONE (30/min per IP, keyed
//   on spoofable x-forwarded-for, reset on every cold start — it
//   never actually limited anyone). The limit is now per-USER in
//   Postgres: check_audio_mint_rate() (migration 017) — 60 mints
//   per rolling hour per user (61st → 429), auto-flag + block above
//   200/hr. The limit is checked BEFORE the track gate, so probing
//   random file names burns the caller's budget too.
// - Email confirmation gate: a NEW account (created on/after
//   2026-11-30, when this protection lands) whose email is not
//   confirmed gets 403 email_not_confirmed. Accounts created before
//   the cutoff are grandfathered — "Confirm email" was OFF in
//   Supabase Auth until now, so every pre-existing user (including
//   the admin) has email_confirmed_at NULL; blocking them would lock
//   out the whole existing user base. DASHBOARD STEP STILL NEEDED:
//   enable "Confirm email" in Supabase Auth → Authentication, or
//   new accounts never receive a confirmation email and the gate
//   blocks every new signup forever.
// - Every successful mint is logged to audio_mint_log (migration
//   017: user, track, file, expiry). The log insert is best-effort:
//   a log failure must never break playback, so it is awaited and
//   swallowed — an admin who sees a mint without a log row knows the
//   log write failed. The burst view audio_mint_burst_alert lists
//   users with >30 distinct tracks in 10 minutes (harvesting).
// - No download: the function returns a signed URL for the <audio>
//   element only. There is no download button or download link in
//   the player UI, and the URL dies 90 s after minting. (Honest
//   limit, unchanged: any URL the browser can play, the browser's
//   owner can save — nothing on a web player stops that. This
//   stops casual/tool-based ripping, not system-audio recording.)
//
// Deploy (no CLI needed): Supabase dashboard → Edge Functions →
// `get-audio-url` → paste this file, Deploy. Leave "Verify JWT" ON
// (default) — the player sends the signed-in user's session token,
// which passes the JWT check; the anon key does not.
// CODE FIXED, NEEDS DEPLOY — run after this file lands:
//   supabase functions deploy get-audio-url
// And apply migration 017 first (the function calls
// check_audio_mint_rate and writes audio_mint_log).

import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.119.2";

// Production origin only. http://localhost:5173 is allowlisted ONLY
// when the function secret ALLOW_LOCAL_DEV is set to "true" (A4-1) —
// a production deployment must not trust a dev origin.
const ALLOW_LOCAL_DEV = Deno.env.get("ALLOW_LOCAL_DEV") === "true";
const ALLOWED_ORIGINS = new Set(
  ALLOW_LOCAL_DEV
    ? ["https://nandhamusic.pages.dev", "http://localhost:5173"]
    : ["https://nandhamusic.pages.dev"],
);

// Candidate object paths inside bucket "audio", in order. The dashboard
// upload stored the file under an "audio/" folder ("audio/<file>"); if a
// future upload stores it flat, the bare filename is tried second.
const BUCKET = "audio";
// Full-play URL for a verified user JWT (Task 3: 300 s → 90 s).
// The client reuses a minted URL until 30 s before expiry and
// re-mints on demand (plus the onError auto-refresh), so a 90 s
// window covers long tracks without handing out a harvestable URL.
const SIGNED_URL_EXPIRY_AUTH_SECONDS = 90;

// Email-confirmation gate (Task 3): accounts created on/after this
// date must have a confirmed email before they can mint. Accounts
// created before it are grandfathered — "Confirm email" was OFF in
// Supabase Auth until this protection landed, so every pre-existing
// user has email_confirmed_at NULL. Keep this date fixed: moving it
// would silently un-grandfather (or re-grandfather) accounts.
const EMAIL_CONFIRMATION_CUTOFF = "2026-11-30T00:00:00Z";

// A requested file name must be a plain .mp3 basename: no slashes, no
// "..", no query string. The DB check below is the real gate; this just
// keeps malformed input out of the storage call and the PostgREST filter.
const TRACK_FILE_RE = /^[A-Za-z0-9][A-Za-z0-9._-]*\.mp3$/;
const MAX_TRACK_LEN = 128;

// A4-2: unknown or missing origins get NO Access-Control-Allow-Origin
// header at all (fail closed) instead of defaulting to the production
// origin. A browser on an unknown origin is refused; curl/same-origin
// callers are unaffected by CORS.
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

// The caller's JWT identity: the gateway has already verified the
// signature ("Verify JWT" ON); decoding the payload here only reads
// its claims — it grants nothing by itself. Anything unparseable is
// treated as anonymous (fails the mint gate). `sub` is the auth user
// id; it is what the per-user rate limit and the mint log key on.
function callerIdentity(req: Request): {
  authenticated: boolean;
  userId: string | null;
} {
  const auth = req.headers.get("authorization") || "";
  const token = auth.startsWith("Bearer ") ? auth.slice(7) : "";
  const parts = token.split(".");
  if (parts.length !== 3) return { authenticated: false, userId: null };
  try {
    const payload = JSON.parse(
      atob(parts[1].replace(/-/g, "+").replace(/_/g, "/")),
    ) as { role?: unknown; sub?: unknown };
    if (payload.role !== "authenticated") {
      return { authenticated: false, userId: null };
    }
    return {
      authenticated: true,
      userId: typeof payload.sub === "string" ? payload.sub : null,
    };
  } catch {
    return { authenticated: false, userId: null };
  }
}

// Exported for tests (supabase/functions/get-audio-url/index.test.ts):
// importing this module must NOT start a server — serve() only runs
// when the file is the Deno entrypoint.
export async function handleRequest(req: Request): Promise<Response> {
  const origin = req.headers.get("origin");
  const headers = corsHeaders(origin);
  // M2 (full audit, batch 2): the caller's IP, recorded on the
  // rate-limit log row (and only there — mints log the user, not the IP).
  const ip =
    req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";

  if (req.method === "OPTIONS") {
    return new Response("ok", { headers });
  }
  if (req.method !== "POST") {
    return json({ error: "method_not_allowed" }, 405, headers);
  }

  let track: unknown;
  try {
    ({ track } = await req.json());
  } catch {
    return json({ error: "invalid_json" }, 400, headers);
  }
  if (
    typeof track !== "string" ||
    track.length > MAX_TRACK_LEN ||
    !TRACK_FILE_RE.test(track)
  ) {
    return json({ error: "track_not_allowed" }, 403, headers);
  }

  // PR #20 (C2): full mints require a verified user JWT. Anonymous
  // callers — including the public anon key, which is role 'anon' —
  // get 401 here, before any DB or storage work. Guests never reach
  // this function: they play the public pre-cut 5 s preview clip.
  const { authenticated, userId } = callerIdentity(req);
  if (!authenticated || !userId) {
    return json({ error: "unauthorized" }, 401, headers);
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!supabaseUrl || !serviceRoleKey) {
    return json({ error: "server_misconfigured" }, 500, headers);
  }

  const supabase = createClient(supabaseUrl, serviceRoleKey);

  // Task 3 — email-confirmation gate for NEW accounts. The admin API
  // is the only reliable source: email_confirmed_at is not in the JWT
  // claims. Grandfathered accounts (created before the cutoff, when
  // "Confirm email" was OFF) pass regardless of confirmation state.
  // A lookup failure fails CLOSED: an unverifiable user does not mint.
  const { data: userData, error: userError } = await supabase.auth.admin
    .getUserById(userId);
  if (userError || !userData?.user) {
    return json({ error: "user_check_failed" }, 500, headers);
  }
  const mintUser = userData.user;
  const createdAt = mintUser.created_at
    ? new Date(mintUser.created_at).getTime()
    : NaN;
  const isNewAccount = Number.isFinite(createdAt) &&
    createdAt >= new Date(EMAIL_CONFIRMATION_CUTOFF).getTime();
  if (isNewAccount && !mintUser.email_confirmed_at) {
    return json({ error: "email_not_confirmed" }, 403, headers);
  }

  // 018 (S1): blocked users must not mint audio. A blocked account's
  // JWT stays valid until it expires, so the client-side sign-in
  // refusal alone does not stop minting. No profiles row = not blocked
  // (legacy accounts predate the row); a lookup error fails closed.
  const { data: profileRow, error: profileError } = await supabase
    .from("profiles")
    .select("blocked")
    .eq("id", userId)
    .maybeSingle();
  if (profileError) {
    console.error("get-audio-url profiles lookup failed:", profileError.message);
    return json({ error: "server_error" }, 500, headers);
  }
  if (profileRow?.blocked === true) {
    return json({ error: "user_blocked" }, 403, headers);
  }

  // Task 3 — per-USER rate limit (migration 017), checked BEFORE the
  // track gate so probing random file names burns the caller's budget
  // too. 60 mints/rolling hour (61st → 429); above 200/hr the user
  // is auto-flagged in audio_mint_flags and still 429.
  const { data: rateData, error: rateError } = await supabase.rpc(
    "check_audio_mint_rate",
    { p_user_id: userId },
  );
  if (rateError) {
    return json({ error: "rate_check_failed" }, 500, headers);
  }
  const rateRow = Array.isArray(rateData) ? rateData[0] : null;
  if (!rateRow || rateRow.allowed !== true) {
    // M2 (full audit, batch 2): the rate-limit hit is logged in
    // public.security_events (migration 020) — best-effort, same
    // pattern as the mint log below: awaited and swallowed, so a
    // log failure never changes the 429.
    try {
      await supabase.from("security_events").insert({
        event_type: "rate_limited",
        function_name: "get-audio-url",
        user_id: userId,
        ip_address: ip,
        details: {},
      });
    } catch {
      /* security log is best-effort — the 429 is the response either way */
    }
    return json({ error: "rate_limited" }, 429, headers);
  }

  // DB gate (C1/C2/M7): the track must exist with status='published'
  // and one of its stored audio paths must name exactly this file.
  // Stored forms are `audio/<file>.mp3` (admin upload) or the bare
  // file name. The charset check above keeps `track` safe to embed in
  // the PostgREST `or` filter (no commas, parens, or wildcards).
  // A draft/scheduled/missing track gets the same 403 as a bad name,
  // so the response does not leak which case it was.
  // Task 3 note: the player always requests the audio128 path now
  // (the 320 option was a placebo — both columns hold the same file
  // on every live track). The gate still accepts either column so a
  // legacy row with only a 320 path keeps playing.
  const { data: rows, error: dbError } = await supabase
    .from("tracks")
    .select("id")
    .eq("status", "published")
    .or(
      `audio_128_url.eq.audio/${track},audio_320_url.eq.audio/${track},audio_128_url.eq.${track},audio_320_url.eq.${track}`,
    )
    .limit(1);
  if (dbError) {
    return json({ error: "db_check_failed" }, 500, headers);
  }
  if (!rows || rows.length === 0) {
    return json({ error: "track_not_allowed" }, 403, headers);
  }

  const expirySeconds = SIGNED_URL_EXPIRY_AUTH_SECONDS;

  let signedUrl: string | null = null;
  let lastError: string | null = null;
  for (const path of [`audio/${track}`, track]) {
    const { data, error } = await supabase.storage
      .from(BUCKET)
      .createSignedUrl(path, expirySeconds);
    if (!error && data?.signedUrl) {
      signedUrl = data.signedUrl;
      break;
    }
    lastError = error?.message ?? "unknown";
  }

  if (!signedUrl) {
    return json({ error: "sign_failed", detail: lastError }, 500, headers);
  }

  // Task 3 — mint audit log (migration 017). Best-effort by design:
  // a log failure must never break playback, so it is awaited and
  // swallowed; an admin who sees a mint without a log row knows the
  // write failed. The burst view reads this table.
  try {
    await supabase.from("audio_mint_log").insert({
      user_id: userId,
      track_id: rows[0].id,
      file_name: track,
      expires_in_seconds: expirySeconds,
    });
  } catch {
    /* audit log is best-effort — the mint already succeeded */
  }

  return json(
    { url: signedUrl, expiresIn: expirySeconds },
    200,
    headers,
  );
}

if (import.meta.main) {
  serve(handleRequest);
}

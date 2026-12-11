// Nandha Music — get-audio-url Edge Function (Deno, Supabase).
//
// Mints a SHORT-LIVED signed URL for real tracks and pre-cut guest
// previews stored in the PRIVATE Tigris bucket "nandha-music-audio".
// During migration only, a missing/unavailable Tigris object falls back
// to the existing Supabase Storage path; TIGRIS_AUDIO_MODE=required
// disables that fallback and =off is the rollback switch. The browser
// never receives a permanent Tigris URL or any Tigris secret.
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
//   an anonymous caller gets 401 for a full song. Guests may call only
//   action="preview"; the server derives the pre-cut 5 s preview key
//   from a published track and can never sign the full object on that
//   path. The anon key is only the public publishable key and grants
//   no storage access by itself.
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
// - Full-song expiry is now 60 s and guest-preview expiry 30 s. The
//   player mints on demand, reuses only briefly, prefetches the next
//   track, and re-mints on a media error. Signed responses also ask
//   for inline disposition and Cache-Control: private, no-store.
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
// - No download affordance: the function returns a signed URL for the
//   <audio> element only. Honest limit: a signed URL visible in the
//   browser can be copied and used until it expires, and audio the
//   browser can play can be captured/recorded. This design prevents
//   permanent/public access and casual harvesting; it does not make
//   download impossible. Signal-style E2EE cannot be copied blindly
//   here because the listener's browser must receive/decrypt audio to
//   play it, so the practical controls are private objects, server
//   authorization, least-privilege keys, short expiry and audit logs.
//
// Deploy: Supabase dashboard → Edge Functions → `get-audio-url` →
// paste this file, Deploy, or use the Supabase CLI. Leave "Verify JWT"
// ON. Required server-only secrets for Tigris are
// TIGRIS_READ_ACCESS_KEY_ID / TIGRIS_READ_SECRET_ACCESS_KEY and
// TIGRIS_WRITE_ACCESS_KEY_ID / TIGRIS_WRITE_SECRET_ACCESS_KEY (or one
// bucket-scoped pair named TIGRIS_ACCESS_KEY_ID /
// TIGRIS_SECRET_ACCESS_KEY). Never put their values in client env,
// source, logs or chat.

import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.119.2";

// Production origin only. http://localhost:5173 is allowlisted ONLY
// when the function secret ALLOW_LOCAL_DEV is set to "true" (A4-1) —
// a production deployment must not trust a dev origin.
// Capacitor Android loads bundled app content from this exact origin when
// androidScheme is "https". CORS is not authorization; full mints still
// require a verified user JWT below.
const CAPACITOR_ANDROID_ORIGIN = "https://localhost";
const ALLOW_LOCAL_DEV = Deno.env.get("ALLOW_LOCAL_DEV") === "true";
const ALLOWED_ORIGINS = new Set(
  ALLOW_LOCAL_DEV
    ? [
      "https://nandhamusic.pages.dev",
      CAPACITOR_ANDROID_ORIGIN,
      "http://localhost:5173",
    ]
    : ["https://nandhamusic.pages.dev", CAPACITOR_ANDROID_ORIGIN],
);

// Candidate object paths inside the legacy Supabase bucket "audio".
const BUCKET = "audio";
const SIGNED_URL_EXPIRY_AUTH_SECONDS = 60;
const PREVIEW_URL_EXPIRY_SECONDS = 30;
const UPLOAD_URL_EXPIRY_SECONDS = 180;
const MAX_AUDIO_BYTES = 25 * 1024 * 1024;

// Fixed Tigris target: no request or environment value may redirect
// signing to another bucket/host (SSRF / credential misuse guard).
const TIGRIS_BUCKET = "nandha-music-audio";
const TIGRIS_HOST = "nandha-music-audio.t3.tigrisfiles.io";
const TIGRIS_REGION = "auto";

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
const SLUG_RE = /^[a-z0-9][a-z0-9-]{0,79}$/;
const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const AUDIO_CONTENT_TYPES = new Map([
  ["audio/mpeg", "audio/mpeg"],
  ["audio/mp3", "audio/mpeg"],
  ["audio/x-mp3", "audio/mpeg"],
  ["audio/mp4", "audio/mp4"],
  ["audio/x-m4a", "audio/x-m4a"],
  ["audio/wav", "audio/wav"],
  ["audio/x-wav", "audio/wav"],
  ["audio/ogg", "audio/ogg"],
  ["audio/flac", "audio/flac"],
  ["audio/x-flac", "audio/flac"],
]);

// A4-2: unknown or missing origins get NO Access-Control-Allow-Origin
// header at all (fail closed) instead of defaulting to the production
// origin. A browser on an unknown origin is refused; curl/same-origin
// callers are unaffected by CORS.
function corsHeaders(origin: string | null): Record<string, string> {
  const headers: Record<string, string> = {
    "Access-Control-Allow-Headers":
      "authorization, x-client-info, apikey, content-type, x-nandha-upload-kind, x-nandha-upload-slug, x-nandha-upload-size",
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

// ---------------------------------------------------------------------------
// Tigris SigV4 helpers. Secrets are read only from Edge Function secrets,
// used only to derive signatures, and never returned or logged. The bucket
// and host are fixed constants above.
// ---------------------------------------------------------------------------
type TigrisCredentials = { accessKeyId: string; secretAccessKey: string };
type TigrisMode = "fallback" | "required" | "off";

function tigrisMode(): TigrisMode {
  const mode = Deno.env.get("TIGRIS_AUDIO_MODE");
  return mode === "required" || mode === "off" ? mode : "fallback";
}

function tigrisCredentials(kind: "read" | "write"): TigrisCredentials | null {
  const prefix = kind === "read" ? "TIGRIS_READ" : "TIGRIS_WRITE";
  const accessKeyId =
    Deno.env.get(`${prefix}_ACCESS_KEY_ID`) ||
    Deno.env.get("TIGRIS_ACCESS_KEY_ID") ||
    "";
  const secretAccessKey =
    Deno.env.get(`${prefix}_SECRET_ACCESS_KEY`) ||
    Deno.env.get("TIGRIS_SECRET_ACCESS_KEY") ||
    "";
  if (!accessKeyId || !secretAccessKey) return null;
  return { accessKeyId, secretAccessKey };
}

function encodeRfc3986(value: string): string {
  return encodeURIComponent(value).replace(
    /[!'()*]/g,
    (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`,
  );
}

function stripTrailingSlashes(value: string): string {
  let end = value.length;
  while (end > 0 && value[end - 1] === "/") end--;
  return value.slice(0, end);
}

function canonicalUri(key: string): string {
  return `/${key.split("/").map(encodeRfc3986).join("/")}`;
}

function hex(bytes: ArrayBuffer): string {
  return [...new Uint8Array(bytes)]
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

async function sha256Hex(value: string | ArrayBuffer): Promise<string> {
  const bytes = typeof value === "string"
    ? new TextEncoder().encode(value)
    : new Uint8Array(value);
  return hex(await crypto.subtle.digest("SHA-256", bytes));
}

async function hmac(
  key: ArrayBuffer | Uint8Array<ArrayBuffer>,
  value: string,
): Promise<ArrayBuffer> {
  const cryptoKey = await crypto.subtle.importKey(
    "raw",
    key,
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  return crypto.subtle.sign(
    "HMAC",
    cryptoKey,
    new TextEncoder().encode(value),
  );
}

async function signingKey(
  secretAccessKey: string,
  dateStamp: string,
): Promise<ArrayBuffer> {
  const kDate = await hmac(
    new TextEncoder().encode(`AWS4${secretAccessKey}`),
    dateStamp,
  );
  const kRegion = await hmac(kDate, TIGRIS_REGION);
  const kService = await hmac(kRegion, "s3");
  return hmac(kService, "aws4_request");
}

function amzDates(now = new Date()): { amzDate: string; dateStamp: string } {
  const iso = now.toISOString().replace(/[:-]|\.\d{3}/g, "");
  return { amzDate: iso, dateStamp: iso.slice(0, 8) };
}

async function presignTigrisUrl(options: {
  method: "GET" | "PUT";
  key: string;
  expiresIn: number;
  credentials: TigrisCredentials;
  headers?: Record<string, string>;
  query?: Record<string, string>;
}): Promise<string> {
  const { amzDate, dateStamp } = amzDates();
  const credentialScope =
    `${dateStamp}/${TIGRIS_REGION}/s3/aws4_request`;
  const signedHeaderValues: Record<string, string> = {
    host: TIGRIS_HOST,
    ...(options.headers || {}),
  };
  const signedHeaders = Object.keys(signedHeaderValues)
    .map((name) => name.toLowerCase())
    .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))
    .join(";");
  const canonicalHeaders = signedHeaders
    .split(";")
    .map((name) =>
      `${name}:${String(signedHeaderValues[name]).trim().replace(/\s+/g, " ")}\n`
    )
    .join("");
  const query: Record<string, string> = {
    ...(options.query || {}),
    "X-Amz-Algorithm": "AWS4-HMAC-SHA256",
    "X-Amz-Credential":
      `${options.credentials.accessKeyId}/${credentialScope}`,
    "X-Amz-Date": amzDate,
    "X-Amz-Expires": String(options.expiresIn),
    "X-Amz-SignedHeaders": signedHeaders,
  };
  const canonicalQuery = Object.keys(query)
    .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))
    .map((name) => `${encodeRfc3986(name)}=${encodeRfc3986(query[name])}`)
    .join("&");
  const canonicalRequest = [
    options.method,
    canonicalUri(options.key),
    canonicalQuery,
    canonicalHeaders,
    signedHeaders,
    "UNSIGNED-PAYLOAD",
  ].join("\n");
  const stringToSign = [
    "AWS4-HMAC-SHA256",
    amzDate,
    credentialScope,
    await sha256Hex(canonicalRequest),
  ].join("\n");
  const signature = hex(
    await hmac(
      await signingKey(options.credentials.secretAccessKey, dateStamp),
      stringToSign,
    ),
  );
  return `https://${TIGRIS_HOST}${canonicalUri(options.key)}?${canonicalQuery}&X-Amz-Signature=${signature}`;
}

async function tigrisRequest(options: {
  method: "GET" | "HEAD" | "PUT" | "DELETE";
  key: string;
  credentials: TigrisCredentials;
  headers?: Record<string, string>;
  body?: ArrayBuffer;
}): Promise<Response> {
  const { amzDate, dateStamp } = amzDates();
  const credentialScope =
    `${dateStamp}/${TIGRIS_REGION}/s3/aws4_request`;
  const payloadHash = options.body
    ? await sha256Hex(options.body)
    : "UNSIGNED-PAYLOAD";
  const headerValues: Record<string, string> = {
    host: TIGRIS_HOST,
    "x-amz-content-sha256": payloadHash,
    "x-amz-date": amzDate,
    ...(options.headers || {}),
  };
  const signedHeaders = Object.keys(headerValues)
    .map((name) => name.toLowerCase())
    .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))
    .join(";");
  const canonicalHeaders = signedHeaders
    .split(";")
    .map((name) =>
      `${name}:${String(headerValues[name]).trim().replace(/\s+/g, " ")}\n`
    )
    .join("");
  const canonicalRequest = [
    options.method,
    canonicalUri(options.key),
    "",
    canonicalHeaders,
    signedHeaders,
    payloadHash,
  ].join("\n");
  const stringToSign = [
    "AWS4-HMAC-SHA256",
    amzDate,
    credentialScope,
    await sha256Hex(canonicalRequest),
  ].join("\n");
  const signature = hex(
    await hmac(
      await signingKey(options.credentials.secretAccessKey, dateStamp),
      stringToSign,
    ),
  );
  const headers = new Headers(options.headers || {});
  headers.set("x-amz-content-sha256", payloadHash);
  headers.set("x-amz-date", amzDate);
  headers.set(
    "Authorization",
    `AWS4-HMAC-SHA256 Credential=${options.credentials.accessKeyId}/${credentialScope}, SignedHeaders=${signedHeaders}, Signature=${signature}`,
  );
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 15_000);
  try {
    return await fetch(`https://${TIGRIS_HOST}${canonicalUri(options.key)}`, {
      method: options.method,
      headers,
      body: options.body,
      signal: controller.signal,
      redirect: "manual",
    });
  } finally {
    clearTimeout(timeout);
  }
}

type TigrisHead = {
  ok: boolean;
  status: number;
  size: number | null;
  contentType: string | null;
};

const tigrisExistsCache = new Map<string, number>();

async function headTigrisObject(
  key: string,
  credentials: TigrisCredentials,
  useCache = false,
): Promise<TigrisHead> {
  if (useCache && (tigrisExistsCache.get(key) || 0) > Date.now()) {
    return { ok: true, status: 200, size: null, contentType: null };
  }
  try {
    const response = await tigrisRequest({
      method: "HEAD",
      key,
      credentials,
    });
    const sizeHeader = response.headers.get("content-length");
    const size = sizeHeader ? Number(sizeHeader) : null;
    if (response.ok) tigrisExistsCache.set(key, Date.now() + 60_000);
    return {
      ok: response.ok,
      status: response.status,
      size: Number.isFinite(size) ? size : null,
      contentType: response.headers.get("content-type"),
    };
  } catch {
    return { ok: false, status: 0, size: null, contentType: null };
  }
}

async function signedPlaybackUrl(
  key: string,
  expiresIn: number,
  credentials: TigrisCredentials,
): Promise<string> {
  return presignTigrisUrl({
    method: "GET",
    key,
    expiresIn,
    credentials,
    query: {
      "response-cache-control": "private, no-store",
      "response-content-disposition": "inline",
      "response-content-type": "audio/mpeg",
    },
  });
}

// Small in-memory abuse guard for preview/upload actions. Full-song
// minting keeps the durable per-user Postgres limit below; this guard
// is defence in depth only and resets on cold start.
const rateBuckets = new Map<string, { count: number; resetAt: number }>();
function consumeRate(key: string, limit: number, windowMs: number): boolean {
  const now = Date.now();
  const bucket = rateBuckets.get(key);
  if (!bucket || bucket.resetAt <= now) {
    rateBuckets.set(key, { count: 1, resetAt: now + windowMs });
    return true;
  }
  if (bucket.count >= limit) return false;
  bucket.count += 1;
  return true;
}

function normalizedAudioContentType(value: unknown): string | null {
  if (typeof value !== "string") return null;
  return AUDIO_CONTENT_TYPES.get(value.toLowerCase().split(";")[0].trim()) ||
    null;
}

function hasMp3Magic(bytes: Uint8Array): boolean {
  if (bytes.length < 3) return false;
  if (bytes[0] === 0x49 && bytes[1] === 0x44 && bytes[2] === 0x33) {
    return true; // ID3
  }
  return bytes[0] === 0xff && (bytes[1] & 0xe0) === 0xe0;
}

// Exported for tests (supabase/functions/get-audio-url/index.test.ts):
// importing this module must NOT start a server — serve() only runs
// when the file is the Deno entrypoint.
export async function handleRequest(req: Request): Promise<Response> {
  const origin = req.headers.get("origin");
  const headers = corsHeaders(origin);
  const ip =
    req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";

  if (req.method === "OPTIONS") {
    return new Response("ok", { headers });
  }
  if (req.method !== "POST") {
    return json({ error: "method_not_allowed" }, 405, headers);
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!supabaseUrl || !serviceRoleKey) {
    return json({ error: "server_misconfigured" }, 500, headers);
  }
  const supabase = createClient(supabaseUrl, serviceRoleKey);
  const { authenticated, userId } = callerIdentity(req);

  async function verifyUser(): Promise<Response | null> {
    if (!authenticated || !userId) {
      return json({ error: "unauthorized" }, 401, headers);
    }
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
    const { data: profileRow, error: profileError } = await supabase
      .from("profiles")
      .select("blocked")
      .eq("id", userId)
      .maybeSingle();
    if (profileError) {
      return json({ error: "server_error" }, 500, headers);
    }
    if (profileRow?.blocked === true) {
      return json({ error: "user_blocked" }, 403, headers);
    }
    return null;
  }

  async function rolesForUser(): Promise<string[] | null> {
    const { data, error } = await supabase
      .from("user_roles")
      .select("role")
      .eq("user_id", userId);
    if (error || !Array.isArray(data)) return null;
    return data
      .map((row: { role?: unknown }) => row.role)
      .filter((role: unknown): role is string => typeof role === "string");
  }

  async function publishedTrack(track: string) {
    return supabase
      .from("tracks")
      .select("id")
      .eq("status", "published")
      .or(
        `audio_128_url.eq.audio/${track},audio_320_url.eq.audio/${track},audio_128_url.eq.${track},audio_320_url.eq.${track}`,
      )
      .limit(1);
  }

  function validTrack(value: unknown): value is string {
    return typeof value === "string" &&
      value.length <= MAX_TRACK_LEN &&
      TRACK_FILE_RE.test(value) &&
      !value.includes("..");
  }

  async function logRateLimited(user: string | null): Promise<void> {
    try {
      await supabase.from("security_events").insert({
        event_type: "rate_limited",
        function_name: "get-audio-url",
        user_id: user,
        ip_address: ip,
        details: {},
      });
    } catch {
      /* best-effort */
    }
  }

  // Binary upload proxy fallback. Direct browser -> Tigris PUT is the
  // primary path; this authenticated proxy exists only so a missing
  // bucket CORS rule cannot force future audio back to Supabase.
  if (req.headers.has("x-nandha-upload-kind")) {
    const kind = req.headers.get("x-nandha-upload-kind");
    const slug = req.headers.get("x-nandha-upload-slug") || "";
    const declaredSize = Number(req.headers.get("x-nandha-upload-size"));
    const contentType = normalizedAudioContentType(
      req.headers.get("content-type"),
    );
    if (
      (kind !== "admin" && kind !== "submission") ||
      !SLUG_RE.test(slug) ||
      !Number.isInteger(declaredSize) ||
      declaredSize < 1 ||
      declaredSize > MAX_AUDIO_BYTES ||
      !contentType
    ) {
      return json({ error: "upload_not_allowed" }, 403, headers);
    }
    const userError = await verifyUser();
    if (userError) return userError;
    const roles = await rolesForUser();
    if (!roles) return json({ error: "server_error" }, 500, headers);
    const isAdmin = roles.includes("admin");
    const isArtist = isAdmin || roles.includes("artist");
    if ((kind === "admin" && !isAdmin) || (kind === "submission" && !isArtist)) {
      return json({ error: "forbidden" }, 403, headers);
    }
    if (!consumeRate(`upload-proxy:${userId}`, 120, 60 * 60 * 1000)) {
      await logRateLimited(userId);
      return json({ error: "rate_limited" }, 429, headers);
    }
    const credentials = tigrisCredentials("write");
    if (!credentials || tigrisMode() === "off") {
      return json({ error: "tigris_not_configured" }, 503, headers);
    }
    const body = await req.arrayBuffer();
    if (body.byteLength !== declaredSize) {
      return json({ error: "upload_size_mismatch" }, 400, headers);
    }
    if (
      contentType === "audio/mpeg" &&
      !hasMp3Magic(new Uint8Array(body.slice(0, 16)))
    ) {
      return json({ error: "invalid_audio" }, 422, headers);
    }
    const path = kind === "admin"
      ? `audio/${slug}.mp3`
      : `audio/submissions/${userId}/${slug}.mp3`;
    try {
      const response = await tigrisRequest({
        method: "PUT",
        key: path,
        credentials,
        headers: {
          "content-length": String(body.byteLength),
          "content-type": contentType,
        },
        body,
      });
      if (!response.ok) {
        return json({ error: "upload_failed" }, 502, headers);
      }
    } catch {
      return json({ error: "upload_failed" }, 502, headers);
    }
    tigrisExistsCache.set(path, Date.now() + 60_000);
    return json({ ok: true, provider: "tigris", path }, 200, headers);
  }

  let payload: Record<string, unknown>;
  try {
    const parsed = await req.json();
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return json({ error: "invalid_json" }, 400, headers);
    }
    payload = parsed as Record<string, unknown>;
  } catch {
    return json({ error: "invalid_json" }, 400, headers);
  }
  const action = typeof payload.action === "string" ? payload.action : "full";

  if (action === "preview") {
    const track = payload.track;
    if (!validTrack(track)) {
      return json({ error: "track_not_allowed" }, 403, headers);
    }
    if (!consumeRate(`preview:${ip}`, 120, 60 * 1000)) {
      await logRateLimited(null);
      return json({ error: "rate_limited" }, 429, headers);
    }
    const { data: rows, error: dbError } = await publishedTrack(track);
    if (dbError) return json({ error: "db_check_failed" }, 500, headers);
    if (!rows || rows.length === 0) {
      return json({ error: "track_not_allowed" }, 403, headers);
    }
    const previewFile = track.replace(/\.mp3$/i, "-preview.mp3");
    const key = `previews/${previewFile}`;
    const mode = tigrisMode();
    const credentials = tigrisCredentials("read");
    if (mode !== "off" && credentials) {
      const head = await headTigrisObject(key, credentials, mode === "fallback");
      if (head.ok) {
        return json({
          url: await signedPlaybackUrl(
            key,
            PREVIEW_URL_EXPIRY_SECONDS,
            credentials,
          ),
          expiresIn: PREVIEW_URL_EXPIRY_SECONDS,
          provider: "tigris",
        }, 200, headers);
      }
      if (mode === "required") {
        return json({ error: "preview_unavailable" }, 503, headers);
      }
    } else if (mode === "required") {
      return json({ error: "tigris_not_configured" }, 503, headers);
    }
    // Migration fallback only: the pre-cut preview is already public
    // in Supabase. Once Tigris is proven, mode=required removes this.
    return json({
      url:
        `${stripTrailingSlashes(supabaseUrl)}/storage/v1/object/public/previews/${previewFile}`,
      expiresIn: PREVIEW_URL_EXPIRY_SECONDS,
      provider: "supabase",
    }, 200, headers);
  }

  if (
    action === "upload-url" || action === "verify-upload" ||
    action === "move-submission"
  ) {
    const userError = await verifyUser();
    if (userError) return userError;
    const roles = await rolesForUser();
    if (!roles) return json({ error: "server_error" }, 500, headers);
    const isAdmin = roles.includes("admin");
    const isArtist = isAdmin || roles.includes("artist");
    const mode = tigrisMode();

    if (action === "move-submission") {
      if (!isAdmin) return json({ error: "forbidden" }, 403, headers);
      if (!consumeRate(`move:${userId}`, 120, 60 * 60 * 1000)) {
        await logRateLimited(userId);
        return json({ error: "rate_limited" }, 429, headers);
      }
      const trackId = payload.trackId;
      if (typeof trackId !== "string" || !UUID_RE.test(trackId)) {
        return json({ error: "track_not_allowed" }, 403, headers);
      }
      const { data: row, error } = await supabase
        .from("tracks")
        .select("id, slug, audio_128_url, audio_320_url")
        .eq("id", trackId)
        .maybeSingle();
      if (error) return json({ error: "db_check_failed" }, 500, headers);
      if (!row || typeof row.slug !== "string" || !SLUG_RE.test(row.slug)) {
        return json({ error: "track_not_allowed" }, 403, headers);
      }
      const source = row.audio_128_url || row.audio_320_url;
      if (
        typeof source !== "string" ||
        !/^audio\/submissions\/[0-9a-f-]{36}\/[a-z0-9][a-z0-9-]*\.mp3$/i
          .test(source)
      ) {
        return json({ error: "track_not_allowed" }, 403, headers);
      }
      const dest = `audio/${row.slug}.mp3`;
      const writeCredentials = tigrisCredentials("write");
      const readCredentials = tigrisCredentials("read");
      if (mode === "off" || !writeCredentials || !readCredentials) {
        if (mode === "required") {
          return json({ error: "tigris_not_configured" }, 503, headers);
        }
        return json({ ok: true, provider: "supabase", path: dest }, 200, headers);
      }
      const sourceHead = await headTigrisObject(source, readCredentials);
      if (!sourceHead.ok) {
        const destHead = await headTigrisObject(dest, readCredentials);
        if (destHead.ok) {
          return json({ ok: true, provider: "tigris", path: dest }, 200, headers);
        }
        if (mode === "required") {
          return json({ error: "submission_unavailable" }, 503, headers);
        }
        return json({ ok: true, provider: "supabase", path: dest }, 200, headers);
      }
      try {
        const copy = await tigrisRequest({
          method: "PUT",
          key: dest,
          credentials: writeCredentials,
          headers: {
            "x-amz-copy-source":
              `/${TIGRIS_BUCKET}/${source.split("/").map(encodeRfc3986).join("/")}`,
            "x-amz-metadata-directive": "COPY",
          },
        });
        if (!copy.ok) return json({ error: "move_failed" }, 502, headers);
        const remove = await tigrisRequest({
          method: "DELETE",
          key: source,
          credentials: writeCredentials,
        });
        if (!remove.ok && remove.status !== 404) {
          return json({ error: "move_failed" }, 502, headers);
        }
      } catch {
        return json({ error: "move_failed" }, 502, headers);
      }
      tigrisExistsCache.delete(source);
      tigrisExistsCache.set(dest, Date.now() + 60_000);
      return json({ ok: true, provider: "tigris", path: dest }, 200, headers);
    }

    const kind = payload.kind;
    const slug = payload.slug;
    const size = payload.size;
    const contentType = normalizedAudioContentType(payload.contentType);
    if (
      (kind !== "admin" && kind !== "submission") ||
      typeof slug !== "string" ||
      !SLUG_RE.test(slug) ||
      typeof size !== "number" ||
      !Number.isInteger(size) ||
      size < 1 ||
      size > MAX_AUDIO_BYTES ||
      !contentType
    ) {
      return json({ error: "upload_not_allowed" }, 403, headers);
    }
    if ((kind === "admin" && !isAdmin) || (kind === "submission" && !isArtist)) {
      return json({ error: "forbidden" }, 403, headers);
    }
    if (!consumeRate(`${action}:${userId}`, 300, 60 * 60 * 1000)) {
      await logRateLimited(userId);
      return json({ error: "rate_limited" }, 429, headers);
    }
    const path = kind === "admin"
      ? `audio/${slug}.mp3`
      : `audio/submissions/${userId}/${slug}.mp3`;

    if (action === "upload-url") {
      const credentials = tigrisCredentials("write");
      if (mode === "off" || !credentials) {
        if (mode === "required") {
          return json({ error: "tigris_not_configured" }, 503, headers);
        }
        return json({ provider: "supabase", path }, 200, headers);
      }
      const url = await presignTigrisUrl({
        method: "PUT",
        key: path,
        expiresIn: UPLOAD_URL_EXPIRY_SECONDS,
        credentials,
        headers: {
          "content-length": String(size),
          "content-type": contentType,
        },
      });
      return json({
        provider: "tigris",
        path,
        url,
        expiresIn: UPLOAD_URL_EXPIRY_SECONDS,
        contentType,
        size,
      }, 200, headers);
    }

    const readCredentials = tigrisCredentials("read");
    if (!readCredentials || mode === "off") {
      return json({ error: "tigris_not_configured" }, 503, headers);
    }
    const head = await headTigrisObject(path, readCredentials);
    if (!head.ok || head.size !== size) {
      return json({ error: "upload_verify_failed" }, 422, headers);
    }
    if (contentType === "audio/mpeg") {
      try {
        const sample = await tigrisRequest({
          method: "GET",
          key: path,
          credentials: readCredentials,
          headers: { range: "bytes=0-15" },
        });
        if (!sample.ok) {
          return json({ error: "upload_verify_failed" }, 422, headers);
        }
        const bytes = new Uint8Array(await sample.arrayBuffer());
        if (!hasMp3Magic(bytes)) {
          const writeCredentials = tigrisCredentials("write");
          if (writeCredentials) {
            await tigrisRequest({
              method: "DELETE",
              key: path,
              credentials: writeCredentials,
            }).catch(() => null);
          }
          tigrisExistsCache.delete(path);
          return json({ error: "invalid_audio" }, 422, headers);
        }
      } catch {
        return json({ error: "upload_verify_failed" }, 422, headers);
      }
    }
    return json({
      ok: true,
      provider: "tigris",
      path,
      size: head.size,
      contentType: head.contentType || contentType,
    }, 200, headers);
  }

  if (action !== "full") {
    return json({ error: "action_not_allowed" }, 403, headers);
  }

  const track = payload.track;
  if (!validTrack(track)) {
    return json({ error: "track_not_allowed" }, 403, headers);
  }
  const userError = await verifyUser();
  if (userError) return userError;

  const { data: rateData, error: rateError } = await supabase.rpc(
    "check_audio_mint_rate",
    { p_user_id: userId },
  );
  if (rateError) {
    return json({ error: "rate_check_failed" }, 500, headers);
  }
  const rateRow = Array.isArray(rateData) ? rateData[0] : null;
  if (!rateRow || rateRow.allowed !== true) {
    await logRateLimited(userId);
    return json({ error: "rate_limited" }, 429, headers);
  }

  const { data: rows, error: dbError } = await publishedTrack(track);
  if (dbError) return json({ error: "db_check_failed" }, 500, headers);
  if (!rows || rows.length === 0) {
    return json({ error: "track_not_allowed" }, 403, headers);
  }

  const expirySeconds = SIGNED_URL_EXPIRY_AUTH_SECONDS;
  const mode = tigrisMode();
  const readCredentials = tigrisCredentials("read");
  let signedUrl: string | null = null;
  let provider = "supabase";
  if (mode !== "off" && readCredentials) {
    const key = `audio/${track}`;
    const head = await headTigrisObject(key, readCredentials, mode === "fallback");
    if (head.ok) {
      signedUrl = await signedPlaybackUrl(key, expirySeconds, readCredentials);
      provider = "tigris";
    } else if (mode === "required") {
      return json({ error: "audio_unavailable" }, 503, headers);
    }
  } else if (mode === "required") {
    return json({ error: "tigris_not_configured" }, 503, headers);
  }

  if (!signedUrl) {
    for (const path of [`audio/${track}`, track]) {
      const { data, error } = await supabase.storage
        .from(BUCKET)
        .createSignedUrl(path, expirySeconds);
      if (!error && data?.signedUrl) {
        signedUrl = data.signedUrl;
        break;
      }
    }
  }
  if (!signedUrl) {
    return json({ error: "sign_failed" }, 500, headers);
  }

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
    { url: signedUrl, expiresIn: expirySeconds, provider },
    200,
    headers,
  );
}

if (import.meta.main) {
  serve(handleRequest);
}

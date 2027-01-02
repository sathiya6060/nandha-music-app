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
// - callerIdentity() decodes the JWT payload and reads `role`/`sub`
//   WITHOUT verifying the signature, but that decode grants nothing:
//   the handler then verifies the token server-side via
//   auth.getUser(token) and requires the verified user id to equal
//   the decoded `sub`, so a forged `role: 'authenticated'` (or a
//   forged admin `sub`) fails closed even if the gateway's
//   "Verify JWT" toggle were ever switched off (N3). Keep the toggle
//   ON as defence in depth whenever this function is redeployed.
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
//   Postgres: record_audio_mint() (migrations 017+025) — 60 successful mints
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
// P1-3 (10 Dec 2026) — guest preview clip upload: the admin's browser
// cuts the first 5 s of an MP3 at the frame level (no re-encode) and
// uploads it with upload kind "preview" (upload-url / verify-upload /
// binary proxy). Key previews/<slug>-preview.mp3 — exactly what action
// "preview" signs — admin only, <= 1 MB, audio/mpeg, MP3 magic, and
// only for an existing track (trackId) whose slug matches. With Tigris
// off the grant says provider="supabase" and the browser writes the
// public "previews" bucket instead (admin insert/update: migration 011).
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
import { createClient } from "jsr:@supabase/supabase-js@2.119.2";

// Production origin only. http://localhost:5173 is allowlisted ONLY
// when the function secret ALLOW_LOCAL_DEV is set to "true" (A4-1) —
// a production deployment must not trust a dev origin.
const ALLOW_LOCAL_DEV = Deno.env.get("ALLOW_LOCAL_DEV") === "true";
const ALLOWED_ORIGINS = new Set(
  ALLOW_LOCAL_DEV
    ? ["https://nandhamusic.pages.dev", "http://localhost:5173"]
    : ["https://nandhamusic.pages.dev"],
);

// Candidate object paths inside the legacy Supabase bucket "audio".
const BUCKET = "audio";
const SIGNED_URL_EXPIRY_AUTH_SECONDS = 60;
// HLS segments are AES-128 encrypted and useless without the key, which is
// only handed out with the manifest, so their URLs live for the whole play.
const HLS_SEGMENT_EXPIRY_SECONDS = 1200;
const HLS_KEY_PLACEHOLDER_URI = "hls-key://track";
const PREVIEW_URL_EXPIRY_SECONDS = 30;
const UPLOAD_URL_EXPIRY_SECONDS = 180;
const MAX_AUDIO_BYTES = 25 * 1024 * 1024;
// Guest preview clips (P1-3, 10 Dec 2026): the admin's browser cuts the
// first 5 s of an MP3 at the frame level (src/lib/admin/previewClip.js)
// and uploads it with kind "preview". 5 s at 320 kbps is ~200 KB, so
// 1 MB is a generous ceiling that still blocks abuse of the key.
const MAX_PREVIEW_BYTES = 1024 * 1024;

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
])


;

// A4-2: unknown or missing origins get NO Access-Control-Allow-Origin
// header at all (fail closed) instead of defaulting to the production
// origin. A browser on an unknown origin is refused; curl/same-origin
// callers are unaffected by CORS.
// Self-contained for dashboard paste deploy (no _shared import).
const isPreviewOrigin = (origin: string): boolean => { try { const u = new URL(origin); return u.protocol === 'https:' && u.hostname.endsWith('.nandhamusic.pages.dev') } catch { return false } }
function corsHeaders(origin: string | null): Record<string, string> {
  const headers: Record<string, string> = {
    "Access-Control-Allow-Headers":
      "authorization, x-client-info, apikey, content-type, x-nandha-upload-kind, x-nandha-upload-slug, x-nandha-upload-size, x-nandha-upload-track",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    Vary: "Origin",
  };
  if (origin && (ALLOWED_ORIGINS.has(origin) || isPreviewOrigin(origin))) {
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

// Upload kinds: "admin" (audio/<slug>.mp3), "submission"
// (audio/submissions/<uid>/<slug>.mp3) and "preview" — the guest 5 s
// clip at previews/<slug>-preview.mp3, the exact key action "preview"
// derives from a published track's audio/<slug>.mp3.
type UploadKind = "admin" | "submission" | "preview";
function isUploadKind(value: unknown): value is UploadKind {
  return value === "admin" || value === "submission" || value === "preview";
}
function uploadPath(kind: UploadKind, slug: string, userId: string | null): string {
  if (kind === "admin") return `audio/${slug}.mp3`;
  if (kind === "preview") return `previews/${slug}-preview.mp3`;
  return `audio/submissions/${userId}/${slug}.mp3`;
}
function maxUploadBytes(kind: UploadKind): number {
  return kind === "preview" ? MAX_PREVIEW_BYTES : MAX_AUDIO_BYTES;
}

// Release gate shared with the app (src/lib/catalog/catalogMappers.js):
// released = scheduled_at <= now AND release_date <= today in IST.
// NULL / unreadable dates never hide a track.
function istToday(nowMs = Date.now()): string {
  return new Date(nowMs + 330 * 60 * 1000).toISOString().slice(0, 10);
}
export function isReleasedRow(
  row: { release_date?: unknown; scheduled_at?: unknown } | null,
  nowMs = Date.now(),
): boolean {
  if (!row) return false;
  if (typeof row.scheduled_at === "string") {
    const at = new Date(row.scheduled_at).getTime();
    if (Number.isFinite(at) && at > nowMs) return false;
  }
  if (typeof row.release_date === "string") {
    const m = /^(\d{4}-\d{2}-\d{2})/.exec(row.release_date.trim());
    if (m && m[1] > istToday(nowMs)) return false;
  }
  return true;
}

// Server-side guest preview clip (review-approve + old-track backfill):
// cut first 5s of MP3 frames (same rules as src/lib/admin/previewClip.js,
// compact port). Exported for Deno tests.
export function cutMp3Preview(bytes: Uint8Array, seconds = 5): Uint8Array | null {
  const BR1 = [0,32,40,48,56,64,80,96,112,128,160,192,224,256,320];
  const BR2 = [0,8,16,24,32,40,48,56,64,80,96,112,128,144,160];
  const SR: Record<number, number[]> = {0:[11025,12000,8000],2:[22050,24000,16000],3:[44100,48000,32000]};
  const hdr = (o: number) => {
    if (o + 4 > bytes.length || bytes[o] !== 0xff || (bytes[o+1] & 0xe0) !== 0xe0) return null;
    const v = (bytes[o+1] >> 3) & 3; if (v === 1 || ((bytes[o+1] >> 1) & 3) !== 1) return null;
    const bi = (bytes[o+2] >> 4) & 15, ri = (bytes[o+2] >> 2) & 3;
    if (!bi || bi === 15 || ri === 3) return null;
    const br = (v === 3 ? BR1 : BR2)[bi] * 1000, sr = SR[v][ri], samples = v === 3 ? 1152 : 576;
    const len = Math.floor((samples / 8) * br / sr) + ((bytes[o+2] >> 1) & 1);
    return len >= 4 ? { v, sr, samples, len } : null;
  };
  let off = 0;
  if (bytes.length >= 10 && bytes[0] === 0x49 && bytes[1] === 0x44 && bytes[2] === 0x33) {
    const s = bytes.subarray(6, 10);
    if (!(s[0]|s[1]|s[2]|s[3]) || !((s[0]|s[1]|s[2]|s[3]) & 0x80)) {
      off = 10 + ((s[0]<<21)|(s[1]<<14)|(s[2]<<7)|s[3]) + (bytes[3] >= 4 && (bytes[5] & 0x10) ? 10 : 0);
    }
  }
  // find first confirmed frame
  let first = null as ReturnType<typeof hdr>;
  for (let i = off; i + 4 <= Math.min(bytes.length, off + 65536); i++) {
    const h = hdr(i);
    if (h && i + h.len <= bytes.length && (i + h.len === bytes.length || hdr(i + h.len))) { first = h; off = i; break; }
  }
  if (!first) return null;
  const parts: Uint8Array[] = []; let dur = 0, total = 0;
  while (dur < seconds && off + 4 <= bytes.length) {
    const h = hdr(off);
    if (!h || h.v !== first.v || h.sr !== first.sr || off + h.len > bytes.length) break;
    if (total + h.len > MAX_PREVIEW_BYTES) break;
    parts.push(bytes.subarray(off, off + h.len)); total += h.len; dur += h.samples / h.sr; off += h.len;
  }
  if (!parts.length) return null;
  const out = new Uint8Array(total); let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
}
export function id3TagSize(bytes: Uint8Array): number {
  if (bytes.length < 10 || bytes[0] !== 0x49 || bytes[1] !== 0x44 || bytes[2] !== 0x33) return 0;
  const s = bytes.subarray(6, 10);
  if ((s[0]|s[1]|s[2]|s[3]) & 0x80) return 0;
  return 10 + ((s[0]<<21)|(s[1]<<14)|(s[2]<<7)|s[3]) + (bytes[3] >= 4 && (bytes[5] & 0x10) ? 10 : 0);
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
  // SECURITY FIX: callerIdentity() only DECODES the JWT. If the
  // gateway's "Verify JWT" toggle is ever off, a forged token would
  // pass. Verify the signature here too: auth.getUser(token) asks
  // Supabase Auth, so a forged / expired token is anonymous.
  const decoded = callerIdentity(req);
  let authenticated = false;
  let userId: string | null = null;
  if (decoded.authenticated) {
    const token = (req.headers.get("authorization") || "").slice(7);
    try {
      const { data: verified, error: verifyError } = await supabase.auth
        .getUser(token);
      if (!verifyError && verified?.user?.id === decoded.userId) {
        authenticated = true;
        userId = verified.user.id;
      }
    } catch {
      /* unverifiable -> anonymous */
    }
  }

  async function verifyUser(): Promise<Response | null> {
    if (!authenticated || !userId) {
      return json({ error: "unauthorized" }, 401, headers);
    }
    const { data: userData, error: userError } = await supabase.auth.admin
      .getUserById(userId);
    // FIX: a deleted user is an auth failure (401), not a server error.
    if (userError || !userData?.user) {
      return json({ error: "unauthorized" }, 401, headers);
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
    const result = await supabase
      .from("tracks")
      .select("id, release_date, scheduled_at")
      .eq("status", "published")
      .or(
        `audio_128_url.eq.audio/${track},audio_320_url.eq.audio/${track},audio_128_url.eq.${track},audio_320_url.eq.${track}`,
      )
      .limit(1);
    // FIX (P2-21): a published track with a future release (IST date) or
    // a future scheduled_at must not get audio — it is not released yet.
    if (!result.error && Array.isArray(result.data)) {
      return { ...result, data: result.data.filter((row) => isReleasedRow(row)) };
    }
    return result;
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

  // Admin overwrite guard (10 Dec 2026): the admin audio key is fixed
  // (audio/<slug>.mp3) and a PUT overwrites it, so the client-side
  // slug check alone could not stop a create (or a race) from replacing
  // another track's live audio. Server-side rule: if any tracks row
  // uses this slug / key, only a request that names THAT row's id
  // (trackId — the edit flow) may write; a Tigris object no row owns
  // is refused too. A malformed trackId is refused outright.
  async function adminOverwriteGuard(
    slug: string,
    path: string,
    rawTrackId: unknown,
    credentials: TigrisCredentials | null,
  ): Promise<Response | null> {
    let trackId: string | null = null;
    if (rawTrackId !== undefined && rawTrackId !== null && rawTrackId !== "") {
      if (typeof rawTrackId !== "string" || !UUID_RE.test(rawTrackId)) {
        return json({ error: "upload_not_allowed" }, 403, headers);
      }
      trackId = rawTrackId.toLowerCase();
    }
    const { data: owners, error } = await supabase
      .from("tracks")
      .select("id")
      .or(`slug.eq.${slug},audio_128_url.eq.${path},audio_320_url.eq.${path}`)
      .limit(10);
    if (error || !Array.isArray(owners)) {
      return json({ error: "db_check_failed" }, 500, headers);
    }
    if (owners.length > 0) {
      const ownedByCaller = trackId !== null &&
        owners.every((row: { id?: unknown }) =>
          typeof row.id === "string" && row.id.toLowerCase() === trackId
        );
      return ownedByCaller
        ? null
        : json({ error: "slug_in_use" }, 409, headers);
    }
    if (credentials) {
      const head = await headTigrisObject(path, credentials);
      if (head.ok) return json({ error: "slug_in_use" }, 409, headers);
    }
    return null;
  }

  // Preview-clip guard (P1-3): a preview key may only be written for
  // an EXISTING track, named by its id, whose slug is the one in the
  // key — the clip is uploaded after the row is saved. An admin can
  // therefore never plant a preview for a slug no track owns, and a
  // malformed / missing trackId is refused outright.
  async function previewOwnerGuard(
    slug: string,
    rawTrackId: unknown,
  ): Promise<Response | null> {
    if (typeof rawTrackId !== "string" || !UUID_RE.test(rawTrackId)) {
      return json({ error: "upload_not_allowed" }, 403, headers);
    }
    const { data: row, error } = await supabase
      .from("tracks")
      .select("id, slug")
      .eq("id", rawTrackId)
      .maybeSingle();
    if (error) return json({ error: "db_check_failed" }, 500, headers);
    if (
      !row || typeof row.id !== "string" ||
      row.id.toLowerCase() !== rawTrackId.toLowerCase() ||
      row.slug !== slug
    ) {
      return json({ error: "track_not_allowed" }, 403, headers);
    }
    return null;
  }


  // Make guest preview clip server-side from stored audio/<slug>.mp3
  // (review approve + old tracks without re-upload). Best-effort bool.
  async function makePreviewClipServer(slug: string): Promise<boolean> {
    const read = tigrisCredentials("read"); const write = tigrisCredentials("write");
    if (!read || !write || tigrisMode() === "off") return false;
    const key = `previews/${slug}-preview.mp3`;
    try {
      const existing = await headTigrisObject(key, read);
      if (existing.ok) return true;
      const headRes = await tigrisRequest({ method: "GET", key: `audio/${slug}.mp3`, credentials: read, headers: { range: "bytes=0-65535" } });
      if (!headRes.ok && headRes.status !== 206) return false;
      const headBytes = new Uint8Array(await headRes.arrayBuffer());
      const skip = id3TagSize(headBytes);
      let bytes = headBytes;
      if (skip > 0 || headBytes.length >= 65536) {
        const start = skip;
        const res = await tigrisRequest({ method: "GET", key: `audio/${slug}.mp3`, credentials: read, headers: { range: `bytes=${start}-${start + MAX_PREVIEW_BYTES + 65536}` } });
        if (!res.ok && res.status !== 206) return false;
        bytes = new Uint8Array(await res.arrayBuffer());
      }
      const clip = cutMp3Preview(bytes);
      if (!clip) return false;
      const put = await tigrisRequest({ method: "PUT", key, credentials: write, headers: { "content-length": String(clip.length), "content-type": "audio/mpeg" }, body: clip.buffer as ArrayBuffer });
      if (put.ok) tigrisExistsCache.set(key, Date.now() + 60_000);
      return put.ok;
    } catch { return false; }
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
      !isUploadKind(kind) ||
      !SLUG_RE.test(slug) ||
      !Number.isInteger(declaredSize) ||
      declaredSize < 1 ||
      declaredSize > maxUploadBytes(kind) ||
      !contentType ||
      (kind === "preview" && contentType !== "audio/mpeg")
    ) {
      return json({ error: "upload_not_allowed" }, 403, headers);
    }
    const userError = await verifyUser();
    if (userError) return userError;
    const roles = await rolesForUser();
    if (!roles) return json({ error: "server_error" }, 500, headers);
    const isAdmin = roles.includes("admin");
    const isArtist = isAdmin || roles.includes("artist");
    if (
      ((kind === "admin" || kind === "preview") && !isAdmin) ||
      (kind === "submission" && !isArtist)
    ) {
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
    if (kind === "admin") {
      const guardError = await adminOverwriteGuard(
        slug,
        `audio/${slug}.mp3`,
        req.headers.get("x-nandha-upload-track"),
        tigrisCredentials("read") || credentials,
      );
      if (guardError) return guardError;
    }
    if (kind === "preview") {
      const guardError = await previewOwnerGuard(
        slug,
        req.headers.get("x-nandha-upload-track"),
      );
      if (guardError) return guardError;
    }
    // FIX: reject an oversize body BEFORE buffering it in memory.
    const declaredLength = Number(req.headers.get("content-length"));
    if (Number.isFinite(declaredLength) && declaredLength > maxUploadBytes(kind)) {
      return json({ error: "upload_too_large" }, 413, headers);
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
    const path = uploadPath(kind, slug, userId);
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
    const previewFile = track.replace(/\.mp3$/i, "-preview.mp3");
    const key = `previews/${previewFile}`;
    const mode = tigrisMode();
    const credentials = tigrisCredentials("read");
    // Fast play: DB gate and Tigris HEAD in parallel, HEAD cached 60 s.
    const [published, head] = await Promise.all([
      publishedTrack(track),
      mode !== "off" && credentials
        ? headTigrisObject(key, credentials, true)
        : Promise.resolve(null),
    ]);
    const { data: rows, error: dbError } = published;
    if (dbError) return json({ error: "db_check_failed" }, 500, headers);
    if (!rows || rows.length === 0) {
      return json({ error: "track_not_allowed" }, 403, headers);
    }
    if (mode !== "off" && credentials && head) {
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
    action === "move-submission" || action === "make-preview" || action === "delete-orphan" ||
    action === "delete-submission-orphan"
  ) {
    const userError = await verifyUser();
    if (userError) return userError;
    const roles = await rolesForUser();
    if (!roles) return json({ error: "server_error" }, 500, headers);
    const isAdmin = roles.includes("admin");
    const isArtist = isAdmin || roles.includes("artist");
    const mode = tigrisMode();


    if (action === "delete-submission-orphan") {
      // Artist/admin failed-submit cleanup: remove ONLY the caller's own
      // audio/submissions/<jwt uid>/<slug>.mp3, and only when no track
      // row references it (a pending submission is never deleted).
      if (!isArtist) return json({ error: "forbidden" }, 403, headers);
      if (!consumeRate(`delete-sub:${userId}`, 60, 60 * 60 * 1000)) return json({ error: "rate_limited" }, 429, headers);
      const slug = payload.slug;
      if (typeof slug !== "string" || !SLUG_RE.test(slug)) return json({ error: "track_not_allowed" }, 403, headers);
      const key = `audio/submissions/${userId}/${slug}.mp3`;
      const { data: owners, error } = await supabase.from("tracks").select("id")
        .or(`audio_128_url.eq.${key},audio_320_url.eq.${key}`).limit(1);
      if (error || !Array.isArray(owners)) return json({ error: "db_check_failed" }, 500, headers);
      if (owners.length > 0) return json({ error: "slug_in_use" }, 409, headers);
      const write = tigrisCredentials("write");
      if (!write || mode === "off") return json({ ok: true, provider: "supabase", path: key }, 200, headers);
      try {
        const del = await tigrisRequest({ method: "DELETE", key, credentials: write });
        if (!del.ok && del.status !== 404) return json({ error: "delete_failed" }, 502, headers);
        tigrisExistsCache.delete(key);
        return json({ ok: true, provider: "tigris", path: key }, 200, headers);
      } catch { return json({ error: "delete_failed" }, 502, headers); }
    }

    if (action === "make-preview" || action === "delete-orphan") {
      if (!isAdmin) return json({ error: "forbidden" }, 403, headers);
      if (!consumeRate(`${action}:${userId}`, 120, 60 * 60 * 1000)) return json({ error: "rate_limited" }, 429, headers);
      const slug = payload.slug;
      if (typeof slug !== "string" || !SLUG_RE.test(slug)) return json({ error: "track_not_allowed" }, 403, headers);
      if (action === "make-preview") {
        const guardError = await previewOwnerGuard(slug, payload.trackId);
        if (guardError) return guardError;
        const ok = await makePreviewClipServer(slug);
        return json({ ok, previewClipOk: ok }, ok ? 200 : 503, headers);
      }
      // delete-orphan: remove audio/<slug>.mp3 only when NO track owns
      // the slug/path (failed-save cleanup; never deletes live audio).
      const { data: owners, error } = await supabase.from("tracks").select("id")
        .or(`slug.eq.${slug},audio_128_url.eq.audio/${slug}.mp3,audio_320_url.eq.audio/${slug}.mp3`).limit(1);
      if (error || !Array.isArray(owners)) return json({ error: "db_check_failed" }, 500, headers);
      if (owners.length > 0) return json({ error: "slug_in_use" }, 409, headers);
      const write = tigrisCredentials("write");
      if (!write || tigrisMode() === "off") return json({ ok: true, provider: "supabase" }, 200, headers);
      try {
        const del = await tigrisRequest({ method: "DELETE", key: `audio/${slug}.mp3`, credentials: write });
        if (!del.ok && del.status !== 404) return json({ error: "delete_failed" }, 502, headers);
        tigrisExistsCache.delete(`audio/${slug}.mp3`);
        return json({ ok: true, provider: "tigris" }, 200, headers);
      } catch { return json({ error: "delete_failed" }, 502, headers); }
    }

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
      const previewClipOk = await makePreviewClipServer(row.slug);
      return json({ ok: true, provider: "tigris", path: dest, previewClipOk }, 200, headers);
    }

    const kind = payload.kind;
    const slug = payload.slug;
    const size = payload.size;
    const contentType = normalizedAudioContentType(payload.contentType);
    if (
      !isUploadKind(kind) ||
      typeof slug !== "string" ||
      !SLUG_RE.test(slug) ||
      typeof size !== "number" ||
      !Number.isInteger(size) ||
      size < 1 ||
      size > maxUploadBytes(kind) ||
      !contentType ||
      (kind === "preview" && contentType !== "audio/mpeg")
    ) {
      return json({ error: "upload_not_allowed" }, 403, headers);
    }
    if (
      ((kind === "admin" || kind === "preview") && !isAdmin) ||
      (kind === "submission" && !isArtist)
    ) {
      return json({ error: "forbidden" }, 403, headers);
    }
    if (!consumeRate(`${action}:${userId}`, 300, 60 * 60 * 1000)) {
      await logRateLimited(userId);
      return json({ error: "rate_limited" }, 429, headers);
    }
    const path = uploadPath(kind, slug, userId);

    if (action === "upload-url") {
      const credentials = tigrisCredentials("write");
      if (kind === "admin") {
        const guardError = await adminOverwriteGuard(
          slug,
          path,
          payload.trackId,
          mode === "off" ? null : tigrisCredentials("read") || credentials,
        );
        if (guardError) return guardError;
      }
      if (kind === "preview") {
        // provider="supabase" below means: write the clip to the public
        // Supabase "previews" bucket as <slug>-preview.mp3 (011 lets an
        // admin insert/update there) — the same file the preview
        // action's migration fallback serves.
        const guardError = await previewOwnerGuard(slug, payload.trackId);
        if (guardError) return guardError;
      }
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

  if (action === "hls-manifest") {
    // Encrypted HLS playback (migration 037). Same gates and the same
    // mint accounting as "full"; returns the playlist with presigned
    // segment URLs plus the AES-128 key (base64), never the plain mp3.
    const track = payload.track;
    if (!validTrack(track)) {
      return json({ error: "track_not_allowed" }, 403, headers);
    }
    const userError = await verifyUser();
    if (userError) return userError;
    const { data: rows, error: dbError } = await publishedTrack(track);
    if (dbError) return json({ error: "db_check_failed" }, 500, headers);
    if (!rows || rows.length === 0) {
      return json({ error: "track_not_allowed" }, 403, headers);
    }
    const slug = track.replace(/\.mp3$/i, "");
    const readCredentials = tigrisCredentials("read");
    if (!SLUG_RE.test(slug) || tigrisMode() === "off" || !readCredentials) {
      return json({ error: "hls_unavailable" }, 404, headers);
    }
    const { data: keyRow, error: keyError } = await supabase
      .from("audio_keys")
      .select("key_hex")
      .eq("track_id", rows[0].id)
      .maybeSingle();
    if (keyError) return json({ error: "db_check_failed" }, 500, headers);
    if (!keyRow || !/^[0-9a-f]{32}$/.test(String(keyRow.key_hex))) {
      return json({ error: "hls_unavailable" }, 404, headers);
    }
    let playlist: string;
    try {
      const res = await tigrisRequest({
        method: "GET",
        key: `hls/${slug}/index.m3u8`,
        credentials: readCredentials,
      });
      if (!res.ok) return json({ error: "hls_unavailable" }, 404, headers);
      playlist = await res.text();
    } catch {
      return json({ error: "hls_unavailable" }, 404, headers);
    }
    if (
      playlist.length > 65536 || !playlist.startsWith("#EXTM3U") ||
      !playlist.includes(`URI="${HLS_KEY_PLACEHOLDER_URI}"`)
    ) {
      return json({ error: "hls_unavailable" }, 404, headers);
    }
    const out: string[] = [];
    for (const raw of playlist.split("\n")) {
      const line = raw.trim();
      if (line === "") continue;
      if (line.startsWith("#")) {
        out.push(line);
        continue;
      }
      // A segment line: only plain seg-NNN.ts names are ever signed.
      if (!/^seg-\d{3,}\.ts$/.test(line)) {
        return json({ error: "hls_unavailable" }, 404, headers);
      }
      out.push(
        await presignTigrisUrl({
          method: "GET",
          key: `hls/${slug}/${line}`,
          expiresIn: HLS_SEGMENT_EXPIRY_SECONDS,
          credentials: readCredentials,
          query: { "response-cache-control": "private, no-store" },
        }),
      );
    }
    const { data: rateData, error: rateError } = await supabase.rpc(
      "record_audio_mint",
      {
        p_user_id: userId,
        p_track_id: rows[0].id,
        p_file_name: track,
        p_expires_in_seconds: HLS_SEGMENT_EXPIRY_SECONDS,
      },
    );
    if (rateError) return json({ error: "rate_check_failed" }, 500, headers);
    const rateRow = Array.isArray(rateData) ? rateData[0] : null;
    if (!rateRow || rateRow.allowed !== true) {
      await logRateLimited(userId);
      return json({ error: "rate_limited" }, 429, headers);
    }
    const keyBytes = new Uint8Array(
      (keyRow.key_hex as string).match(/../g)!.map((h) => Number.parseInt(h, 16)),
    );
    return json(
      {
        manifest: `${out.join("\n")}\n`,
        key: btoa(String.fromCharCode(...keyBytes)),
        keyUri: HLS_KEY_PLACEHOLDER_URI,
        expiresIn: HLS_SEGMENT_EXPIRY_SECONDS,
        provider: "tigris-hls",
      },
      200,
      headers,
    );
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

  const { data: rows, error: dbError } = await publishedTrack(track);
  if (dbError) return json({ error: "db_check_failed" }, 500, headers);
  if (!rows || rows.length === 0) {
    return json({ error: "track_not_allowed" }, 403, headers);
  }

  // Optional enforcement (HLS_ENFORCE=true): once a track has an encrypted
  // HLS copy, the single-file mp3 mint is refused so the protection cannot
  // be bypassed. Off by default; flip it after HLS playback is proven live.
  if (Deno.env.get("HLS_ENFORCE") === "true") {
    const { data: hlsRow, error: hlsError } = await supabase
      .from("audio_keys")
      .select("track_id")
      .eq("track_id", rows[0].id)
      .maybeSingle();
    if (hlsError) return json({ error: "db_check_failed" }, 500, headers);
    if (hlsRow) return json({ error: "use_hls" }, 409, headers);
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

  // Count only a mint that is about to succeed (migration 025):
  // failed gates/signing above never reach here, and a same-track
  // repeat within 60 s is deduped inside record_audio_mint, which
  // also writes the audio_mint_log audit row. Over the 60/hr cap
  // the signed URL is withheld (429) and nothing is counted.
  const { data: rateData, error: rateError } = await supabase.rpc(
    "record_audio_mint",
    {
      p_user_id: userId,
      p_track_id: rows[0].id,
      p_file_name: track,
      p_expires_in_seconds: expirySeconds,
    },
  );
  if (rateError) {
    return json({ error: "rate_check_failed" }, 500, headers);
  }
  const rateRow = Array.isArray(rateData) ? rateData[0] : null;
  if (!rateRow || rateRow.allowed !== true) {
    await logRateLimited(userId);
    return json({ error: "rate_limited" }, 429, headers);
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

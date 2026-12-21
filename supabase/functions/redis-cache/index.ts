// Nandha Music — redis-cache Edge Function (Deno, Supabase).
//
// WRITE PROXY for the Upstash Redis cache. The browser NEVER holds the
// full-access Upstash REST token (Upstash skill: it is full database
// access, not a scoped client key) — so SET/DEL go through this
// function, which holds the token server-side in env vars. Reads are
// direct browser -> Upstash REST with a READ-ONLY token (see
// src/lib/redisGuard.js).
//
//   POST { op: 'set', key, value, ttlSeconds? }   -> { ok: true }
//   POST { op: 'del', keys: [...] }               -> { ok: true, deleted: n }
//
// Key allowlist (C3/L28 — strict, not a prefix): the ONLY key this
// function will ever write or delete is the exact home-feed key the
// app uses, `nandha:nandha-cache-v1:home` (redisGuard.js REDIS_PREFIX
// + the single cachedFetch guardKey 'home' from Home.jsx). No other
// `nandha:` key is accepted — the old prefix allowlist let anyone
// with the public anon key overwrite the shared home feed (cache
// poisoning) or delete up to 50 keys per request.
// SET values are schema-validated: they must parse as a JSON array of
// track-like objects (the shape useTracks() returns). Anything else
// is rejected with 400, so a forged feed cannot carry arbitrary
// titles, cover URLs, or audio URLs to every visitor.
// PR #19 (N1 / C3 residual): SET/DEL additionally require a verified
// user JWT (role 'authenticated') — anonymous writes are rejected
// with 401. Reads are unaffected: they go direct browser -> Upstash
// with the read-only token and never touch this function.
// Item #14 (G2): DEL additionally requires an ADMIN (user_roles row
// checked server-side via PostgREST with the service_role key) —
// invalidation is an admin operation and only invalidateCatalog()
// calls it. SET stays at the verified-user bar (cache population);
// a non-admin DEL fails closed with 403 'admin_only'.
// DEL tolerates mixed key arrays: the client sends 'home' together
// with dead keys ('tracks', 'search', 'track:<id>') that are never
// SET anywhere (see review M35) — only the home key is deleted, the
// rest are ignored, and the call still returns ok so admin
// invalidation of Home keeps working.
//
// Security notes (same pattern as get-audio-url):
// - UPSTASH_REDIS_REST_URL / UPSTASH_REDIS_REST_TOKEN come from the
//   function's env vars (Supabase dashboard -> Edge Functions ->
//   redis-cache -> Secrets). NEVER hard-coded, NEVER sent to the client.
// - WRITES REQUIRE A VERIFIED USER JWT (PR #19): the gateway's
//   "Verify JWT" must stay ON — it verifies the JWT signature, and
//   isAuthenticatedCaller() below only reads the role claim from that
//   already-verified token (N3: if the toggle were ever off, a forged
//   role claim would pass). The anon key (role 'anon') gets 401.
// - Best-effort per-IP rate limit (30/min) stops casual abuse loops.
// - Value size capped at 1 MB and TTL at 1 day (10 min for non-admin
//   writers, review #3); a failed write is
//   NOT fatal — the app keeps serving from memory/localStorage/source.
//
// STORAGE CAP (free tier, enforced here — 28 Nov 2026): the live INFO
// on this database reports maxmemory 64 MB, policy noeviction — when
// full, Upstash rejects writes with OOM and never evicts anything on
// its own. Our keys self-clean via TTL (600s), so the cap below is a
// safety net, not the normal path: a SET is refused with
// 'storage_full' (507) once used_memory passes 80% of the live
// maxmemory, and the app serves from Supabase instead — no user error,
// no lag (the SET is fire-and-forget). INFO is a free operational
// command (Upstash does not bill it), so the check costs nothing.
// If the check itself errors, the write is allowed (fail open):
// Upstash's own OOM rejection is the backstop, and the app treats a
// failed SET as a plain cache skip.
//
// Deploy (no CLI needed): Supabase dashboard -> Edge Functions ->
// "Create a new function", name `redis-cache`, paste this file, set
// the two UPSTASH_* secrets, Deploy. Leave "Verify JWT" ON (default)
// — the role check below trusts the gateway's signature verification
// (N3); turning it off would let forged JWTs write the home feed.
// DO NOT deploy until the Upstash database + read-only token exist.
// Until then the app works identically with Redis off (guard fallback).
// CODE FIXED, NEEDS DEPLOY — run after this file lands:
//   supabase functions deploy redis-cache

import { serve } from "https://deno.land/std@0.168.0/http/server.ts";

// Production origin only. http://localhost:5173 is allowlisted ONLY
// when the function secret ALLOW_LOCAL_DEV is set to "true" (A4-1).
const ALLOW_LOCAL_DEV = Deno.env.get("ALLOW_LOCAL_DEV") === "true";
const ALLOWED_ORIGINS = new Set(
  ALLOW_LOCAL_DEV
    ? ["https://nandhamusic.pages.dev", "http://localhost:5173"]
    : ["https://nandhamusic.pages.dev"],
);

// The single writable key: REDIS_PREFIX ('nandha:nandha-cache-v1:')
// + guardKey 'home' — the only cachedFetch key the app ever SETs
// (src/pages/Home.jsx:283 via useTracks({ guardKey: 'home' })).
const HOME_KEY = "nandha:nandha-cache-v1:home";
const MAX_VALUE_CHARS = 1_000_000; // 1 MB
const MAX_TTL_SECONDS = 86_400; // 1 day
const DEFAULT_TTL_SECONDS = 600; // 10 min
const MAX_HOME_TRACKS = 500;

// Best-effort per-IP rate limit (in-memory; resets on cold start).
// A4-4 residual: the key is the first x-forwarded-for entry, which a
// caller can spoof. Supabase Edge Functions expose no gateway-provided
// client-IP header, and Deno's remoteAddr here would be the Supabase
// gateway's own internal IP (identical for every request).
const RATE_WINDOW_MS = 60_000;
const RATE_MAX = 30;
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
// Self-contained for dashboard paste deploy (no _shared import).
const isPreviewOrigin = (origin: string): boolean => { try { const u = new URL(origin); return u.protocol === 'https:' && u.hostname.endsWith('.nandhamusic.pages.dev') } catch { return false } }
function corsHeaders(origin: string | null): Record<string, string> {
  const headers: Record<string, string> = {
    "Access-Control-Allow-Headers":
      "authorization, x-client-info, apikey, content-type",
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

// Decode the JWT payload from the Authorization header WITHOUT
// verifying it — the gateway has already verified the signature
// ("Verify JWT" ON); decoding here only reads claims. Anything
// unparseable returns null (fail closed). Shared by the two checks
// below. (Written compactly on purpose: the longhand copy of this
// helper is duplicated across the Edge Functions, and a shared module
// would break the single-file dashboard deploy path — see the header.)
function jwtPayload(req: Request): { role?: unknown; sub?: unknown } | null {
  const [, payloadB64] = (req.headers.get("authorization") ?? "")
    .replace(/^Bearer /, "")
    .split(".");
  if (!payloadB64) return null;
  try {
    return JSON.parse(
      atob(payloadB64.replace(/-/g, "+").replace(/_/g, "/")),
    ) as { role?: unknown; sub?: unknown };
  } catch {
    return null;
  }
}

// Is the caller's JWT a verified user session (role 'authenticated')
// rather than the public anon key (role 'anon')? Same approach as
// get-audio-url's isAuthenticatedCaller. The role claim grants
// nothing by itself — the gateway verified the signature.
function isAuthenticatedCaller(req: Request): boolean {
  return jwtPayload(req)?.role === "authenticated";
}

// SECURITY FIX: isAuthenticatedCaller() / isAdminCaller() read `sub`
// from a DECODED (unverified) token. If the gateway's "Verify JWT" is
// ever off, a forged token carrying the admin's `sub` would pass the
// admin check. Verify the token with Supabase Auth and require its
// user id to equal the decoded `sub`.
async function tokenVerified(req: Request): Promise<boolean> {
  const sub = jwtPayload(req)?.sub;
  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const apiKey = Deno.env.get("SUPABASE_ANON_KEY") ||
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const auth = req.headers.get("authorization") || "";
  if (typeof sub !== "string" || !supabaseUrl || !apiKey || !auth) return false;
  try {
    const res = await fetch(`${supabaseUrl}/auth/v1/user`, {
      headers: { apikey: apiKey, Authorization: auth },
      signal: typeof AbortSignal?.timeout === "function"
        ? AbortSignal.timeout(5_000)
        : undefined,
    });
    if (!res.ok) return false;
    const user = await res.json().catch(() => null);
    return user?.id === sub;
  } catch {
    return false;
  }
}

// Item #14 (G2) — is the caller an ADMIN? DEL is cache invalidation,
// an admin operation (only invalidateCatalog() calls it, after admin
// writes), so DEL requires a user_roles row with role 'admin' for the
// JWT's `sub`. Checked server-side via PostgREST with the
// service_role key (same auto-injected env vars get-audio-url uses);
// the JWT itself carries no admin claim, so it cannot be forged.
// Fail closed on every error: unknown -> not admin. SET deliberately
// stays at the authenticated bar (see the handler comment) because
// the home cache is populated by whoever loads Home first.
async function isAdminCaller(req: Request): Promise<boolean> {
  const sub = jwtPayload(req)?.sub;
  if (typeof sub !== "string" || sub.length === 0) return false;
  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!supabaseUrl || !serviceRoleKey) return false;
  try {
    const res = await fetch(
      `${supabaseUrl}/rest/v1/user_roles?select=user_id&user_id=eq.${
        encodeURIComponent(sub)
      }&role=eq.admin`,
      {
        headers: {
          apikey: serviceRoleKey,
          Authorization: `Bearer ${serviceRoleKey}`,
        },
        signal: typeof AbortSignal?.timeout === "function"
          ? AbortSignal.timeout(5_000)
          : undefined,
      },
    );
    if (!res.ok) return false;
    const rows = await res.json().catch(() => null);
    return Array.isArray(rows) && rows.length > 0;
  } catch {
    return false;
  }
}

// 018 (S1) — is the caller BLOCKED? SET and DEL are writes; a blocked
// account's JWT stays valid until it expires, so the client-side
// sign-in refusal alone does not stop cache writes. Checked
// server-side via PostgREST with the service_role key, mirroring
// isAdminCaller. Fail CLOSED on every error: unknown -> blocked
// (the app treats a failed write as a plain cache skip, so the blast
// radius of a transient lookup failure is a missed write, not a leak).
async function isBlockedCaller(req: Request): Promise<boolean> {
  const sub = jwtPayload(req)?.sub;
  if (typeof sub !== "string" || sub.length === 0) return true;
  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!supabaseUrl || !serviceRoleKey) return true;
  try {
    const res = await fetch(
      `${supabaseUrl}/rest/v1/profiles?select=id&id=eq.${
        encodeURIComponent(sub)
      }&blocked=eq.true`,
      {
        headers: {
          apikey: serviceRoleKey,
          Authorization: `Bearer ${serviceRoleKey}`,
        },
        signal: typeof AbortSignal?.timeout === "function"
          ? AbortSignal.timeout(5_000)
          : undefined,
      },
    );
    if (!res.ok) return true;
    const rows = await res.json().catch(() => null);
    return Array.isArray(rows) && rows.length > 0;
  } catch {
    return true;
  }
}

// M2 (full audit, batch 2): record a rate-limit hit in
// public.security_events (migration 020) — best-effort, raw fetch
// mirroring isAdminCaller above (the function has no supabase-js
// client). A log failure must never change the response: the caller
// still gets its 429. Skipped when the env vars are missing (the
// handler returns server_misconfigured for real work anyway).
async function logRateLimited(ip: string, userId: string | null): Promise<void> {
  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!supabaseUrl || !serviceRoleKey) return;
  try {
    await fetch(`${supabaseUrl}/rest/v1/security_events`, {
      method: "POST",
      headers: {
        apikey: serviceRoleKey,
        Authorization: `Bearer ${serviceRoleKey}`,
        "Content-Type": "application/json",
        Prefer: "return=minimal",
      },
      body: JSON.stringify({
        event_type: "rate_limited",
        function_name: "redis-cache",
        user_id: userId,
        ip_address: ip,
        details: {},
      }),
      signal: typeof AbortSignal?.timeout === "function"
        ? AbortSignal.timeout(5_000)
        : undefined,
    });
  } catch {
    // Best-effort: the 429 is the response either way.
  }
}

async function upstash(
  url: string,
  token: string,
  command: unknown[],
): Promise<{ ok: boolean; detail?: string; result?: unknown }> {
  try {
    // redis-connections skill §5: explicit timeout so a hung Upstash
    // call fails fast (502) instead of hanging the function — the app
    // falls back to memory/localStorage/source on any proxy failure.
    const res = await fetch(url, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(command),
      signal:
        typeof AbortSignal?.timeout === "function"
          ? AbortSignal.timeout(5_000)
          : undefined,
    });
    if (!res.ok) {
      const text = await res.text().catch(() => "");
      return { ok: false, detail: `upstash HTTP ${res.status} ${text}`.slice(0, 200) };
    }
    const data = await res.json().catch(() => null);
    if (data && typeof data === "object" && "error" in data) {
      return { ok: false, detail: String((data as { error: unknown }).error).slice(0, 200) };
    }
    return { ok: true, result: (data as { result?: unknown } | null)?.result };
  } catch (err) {
    return { ok: false, detail: String(err).slice(0, 200) };
  }
}

// Free-tier storage cap: refuse a SET once used_memory passes 80% of
// the live maxmemory (INFO, unbilled). Fail open on any check error.
const STORAGE_CAP_FRACTION = 0.8;

function parseInfoMemory(info: string): { used: number; max: number } | null {
  const used = /used_memory:(\d+)/.exec(info);
  const max = /maxmemory:(\d+)/.exec(info);
  if (!used || !max) return null;
  const u = Number(used[1])


;
  const m = Number(max[1]);
  if (!Number.isFinite(u) || !Number.isFinite(m) || m <= 0) return null;
  return { used: u, max: m };
}

async function storageFull(url: string, token: string): Promise<boolean> {
  const r = await upstash(url, token, ["INFO", "memory"]);
  if (!r.ok || typeof r.result !== "string") return false;
  const mem = parseInfoMemory(r.result);
  if (!mem) return false;
  return mem.used >= mem.max * STORAGE_CAP_FRACTION;
}

// ---------------------------------------------------------------------------
// SET value schema (C3): the home feed is the JSON array useTracks()
// returns — track-like objects from mapTrack (supabaseCatalog.js).
// A value that is not that shape is rejected, so poisoned JSON can
// never reach the home feed. Fields outside the known set are
// rejected; nested values may only be primitives, arrays of
// primitives, or arrays of flat objects (lyrics/synced lines).
// ---------------------------------------------------------------------------
const TRACK_FIELDS = new Set([
  "id", "slug", "dbId", "titleEn", "titleTa", "artistId", "artist",
  "composer", "lyricist", "albumId", "album", "genre", "language",
  "durationSec", "audio128", "audio320", "cover", "coverSmall", "coverOg", "status",
  "plays", "releaseDate", "hookStartSec", "hookDurationSec",
  "description", "storyTa", "storyEn", "storyCredit", "scheduledAt",
  "lyricsTa", "lyricsEn", "syncedLyrics",
]);

function isPrimitive(v: unknown): boolean {
  return v === null || typeof v === "string" || typeof v === "number" ||
    typeof v === "boolean";
}

function isFlatValue(v: unknown, depth: number): boolean {
  if (isPrimitive(v)) return true;
  if (depth > 2 || !Array.isArray(v)) return false;
  return v.every((item) => {
    if (isPrimitive(item)) return true;
    if (item && typeof item === "object" && !Array.isArray(item)) {
      return Object.values(item as Record<string, unknown>)
        .every((leaf) => isPrimitive(leaf));
    }
    return false;
  });
}

function validHomeValue(value: unknown): boolean {
  if (typeof value !== "string") return false;
  let parsed: unknown;
  try {
    parsed = JSON.parse(value);
  } catch {
    return false;
  }
  if (!Array.isArray(parsed) || parsed.length > MAX_HOME_TRACKS) return false;
  return parsed.every((item) => {
    if (!item || typeof item !== "object" || Array.isArray(item)) return false;
    const track = item as Record<string, unknown>;
    // Every track needs an id and a title in at least one language.
    if (typeof track.id !== "string" || track.id.length === 0) return false;
    if (typeof track.titleEn !== "string" && typeof track.titleTa !== "string") {
      return false;
    }
    return Object.entries(track).every(([k, v]) =>
      TRACK_FIELDS.has(k) && isFlatValue(v, 0)
    );
  });
}

// 023 (P0-3): non-admin SETs are verified against the database. Every
// track in the submitted feed must be a PUBLISHED row with the same
// slug and the same titles, so a signed-up user can no longer inject
// fake tracks/titles into the shared Home cache. Fails closed: any DB
// error rejects the write (the app treats that as a cache skip).
// 1.2.7: cover/coverOg/audio128/audio320 are verified too.
// Review #3 (10 Dec 2026): EVERY field a track carries is now checked
// against the value mapTrack (src/lib/catalog/catalogMappers.js) would
// build from the DB row -- artist/album names (artists/albums rows),
// description, story, lyrics (lyrics rows), status, dbId, ids, dates,
// numbers. A present field that differs rejects the write (422).
// Fields the server cannot verify are neutralised instead of trusted:
// `plays` is replaced with the DB count (it changes every few seconds,
// so a strict compare would just fail), storyEn/storyCredit (static
// catalog fallback only, never DB-backed) are reset/removed, and
// storyTa is reset when the DB story is empty (it can only have come
// from that same static fallback). The sanitised value is what gets
// stored. Returns null when the value must be rejected.
// Needs service_role SELECT on artists/albums/lyrics (migration 028).
const TRACK_VERIFY_COLUMNS =
  "id,slug,title_en,title_ta,artist_id,album_id,composer,lyricist,genre," +
  "language,duration_sec,audio_128_url,audio_320_url,cover_url,status,plays," +
  "release_date,hook_start_sec,hook_duration_sec,description,story,scheduled_at";
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type Row = Record<string, unknown>;

async function serviceRest(path: string): Promise<Row[] | null> {
  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!supabaseUrl || !serviceRoleKey) return null;
  const res = await fetch(`${supabaseUrl}/rest/v1/${path}`, {
    headers: {
      apikey: serviceRoleKey,
      Authorization: `Bearer ${serviceRoleKey}`,
    },
    signal: typeof AbortSignal?.timeout === "function"
      ? AbortSignal.timeout(5_000)
      : undefined,
  });
  if (!res.ok) return null;
  const rows = await res.json().catch(() => null);
  return Array.isArray(rows) ? rows as Row[] : null;
}

// Mirrors src/lib/coverUrl.js cardCoverUrl (the mapper's cover).
function cardCover(cover: unknown): string | null {
  if (typeof cover !== "string" || !cover) return null;
  if (!cover.startsWith("/assets/")) return cover;
  if (/\.webp$/i.test(cover)) return cover;
  const m = cover.match(/^(.*)\.(jpe?g|png)$/i);
  return m ? `${m[1]}-800.webp` : cover;
}

// Mirrors src/lib/coverUrl.js smallCoverUrl (400px card variant,
// v1.2.31). Missing here until v1.2.34: mapTrack gained coverSmall
// but TRACK_FIELDS/expected did not, so validHomeValue rejected
// EVERY signed-in Home SET with 400 value_not_allowed — heartbeat
// Redis ping stayed OK while writes silently failed (Sathiya
// DevTools screenshot 16 Dec 2026 20:16 IST).
const SMALL_COVER_VARIANTS: Record<string, string> = {
  "marakka-mudiyuma-cover-800.jpg":
    "/assets/covers/marakka-mudiyuma-cover-400.webp",
  "malaiyoram-veesiya-kaatre-cover-800.jpg":
    "/assets/covers/malaiyoram-veesiya-kaatre-cover-400.webp",
  "vaazhvinil-orumurayenum-1795860725160.webp":
    "/assets/covers/vaazhvinil-orumurayenum-cover-400.webp",
  "vaazhvinil-cover-800.webp":
    "/assets/covers/vaazhvinil-orumurayenum-cover-400.webp",
};
function smallCover(cover: unknown): string | null {
  if (typeof cover !== "string" || !cover) return null;
  for (const [file, variant] of Object.entries(SMALL_COVER_VARIANTS)) {
    if (cover.endsWith(file)) return variant;
  }
  if (!/-v2\.webp$/i.test(cover)) return cover;
  return cover.replace(/-v2\.webp$/i, "-v2-400.webp");
}

// Mirrors shapeLyricsRows in src/lib/catalog/catalogFetch.js (10 Dec
// 2026 version: either row's synced flag counts, lines pair by index
// across both rows, invalid/negative startSec -> null). Must match it
// exactly, or verified Home values would be rejected (422).
function shapeLyrics(rows: Row[]): { ta: string[]; en: string[]; synced: unknown } {
  const byLang: Record<string, Row> = {};
  for (const row of rows) {
    if (row && typeof row === "object") byLang[String(row.lang)] = row;
  }
  const lineText = (l: unknown): string => {
    if (typeof l === "string") return l;
    const text = (l as Row | null)?.text;
    return typeof text === "string" ? text : "";
  };
  const lineStartSec = (l: unknown): number | null => {
    const raw = l && typeof l === "object" ? (l as Row).startSec : null;
    if (raw === null || raw === undefined || raw === "") return null;
    const sec = typeof raw === "number" ? raw : Number(raw);
    return Number.isFinite(sec) && sec >= 0 ? sec : null;
  };
  const toTexts = (row?: Row): string[] =>
    (Array.isArray(row?.lines) ? row!.lines as unknown[] : [])
      .map(lineText).filter(Boolean);
  const ta = toTexts(byLang.ta);
  const en = toTexts(byLang.en);
  let synced: Array<{ t: number | null; ta: string; en: string | null }> | null = null;
  if (byLang.ta?.synced || byLang.en?.synced) {
    const taLines = Array.isArray(byLang.ta?.lines) ? byLang.ta.lines as unknown[] : [];
    const enLines = Array.isArray(byLang.en?.lines) ? byLang.en.lines as unknown[] : [];
    const count = Math.max(taLines.length, enLines.length);
    const lines: Array<{ t: number | null; ta: string; en: string | null }> = [];
    for (let i = 0; i < count; i += 1) {
      const taStart = lineStartSec(taLines[i]);
      lines.push({
        t: taStart === null ? lineStartSec(enLines[i]) : taStart,
        ta: lineText(taLines[i]),
        en: lineText(enLines[i]) || null,
      });
    }
    const kept = lines.filter((l) => l.ta || l.en);
    synced = kept.length > 0 ? kept : null;
  }
  return { ta, en, synced };
}

const sameJson = (a: unknown, b: unknown): boolean =>
  JSON.stringify(a) === JSON.stringify(b);

async function verifiedHomeValue(value: string): Promise<string | null> {
  if (!Deno.env.get("SUPABASE_URL") || !Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")) {
    return null;
  }
  let parsed: Array<Record<string, unknown>>;
  try {
    parsed = JSON.parse(value);
  } catch {
    return null;
  }
  const slugs = [...new Set(parsed.map((t) => String(t.id)))];
  if (slugs.length === 0) return value;
  if (!slugs.every((s) => /^[A-Za-z0-9._-]{1,200}$/.test(s))) return null;
  try {
    const rows = await serviceRest(
      `tracks?select=${TRACK_VERIFY_COLUMNS}&status=eq.published&slug=in.(${
        slugs.map((s) => `"${s}"`).join(",")
      })`,
    );
    if (!rows) return null;
    const bySlug = new Map<string, Row>(rows.map((r) => [String(r.slug), r]));
    if (!slugs.every((s) => bySlug.has(s))) return null;

    const idsOf = (col: string): string[] =>
      [...new Set(rows.map((r) => r[col]).filter((v): v is string =>
        typeof v === "string" && UUID_RE.test(v)
      ))];
    const artistIds = idsOf("artist_id");
    const albumIds = idsOf("album_id");
    const trackIds = idsOf("id");
    const artistName = new Map<string, string>();
    const albumTitle = new Map<string, string>();
    if (artistIds.length > 0) {
      const a = await serviceRest(`artists?select=id,name&id=in.(${artistIds.join(",")})`);
      if (!a) return null;
      for (const r of a) artistName.set(String(r.id), String(r.name || ""));
    }
    if (albumIds.length > 0) {
      const a = await serviceRest(
        `albums?select=id,title_en,title_ta&id=in.(${albumIds.join(",")})`,
      );
      if (!a) return null;
      for (const r of a) {
        albumTitle.set(String(r.id), String(r.title_ta || "") || String(r.title_en || ""));
      }
    }
    const lyricsByTrack = new Map<string, Row[]>();
    const wantsLyrics = parsed.some((t) =>
      "lyricsTa" in t || "lyricsEn" in t || "syncedLyrics" in t
    );
    if (wantsLyrics && trackIds.length > 0) {
      const l = await serviceRest(
        `lyrics?select=track_id,lang,lines,synced&track_id=in.(${trackIds.join(",")})`,
      );
      if (!l) return null;
      for (const r of l) {
        const k = String(r.track_id);
        if (!lyricsByTrack.has(k)) lyricsByTrack.set(k, []);
        lyricsByTrack.get(k)!.push(r);
      }
    }

    const out: Array<Record<string, unknown>> = [];
    for (const t of parsed) {
      const row = bySlug.get(String(t.id))!;
      const lyr = shapeLyrics(lyricsByTrack.get(String(row.id)) ?? []);
      const hasLyrics = lyr.ta.length > 0 || lyr.en.length > 0;
      // The value mapTrack (+ fetchTracks' lyrics attach) builds from
      // this row. Keep in sync with catalogMappers.js mapTrack.
      const expected: Record<string, unknown> = {
        id: row.slug || row.id,
        slug: row.slug || "",
        dbId: row.id,
        titleEn: row.title_en || "",
        titleTa: row.title_ta || "",
        artistId: row.artist_id || null,
        artist: artistName.get(String(row.artist_id)) || "",
        composer: row.composer || "",
        lyricist: row.lyricist || "",
        albumId: row.album_id || null,
        album: albumTitle.get(String(row.album_id)) || "",
        genre: row.genre || "",
        language: row.language || "Tamil",
        durationSec: Number(row.duration_sec) || 0,
        audio128: row.audio_128_url || null,
        audio320: row.audio_320_url || null,
        cover: cardCover(row.cover_url),
        coverSmall: smallCover(cardCover(row.cover_url)),
        coverOg: row.cover_url || null,
        status: row.status || "draft",
        releaseDate: row.release_date || null,
        hookStartSec: row.hook_start_sec ?? 0,
        hookDurationSec: row.hook_duration_sec ?? 30,
        description: row.description || "",
        storyTa: row.story || "",
        scheduledAt: row.scheduled_at || null,
        lyricsTa: hasLyrics ? lyr.ta : [],
        lyricsEn: hasLyrics ? lyr.en : [],
        syncedLyrics: hasLyrics ? lyr.synced : null,
      };
      const clean: Record<string, unknown> = { ...t };
      for (const [k, v] of Object.entries(t)) {
        // Not DB-verifiable: neutralised below, never trusted.
        if (k === "plays" || k === "storyEn" || k === "storyCredit") continue;
        if (k === "storyTa" && !row.story) continue;
        // 1.2.7 compatibility: an absent/null media URL is not a forgery.
        if (v === null && (k === "cover" || k === "coverSmall" || k === "coverOg" ||
          k === "audio128" || k === "audio320")) continue;
        if (!(k in expected) || !sameJson(v, expected[k])) return null;
      }
      if ("plays" in clean) clean.plays = Number(row.plays) || 0;
      if ("storyEn" in clean) clean.storyEn = "";
      delete clean.storyCredit;
      if (!row.story && "storyTa" in clean) clean.storyTa = "";
      out.push(clean);
    }
    return JSON.stringify(out);
  } catch {
    return null;
  }
}

// Exported for tests (supabase/functions/redis-cache/index.test.ts):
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
    // M2: the hit is logged (best-effort) before the 429 is returned.
    // The 429 branch runs before auth, so the actor is the JWT sub
    // when one was sent, null for an anonymous caller.
    const sub = jwtPayload(req)?.sub;
    await logRateLimited(ip, typeof sub === "string" ? sub : null);
    return json({ error: "rate_limited" }, 429, headers);
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return json({ error: "invalid_json" }, 400, headers);
  }
  if (!body || typeof body !== "object") {
    return json({ error: "invalid_body" }, 400, headers);
  }
  const { op } = body as { op?: unknown };
  if (op !== "set" && op !== "del") {
    return json({ error: "op_not_allowed" }, 403, headers);
  }

  // PR #19 (N1 / C3 residual): SET/DEL require a verified user JWT.
  // The gateway ("Verify JWT" ON) verifies the JWT signature; the
  // role claim above only distinguishes a user session (role
  // 'authenticated') from the public anon key (role 'anon'). Guests
  // can still READ the home feed — reads go direct browser -> Upstash
  // with the read-only token and never touch this function — only
  // writes are gated. Anonymous writes fail closed with 401; the app
  // treats a failed write as a plain cache skip (never a crash).
  // Item #14 (G2): DEL additionally requires an admin (see the DEL
  // branch below) — invalidation is an admin operation. SET stays at
  // the verified-user bar on purpose: the home cache is populated by
  // whoever loads Home first, so admin-only SET would stop cache
  // population on ordinary visits. Residual, documented: open
  // self-registration means ANY signed-in user can still write a
  // schema-valid feed. Full closure would need server-side DB
  // verification of SET values (done: 023 + review #3, see
  // verifiedHomeValue; non-admin TTL is capped at 600 s).
  // 018 (S1): both SET and DEL additionally refuse blocked callers
  // (profiles.blocked) — a blocked JWT stays valid until expiry, so
  // the client-side sign-in refusal alone does not stop cache writes.
  if (!Deno.env.get("SUPABASE_URL") || !Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")) {
    return json({ error: "server_misconfigured" }, 500, headers);
  }
  if (!isAuthenticatedCaller(req) || !(await tokenVerified(req))) {
    return json({ error: "unauthorized" }, 401, headers);
  }
  if (await isBlockedCaller(req)) {
    return json({ error: "user_blocked" }, 403, headers);
  }

  const restUrl = Deno.env.get("UPSTASH_REDIS_REST_URL");
  const restToken = Deno.env.get("UPSTASH_REDIS_REST_TOKEN");
  if (!restUrl || !restToken) {
    return json({ error: "server_misconfigured" }, 500, headers);
  }

  if (op === "set") {
    const { key, value, ttlSeconds } = body as {
      key?: unknown;
      value?: unknown;
      ttlSeconds?: unknown;
    };
    // Strict allowlist: only the exact home key (C3).
    if (key !== HOME_KEY) {
      return json({ error: "key_not_allowed" }, 403, headers);
    }
    if (typeof value !== "string" || value.length > MAX_VALUE_CHARS) {
      return json({ error: "value_not_allowed" }, 400, headers);
    }
    if (!validHomeValue(value)) {
      return json({ error: "value_not_allowed" }, 400, headers);
    }
    const adminWrite = await isAdminCaller(req);
    // Review #3: a non-admin value is rebuilt from the verified,
    // sanitised copy (see verifiedHomeValue); the client body is
    // never stored as-is.
    const storedValue = adminWrite ? value : await verifiedHomeValue(value);
    if (storedValue === null) {
      return json({ error: "value_not_verified" }, 422, headers);
    }
    // Review #3: non-admin TTL is capped at the default 10 min, so a
    // first writer after expiry cannot pin a feed for a whole day.
    const maxTtl = adminWrite ? MAX_TTL_SECONDS : DEFAULT_TTL_SECONDS;
    const ttl =
      typeof ttlSeconds === "number" && Number.isFinite(ttlSeconds)
        ? Math.min(Math.max(Math.floor(ttlSeconds), 60), maxTtl)
        : DEFAULT_TTL_SECONDS;
    // Free-tier storage cap: refuse the write (507) instead of letting
    // Upstash OOM — the app treats it as a plain cache skip and serves
    // from Supabase. DEL is never capped (it frees space).
    if (await storageFull(restUrl, restToken)) {
      return json({ error: "storage_full" }, 507, headers);
    }
    // FIX P2-7 (TTL reset): every visitor's SET used to overwrite the
    // key and RESET its TTL, so a stale (or poisoned-then-verified)
    // feed could be kept alive forever. Non-admin writes only populate
    // an EMPTY key (NX); admins (after a catalog write) may overwrite.
    const command = adminWrite
      ? ["SET", key, storedValue, "EX", ttl]
      : ["SET", key, storedValue, "EX", ttl, "NX"];
    const r = await upstash(restUrl, restToken, command);
    if (!r.ok) {
      // Review #14: Upstash error text stays in the function logs.
      console.error("redis-cache: SET failed", r.detail);
      return json({ error: "upstash_failed" }, 502, headers);
    }
    return json({ ok: true }, 200, headers);
  }

  // op === 'del' (L28): only the exact home key is ever deleted.
  // Item #14 (G2): DEL is admin-only. Any signed-in user could
  // previously delete the home key (minor cache-DoS: every DEL forces
  // a DB reload on the next Home visit). The only caller is
  // invalidateCatalog(), which runs after admin writes with the
  // admin's JWT, so gating DEL on user_roles changes no legitimate
  // flow — a non-admin DEL fails closed with 403 and the app treats
  // it as a plain cache skip. Missing Supabase env is a server
  // misconfiguration (500), not a silent pass.
  if (!Deno.env.get("SUPABASE_URL") || !Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")) {
    return json({ error: "server_misconfigured" }, 500, headers);
  }
  if (!(await isAdminCaller(req))) {
    return json({ error: "admin_only" }, 403, headers);
  }
  // The client also sends dead keys ('tracks', 'search', 'track:<id>')
  // that no SET ever creates — those are ignored, not rejected, so
  // invalidateCatalog's mixed ['home', 'tracks', 'search'] call still
  // evicts Home instead of failing outright.
  const { keys } = body as { keys?: unknown };
  if (!Array.isArray(keys) || keys.length === 0 || keys.length > 50) {
    return json({ error: "keys_not_allowed" }, 400, headers);
  }
  if (!keys.every((k) => typeof k === "string")) {
    return json({ error: "keys_not_allowed" }, 400, headers);
  }
  const allowed = [...new Set(keys.filter((k) => k === HOME_KEY))];
  if (allowed.length === 0) {
    return json({ ok: true, deleted: 0 }, 200, headers);
  }
  const r = await upstash(restUrl, restToken, ["DEL", ...allowed]);
  if (!r.ok) {
    // Review #14: Upstash error text stays in the function logs.
    console.error("redis-cache: DEL failed", r.detail);
    return json({ error: "upstash_failed" }, 502, headers);
  }
  return json({ ok: true, deleted: allowed.length }, 200, headers);
}

if (import.meta.main) {
  serve(handleRequest);
}

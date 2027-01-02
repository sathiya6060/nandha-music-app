// Nandha Music — get-audio-url auth tests (PR #20, C2; Task 3, 30 Nov 2026).
//
// Run:  deno test --no-check --allow-env --allow-net supabase/functions/get-audio-url/index.test.ts
// (--no-check: the VM's Deno toolchain fails type-checking on a
// missing npm:@types/node package — pre-existing, unrelated to this
// file. npx -y deno test ... --allow-net is needed because
// index.ts imports the std server module from deno.land and
// supabase-js via jsr:.)
//
// These tests import the REAL handler (handleRequest) — importing the
// module does not start a server (serve() only runs under
// import.meta.main). PostgREST + Storage + Auth Admin are stubbed at
// the fetch boundary, so no network or real Supabase is touched. The
// JWTs here are fake (unsigned), so the Auth stub stands in for
// signature verification: the handler verifies the token server-side
// via auth.getUser(token) and requires the verified user id to equal
// the decoded sub (stubAuthUserMode 'reject'/'mismatch' simulate a
// forged token). That is exactly what these tests pin down: a
// verified user JWT mints, and anything else fails closed with 401
// before any DB or storage work happens — even if the gateway's
// "Verify JWT" toggle were ever off (N3).
//
// Task 3 additions: the 90 s expiry, the per-user Postgres rate
// limit (record_audio_mint RPC stub), and the email-confirmation
// gate for new accounts (Auth Admin getUserById stub).

import {
  assert,
  assertEquals,
} from "https://deno.land/std@0.168.0/testing/asserts.ts";
import { cutMp3Preview, handleRequest, isReleasedRow } from "./index.ts";

const FUNCTION_URL = "https://example.supabase.co/functions/v1/get-audio-url";
const TRACK = "malaiyoram-veesiya-kaatre.mp3";
const SIGNED_URL =
  "https://example.supabase.co/storage/v1/object/sign/audio/audio/malaiyoram-veesiya-kaatre.mp3?token=test";

// One distinct client IP per test (the header is still sent; the old
// per-IP in-memory limit is gone — Task 3 moved the limit to Postgres
// per user, so the IP no longer matters to the handler).
let ipCounter = 0;
function nextIp(): string {
  ipCounter += 1;
  return `203.0.113.${ipCounter}`;
}

function b64url(obj: unknown): string {
  return btoa(JSON.stringify(obj))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

function fakeJwt(role: string): string {
  // sub must be a valid UUID: supabase-js getUserById validates it
  // before any fetch happens.
  return `${b64url({ alg: "none", typ: "JWT" })}.${
    b64url({ role, sub: "11111111-1111-4111-8111-111111111111", exp: 9999999999 })
  }.fakesignature`;
}

function authedHeaders(role = "authenticated"): Record<string, string> {
  return {
    "Authorization": `Bearer ${fakeJwt(role)}`,
    "Content-Type": "application/json",
    "x-forwarded-for": nextIp(),
  };
}

function anonHeaders(): Record<string, string> {
  return {
    "Authorization": `Bearer ${fakeJwt("anon")}`,
    "Content-Type": "application/json",
    "x-forwarded-for": nextIp(),
  };
}

function noAuthHeaders(): Record<string, string> {
  return {
    "Content-Type": "application/json",
    "x-forwarded-for": nextIp(),
  };
}

function post(body: unknown, headers: Record<string, string>): Request {
  return new Request(FUNCTION_URL, {
    method: "POST",
    headers,
    body: JSON.stringify(body),
  });
}

// --- Supabase stub --------------------------------------------------------
// PostgREST tracks query -> one published row (or none, when
// stubFetch is told the track is missing). Storage sign -> a signed
// URL. Auth Admin getUserById -> the stub user (confirmed by
// default). RPC check_audio_mint_rate -> allowed by default. The stub
// records every call so tests can assert the DB/storage were never
// reached for anonymous callers.
// NOTE: postgrest-js reads the body via res.text() and calls
// res.headers.get(), so the stub must return a real Response shape
// (status + headers + text), not just { ok, json }.
let fetchCalls: string[] = [];
let trackExists = true;
// Auth Admin stub user: confirmed + created before the 2026-11-30
// email-confirmation cutoff, so the default mint passes the gate.
let stubEmailConfirmedAt: string | null = "2026-11-01T00:00:00Z";
let stubUserCreatedAt = "2026-11-01T00:00:00Z";
let stubUserCheckFails = false;
// Forged-token simulation for /auth/v1/user (see header).
let stubAuthUserMode: "ok" | "reject" | "mismatch" = "ok";
// Rate-limit stub: allowed, 1 mint this hour, not flagged — unless a
// test overrides it.
let stubRateAllowed = true;
let stubRateCount = 1;
let stubRateFlagged = false;
let stubRateError = false;
// 018 (S1): profiles lookup — the stub user is unblocked by default.
let stubBlocked = false;
let stubProfilesError = false;
let stubRoles: string[] = ["admin"];
let tigrisCalls: Array<{ method: string; url: string; headers: unknown; body: unknown }> = [];
let stubTigrisHeadOk = true;
let stubTigrisSize = 1234;
let stubTigrisMagic = true;
// Overwrite guard: tracks rows that already use the admin slug/key.
let stubSlugOwners: Array<{ id: string }> = [];
// HLS (migration 037): the track's AES key row and the stored playlist.
let stubAudioKeyHex: string | null = null;
let stubPlaylist = "";
const OWNER_TRACK_ID = "33333333-4444-4555-8666-777777777777";

function stubResponse(body: unknown, status = 200): Response {
  const text = JSON.stringify(body);
  return {
    ok: status >= 200 && status < 300,
    status,
    statusText: status === 200 ? "OK" : "Not Found",
    headers: new Headers({ "Content-Type": "application/json" }),
    json: async () => body,
    text: async () => text,
    arrayBuffer: async () => new TextEncoder().encode(text).buffer,
  } as unknown as Response;
}

function stubFetch() {
  fetchCalls = [];
  trackExists = true;
  stubEmailConfirmedAt = "2026-11-01T00:00:00Z";
  stubUserCreatedAt = "2026-11-01T00:00:00Z";
  stubUserCheckFails = false;
  stubAuthUserMode = "ok";
  stubRateAllowed = true;
  stubRateCount = 1;
  stubRateFlagged = false;
  stubRateError = false;
  stubBlocked = false;
  stubProfilesError = false;
  stubRoles = ["admin"];
  tigrisCalls = [];
  stubTigrisHeadOk = true;
  stubTigrisSize = 1234;
  stubTigrisMagic = true;
  stubSlugOwners = [];
  stubAudioKeyHex = null;
  stubPlaylist = "";
  globalThis.fetch = (async (input: string | URL | Request, init: RequestInit = {}) => {
    const url = String(
      typeof input === "string" ? input : input instanceof URL ? input.href : input.url,
    );
    fetchCalls.push(url);
    if (new URL(url).hostname === "nandha-music-audio.t3.tigrisfiles.io") {
      const method = init.method || "GET";
      tigrisCalls.push({ method, url, headers: init.headers, body: init.body });
      if (method === "HEAD") {
        return {
          ok: stubTigrisHeadOk,
          status: stubTigrisHeadOk ? 200 : 404,
          headers: new Headers({
            "content-length": String(stubTigrisSize),
            "content-type": "audio/mpeg",
          }),
          json: async () => ({}),
          text: async () => "",
          arrayBuffer: async () => new ArrayBuffer(0),
        } as unknown as Response;
      }
      if (method === "GET" && url.includes("/hls/") && url.includes("index.m3u8")) {
        return {
          ok: stubPlaylist !== "",
          status: stubPlaylist !== "" ? 200 : 404,
          headers: new Headers({ "content-type": "application/vnd.apple.mpegurl" }),
          json: async () => ({}),
          text: async () => stubPlaylist,
          arrayBuffer: async () => new TextEncoder().encode(stubPlaylist).buffer,
        } as unknown as Response;
      }
      if (method === "GET") {
        const bytes = stubTigrisMagic
          ? new Uint8Array([0x49, 0x44, 0x33, 0x04, 0, 0, 0, 0])
          : new Uint8Array([0x3c, 0x68, 0x74, 0x6d, 0x6c, 0x3e]);
        return {
          ok: true,
          status: 206,
          headers: new Headers({ "content-type": "audio/mpeg" }),
          json: async () => ({}),
          text: async () => "",
          arrayBuffer: async () => bytes.buffer,
        } as unknown as Response;
      }
      return stubResponse({}, method === "DELETE" ? 204 : 200);
    }
    // Server-side token verification (9 Dec 2026 fix): GET /auth/v1/user
    // answers with the sub of the bearer token; no token -> 401.
    if (/\/auth\/v1\/user(\?|$)/.test(url)) {
      const h = new Headers((init as RequestInit | undefined)?.headers ??
        (input instanceof Request ? input.headers : {}));
      const tok = (h.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
      try {
        const claims = JSON.parse(atob(tok.split(".")[1].replace(/-/g, "+").replace(/_/g, "/")));
        if (stubAuthUserMode === "reject") {
          return new Response(JSON.stringify({ msg: "invalid signature" }), { status: 401, headers: { "Content-Type": "application/json" } });
        }
        if (claims?.role === "authenticated" && typeof claims.sub === "string") {
          const id = stubAuthUserMode === "mismatch"
            ? "99999999-8888-4777-8666-555555555555"
            : claims.sub;
          return new Response(JSON.stringify({ id, email: "test@example.com", aud: "authenticated", role: "authenticated" }), { status: 200, headers: { "Content-Type": "application/json" } });
        }
      } catch { /* fall through */ }
      return new Response(JSON.stringify({ msg: "invalid token" }), { status: 401, headers: { "Content-Type": "application/json" } });
    }
    if (url.includes("/auth/v1/admin/users/")) {
      if (stubUserCheckFails) return stubResponse({ msg: "not found" }, 404);
      return stubResponse({
        id: "11111111-1111-4111-8111-111111111111",
        email: "test@example.com",
        email_confirmed_at: stubEmailConfirmedAt,
        created_at: stubUserCreatedAt,
      });
    }
    if (url.includes("/rest/v1/rpc/record_audio_mint")) {
      if (stubRateError) return stubResponse({ message: "db down" }, 500);
      return stubResponse([{
        allowed: stubRateAllowed,
        hour_count: stubRateCount,
        flagged: stubRateFlagged,
      }]);
    }
    if (url.includes("/rest/v1/profiles")) {
      if (stubProfilesError) return stubResponse({ message: "db down" }, 500);
      // maybeSingle() expects a single object, not an array.
      return stubResponse(stubBlocked ? { blocked: true } : { blocked: false });
    }
    if (url.includes("/rest/v1/user_roles")) {
      return stubResponse(stubRoles.map((role) => ({ role })));
    }
    if (url.includes("/rest/v1/audio_keys")) {
      // maybeSingle() on a GET reads a JSON array: [] = no row.
      return stubResponse(
        stubAudioKeyHex === null ? [] : [{ key_hex: stubAudioKeyHex, track_id: "track-id" }],
      );
    }
    if (url.includes("/rest/v1/tracks")) {
      // Overwrite-guard lookup: or=(slug.eq.<slug>,audio_128_url.eq...).
      if (url.includes("slug.eq.")) return stubResponse(stubSlugOwners);
      if (url.includes("slug")) {
        return stubResponse({
          id: "22222222-3333-4444-8555-666666666666",
          slug: "artist-song",
          audio_128_url:
            "audio/submissions/11111111-1111-4111-8111-111111111111/artist-song.mp3",
          audio_320_url:
            "audio/submissions/11111111-1111-4111-8111-111111111111/artist-song.mp3",
        });
      }
      return stubResponse(trackExists ? [{ id: "track-id" }] : []);
    }
    if (url.includes("/rest/v1/security_events")) {
      // M2 (batch 2): the rate-limit log insert — 201, like a real insert.
      return stubResponse([{}], 201);
    }
    if (url.includes("/storage/v1/object/sign/")) {
      return stubResponse({
        signedURL: `/object/sign/audio/audio/${TRACK}?token=test`,
      });
    }
    return stubResponse({}, 404);
  }) as typeof fetch;
}

function setupEnv() {
  Deno.env.set("SUPABASE_URL", "https://example.supabase.co");
  Deno.env.set("SUPABASE_SERVICE_ROLE_KEY", "test-service-role-key");
  for (
    const name of [
      "TIGRIS_AUDIO_MODE",
      "TIGRIS_ACCESS_KEY_ID",
      "TIGRIS_SECRET_ACCESS_KEY",
      "TIGRIS_READ_ACCESS_KEY_ID",
      "TIGRIS_READ_SECRET_ACCESS_KEY",
      "TIGRIS_WRITE_ACCESS_KEY_ID",
      "TIGRIS_WRITE_SECRET_ACCESS_KEY",
    ]
  ) Deno.env.delete(name);
}

function setupTigrisEnv() {
  Deno.env.set("TIGRIS_READ_ACCESS_KEY_ID", "test-read-key");
  Deno.env.set("TIGRIS_READ_SECRET_ACCESS_KEY", "test-read-secret");
  Deno.env.set("TIGRIS_WRITE_ACCESS_KEY_ID", "test-write-key");
  Deno.env.set("TIGRIS_WRITE_SECRET_ACCESS_KEY", "test-write-secret");
}

Deno.test("anon mint (no Authorization) is rejected with 401 and never touches the DB", async () => {
  setupEnv();
  stubFetch();
  const res = await handleRequest(post({ track: TRACK }, noAuthHeaders()));
  assertEquals(res.status, 401);
  assertEquals((await res.json() as { error: string }).error, "unauthorized");
  assertEquals(fetchCalls.length, 0);
});

Deno.test("anon-key JWT (role 'anon') mint is rejected with 401", async () => {
  setupEnv();
  stubFetch();
  const res = await handleRequest(post({ track: TRACK }, anonHeaders()));
  assertEquals(res.status, 401);
  assertEquals((await res.json() as { error: string }).error, "unauthorized");
  assertEquals(fetchCalls.length, 0);
});

Deno.test("malformed Authorization token mint is rejected with 401", async () => {
  setupEnv();
  stubFetch();
  const res = await handleRequest(post({ track: TRACK }, {
    "Authorization": "Bearer not-a-jwt",
    "Content-Type": "application/json",
    "x-forwarded-for": nextIp(),
  }));
  assertEquals(res.status, 401);
  assertEquals(fetchCalls.length, 0);
});

Deno.test("forged authenticated token (Auth rejects signature) mint is 401, no DB/storage work", async () => {
  setupEnv();
  stubFetch();
  stubAuthUserMode = "reject";
  const res = await handleRequest(post({ track: TRACK }, authedHeaders()));
  assertEquals(res.status, 401);
  assertEquals((await res.json() as { error: string }).error, "unauthorized");
  assert(!fetchCalls.some((u) => u.includes("/rest/v1/tracks")));
  assert(!fetchCalls.some((u) => u.includes("/storage/v1/object/sign/")));
  assertEquals(tigrisCalls.length, 0);
});

Deno.test("token whose verified user id differs from decoded sub is 401 (forged sub)", async () => {
  setupEnv();
  stubFetch();
  stubAuthUserMode = "mismatch";
  const res = await handleRequest(post({ track: TRACK }, authedHeaders()));
  assertEquals(res.status, 401);
  await res.text();
  assert(!fetchCalls.some((u) => u.includes("/storage/v1/object/sign/")));
});

Deno.test("forged token cannot mint an admin upload URL either", async () => {
  setupEnv();
  stubFetch();
  stubAuthUserMode = "reject";
  const res = await handleRequest(post(
    { action: "upload-url", kind: "admin", slug: "artist-song", size: 1234, contentType: "audio/mpeg" },
    authedHeaders(),
  ));
  assertEquals(res.status, 401);
  await res.text();
  assertEquals(tigrisCalls.length, 0);
});

Deno.test("authenticated mint for a published track succeeds with a 60s URL", async () => {
  setupEnv();
  stubFetch();
  const res = await handleRequest(post({ track: TRACK }, authedHeaders()));
  assertEquals(res.status, 200);
  const body = await res.json() as { url: string; expiresIn: number };
  assertEquals(body.url, SIGNED_URL);
  assertEquals(body.expiresIn, 60);
  assert(fetchCalls.some((u) => u.includes("/rest/v1/tracks")));
  assert(fetchCalls.some((u) => u.includes("/storage/v1/object/sign/")));
  // Task 3: the mint checks the per-user rate limit and logs the mint.
  assert(fetchCalls.some((u) => u.includes("/rest/v1/rpc/record_audio_mint")));
});

Deno.test("authenticated mint for a missing/draft track is still rejected with 403", async () => {
  setupEnv();
  stubFetch();
  trackExists = false;
  const res = await handleRequest(post({ track: TRACK }, authedHeaders()));
  assertEquals(res.status, 403);
  assertEquals((await res.json() as { error: string }).error, "track_not_allowed");
});

Deno.test("OPTIONS preflight stays unauthenticated by design (A4-3)", async () => {
  const res = await handleRequest(
    new Request(FUNCTION_URL, { method: "OPTIONS", headers: noAuthHeaders() }),
  );
  assertEquals(res.status, 200);
});

// --- Task 3: email-confirmation gate --------------------------------------
Deno.test("unconfirmed NEW account (created after the cutoff) is rejected with 403 email_not_confirmed", async () => {
  setupEnv();
  stubFetch();
  stubEmailConfirmedAt = null;
  stubUserCreatedAt = "2026-12-01T00:00:00Z";
  const res = await handleRequest(post({ track: TRACK }, authedHeaders()));
  assertEquals(res.status, 403);
  assertEquals((await res.json() as { error: string }).error, "email_not_confirmed");
  // Never reaches the rate check, the track gate or storage.
  assert(!fetchCalls.some((u) => u.includes("/rest/v1/rpc/")));
  assert(!fetchCalls.some((u) => u.includes("/rest/v1/tracks")));
  assert(!fetchCalls.some((u) => u.includes("/storage/v1/object/sign/")));
});

Deno.test("unconfirmed OLD account (created before the cutoff) is grandfathered and mints", async () => {
  setupEnv();
  stubFetch();
  stubEmailConfirmedAt = null;
  stubUserCreatedAt = "2026-11-01T00:00:00Z";
  const res = await handleRequest(post({ track: TRACK }, authedHeaders()));
  assertEquals(res.status, 200);
  assertEquals((await res.json() as { expiresIn: number }).expiresIn, 60);
});

Deno.test("user lookup failure fails closed with 500", async () => {
  setupEnv();
  stubFetch();
  stubUserCheckFails = true;
  const res = await handleRequest(post({ track: TRACK }, authedHeaders()));
  assertEquals(res.status, 401);
  assertEquals((await res.json() as { error: string }).error, "unauthorized");
});

// --- 018 (S1): blocked users cannot mint ----------------------------------
Deno.test("blocked user is rejected with 403 user_blocked and never mints", async () => {
  setupEnv();
  stubFetch();
  stubBlocked = true;
  const res = await handleRequest(post({ track: TRACK }, authedHeaders()));
  assertEquals(res.status, 403);
  assertEquals((await res.json() as { error: string }).error, "user_blocked");
  // Never reaches the rate check, the track gate, storage or the log.
  assert(!fetchCalls.some((u) => u.includes("/rest/v1/rpc/")));
  assert(!fetchCalls.some((u) => u.includes("/rest/v1/tracks")));
  assert(!fetchCalls.some((u) => u.includes("/storage/v1/object/sign/")));
  assert(!fetchCalls.some((u) => u.includes("/rest/v1/audio_mint_log")));
});

Deno.test("profiles lookup failure fails closed with 500 server_error", async () => {
  setupEnv();
  stubFetch();
  stubProfilesError = true;
  const res = await handleRequest(post({ track: TRACK }, authedHeaders()));
  assertEquals(res.status, 500);
  assertEquals((await res.json() as { error: string }).error, "server_error");
  assert(!fetchCalls.some((u) => u.includes("/storage/v1/object/sign/")));
});

// --- Task 3: per-user rate limit ------------------------------------------
Deno.test("61st mint in the hour is rejected with 429 rate_limited", async () => {
  setupEnv();
  stubFetch();
  stubRateAllowed = false;
  stubRateCount = 61;
  const res = await handleRequest(post({ track: TRACK }, authedHeaders()));
  assertEquals(res.status, 429);
  assertEquals((await res.json() as { error: string }).error, "rate_limited");
  // M2 (batch 2): the rate-limit hit is logged in security_events.
  assert(fetchCalls.some((u) => u.includes("/rest/v1/security_events")));
});

Deno.test("flagged user (over 200/hr) is also rejected with 429", async () => {
  setupEnv();
  stubFetch();
  stubRateAllowed = false;
  stubRateCount = 201;
  stubRateFlagged = true;
  const res = await handleRequest(post({ track: TRACK }, authedHeaders()));
  assertEquals(res.status, 429);
  assertEquals((await res.json() as { error: string }).error, "rate_limited");
});

Deno.test("rate-check failure fails closed with 500", async () => {
  setupEnv();
  stubFetch();
  stubRateError = true;
  const res = await handleRequest(post({ track: TRACK }, authedHeaders()));
  assertEquals(res.status, 500);
  assertEquals((await res.json() as { error: string }).error, "rate_check_failed");
});

Deno.test("failed track gate does not count toward the mint limit", async () => {
  setupEnv();
  stubFetch();
  trackExists = false;
  const res = await handleRequest(post({ track: TRACK }, authedHeaders()));
  assertEquals(res.status, 403);
  assert(!fetchCalls.some((u) => u.includes("/rest/v1/rpc/record_audio_mint")));
});

// --- Tigris private audio -------------------------------------------------
Deno.test("guest preview signs only the preview object for 30s", async () => {
  setupEnv();
  setupTigrisEnv();
  stubFetch();
  const res = await handleRequest(
    post({ action: "preview", track: TRACK }, anonHeaders()),
  );
  assertEquals(res.status, 200);
  const body = await res.json() as {
    url: string;
    expiresIn: number;
    provider: string;
  };
  assertEquals(body.provider, "tigris");
  assertEquals(body.expiresIn, 30);
  assert(body.url.startsWith(
    "https://nandha-music-audio.t3.tigrisfiles.io/previews/malaiyoram-veesiya-kaatre-preview.mp3?",
  ));
  assert(body.url.includes("X-Amz-Expires=30"));
  assert(body.url.includes("response-cache-control=private%2C%20no-store"));
  assert(!body.url.includes("/audio/malaiyoram-veesiya-kaatre.mp3"));
  assertEquals(tigrisCalls[0].method, "HEAD");
  assert(tigrisCalls[0].url.includes("/previews/"));
});

Deno.test("guest preview for missing/draft track is rejected", async () => {
  setupEnv();
  setupTigrisEnv();
  stubFetch();
  trackExists = false;
  const res = await handleRequest(
    post({ action: "preview", track: TRACK }, anonHeaders()),
  );
  assertEquals(res.status, 403);
  assertEquals(tigrisCalls.length, 0);
});

Deno.test("authenticated full mint signs Tigris audio for 60s, not Supabase", async () => {
  setupEnv();
  setupTigrisEnv();
  stubFetch();
  const res = await handleRequest(
    post({ action: "full", track: TRACK }, authedHeaders()),
  );
  assertEquals(res.status, 200);
  const body = await res.json() as {
    url: string;
    expiresIn: number;
    provider: string;
  };
  assertEquals(body.provider, "tigris");
  assertEquals(body.expiresIn, 60);
  assert(body.url.startsWith(
    "https://nandha-music-audio.t3.tigrisfiles.io/audio/malaiyoram-veesiya-kaatre.mp3?",
  ));
  assert(body.url.includes("X-Amz-Expires=60"));
  assert(!fetchCalls.some((u) => u.includes("/storage/v1/object/sign/")));
  assert(fetchCalls.some((u) => u.includes("/rest/v1/rpc/record_audio_mint")));
});

Deno.test("required Tigris mode fails closed instead of Supabase fallback", async () => {
  setupEnv();
  setupTigrisEnv();
  Deno.env.set("TIGRIS_AUDIO_MODE", "required");
  stubFetch();
  stubTigrisHeadOk = false;
  const res = await handleRequest(
    post({ action: "full", track: TRACK }, authedHeaders()),
  );
  assertEquals(res.status, 503);
  assert(!fetchCalls.some((u) => u.includes("/storage/v1/object/sign/")));
});

Deno.test("admin upload-url signs exact key, size and content type", async () => {
  setupEnv();
  setupTigrisEnv();
  stubFetch();
  // A brand-new key: no tracks row and no Tigris object yet.
  stubTigrisHeadOk = false;
  const res = await handleRequest(post({
    action: "upload-url",
    kind: "admin",
    slug: "new-song",
    size: 1234,
    contentType: "audio/mpeg",
  }, authedHeaders()));
  assertEquals(res.status, 200);
  const body = await res.json() as {
    provider: string;
    path: string;
    url: string;
    expiresIn: number;
  };
  assertEquals(body.provider, "tigris");
  assertEquals(body.path, "audio/new-song.mp3");
  assertEquals(body.expiresIn, 180);
  assert(body.url.includes("X-Amz-Expires=180"));
  assert(body.url.includes("content-length%3Bcontent-type%3Bhost"));
});

Deno.test("non-admin cannot mint an admin upload URL", async () => {
  setupEnv();
  setupTigrisEnv();
  stubFetch();
  stubRoles = ["listener"];
  const res = await handleRequest(post({
    action: "upload-url",
    kind: "admin",
    slug: "new-song",
    size: 1234,
    contentType: "audio/mpeg",
  }, authedHeaders()));
  assertEquals(res.status, 403);
});

Deno.test("artist submission upload key is derived from JWT user id", async () => {
  setupEnv();
  setupTigrisEnv();
  stubFetch();
  stubRoles = ["artist"];
  const res = await handleRequest(post({
    action: "upload-url",
    kind: "submission",
    slug: "artist-song",
    size: 1234,
    contentType: "audio/mpeg",
  }, authedHeaders()));
  assertEquals(res.status, 200);
  const body = await res.json() as { path: string };
  assertEquals(
    body.path,
    "audio/submissions/11111111-1111-4111-8111-111111111111/artist-song.mp3",
  );
});

Deno.test("upload-url rejects oversize, bad type and bad slug", async () => {
  setupEnv();
  setupTigrisEnv();
  stubFetch();
  for (
    const payload of [
      { size: 26 * 1024 * 1024, slug: "new-song", contentType: "audio/mpeg" },
      { size: 1234, slug: "../new-song", contentType: "audio/mpeg" },
      { size: 1234, slug: "new-song", contentType: "text/html" },
    ]
  ) {
    const res = await handleRequest(post({
      action: "upload-url",
      kind: "admin",
      ...payload,
    }, authedHeaders()));
    assertEquals(res.status, 403);
  }
});

Deno.test("verify-upload checks size and MP3 magic", async () => {
  setupEnv();
  setupTigrisEnv();
  stubFetch();
  const res = await handleRequest(post({
    action: "verify-upload",
    kind: "admin",
    slug: "new-song",
    size: 1234,
    contentType: "audio/mpeg",
  }, authedHeaders()));
  assertEquals(res.status, 200);
  assertEquals(tigrisCalls.map((call) => call.method), ["HEAD", "GET"]);
});

Deno.test("verify-upload deletes invalid MP3 content", async () => {
  setupEnv();
  setupTigrisEnv();
  stubFetch();
  stubTigrisMagic = false;
  const res = await handleRequest(post({
    action: "verify-upload",
    kind: "admin",
    slug: "new-song",
    size: 1234,
    contentType: "audio/mpeg",
  }, authedHeaders()));
  assertEquals(res.status, 422);
  assertEquals(tigrisCalls.map((call) => call.method), ["HEAD", "GET", "DELETE"]);
});

Deno.test("admin move-submission copies then deletes inside Tigris", async () => {
  setupEnv();
  setupTigrisEnv();
  stubFetch();
  const res = await handleRequest(post({
    action: "move-submission",
    trackId: "22222222-3333-4444-8555-666666666666",
  }, authedHeaders()));
  assertEquals(res.status, 200);
  const body = await res.json() as { provider: string; path: string };
  assertEquals(body.provider, "tigris");
  assertEquals(body.path, "audio/artist-song.mp3");
  // + HEAD: make-preview checks for an existing guest clip after move.
  assertEquals(tigrisCalls.map((call) => call.method), ["HEAD", "PUT", "DELETE", "HEAD"]);
});

// --- Encrypted HLS playback (13 Dec 2026, migration 037) -------------------

const HLS_KEY_HEX = "00112233445566778899aabbccddeeff";
const HLS_PLAYLIST = [
  "#EXTM3U",
  "#EXT-X-VERSION:3",
  "#EXT-X-TARGETDURATION:6",
  "#EXT-X-MEDIA-SEQUENCE:0",
  "#EXT-X-PLAYLIST-TYPE:VOD",
  `#EXT-X-KEY:METHOD=AES-128,URI="hls-key://track",IV=0x${"ab".repeat(16)}`,
  "#EXTINF:6.0,",
  "seg-000.ts",
  "#EXTINF:3.0,",
  "seg-001.ts",
  "#EXT-X-ENDLIST",
  "",
].join("\n");

Deno.test("hls-manifest returns signed segments + the key, counts the mint, never the plain mp3", async () => {
  setupEnv();
  setupTigrisEnv();
  stubFetch();
  stubAudioKeyHex = HLS_KEY_HEX;
  stubPlaylist = HLS_PLAYLIST;
  const res = await handleRequest(post({ action: "hls-manifest", track: "artist-song.mp3" }, authedHeaders()));
  assertEquals(res.status, 200);
  const body = await res.json() as { manifest: string; key: string; keyUri: string; provider: string };
  assertEquals(body.provider, "tigris-hls");
  assertEquals(body.keyUri, "hls-key://track");
  const keyBytes = Uint8Array.from(atob(body.key), (c) => c.charCodeAt(0));
  assertEquals(keyBytes.length, 16);
  assertEquals(keyBytes[0], 0x00);
  assertEquals(keyBytes[15], 0xff);
  const lines = body.manifest.split("\n").filter((l) => l !== "");
  const segmentLines = lines.filter((l) => !l.startsWith("#"));
  assertEquals(segmentLines.length, 2);
  for (const l of segmentLines) {
    assert(l.startsWith("https://nandha-music-audio.t3.tigrisfiles.io/hls/artist-song/seg-00"));
    assert(l.includes("X-Amz-Signature="));
    assert(l.includes("X-Amz-Expires=1200"));
  }
  assert(!body.manifest.includes("audio/artist-song.mp3"));
  assert(!body.manifest.includes(HLS_KEY_HEX));
  assert(fetchCalls.some((u) => u.includes("/rest/v1/rpc/record_audio_mint")));
});

Deno.test("hls-manifest is 404 hls_unavailable (and uncounted) when the track has no key row", async () => {
  setupEnv();
  setupTigrisEnv();
  stubFetch();
  stubPlaylist = HLS_PLAYLIST;
  const res = await handleRequest(post({ action: "hls-manifest", track: "artist-song.mp3" }, authedHeaders()));
  assertEquals(res.status, 404);
  assertEquals((await res.json() as { error: string }).error, "hls_unavailable");
  assert(!fetchCalls.some((u) => u.includes("/rest/v1/rpc/record_audio_mint")));
});

Deno.test("hls-manifest rejects anonymous callers and unpublished tracks", async () => {
  setupEnv();
  setupTigrisEnv();
  stubFetch();
  stubAudioKeyHex = HLS_KEY_HEX;
  stubPlaylist = HLS_PLAYLIST;
  const anon = await handleRequest(post({ action: "hls-manifest", track: "artist-song.mp3" }, noAuthHeaders()));
  assertEquals(anon.status, 401);
  trackExists = false;
  const missing = await handleRequest(post({ action: "hls-manifest", track: "artist-song.mp3" }, authedHeaders()));
  assertEquals(missing.status, 403);
});

Deno.test("hls-manifest refuses a playlist with a non-segment line (no path escape)", async () => {
  setupEnv();
  setupTigrisEnv();
  stubFetch();
  stubAudioKeyHex = HLS_KEY_HEX;
  stubPlaylist = HLS_PLAYLIST.replace("seg-001.ts", "../audio/other.mp3");
  const res = await handleRequest(post({ action: "hls-manifest", track: "artist-song.mp3" }, authedHeaders()));
  assertEquals(res.status, 404);
});

Deno.test("hls-manifest honours the mint limit (429) without leaking the key", async () => {
  setupEnv();
  setupTigrisEnv();
  stubFetch();
  stubAudioKeyHex = HLS_KEY_HEX;
  stubPlaylist = HLS_PLAYLIST;
  stubRateAllowed = false;
  const res = await handleRequest(post({ action: "hls-manifest", track: "artist-song.mp3" }, authedHeaders()));
  assertEquals(res.status, 429);
  const text = await res.text();
  assert(!text.includes("key\":"));
});

Deno.test("HLS_ENFORCE=true refuses the plain mp3 mint for an HLS-protected track", async () => {
  setupEnv();
  setupTigrisEnv();
  stubFetch();
  stubAudioKeyHex = HLS_KEY_HEX;
  Deno.env.set("HLS_ENFORCE", "true");
  try {
    const res = await handleRequest(post({ action: "full", track: TRACK }, authedHeaders()));
    assertEquals(res.status, 409);
    assertEquals((await res.json() as { error: string }).error, "use_hls");
    assert(!fetchCalls.some((u) => u.includes("/rest/v1/rpc/record_audio_mint")));
  } finally {
    Deno.env.delete("HLS_ENFORCE");
  }
  // Flag off again: the same track mints normally.
  stubFetch();
  stubAudioKeyHex = HLS_KEY_HEX;
  const ok = await handleRequest(post({ action: "full", track: TRACK }, authedHeaders()));
  assertEquals(ok.status, 200);
});

// --- Failed-submit orphan cleanup (13 Dec 2026) --------------------------

Deno.test("artist delete-submission-orphan removes only the caller's own unreferenced object", async () => {
  setupEnv();
  setupTigrisEnv();
  stubFetch();
  stubRoles = ["artist"];
  trackExists = false;
  const res = await handleRequest(post({ action: "delete-submission-orphan", slug: "artist-song" }, authedHeaders()));
  assertEquals(res.status, 200);
  const body = await res.json() as { provider: string; path: string };
  assertEquals(body.provider, "tigris");
  assertEquals(body.path, "audio/submissions/11111111-1111-4111-8111-111111111111/artist-song.mp3");
  assertEquals(tigrisCalls.map((c) => c.method), ["DELETE"]);
});

Deno.test("delete-submission-orphan refuses 409 when a track references the object", async () => {
  setupEnv();
  setupTigrisEnv();
  stubFetch();
  stubRoles = ["artist"];
  trackExists = true;
  const res = await handleRequest(post({ action: "delete-submission-orphan", slug: "artist-song" }, authedHeaders()));
  assertEquals(res.status, 409);
  assertEquals(tigrisCalls.length, 0);
});

Deno.test("delete-submission-orphan is forbidden for plain listeners and rejects bad slugs", async () => {
  setupEnv();
  setupTigrisEnv();
  stubFetch();
  stubRoles = [];
  const listener = await handleRequest(post({ action: "delete-submission-orphan", slug: "artist-song" }, authedHeaders()));
  assertEquals(listener.status, 403);
  stubRoles = ["artist"];
  const bad = await handleRequest(post({ action: "delete-submission-orphan", slug: "../other/evil" }, authedHeaders()));
  assertEquals(bad.status, 403);
  assertEquals(tigrisCalls.length, 0);
});

// --- Admin overwrite guard (10 Dec 2026) ----------------------------------
function adminUploadUrl(extra: Record<string, unknown> = {}): Request {
  return post({
    action: "upload-url",
    kind: "admin",
    slug: "new-song",
    size: 1234,
    contentType: "audio/mpeg",
    ...extra,
  }, authedHeaders());
}

function adminProxyUpload(trackId?: string): Request {
  const bytes = new Uint8Array([0x49, 0x44, 0x33, 0x04, 0, 0, 0, 0]);
  const headers: Record<string, string> = {
    ...authedHeaders(),
    "Content-Type": "audio/mpeg",
    "x-nandha-upload-kind": "admin",
    "x-nandha-upload-slug": "new-song",
    "x-nandha-upload-size": String(bytes.byteLength),
  };
  if (trackId) headers["x-nandha-upload-track"] = trackId;
  return new Request(FUNCTION_URL, { method: "POST", headers, body: bytes as BodyInit });
}

Deno.test("admin upload-url for a CREATE is refused 409 slug_in_use when a track uses the slug", async () => {
  setupEnv();
  setupTigrisEnv();
  stubFetch();
  stubSlugOwners = [{ id: OWNER_TRACK_ID }];
  const res = await handleRequest(adminUploadUrl());
  assertEquals(res.status, 409);
  assertEquals((await res.json() as { error: string }).error, "slug_in_use");
  assert(fetchCalls.some((u) => u.includes("/rest/v1/tracks") && u.includes("slug.eq.new-song")));
});

Deno.test("admin upload-url with a different trackId is still refused 409", async () => {
  setupEnv();
  setupTigrisEnv();
  stubFetch();
  stubSlugOwners = [{ id: OWNER_TRACK_ID }];
  const res = await handleRequest(
    adminUploadUrl({ trackId: "44444444-5555-4666-8777-888888888888" }),
  );
  assertEquals(res.status, 409);
});

Deno.test("admin upload-url is allowed for the owning trackId (edit flow)", async () => {
  setupEnv();
  setupTigrisEnv();
  stubFetch();
  stubSlugOwners = [{ id: OWNER_TRACK_ID }];
  const res = await handleRequest(adminUploadUrl({ trackId: OWNER_TRACK_ID }));
  assertEquals(res.status, 200);
  const body = await res.json() as { provider: string; path: string };
  assertEquals(body.provider, "tigris");
  assertEquals(body.path, "audio/new-song.mp3");
});

Deno.test("admin upload-url refuses an existing Tigris object no track owns", async () => {
  setupEnv();
  setupTigrisEnv();
  stubFetch();
  stubSlugOwners = [];
  stubTigrisHeadOk = true;
  const res = await handleRequest(adminUploadUrl());
  assertEquals(res.status, 409);
  assertEquals((await res.json() as { error: string }).error, "slug_in_use");
  assertEquals(tigrisCalls.map((call) => call.method), ["HEAD"]);
});

Deno.test("admin upload-url rejects a malformed trackId", async () => {
  setupEnv();
  setupTigrisEnv();
  stubFetch();
  const res = await handleRequest(adminUploadUrl({ trackId: "not-a-uuid" }));
  assertEquals(res.status, 403);
  assertEquals((await res.json() as { error: string }).error, "upload_not_allowed");
});

Deno.test("admin upload proxy refuses slug_in_use without the owning track header", async () => {
  setupEnv();
  setupTigrisEnv();
  stubFetch();
  stubSlugOwners = [{ id: OWNER_TRACK_ID }];
  const res = await handleRequest(adminProxyUpload());
  assertEquals(res.status, 409);
  assertEquals((await res.json() as { error: string }).error, "slug_in_use");
  assert(!tigrisCalls.some((call) => call.method === "PUT"));
});

Deno.test("admin upload proxy writes for the owning track header", async () => {
  setupEnv();
  setupTigrisEnv();
  stubFetch();
  stubSlugOwners = [{ id: OWNER_TRACK_ID }];
  const res = await handleRequest(adminProxyUpload(OWNER_TRACK_ID));
  assertEquals(res.status, 200);
  assertEquals((await res.json() as { path: string }).path, "audio/new-song.mp3");
  assertEquals(tigrisCalls.map((call) => call.method), ["PUT"]);
});

// --- Guest preview clip upload (P1-3, 10 Dec 2026) ------------------------
// The admin browser cuts a 5 s MP3 clip and uploads it with kind
// "preview" to previews/<slug>-preview.mp3 — the exact key the
// "preview" action signs. Admin only, <= 1 MB, audio/mpeg, MP3 magic,
// and only for an existing track (by id) whose slug is in the key. The
// tracks stub answers an id lookup with the "artist-song" row below.
const PREVIEW_TRACK_ID = "22222222-3333-4444-8555-666666666666";

function previewUploadUrl(extra: Record<string, unknown> = {}): Request {
  return post({
    action: "upload-url",
    kind: "preview",
    slug: "artist-song",
    size: 4096,
    contentType: "audio/mpeg",
    trackId: PREVIEW_TRACK_ID,
    ...extra,
  }, authedHeaders());
}

function previewProxyUpload(
  options: { bytes?: Uint8Array; trackId?: string | null; slug?: string; size?: number } = {},
): Request {
  const bytes = options.bytes ?? new Uint8Array([0xff, 0xfb, 0x90, 0x64, 0, 0, 0, 0]);
  const headers: Record<string, string> = {
    ...authedHeaders(),
    "Content-Type": "audio/mpeg",
    "x-nandha-upload-kind": "preview",
    "x-nandha-upload-slug": options.slug ?? "artist-song",
    "x-nandha-upload-size": String(options.size ?? bytes.byteLength),
  };
  const trackId = options.trackId === undefined ? PREVIEW_TRACK_ID : options.trackId;
  if (trackId) headers["x-nandha-upload-track"] = trackId;
  return new Request(FUNCTION_URL, { method: "POST", headers, body: bytes as BodyInit });
}

Deno.test("preview upload-url signs exactly previews/<slug>-preview.mp3 for an admin", async () => {
  setupEnv();
  setupTigrisEnv();
  stubFetch();
  const res = await handleRequest(previewUploadUrl());
  assertEquals(res.status, 200);
  const body = await res.json() as { provider: string; path: string; url: string };
  assertEquals(body.provider, "tigris");
  assertEquals(body.path, "previews/artist-song-preview.mp3");
  assert(body.url.startsWith(
    "https://nandha-music-audio.t3.tigrisfiles.io/previews/artist-song-preview.mp3?",
  ));
  assert(body.url.includes("content-length%3Bcontent-type%3Bhost"));
  // Never touches the full-audio key.
  assert(!body.url.includes("/audio/"));
});

Deno.test("preview upload-url falls back to the Supabase previews path when Tigris is off", async () => {
  setupEnv();
  stubFetch();
  const res = await handleRequest(previewUploadUrl());
  assertEquals(res.status, 200);
  const body = await res.json() as { provider: string; path: string };
  assertEquals(body.provider, "supabase");
  assertEquals(body.path, "previews/artist-song-preview.mp3");
});

Deno.test("preview upload-url is admin only (artist and listener refused)", async () => {
  for (const roles of [["artist"], ["listener"]]) {
    setupEnv();
    setupTigrisEnv();
    stubFetch();
    stubRoles = roles;
    const res = await handleRequest(previewUploadUrl());
    assertEquals(res.status, 403);
    assertEquals((await res.json() as { error: string }).error, "forbidden");
  }
});

Deno.test("preview upload-url rejects > 1 MB, non-MP3 types and bad slugs", async () => {
  setupEnv();
  setupTigrisEnv();
  stubFetch();
  for (
    const extra of [
      { size: 1024 * 1024 + 1 },
      { contentType: "audio/wav" },
      { contentType: "text/html" },
      { slug: "../artist-song" },
    ]
  ) {
    const res = await handleRequest(previewUploadUrl(extra));
    assertEquals(res.status, 403);
    assertEquals((await res.json() as { error: string }).error, "upload_not_allowed");
  }
  assertEquals(tigrisCalls.length, 0);
});

Deno.test("preview upload-url needs the owning track id and a matching slug", async () => {
  setupEnv();
  setupTigrisEnv();
  stubFetch();
  const missing = await handleRequest(previewUploadUrl({ trackId: undefined }));
  assertEquals(missing.status, 403);
  assertEquals((await missing.json() as { error: string }).error, "upload_not_allowed");
  const malformed = await handleRequest(previewUploadUrl({ trackId: "not-a-uuid" }));
  assertEquals(malformed.status, 403);
  // The stubbed row for PREVIEW_TRACK_ID has slug "artist-song".
  const otherSlug = await handleRequest(previewUploadUrl({ slug: "someone-else" }));
  assertEquals(otherSlug.status, 403);
  assertEquals((await otherSlug.json() as { error: string }).error, "track_not_allowed");
  assertEquals(tigrisCalls.length, 0);
});

Deno.test("preview verify-upload checks the preview key's size and MP3 magic", async () => {
  setupEnv();
  setupTigrisEnv();
  stubFetch();
  stubTigrisSize = 4096;
  const res = await handleRequest(post({
    action: "verify-upload",
    kind: "preview",
    slug: "artist-song",
    size: 4096,
    contentType: "audio/mpeg",
  }, authedHeaders()));
  assertEquals(res.status, 200);
  assertEquals((await res.json() as { path: string }).path, "previews/artist-song-preview.mp3");
  assertEquals(tigrisCalls.map((call) => call.method), ["HEAD", "GET"]);
  assert(tigrisCalls.every((call) => call.url.includes("/previews/artist-song-preview.mp3")));
});

Deno.test("preview upload proxy writes the preview key for an admin", async () => {
  setupEnv();
  setupTigrisEnv();
  stubFetch();
  const res = await handleRequest(previewProxyUpload());
  assertEquals(res.status, 200);
  assertEquals(
    (await res.json() as { path: string }).path,
    "previews/artist-song-preview.mp3",
  );
  assertEquals(tigrisCalls.map((call) => call.method), ["PUT"]);
  assert(tigrisCalls[0].url.includes("/previews/artist-song-preview.mp3"));
});

Deno.test("preview upload proxy refuses non-MP3 bytes, oversize, non-admins and no track id", async () => {
  setupEnv();
  setupTigrisEnv();
  stubFetch();
  const html = await handleRequest(
    previewProxyUpload({ bytes: new Uint8Array([0x3c, 0x68, 0x74, 0x6d, 0x6c, 0x3e]) }),
  );
  assertEquals(html.status, 422);
  assertEquals((await html.json() as { error: string }).error, "invalid_audio");

  const oversize = await handleRequest(previewProxyUpload({ size: 1024 * 1024 + 1 }));
  assertEquals(oversize.status, 403);

  const noTrack = await handleRequest(previewProxyUpload({ trackId: null }));
  assertEquals(noTrack.status, 403);

  stubRoles = ["artist"];
  const artist = await handleRequest(previewProxyUpload());
  assertEquals(artist.status, 403);
  assertEquals((await artist.json() as { error: string }).error, "forbidden");

  assert(!tigrisCalls.some((call) => call.method === "PUT"));
});

// P2-21 (10 Dec 2026): future releases never get audio.
Deno.test("isReleasedRow: future IST release_date or scheduled_at is not released", () => {
  const now = Date.parse("2026-12-10T12:00:00Z"); // 17:30 IST, 10 Dec
  assert(isReleasedRow({ release_date: "2026-12-10" }, now));
  assert(!isReleasedRow({ release_date: "2026-12-11" }, now));
  assert(isReleasedRow({ release_date: null, scheduled_at: null }, now));
  assert(!isReleasedRow({ scheduled_at: "2026-12-10T13:00:00Z" }, now));
  assert(isReleasedRow({ scheduled_at: "2026-12-10T11:00:00Z" }, now));
  // 00:10 IST on 11 Dec = 18:40 UTC on 10 Dec: the IST date is 11 Dec.
  assert(isReleasedRow({ release_date: "2026-12-11" }, Date.parse("2026-12-10T18:40:00Z")));
});

// v1.2.11: server-side preview cutter (review approve / backfill).
Deno.test("cutMp3Preview cuts ~5s of MPEG1 L3 frames, rejects garbage", () => {
  // MPEG1 L3 128kbps 44.1kHz frame: header FF FB 90 00, len 417
  const frame = new Uint8Array(417); frame.set([0xff, 0xfb, 0x90, 0x00]);
  const many = new Uint8Array(417 * 400);
  for (let i = 0; i < 400; i++) many.set(frame, i * 417);
  const clip = cutMp3Preview(many);
  assert(clip && clip.length > 417 * 150 && clip.length < 417 * 250);
  assertEquals(cutMp3Preview(new Uint8Array([1, 2, 3, 4, 5])), null);
});

// Nandha Music — get-audio-url auth tests (PR #20, C2; Task 3, 30 Nov 2026).
//
// Run:  deno test --no-check --allow-env --allow-net supabase/functions/get-audio-url/index.test.ts
// (--no-check: the VM's Deno toolchain fails type-checking on a
// missing npm:@types/node package — pre-existing, unrelated to this
// file. npx -y deno test ... --allow-net is needed because
// index.ts imports the std server module from deno.land and
// supabase-js from esm.sh.)
//
// These tests import the REAL handler (handleRequest) — importing the
// module does not start a server (serve() only runs under
// import.meta.main). PostgREST + Storage + Auth Admin are stubbed at
// the fetch boundary, so no network or real Supabase is touched. The
// JWTs here are fake (unsigned): the handler only reads the role
// claim from the payload — signature verification is the Supabase
// gateway's job ("Verify JWT" ON, N3). That is exactly what these
// tests pin down: a verified user JWT mints, and anything else fails
// closed with 401 before any DB or storage work happens.
//
// Task 3 additions: the 90 s expiry, the per-user Postgres rate
// limit (check_audio_mint_rate RPC stub), and the email-confirmation
// gate for new accounts (Auth Admin getUserById stub).

import {
  assert,
  assertEquals,
} from "https://deno.land/std@0.168.0/testing/asserts.ts";
import { handleRequest } from "./index.ts";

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
// Rate-limit stub: allowed, 1 mint this hour, not flagged — unless a
// test overrides it.
let stubRateAllowed = true;
let stubRateCount = 1;
let stubRateFlagged = false;
let stubRateError = false;
// 018 (S1): profiles lookup — the stub user is unblocked by default.
let stubBlocked = false;
let stubProfilesError = false;

function stubResponse(body: unknown, status = 200): Response {
  const text = JSON.stringify(body);
  return {
    ok: status >= 200 && status < 300,
    status,
    statusText: status === 200 ? "OK" : "Not Found",
    headers: new Headers({ "Content-Type": "application/json" }),
    json: async () => body,
    text: async () => text,
  } as unknown as Response;
}

function stubFetch() {
  fetchCalls = [];
  trackExists = true;
  stubEmailConfirmedAt = "2026-11-01T00:00:00Z";
  stubUserCreatedAt = "2026-11-01T00:00:00Z";
  stubUserCheckFails = false;
  stubRateAllowed = true;
  stubRateCount = 1;
  stubRateFlagged = false;
  stubRateError = false;
  stubBlocked = false;
  stubProfilesError = false;
  globalThis.fetch = (async (input: string | URL | Request) => {
    const url = String(
      typeof input === "string" ? input : input instanceof URL ? input.href : input.url,
    );
    fetchCalls.push(url);
    if (url.includes("/auth/v1/admin/users/")) {
      if (stubUserCheckFails) return stubResponse({ msg: "not found" }, 404);
      return stubResponse({
        id: "11111111-1111-4111-8111-111111111111",
        email: "test@example.com",
        email_confirmed_at: stubEmailConfirmedAt,
        created_at: stubUserCreatedAt,
      });
    }
    if (url.includes("/rest/v1/rpc/check_audio_mint_rate")) {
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
    if (url.includes("/rest/v1/tracks")) {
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

Deno.test("authenticated mint for a published track succeeds with a 90s URL", async () => {
  setupEnv();
  stubFetch();
  const res = await handleRequest(post({ track: TRACK }, authedHeaders()));
  assertEquals(res.status, 200);
  const body = await res.json() as { url: string; expiresIn: number };
  assertEquals(body.url, SIGNED_URL);
  assertEquals(body.expiresIn, 90);
  assert(fetchCalls.some((u) => u.includes("/rest/v1/tracks")));
  assert(fetchCalls.some((u) => u.includes("/storage/v1/object/sign/")));
  // Task 3: the mint checks the per-user rate limit and logs the mint.
  assert(fetchCalls.some((u) => u.includes("/rest/v1/rpc/check_audio_mint_rate")));
  assert(fetchCalls.some((u) => u.includes("/rest/v1/audio_mint_log")));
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
  assertEquals((await res.json() as { expiresIn: number }).expiresIn, 90);
});

Deno.test("user lookup failure fails closed with 500", async () => {
  setupEnv();
  stubFetch();
  stubUserCheckFails = true;
  const res = await handleRequest(post({ track: TRACK }, authedHeaders()));
  assertEquals(res.status, 500);
  assertEquals((await res.json() as { error: string }).error, "user_check_failed");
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
  // Never reaches the track gate or storage.
  assert(!fetchCalls.some((u) => u.includes("/rest/v1/tracks")));
  assert(!fetchCalls.some((u) => u.includes("/storage/v1/object/sign/")));
  // M2 (batch 2): the rate-limit hit is logged in security_events.
  assert(fetchCalls.some((u) => u.includes("/rest/v1/security_events")));
  // And no mint was logged (the 429 happens before the mint).
  assert(!fetchCalls.some((u) => u.includes("/rest/v1/audio_mint_log")));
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

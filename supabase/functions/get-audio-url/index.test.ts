// Nandha Music — get-audio-url auth tests (PR #20, C2).
//
// Run:  deno test --allow-env --allow-net supabase/functions/get-audio-url/index.test.ts
// (Deno via npx: `npx -y deno test ...`. --allow-net is needed because
// index.ts imports the std server module from deno.land and
// supabase-js from esm.sh.)
//
// These tests import the REAL handler (handleRequest) — importing the
// module does not start a server (serve() only runs under
// import.meta.main). PostgREST + Storage are stubbed at the fetch
// boundary, so no network or real Supabase is touched. The JWTs here
// are fake (unsigned): the handler only reads the role claim from the
// payload — signature verification is the Supabase gateway's job
// ("Verify JWT" ON, N3). That is exactly what these tests pin down:
// a verified user JWT mints, and anything else fails closed with 401
// before any DB or storage work happens.

import {
  assert,
  assertEquals,
} from "https://deno.land/std@0.168.0/testing/asserts.ts";
import { handleRequest } from "./index.ts";

const FUNCTION_URL = "https://example.supabase.co/functions/v1/get-audio-url";
const TRACK = "malaiyoram-veesiya-kaatre.mp3";
const SIGNED_URL =
  "https://example.supabase.co/storage/v1/object/sign/audio/audio/malaiyoram-veesiya-kaatre.mp3?token=test";

// One distinct client IP per test — the function rate-limits at
// 30 req/min per IP and the counter is module-level state.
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
  return `${b64url({ alg: "none", typ: "JWT" })}.${
    b64url({ role, sub: "test-user-id", exp: 9999999999 })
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
// URL. The stub records every call so tests can assert the DB/storage
// were never reached for anonymous callers.
// NOTE: postgrest-js reads the body via res.text() and calls
// res.headers.get(), so the stub must return a real Response shape
// (status + headers + text), not just { ok, json }.
let fetchCalls: string[] = [];
let trackExists = true;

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
  globalThis.fetch = (async (input: string | URL | Request) => {
    const url = String(
      typeof input === "string" ? input : input instanceof URL ? input.href : input.url,
    );
    fetchCalls.push(url);
    if (url.includes("/rest/v1/tracks")) {
      return stubResponse(trackExists ? [{ id: "track-id" }] : []);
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

Deno.test("authenticated mint for a published track succeeds with a 300s URL", async () => {
  setupEnv();
  stubFetch();
  const res = await handleRequest(post({ track: TRACK }, authedHeaders()));
  assertEquals(res.status, 200);
  const body = await res.json() as { url: string; expiresIn: number };
  assertEquals(body.url, SIGNED_URL);
  assertEquals(body.expiresIn, 300);
  assert(fetchCalls.some((u) => u.includes("/rest/v1/tracks")));
  assert(fetchCalls.some((u) => u.includes("/storage/v1/object/sign/")));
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

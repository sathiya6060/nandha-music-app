// Nandha Music — redis-cache auth tests (PR #19, N1 / C3 residual).
//
// Run:  deno test --allow-env --allow-net supabase/functions/redis-cache/index.test.ts
// (Deno via npx: `npx -y deno test ...`. --allow-net is needed because
// index.ts imports the std server module from deno.land.)
//
// These tests import the REAL handler (handleRequest) — importing the
// module does not start a server (serve() only runs under
// import.meta.main). Upstash is stubbed at the fetch boundary, so no
// network or real Redis is touched. The JWTs here are fake (unsigned):
// the handler only reads the role claim from the payload — signature
// verification is the Supabase gateway's job ("Verify JWT" ON, N3).
// That is exactly what these tests pin down: the role claim decides,
// and anything that is not role 'authenticated' fails closed with 401.

import {
  assert,
  assertEquals,
} from "https://deno.land/std@0.168.0/testing/asserts.ts";
import { handleRequest } from "./index.ts";

const FUNCTION_URL = "https://example.supabase.co/functions/v1/redis-cache";
const HOME_KEY = "nandha:nandha-cache-v1:home";
const VALID_VALUE = JSON.stringify([
  { id: "track-1", titleEn: "Test Song", plays: 0 },
]);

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
    Authorization: `Bearer ${fakeJwt(role)}`,
    "Content-Type": "application/json",
    "x-forwarded-for": nextIp(),
  };
}

function anonHeaders(): Record<string, string> {
  return {
    Authorization: "Bearer " + fakeJwt("anon"),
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

// --- Upstash stub ---------------------------------------------------------
// INFO reports 1 MB used of 64 MB max (below the 80% storage cap), so
// SETs are allowed. SET -> "OK", DEL -> 1.
let fetchCalls: unknown[][] = [];

function stubFetch() {
  fetchCalls = [];
  globalThis.fetch = (async (_input: string | URL | Request, init?: RequestInit) => {
    const command = JSON.parse(String(init?.body ?? "[]")) as unknown[];
    fetchCalls.push(command);
    const [verb] = command as string[];
    const result = verb === "INFO"
      ? "used_memory:1000000\nmaxmemory:67108864\n"
      : verb === "DEL"
      ? 1
      : "OK";
    return {
      ok: true,
      json: async () => ({ result }),
      text: async () => "",
    } as unknown as Response;
  }) as typeof fetch;
}

function setupEnv() {
  Deno.env.set("UPSTASH_REDIS_REST_URL", "https://example.upstash.io");
  Deno.env.set("UPSTASH_REDIS_REST_TOKEN", "test-token");
}

Deno.test("anon SET (no Authorization) is rejected with 401 and never touches Upstash", async () => {
  setupEnv();
  stubFetch();
  const res = await handleRequest(
    post({ op: "set", key: HOME_KEY, value: VALID_VALUE }, noAuthHeaders()),
  );
  assertEquals(res.status, 401);
  assertEquals((await res.json() as { error: string }).error, "unauthorized");
  assertEquals(fetchCalls.length, 0);
});

Deno.test("anon DEL (no Authorization) is rejected with 401", async () => {
  setupEnv();
  stubFetch();
  const res = await handleRequest(
    post({ op: "del", keys: [HOME_KEY] }, noAuthHeaders()),
  );
  assertEquals(res.status, 401);
  assertEquals(fetchCalls.length, 0);
});

Deno.test("anon-key JWT (role 'anon') SET is rejected with 401", async () => {
  setupEnv();
  stubFetch();
  const res = await handleRequest(
    post({ op: "set", key: HOME_KEY, value: VALID_VALUE }, anonHeaders()),
  );
  assertEquals(res.status, 401);
  assertEquals(fetchCalls.length, 0);
});

Deno.test("malformed Authorization token SET is rejected with 401", async () => {
  setupEnv();
  stubFetch();
  const res = await handleRequest(
    post({ op: "set", key: HOME_KEY, value: VALID_VALUE }, {
      Authorization: "Bearer not-a-jwt",
      "Content-Type": "application/json",
      "x-forwarded-for": nextIp(),
    }),
  );
  assertEquals(res.status, 401);
  assertEquals(fetchCalls.length, 0);
});

Deno.test("authenticated SET succeeds and writes to Upstash", async () => {
  setupEnv();
  stubFetch();
  const res = await handleRequest(
    post({ op: "set", key: HOME_KEY, value: VALID_VALUE }, authedHeaders()),
  );
  assertEquals(res.status, 200);
  assertEquals((await res.json() as { ok: boolean }).ok, true);
  assert(fetchCalls.some((c) => c[0] === "SET" && c[1] === HOME_KEY));
});

Deno.test("authenticated DEL succeeds and deletes the home key", async () => {
  setupEnv();
  stubFetch();
  const res = await handleRequest(
    post({ op: "del", keys: [HOME_KEY] }, authedHeaders()),
  );
  assertEquals(res.status, 200);
  assertEquals((await res.json() as { deleted: number }).deleted, 1);
  assert(fetchCalls.some((c) => c[0] === "DEL" && c.includes(HOME_KEY)));
});

Deno.test("authenticated SET with a schema-invalid value is still rejected with 400", async () => {
  setupEnv();
  stubFetch();
  const res = await handleRequest(
    post({ op: "set", key: HOME_KEY, value: '{"not":"a track array"}' }, authedHeaders()),
  );
  assertEquals(res.status, 400);
});

Deno.test("authenticated SET with a non-home key is still rejected with 403", async () => {
  setupEnv();
  stubFetch();
  const res = await handleRequest(
    post({ op: "set", key: "nandha:nandha-cache-v1:evil", value: VALID_VALUE }, authedHeaders()),
  );
  assertEquals(res.status, 403);
});

Deno.test("OPTIONS preflight stays unauthenticated by design (A4-3)", async () => {
  const res = await handleRequest(
    new Request(FUNCTION_URL, { method: "OPTIONS", headers: noAuthHeaders() }),
  );
  assertEquals(res.status, 200);
});

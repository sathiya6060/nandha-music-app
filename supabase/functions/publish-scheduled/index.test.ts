// Nandha Music — publish-scheduled tests (item 17, 29 Nov 2026).
//
// Run:  deno test --no-check --allow-env --allow-net supabase/functions/publish-scheduled/index.test.ts
// (Deno via npx: `npx -y deno test ...`. --allow-net is needed because
// index.ts imports the std server module from deno.land and the
// Supabase client from esm.sh. --no-check is needed because Deno 2.x
// type-checks against the repo package.json and fails resolving
// npm:@types/node; the handler tests exercise runtime behaviour.)
//
// These tests import the REAL handler (handleRequest) — importing the
// module does not start a server (serve() only runs under
// import.meta.main). Supabase is stubbed at the fetch boundary, so no
// network or real database is touched: the is_admin() RPC and the
// tracks UPDATE are answered from canned JSON. The JWTs here are fake
// (unsigned): the handler only reads the role claim from the payload
// — signature verification is the Supabase gateway's job ("Verify
// JWT" ON, N3). That is exactly what these tests pin down: anonymous
// callers get 401, signed-in non-admins get 403, and only an admin
// flips due scheduled tracks to published.

import {
  assert,
  assertEquals,
} from "https://deno.land/std@0.168.0/testing/asserts.ts";
import { handleRequest } from "./index.ts";

const FUNCTION_URL = "https://example.supabase.co/functions/v1/publish-scheduled";

// One distinct client IP per test — the function rate-limits at
// 10 req/min per IP and the counter is module-level state.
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
// is_admin() RPC -> `isAdminResult`; tracks UPDATE -> `updateResult`
// (an array of { slug } rows, or an error shaped like PostgREST).
let fetchCalls: string[] = [];
let isAdminResult: boolean | { error: string } = true;
let updateResult: unknown[] | { error: string } = [
  { slug: "vaazhvinil-orumurayenum" },
];

function jsonResponse(body: unknown, status = 200): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: new Headers({ "content-type": "application/json" }),
    json: async () => body,
    text: async () => JSON.stringify(body),
  } as unknown as Response;
}

function stubFetch() {
  fetchCalls = [];
  globalThis.fetch = (async (input: string | URL | Request) => {
    const url = typeof input === "string"
      ? input
      : input instanceof URL
      ? input.toString()
      : input.url;
    fetchCalls.push(url);
    if (url.includes("/rpc/is_admin")) {
      if (typeof isAdminResult === "object") {
        return jsonResponse({ message: isAdminResult.error }, 400);
      }
      return jsonResponse(isAdminResult);
    }
    if (url.includes("/rest/v1/tracks")) {
      if (updateResult && typeof updateResult === "object" && !Array.isArray(updateResult)) {
        return jsonResponse({ message: (updateResult as { error: string }).error }, 400);
      }
      return jsonResponse(updateResult);
    }
    return jsonResponse({ message: "unexpected call" }, 500);
  }) as typeof fetch;
}

function setupEnv() {
  Deno.env.set("SUPABASE_URL", "https://example.supabase.co");
  Deno.env.set("SUPABASE_ANON_KEY", "test-anon-key");
  Deno.env.set("SUPABASE_SERVICE_ROLE_KEY", "test-service-key");
}

Deno.test("anon POST (no Authorization) is rejected with 401 and never touches Supabase", async () => {
  setupEnv();
  stubFetch();
  const res = await handleRequest(post({}, noAuthHeaders()));
  assertEquals(res.status, 401);
  assertEquals((await res.json() as { error: string }).error, "unauthorized");
  assertEquals(fetchCalls.length, 0);
});

Deno.test("anon-key JWT (role 'anon') is rejected with 401", async () => {
  setupEnv();
  stubFetch();
  const res = await handleRequest(post({}, authedHeaders("anon")));
  assertEquals(res.status, 401);
  assertEquals(fetchCalls.length, 0);
});

Deno.test("authenticated non-admin is rejected with 403 and publishes nothing", async () => {
  setupEnv();
  stubFetch();
  isAdminResult = false;
  updateResult = [{ slug: "vaazhvinil-orumurayenum" }];
  const res = await handleRequest(post({}, authedHeaders()));
  assertEquals(res.status, 403);
  assertEquals((await res.json() as { error: string }).error, "forbidden");
  assert(fetchCalls.some((u) => u.includes("/rpc/is_admin")));
  assert(!fetchCalls.some((u) => u.includes("/rest/v1/tracks")));
});

Deno.test("authenticated admin publishes due tracks and returns their slugs", async () => {
  setupEnv();
  stubFetch();
  isAdminResult = true;
  updateResult = [{ slug: "vaazhvinil-orumurayenum" }, { slug: "marakka-mudiyuma" }];
  const res = await handleRequest(post({}, authedHeaders()));
  assertEquals(res.status, 200);
  const body = await res.json() as { ok: boolean; published: string[]; count: number };
  assertEquals(body.ok, true);
  assertEquals(body.published, ["vaazhvinil-orumurayenum", "marakka-mudiyuma"]);
  assertEquals(body.count, 2);
  const updateUrl = fetchCalls.find((u) => u.includes("/rest/v1/tracks"));
  assert(updateUrl !== undefined);
  assert(updateUrl!.includes("status=eq.scheduled"));
});

Deno.test("authenticated admin with nothing due returns an empty publish list", async () => {
  setupEnv();
  stubFetch();
  isAdminResult = true;
  updateResult = [];
  const res = await handleRequest(post({}, authedHeaders()));
  assertEquals(res.status, 200);
  const body = await res.json() as { ok: boolean; published: string[]; count: number };
  assertEquals(body, { ok: true, published: [], count: 0 });
});

Deno.test("missing Supabase env vars fail with 500, not a publish", async () => {
  stubFetch();
  Deno.env.delete("SUPABASE_URL");
  Deno.env.delete("SUPABASE_ANON_KEY");
  Deno.env.delete("SUPABASE_SERVICE_ROLE_KEY");
  const res = await handleRequest(post({}, authedHeaders()));
  assertEquals(res.status, 500);
  assertEquals(fetchCalls.length, 0);
  setupEnv();
});

Deno.test("GET is rejected with 405", async () => {
  setupEnv();
  stubFetch();
  const res = await handleRequest(
    new Request(FUNCTION_URL, { method: "GET", headers: authedHeaders() }),
  );
  assertEquals(res.status, 405);
});

Deno.test("OPTIONS preflight stays unauthenticated by design (A4-3)", async () => {
  const res = await handleRequest(
    new Request(FUNCTION_URL, { method: "OPTIONS", headers: noAuthHeaders() }),
  );
  assertEquals(res.status, 200);
});

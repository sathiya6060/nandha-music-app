// Nandha Music — publish-scheduled tests (item 17, 29 Nov 2026).
//
// Run:  deno test --no-check --allow-env --allow-net supabase/functions/publish-scheduled/index.test.ts
// (Deno via npx: `npx -y deno test ...`. --allow-net is needed because
// index.ts imports the std server module from deno.land and the
// Supabase client via jsr:. --no-check is needed because Deno 2.x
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
import { createRequestBuilder } from "../_shared/edge-test-helpers.ts";

const FUNCTION_URL = "https://example.supabase.co/functions/v1/publish-scheduled";

// Shared request builders (see ../_shared/edge-test-helpers.ts): one
// distinct client IP per request — the function rate-limits at
// 10 req/min per IP and the counter is module-level state.
const { authedHeaders, noAuthHeaders, post } = createRequestBuilder(
  FUNCTION_URL,
);

// --- Supabase stub --------------------------------------------------------
// is_admin() RPC -> `isAdminResult`; tracks UPDATE -> `updateResult`
// (an array of { id, slug } rows, or an error shaped like PostgREST).
// POST bodies are captured in `fetchBodies` (parallel to `fetchCalls`)
// so the tests can assert what the handler WROTE, not just what it
// read — the C-M11 audit rows and the M2 rate-limit rows.
let fetchCalls: string[] = [];
let fetchBodies: Array<{ url: string; body: string }> = [];
let isAdminResult: boolean | { error: string } = true;
let remainingResult: unknown[] = [{ id: "33333333-3333-3333-3333-333333333333" }];
let updateResult: unknown[] | { error: string } = [
  { id: "11111111-1111-1111-1111-111111111111", slug: "vaazhvinil-orumurayenum" },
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
  fetchBodies = [];
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = typeof input === "string"
      ? input
      : input instanceof URL
      ? input.toString()
      : input.url;
    fetchCalls.push(url);
    if (typeof init?.body === "string") {
      fetchBodies.push({ url, body: init.body });
    }
    // Server-side token verification (9 Dec 2026 fix): GET /auth/v1/user
    // answers with the sub of the bearer token; no token -> 401.
    if (/\/auth\/v1\/user(\?|$)/.test(url)) {
      const h = new Headers((init as RequestInit | undefined)?.headers ??
        (input instanceof Request ? input.headers : {}));
      const tok = (h.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
      try {
        const claims = JSON.parse(atob(tok.split(".")[1].replace(/-/g, "+").replace(/_/g, "/")));
        if (claims?.role === "authenticated" && typeof claims.sub === "string") {
          return new Response(JSON.stringify({ id: claims.sub, email: "test@example.com", aud: "authenticated", role: "authenticated" }), { status: 200, headers: { "Content-Type": "application/json" } });
        }
      } catch { /* fall through */ }
      return new Response(JSON.stringify({ msg: "invalid token" }), { status: 401, headers: { "Content-Type": "application/json" } });
    }
    if (url.includes("/rpc/is_admin")) {
      if (typeof isAdminResult === "object") {
        return jsonResponse({ message: isAdminResult.error }, 400);
      }
      return jsonResponse(isAdminResult);
    }
    if (url.includes("/rest/v1/tracks")) {
      // 1.2.7 remaining-count query is a GET; the publish flip is PATCH.
      if ((init?.method ?? "GET") === "GET") {
        return jsonResponse(remainingResult);
      }
      if (updateResult && typeof updateResult === "object" && !Array.isArray(updateResult)) {
        return jsonResponse({ message: (updateResult as { error: string }).error }, 400);
      }
      return jsonResponse(updateResult);
    }
    if (url.includes("/rest/v1/admin_audit_log")) {
      return jsonResponse([{}], 201);
    }
    if (url.includes("/rest/v1/security_events")) {
      return jsonResponse({}, 201);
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

Deno.test("cron with the correct x-cron-secret publishes without an admin JWT and logs a security event (024)", async () => {
  setupEnv();
  Deno.env.set("CRON_SECRET", "cron-secret-0123456789-abcdefgh");
  stubFetch();
  updateResult = [{ id: "11111111-1111-1111-1111-111111111111", slug: "a-track" }];
  const res = await handleRequest(post({}, { ...noAuthHeaders(), "x-cron-secret": "cron-secret-0123456789-abcdefgh" }));
  assertEquals(res.status, 200);
  assert(fetchCalls.some((u) => u.includes("/rest/v1/security_events")));
  assert(!fetchCalls.some((u) => u.includes("/rpc/is_admin")));
  Deno.env.delete("CRON_SECRET");
});

Deno.test("cron with a wrong or missing secret is 401 and publishes nothing (024)", async () => {
  setupEnv();
  Deno.env.set("CRON_SECRET", "cron-secret-0123456789-abcdefgh");
  stubFetch();
  const res = await handleRequest(post({}, { ...noAuthHeaders(), "x-cron-secret": "cron-secret-0123456789-abcdefgX" }));
  assertEquals(res.status, 401);
  assert(!fetchCalls.some((u) => u.includes("/rest/v1/tracks")));
  Deno.env.delete("CRON_SECRET");
});

Deno.test("authenticated admin publishes due tracks and returns their slugs", async () => {
  setupEnv();
  stubFetch();
  isAdminResult = true;
  updateResult = [
    { id: "11111111-1111-1111-1111-111111111111", slug: "vaazhvinil-orumurayenum" },
    { id: "22222222-2222-2222-2222-222222222222", slug: "marakka-mudiyuma" },
  ];
  const res = await handleRequest(post({}, authedHeaders()));
  assertEquals(res.status, 200);
  const body = await res.json() as { ok: boolean; published: string[]; count: number };
  assertEquals(body.ok, true);
  assertEquals(body.published, ["vaazhvinil-orumurayenum", "marakka-mudiyuma"]);
  assertEquals(body.count, 2);
  assertEquals((body as { remaining?: number }).remaining, 1);
  const updateUrl = fetchCalls.find((u) => u.includes("/rest/v1/tracks"));
  assert(updateUrl !== undefined);
  assert(updateUrl!.includes("status=eq.scheduled"));
  // S12 (batch 2): the flip is scoped to approved tracks only — a
  // pending-review submission must never go live from the cron.
  assert(updateUrl!.includes("review_status=eq.approved"));
  // C-M11 (batch 2): one audit row per published track, actor = the
  // admin's JWT sub (fakeJwt's sub is "test-user-id"), entity = the
  // track id, details carry the slug + the publish path.
  const auditWrites = fetchBodies.filter((b) => b.url.includes("/rest/v1/admin_audit_log"));
  assertEquals(auditWrites.length, 2);
  // supabase-js sends a single-row insert as an object (or a
  // one-element array, depending on version) — accept either shape.
  const auditRows = auditWrites.map((b) => {
    const parsed: unknown = JSON.parse(b.body);
    return (Array.isArray(parsed) ? parsed[0] : parsed) as Record<string, unknown>;
  });
  assertEquals(auditRows[0].action, "track.publish");
  assertEquals(auditRows[0].entity, "track");
  assertEquals(auditRows[0].entity_id, "11111111-1111-1111-1111-111111111111");
  assertEquals(auditRows[0].actor_id, "test-user-id");
  assertEquals((auditRows[0].details as Record<string, unknown>).slug, "vaazhvinil-orumurayenum");
  assertEquals((auditRows[0].details as Record<string, unknown>).via, "publish-scheduled");
  assertEquals(auditRows[1].entity_id, "22222222-2222-2222-2222-222222222222");
  assertEquals((auditRows[1].details as Record<string, unknown>).slug, "marakka-mudiyuma");
});

Deno.test("authenticated admin with nothing due returns an empty publish list", async () => {
  setupEnv();
  stubFetch();
  isAdminResult = true;
  updateResult = [];
  const res = await handleRequest(post({}, authedHeaders()));
  assertEquals(res.status, 200);
  const body = await res.json() as { ok: boolean; published: string[]; count: number; remaining: number };
  assertEquals(body, { ok: true, published: [], count: 0, remaining: 1 });
  // C-M11: nothing flipped, so no audit row is written.
  assert(!fetchBodies.some((b) => b.url.includes("/rest/v1/admin_audit_log")));
});

Deno.test("rate limit: 11th POST from the same IP is 429 and the hit is logged (M2)", async () => {
  setupEnv();
  stubFetch();
  isAdminResult = true;
  updateResult = [];
  // A fixed IP for all 11 calls — the shared builder gives each
  // request a NEW IP, which would never trip the per-IP limiter.
  const fixedIpHeaders = (): Record<string, string> => ({
    "Content-Type": "application/json",
    "x-forwarded-for": "203.0.113.250",
  });
  const statuses: number[] = [];
  for (let i = 0; i < 11; i++) {
    const res = await handleRequest(post({}, fixedIpHeaders()));
    statuses.push(res.status);
    await res.text();
  }
  // First 10 pass the limiter (and fail auth, no JWT sent) — the
  // 11th is rate-limited. The limit is 10/min per IP.
  assertEquals(statuses.slice(0, 10), Array(10).fill(401));
  assertEquals(statuses[10], 429);
  // M2: the 429 wrote one security_events row (rate_limited,
  // function publish-scheduled, this IP). The row is best-effort —
  // the stub answers 201 — so the assertion is that the insert was
  // ATTEMPTED with the right payload.
  const rateRows = fetchBodies.filter((b) => b.url.includes("/rest/v1/security_events"));
  assertEquals(rateRows.length, 1);
  const rateRow = JSON.parse(rateRows[0].body) as Record<string, unknown>;
  assertEquals(rateRow.event_type, "rate_limited");
  assertEquals(rateRow.function_name, "publish-scheduled");
  assertEquals(rateRow.ip_address, "203.0.113.250");
  assertEquals(rateRow.user_id, null);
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

Deno.test("review #14: a failed publish UPDATE returns only the error code, never the PostgREST message", async () => {
  setupEnv();
  stubFetch();
  isAdminResult = true;
  updateResult = { error: "permission denied for table tracks (internal detail)" };
  try {
    const res = await handleRequest(post({}, authedHeaders()));
    assertEquals(res.status, 502);
    const body = await res.json() as Record<string, unknown>;
    assertEquals(body, { error: "publish_failed" });
  } finally {
    updateResult = [
      { id: "11111111-1111-1111-1111-111111111111", slug: "vaazhvinil-orumurayenum" },
    ];
  }
});

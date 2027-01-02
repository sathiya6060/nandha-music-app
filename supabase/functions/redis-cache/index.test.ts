// Nandha Music — redis-cache auth tests (PR #19, N1 / C3 residual).
//
// Run:  deno test --allow-env --allow-net supabase/functions/redis-cache/index.test.ts
// (Deno via npx: `npx -y deno test ...`. --allow-net is needed because
// index.ts imports the std server module from deno.land.)
//
// These tests import the REAL handler (handleRequest) — importing the
// module does not start a server (serve() only runs under
// import.meta.main). Upstash, Supabase Auth and the user_roles
// PostgREST lookup are stubbed at the fetch boundary, so no network
// or real Redis is touched. The JWTs here are fake (unsigned), so
// the Auth stub stands in for signature verification: by default it
// answers /auth/v1/user with the token's sub; authUserMode 'reject'
// simulates a bad signature (401 from Auth) and 'mismatch' a token
// whose verified user id differs from the decoded sub. That is
// exactly what these tests pin down (ID-fix contract, 2 Jan 2027):
// a signature-verified ADMIN may SET and DEL, a verified non-admin
// may do neither, a forged token may do neither, there is no GET
// op, and anything else fails closed.

import {
  assert,
  assertEquals,
} from "https://deno.land/std@0.168.0/testing/asserts.ts";
import { handleRequest } from "./index.ts";

const FUNCTION_URL = "https://example.supabase.co/functions/v1/redis-cache";
const HOME_KEY = "nandha:nandha-cache-v2:home";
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

function fakeJwt(role: string, sub = "test-user-id"): string {
  return `${b64url({ alg: "none", typ: "JWT" })}.${
    b64url({ role, sub, exp: 9999999999 })
  }.fakesignature`;
}

function authedHeaders(
  role = "authenticated",
  sub = "test-user-id",
): Record<string, string> {
  return {
    Authorization: `Bearer ${fakeJwt(role, sub)}`,
    "Content-Type": "application/json",
    "x-forwarded-for": nextIp(),
  };
}

// The stubbed user_roles lookup treats this sub as an admin; any
// other sub is a plain listener. (Item #14: DEL is admin-only.)
function adminHeaders(): Record<string, string> {
  return authedHeaders("authenticated", "test-user-id");
}

function nonAdminHeaders(): Record<string, string> {
  return authedHeaders("authenticated", "listener-user-id");
}

// 018 (S1): the stubbed profiles lookup treats this sub as blocked;
// any other sub is unblocked.
function blockedHeaders(): Record<string, string> {
  return authedHeaders("authenticated", "blocked-user-id");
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

// --- Upstash + Supabase stubs ------------------------------------------------
// Upstash: INFO reports 1 MB used of 64 MB max (below the 80% storage
// cap), so SETs are allowed. SET -> "OK", DEL -> 1.
// Supabase (item #14): the DEL admin check queries user_roles via
// PostgREST with the service_role key. The stub answers from the
// requested user_id: only sub "test-user-id" holds the admin role.
let fetchCalls: unknown[][] = [];
let upstashFails = false;
// 'reject' = Auth refuses the signature; 'mismatch' = Auth verifies
// a DIFFERENT user than the decoded sub claims (forged sub).
let authUserMode: "ok" | "reject" | "mismatch" = "ok";

// M2 (batch 2): every fetch URL, so the tests can assert the
// security_events insert was attempted (the Upstash commands in
// fetchCalls carry no URL).
let fetchUrls: string[] = [];

function stubFetch() {
  upstashFails = false;
  authUserMode = "ok";
  fetchCalls = [];
  fetchUrls = [];
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = typeof input === "string"
      ? input
      : input instanceof URL
      ? input.href
      : input.url;
    fetchUrls.push(url);
    // Server-side token verification (9 Dec 2026 fix): GET /auth/v1/user
    // answers with the sub of the bearer token; no token -> 401.
    if (/\/auth\/v1\/user(\?|$)/.test(url)) {
      const h = new Headers((init as RequestInit | undefined)?.headers ??
        (input instanceof Request ? input.headers : {}));
      const tok = (h.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
      try {
        const claims = JSON.parse(atob(tok.split(".")[1].replace(/-/g, "+").replace(/_/g, "/")));
        if (authUserMode === "reject") {
          return new Response(JSON.stringify({ msg: "invalid signature" }), { status: 401, headers: { "Content-Type": "application/json" } });
        }
        if (claims?.role === "authenticated" && typeof claims.sub === "string") {
          const id = authUserMode === "mismatch" ? "someone-else-id" : claims.sub;
          return new Response(JSON.stringify({ id, email: "test@example.com", aud: "authenticated", role: "authenticated" }), { status: 200, headers: { "Content-Type": "application/json" } });
        }
      } catch { /* fall through */ }
      return new Response(JSON.stringify({ msg: "invalid token" }), { status: 401, headers: { "Content-Type": "application/json" } });
    }
    if (url.includes("/rest/v1/user_roles")) {
      const sub = new URL(url).searchParams.get("user_id")?.replace(/^eq\./, "") ?? "";
      const rows = sub === "test-user-id" ? [{ user_id: sub }] : [];
      return { ok: true, json: async () => rows, text: async () => "" } as unknown as Response;
    }
    // 018 (S1): the blocked check queries profiles for a blocked row.
    if (url.includes("/rest/v1/profiles")) {
      const sub = new URL(url).searchParams.get("id")?.replace(/^eq\./, "") ?? "";
      const rows = sub === "blocked-user-id" ? [{ id: sub }] : [];
      return { ok: true, json: async () => rows, text: async () => "" } as unknown as Response;
    }
    // M2 (batch 2): the rate-limit log insert. Answered early — the
    // fall-through below would mis-parse the JSON object body as an
    // Upstash command array.
    if (url.includes("/rest/v1/security_events")) {
      return { ok: true, json: async () => ({}), text: async () => "" } as unknown as Response;
    }
    const command = JSON.parse(String(init?.body ?? "[]")) as unknown[];
    fetchCalls.push(command);
    const [verb] = command as string[];
    // Review #14: a failing Upstash write whose body must never reach
    // the client.
    if (upstashFails && verb !== "INFO") {
      return {
        ok: false,
        status: 500,
        json: async () => ({}),
        text: async () => "ERR internal upstash secret detail",
      } as unknown as Response;
    }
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
  Deno.env.set("SUPABASE_URL", "https://example.supabase.co");
  Deno.env.set("SUPABASE_SERVICE_ROLE_KEY", "test-service-role");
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

Deno.test("admin SET succeeds and writes to Upstash", async () => {
  setupEnv();
  stubFetch();
  const res = await handleRequest(
    post({ op: "set", key: HOME_KEY, value: VALID_VALUE }, authedHeaders()),
  );
  assertEquals(res.status, 200);
  assertEquals((await res.json() as { ok: boolean }).ok, true);
  assert(fetchCalls.some((c) => c[0] === "SET" && c[1] === HOME_KEY));
});

Deno.test("admin DEL succeeds and deletes the home key", async () => {
  setupEnv();
  stubFetch();
  const res = await handleRequest(
    post({ op: "del", keys: [HOME_KEY] }, adminHeaders()),
  );
  assertEquals(res.status, 200);
  assertEquals((await res.json() as { deleted: number }).deleted, 1);
  assert(fetchCalls.some((c) => c[0] === "DEL" && c.includes(HOME_KEY)));
});

Deno.test("non-admin DEL (signed-in listener) is rejected with 403 admin_only and never touches Upstash", async () => {
  setupEnv();
  stubFetch();
  const res = await handleRequest(
    post({ op: "del", keys: [HOME_KEY] }, nonAdminHeaders()),
  );
  assertEquals(res.status, 403);
  assertEquals((await res.json() as { error: string }).error, "admin_only");
  assertEquals(fetchCalls.length, 0);
});

Deno.test("non-admin SET (signed-in listener) is rejected with 403 admin_only and never touches Upstash (2 Jan 2027)", async () => {
  setupEnv();
  stubFetch();
  const res = await handleRequest(
    post({ op: "set", key: HOME_KEY, value: VALID_VALUE }, nonAdminHeaders()),
  );
  assertEquals(res.status, 403);
  assertEquals((await res.json() as { error: string }).error, "admin_only");
  assertEquals(fetchCalls.length, 0);
});

Deno.test("non-admin SET is rejected even with a forged/unpublished feed (admin gate runs first)", async () => {
  setupEnv();
  stubFetch();
  for (const value of [
    JSON.stringify([{ id: "evil-track", titleEn: "Pwned", plays: 0 }]),
    JSON.stringify([{ id: "track-1", titleEn: "Forged", plays: 0, cover: "https://evil.example/x.webp" }]),
  ]) {
    const res = await handleRequest(
      post({ op: "set", key: HOME_KEY, value }, nonAdminHeaders()),
    );
    assertEquals(res.status, 403);
    assertEquals((await res.json() as { error: string }).error, "admin_only");
  }
  assertEquals(fetchCalls.length, 0);
});

Deno.test("admin SET with coverSmall succeeds (schema allowlist carries it, v1.2.34)", async () => {
  setupEnv();
  stubFetch();
  const value = JSON.stringify([{
    id: "track-1",
    titleEn: "Test Song",
    plays: 0,
    cover: "https://example.supabase.co/storage/v1/object/public/covers/track-1.webp",
    coverSmall: "https://example.supabase.co/storage/v1/object/public/covers/track-1.webp",
    coverOg: "https://example.supabase.co/storage/v1/object/public/covers/track-1.webp",
  }]);
  const res = await handleRequest(
    post({ op: "set", key: HOME_KEY, value }, adminHeaders()),
  );
  assertEquals(res.status, 200);
  assert(fetchCalls.some((c) => c[0] === "SET"));
});

// --- Forged JWT: signature verification is server-side, not gateway-only ---
Deno.test("forged admin-sub token (Auth rejects signature) SET and DEL are 401, never touch Upstash", async () => {
  setupEnv();
  stubFetch();
  authUserMode = "reject";
  const setRes = await handleRequest(
    post({ op: "set", key: HOME_KEY, value: VALID_VALUE }, adminHeaders()),
  );
  assertEquals(setRes.status, 401);
  assertEquals((await setRes.json() as { error: string }).error, "unauthorized");
  const delRes = await handleRequest(
    post({ op: "del", keys: [HOME_KEY] }, adminHeaders()),
  );
  assertEquals(delRes.status, 401);
  await delRes.text();
  assertEquals(fetchCalls.length, 0);
});

Deno.test("token whose verified user id differs from decoded sub is 401 (forged sub)", async () => {
  setupEnv();
  stubFetch();
  authUserMode = "mismatch";
  const res = await handleRequest(
    post({ op: "set", key: HOME_KEY, value: VALID_VALUE }, adminHeaders()),
  );
  assertEquals(res.status, 401);
  await res.text();
  assertEquals(fetchCalls.length, 0);
});

Deno.test("there is no GET op: op 'get' is 403 op_not_allowed even for the admin", async () => {
  setupEnv();
  stubFetch();
  const res = await handleRequest(
    post({ op: "get", key: HOME_KEY }, adminHeaders()),
  );
  assertEquals(res.status, 403);
  assertEquals((await res.json() as { error: string }).error, "op_not_allowed");
  assertEquals(fetchCalls.length, 0);
});

// --- 018 (S1): blocked users cannot write the cache -----------------------
Deno.test("blocked SET is rejected with 403 user_blocked and never touches Upstash", async () => {
  setupEnv();
  stubFetch();
  const res = await handleRequest(
    post({ op: "set", key: HOME_KEY, value: VALID_VALUE }, blockedHeaders()),
  );
  assertEquals(res.status, 403);
  assertEquals((await res.json() as { error: string }).error, "user_blocked");
  assertEquals(fetchCalls.length, 0);
});

Deno.test("blocked DEL is rejected with 403 user_blocked and never touches Upstash", async () => {
  setupEnv();
  stubFetch();
  const res = await handleRequest(
    post({ op: "del", keys: [HOME_KEY] }, blockedHeaders()),
  );
  assertEquals(res.status, 403);
  assertEquals((await res.json() as { error: string }).error, "user_blocked");
  assertEquals(fetchCalls.length, 0);
});

Deno.test("DEL with missing Supabase env fails closed with 500, never touches Upstash", async () => {
  setupEnv();
  stubFetch();
  Deno.env.delete("SUPABASE_URL");
  Deno.env.delete("SUPABASE_SERVICE_ROLE_KEY");
  try {
    const res = await handleRequest(
      post({ op: "del", keys: [HOME_KEY] }, adminHeaders()),
    );
    assertEquals(res.status, 500);
    assertEquals((await res.json() as { error: string }).error, "server_misconfigured");
    assertEquals(fetchCalls.length, 0);
  } finally {
    setupEnv();
  }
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
    post({ op: "set", key: "nandha:nandha-cache-v2:evil", value: VALID_VALUE }, authedHeaders()),
  );
  assertEquals(res.status, 403);
});

// --- TTL cap (admin writer) -------------------------------------------------
function setCommand(): unknown[] | undefined {
  return fetchCalls.find((c) => c[0] === "SET");
}

Deno.test("admin TTL is capped at 1 day; non-admin SET never reaches the TTL logic", async () => {
  setupEnv();
  stubFetch();
  const adminRes = await handleRequest(
    post({ op: "set", key: HOME_KEY, value: VALID_VALUE, ttlSeconds: 999_999 }, adminHeaders()),
  );
  assertEquals(adminRes.status, 200);
  await adminRes.text();
  assertEquals(setCommand()?.[4], 86_400);

  stubFetch();
  const listenerRes = await handleRequest(
    post({ op: "set", key: HOME_KEY, value: VALID_VALUE, ttlSeconds: 86_400 }, nonAdminHeaders()),
  );
  assertEquals(listenerRes.status, 403);
  await listenerRes.text();
  assertEquals(setCommand(), undefined);
});

// --- Review #14: Upstash error text never reaches the client ---------------
Deno.test("review #14: a failed Upstash SET/DEL returns only the error code", async () => {
  setupEnv();
  stubFetch();
  upstashFails = true;
  const setRes = await handleRequest(
    post({ op: "set", key: HOME_KEY, value: VALID_VALUE }, adminHeaders()),
  );
  assertEquals(setRes.status, 502);
  assertEquals(await setRes.json(), { error: "upstash_failed" });

  stubFetch();
  upstashFails = true;
  const delRes = await handleRequest(
    post({ op: "del", keys: [HOME_KEY] }, adminHeaders()),
  );
  assertEquals(delRes.status, 502);
  assertEquals(await delRes.json(), { error: "upstash_failed" });
});

Deno.test("OPTIONS preflight stays unauthenticated by design (A4-3)", async () => {
  const res = await handleRequest(
    new Request(FUNCTION_URL, { method: "OPTIONS", headers: noAuthHeaders() }),
  );
  assertEquals(res.status, 200);
});

Deno.test("rate limit: 31st POST from the same IP is 429 and the hit is logged (M2)", async () => {
  setupEnv();
  stubFetch();
  // A fixed IP for all 31 calls — the per-test helpers give each
  // request a NEW IP, which would never trip the per-IP limiter.
  const fixedIpHeaders = (): Record<string, string> => ({
    "Content-Type": "application/json",
    "x-forwarded-for": "203.0.113.250",
  });
  const statuses: number[] = [];
  for (let i = 0; i < 31; i++) {
    const res = await handleRequest(
      post({ op: "set", key: HOME_KEY, value: VALID_VALUE }, fixedIpHeaders()),
    );
    statuses.push(res.status);
    await res.text();
  }
  // First 30 pass the limiter (and fail auth, no JWT sent) — the
  // 31st is rate-limited. The limit is 30/min per IP.
  assertEquals(statuses.slice(0, 30), Array(30).fill(401));
  assertEquals(statuses[30], 429);
  // M2: the 429 wrote one security_events row (rate_limited, function
  // redis-cache, this IP, no user — the call was anonymous).
  const rateUrls = fetchUrls.filter((u) => u.includes("/rest/v1/security_events"));
  assertEquals(rateUrls.length, 1);
  // And no Upstash write was attempted by the rate-limited call.
  assertEquals(fetchCalls.length, 0);
});

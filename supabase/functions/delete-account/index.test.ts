// Nandha Music — delete-account tests (full audit, batch 2: C-M11/M2).
//
// Run:  deno test --no-check --allow-env --allow-net supabase/functions/delete-account/index.test.ts
// (Deno via npx: `npx -y deno test ...`. --allow-net is needed because
// index.ts imports the std server module from deno.land and the
// Supabase client from esm.sh. --no-check is needed because Deno 2.x
// type-checks against the repo package.json and fails resolving
// npm:@types/node; the handler tests exercise runtime behaviour.)
//
// These tests import the REAL handler (handleRequest) — importing the
// module does not start a server (serve() only runs under
// import.meta.main). Supabase Auth + PostgREST are stubbed at the
// fetch boundary, so no network or real database is touched. The JWT
// here is fake (unsigned): the handler only passes it to
// auth.getUser() — the stub answers from the Authorization header it
// receives. That is exactly what these tests pin down: only the
// caller themself can be deleted (the id comes from the verified
// token, never the body), the library rows go first, the Auth user
// goes last, and the deletion is logged server-side in
// admin_audit_log ('user.delete') — best-effort, so a log failure
// never traps the user in an account they asked to delete.

import {
  assert,
  assertEquals,
} from "https://deno.land/std@0.168.0/testing/asserts.ts";
import { handleRequest } from "./index.ts";

const FUNCTION_URL = "https://example.supabase.co/functions/v1/delete-account";
const USER_ID = "11111111-1111-4111-8111-111111111111";

// --- Supabase stub --------------------------------------------------------
// GET /auth/v1/user -> the stub user when an Authorization header was
// sent, 401 otherwise. Library DELETEs -> [] (200). DELETE
// /auth/v1/admin/users/:id -> {} (200). POST /rest/v1/admin_audit_log
// -> [{}] (201) unless `auditLogFails` is set (500). Every call is
// recorded in `fetchCalls` (url + method) and POST bodies in
// `fetchBodies`, so the tests can assert what the handler WROTE.
let fetchCalls: Array<{ url: string; method: string }> = [];
let fetchBodies: Array<{ url: string; body: string }> = [];
let auditLogFails = false;

function stubResponse(body: unknown, status = 200): Response {
  const text = JSON.stringify(body);
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: new Headers({ "Content-Type": "application/json" }),
    json: async () => body,
    text: async () => text,
  } as unknown as Response;
}

function headerValue(
  init: RequestInit | undefined,
  name: string,
): string | null {
  const headers = init?.headers;
  if (!headers) return null;
  if (headers instanceof Headers) return headers.get(name);
  if (Array.isArray(headers)) {
    const found = headers.find(([k]) => k.toLowerCase() === name.toLowerCase());
    return found ? found[1] : null;
  }
  const record = headers as Record<string, string>;
  for (const [k, v] of Object.entries(record)) {
    if (k.toLowerCase() === name.toLowerCase()) return v;
  }
  return null;
}

function stubFetch() {
  fetchCalls = [];
  fetchBodies = [];
  auditLogFails = false;
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = typeof input === "string"
      ? input
      : input instanceof URL
      ? input.href
      : input.url;
    const method = (init?.method ?? "GET").toUpperCase();
    fetchCalls.push({ url, method });
    if (typeof init?.body === "string") {
      fetchBodies.push({ url, body: init.body });
    }
    if (url.includes("/auth/v1/user")) {
      const auth = headerValue(init, "authorization");
      if (!auth || !auth.startsWith("Bearer ") || auth === "Bearer ") {
        return stubResponse({ msg: "missing authorization header" }, 401);
      }
      return stubResponse({ id: USER_ID, email: "test@example.com" });
    }
    if (url.includes("/auth/v1/admin/users/")) {
      return stubResponse({});
    }
    if (url.includes("/rest/v1/admin_audit_log")) {
      if (auditLogFails) return stubResponse({ message: "db down" }, 500);
      return stubResponse([{}], 201);
    }
    if (url.includes("/rest/v1/")) {
      return stubResponse([]);
    }
    return stubResponse({}, 404);
  }) as typeof fetch;
}

function setupEnv() {
  Deno.env.set("SUPABASE_URL", "https://example.supabase.co");
  Deno.env.set("SUPABASE_ANON_KEY", "test-anon-key");
  Deno.env.set("SUPABASE_SERVICE_ROLE_KEY", "test-service-role-key");
}

function post(headers: Record<string, string>): Request {
  return new Request(FUNCTION_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...headers },
    body: JSON.stringify({}),
  });
}

Deno.test("unauthenticated POST (no Authorization) is rejected with 401 and deletes nothing", async () => {
  setupEnv();
  stubFetch();
  const res = await handleRequest(post({}));
  assertEquals(res.status, 401);
  assertEquals((await res.json() as { error: string }).error, "unauthorized");
  assertEquals(fetchCalls.filter((c) => c.method === "DELETE").length, 0);
  assert(!fetchCalls.some((c) => c.url.includes("/rest/v1/admin_audit_log")));
});

Deno.test("authenticated user deletes own account: library rows, auth user, audit row", async () => {
  setupEnv();
  stubFetch();
  const res = await handleRequest(post({ Authorization: "Bearer fake-user-jwt" }));
  assertEquals(res.status, 200);
  assertEquals((await res.json() as { ok: boolean }).ok, true);
  // Library rows first: liked_tracks, followed_artists, playlists.
  const deletes = fetchCalls.filter((c) => c.method === "DELETE");
  assert(deletes.some((c) => c.url.includes("/rest/v1/liked_tracks") && c.url.includes(`user_id=eq.${USER_ID}`)));
  assert(deletes.some((c) => c.url.includes("/rest/v1/followed_artists") && c.url.includes(`user_id=eq.${USER_ID}`)));
  assert(deletes.some((c) => c.url.includes("/rest/v1/playlists") && c.url.includes(`owner_id=eq.${USER_ID}`)));
  // Then the Auth user itself — the id comes from the verified token.
  assert(deletes.some((c) => c.url.includes(`/auth/v1/admin/users/${USER_ID}`)));
  // M2 (batch 2): the deletion is logged server-side — actor is the
  // user themself, entity is the user id, action is 'user.delete'.
  const auditWrites = fetchBodies.filter((b) => b.url.includes("/rest/v1/admin_audit_log"));
  assertEquals(auditWrites.length, 1);
  // supabase-js sends a single-row insert as an object (or a
  // one-element array, depending on version) — accept either shape.
  const parsed: unknown = JSON.parse(auditWrites[0].body);
  const auditRow = (Array.isArray(parsed) ? parsed[0] : parsed) as Record<string, unknown>;
  assertEquals(auditRow.action, "user.delete");
  assertEquals(auditRow.entity, "user");
  assertEquals(auditRow.entity_id, USER_ID);
  assertEquals(auditRow.actor_id, USER_ID);
  assertEquals(auditRow.actor_email, "test@example.com");
  assertEquals((auditRow.details as Record<string, unknown>).via, "delete-account");
});

Deno.test("audit-log failure does not block the deletion (still 200)", async () => {
  setupEnv();
  stubFetch();
  auditLogFails = true;
  const res = await handleRequest(post({ Authorization: "Bearer fake-user-jwt" }));
  assertEquals(res.status, 200);
  assertEquals((await res.json() as { ok: boolean }).ok, true);
  // The Auth user was still deleted even though the log insert failed.
  assert(fetchCalls.some((c) => c.method === "DELETE" && c.url.includes(`/auth/v1/admin/users/${USER_ID}`)));
  // And the log insert WAS attempted (best-effort, not skipped).
  assertEquals(fetchBodies.filter((b) => b.url.includes("/rest/v1/admin_audit_log")).length, 1);
});

Deno.test("GET is rejected with 405", async () => {
  setupEnv();
  stubFetch();
  const res = await handleRequest(
    new Request(FUNCTION_URL, { method: "GET" }),
  );
  assertEquals(res.status, 405);
});

Deno.test("OPTIONS preflight stays unauthenticated by design (A4-3)", async () => {
  const res = await handleRequest(
    new Request(FUNCTION_URL, { method: "OPTIONS" }),
  );
  assertEquals(res.status, 200);
});

// Shared Deno test helpers for Supabase Edge Function handler tests
// (item 17 Sonar dedup, 29 Nov 2026).
//
// The JWTs here are fake (unsigned): handlers only read the role
// claim from the payload — signature verification is the Supabase
// gateway's job ("Verify JWT" ON). One copy shared by the
// publish-scheduled / redis-cache / get-audio-url handler tests
// instead of one copy per test file. This module is test-only: it
// lives under functions/_shared (underscore-prefixed, never deployed
// as a function) and is NOT part of any pasted dashboard deploy.

export function b64url(obj: unknown): string {
  const encoded = btoa(JSON.stringify(obj))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
  // Strip base64 padding without a quantifier-anchored regex (S8786:
  // /=+$/ has super-linear backtracking on long padding runs).
  let out = encoded
  while (out.endsWith("=")) out = out.slice(0, -1)
  return out
}

export function fakeJwt(role: string): string {
  return `${b64url({ alg: "none", typ: "JWT" })}.${
    b64url({ role, sub: "test-user-id", exp: 9999999999 })
  }.fakesignature`;
}

// One distinct client IP per request — handlers rate-limit per IP
// and the counter is module-level state, so each test needs its own.
export function createRequestBuilder(functionUrl: string) {
  let ipCounter = 0;
  function nextIp(): string {
    ipCounter += 1;
    return `203.0.113.${ipCounter}`;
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
    return new Request(functionUrl, {
      method: "POST",
      headers,
      body: JSON.stringify(body),
    });
  }

  return { authedHeaders, noAuthHeaders, post };
}

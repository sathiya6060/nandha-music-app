// Nandha Music — delete-account Edge Function (Deno, Supabase).
//
// Deletes the CALLER's own account: the function verifies the JWT
// from the Authorization header, deletes the user's library rows
// (liked_tracks, followed_artists, playlists — playlist_tracks go
// away via cascade) and then the Auth user itself. The deletion is
// logged server-side in admin_audit_log ('user.delete', migration
// 020) — after the Auth row is gone that row is the only record the
// account existed.
//
// Security:
// - SUPABASE_URL / SUPABASE_ANON_KEY / SUPABASE_SERVICE_ROLE_KEY are
//   auto-injected by Supabase for Edge Functions — no manual secret
//   is needed. (Was SERVICE_ROLE_KEY, a manually-set secret whose
//   name mismatched get-audio-url's auto-injected
//   SUPABASE_SERVICE_ROLE_KEY; a misnamed secret yielded a 500
//   `misconfigured` at runtime. Standardised on the auto-injected
//   name, 28 Nov 2026.) The service_role key is NEVER hard-coded,
//   NEVER sent to the client, NEVER in the repo.
// - The caller can only delete THEMSELF: the user id comes from the
//   verified JWT (auth.getUser), never from the request body.
// - No rate-limit map here: account deletion is a rare, deliberate
//   action (the client confirms twice); a per-IP limit would only
//   add a false sense of safety on a destructive endpoint.
//
// Deploy (needs a human with Supabase dashboard access):
//   1. Dashboard -> Edge Functions -> "Create a new function",
//      name `delete-account`, paste this file. Leave "Verify JWT" ON.
//   2. No manual secret is needed: SUPABASE_SERVICE_ROLE_KEY is
//      auto-injected (SUPABASE_URL and SUPABASE_ANON_KEY likewise).
//   Or with the CLI: `supabase functions deploy delete-account`
//   (no `supabase secrets set` step any more).
//   CODE FIXED, NEEDS DEPLOY — run after this file lands:
//     supabase functions deploy delete-account
// Until deployed, the app's Profile page shows the honest "email us"
// message (deleteAccount.js returns 'not-deployed' on 404) — the
// deletion is never faked client-side.

import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "jsr:@supabase/supabase-js@2.119.2";

// Production origin only. http://localhost:5173 is allowlisted ONLY
// when the function secret ALLOW_LOCAL_DEV is set to "true" (A4-1).
const ALLOW_LOCAL_DEV = Deno.env.get("ALLOW_LOCAL_DEV") === "true";
const ALLOWED_ORIGINS = new Set(
  ALLOW_LOCAL_DEV
    ? ["https://nandhamusic.pages.dev", "http://localhost:5173"]
    : ["https://nandhamusic.pages.dev"],
);

// A4-2: unknown or missing origins get NO Access-Control-Allow-Origin
// header at all (fail closed) instead of defaulting to the production
// origin.
function isPreviewOrigin(origin: string): boolean {
  try { const u = new URL(origin); return u.protocol === 'https:' && u.hostname.endsWith('.nandhamusic.pages.dev') } catch { return false }
}
function corsHeaders(origin: string | null) {
  const headers: Record<string, string> = {
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Vary": "Origin",
  };
  if (origin && (ALLOWED_ORIGINS.has(origin) || isPreviewOrigin(origin))) {
    headers["Access-Control-Allow-Origin"] = origin;
  }
  return headers;
}

// ---------------------------------------------------------------------------
// Minimal Tigris SigV4 (review #12, 10 Dec 2026). Copied from
// get-audio-url/index.ts — each function is deployed as one pasted
// file, so the signer cannot be imported. Bucket and host are fixed
// constants (no request/env value can redirect signing). Secrets are
// read only from Edge Function secrets, used only to derive the
// signature, and never returned or logged.
// ---------------------------------------------------------------------------
const TIGRIS_BUCKET = "nandha-music-audio";
const TIGRIS_HOST = "nandha-music-audio.t3.tigrisfiles.io";
const TIGRIS_REGION = "auto";
const TIGRIS_MAX_DELETE = 1000;
// Total wall-clock budget for best-effort storage cleanup. Each Tigris
// call can wait 15 s, so a slow/hung bucket could otherwise run the
// whole function past the Edge limit BEFORE auth.admin.deleteUser —
// trapping the user in an account they asked to delete. After the
// budget the remaining orphans are skipped (logged), the account goes.
const CLEANUP_BUDGET_MS = 45_000;

type TigrisCredentials = { accessKeyId: string; secretAccessKey: string };

function tigrisWriteCredentials(): TigrisCredentials | null {
  const accessKeyId = Deno.env.get("TIGRIS_WRITE_ACCESS_KEY_ID") ||
    Deno.env.get("TIGRIS_ACCESS_KEY_ID") || "";
  const secretAccessKey = Deno.env.get("TIGRIS_WRITE_SECRET_ACCESS_KEY") ||
    Deno.env.get("TIGRIS_SECRET_ACCESS_KEY") || "";
  if (!accessKeyId || !secretAccessKey) return null;
  return { accessKeyId, secretAccessKey };
}

function encodeRfc3986(value: string): string {
  return encodeURIComponent(value).replace(
    /[!'()*]/g,
    (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`,
  );
}

function canonicalUri(key: string): string {
  return `/${key.split("/").map(encodeRfc3986).join("/")}`;
}

function hex(bytes: ArrayBuffer): string {
  return [...new Uint8Array(bytes)]
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

async function sha256Hex(value: string): Promise<string> {
  return hex(
    await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value)),
  );
}

async function hmac(
  key: ArrayBuffer | Uint8Array<ArrayBuffer>,
  value: string,
): Promise<ArrayBuffer> {
  const cryptoKey = await crypto.subtle.importKey(
    "raw",
    key,
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  return crypto.subtle.sign(
    "HMAC",
    cryptoKey,
    new TextEncoder().encode(value),
  );
}

async function signingKey(
  secretAccessKey: string,
  dateStamp: string,
): Promise<ArrayBuffer> {
  const kDate = await hmac(
    new TextEncoder().encode(`AWS4${secretAccessKey}`),
    dateStamp,
  );
  const kRegion = await hmac(kDate, TIGRIS_REGION);
  const kService = await hmac(kRegion, "s3");
  return hmac(kService, "aws4_request");
}

function amzDates(now = new Date()): { amzDate: string; dateStamp: string } {
  const iso = now.toISOString().replace(/[:-]|\.\d{3}/g, "");
  return { amzDate: iso, dateStamp: iso.slice(0, 8) };
}

// Header-signed request against the fixed bucket host. `key` "" = the
// bucket root ("/"), used for ListObjectsV2.
async function tigrisSignedRequest(options: {
  method: "GET" | "DELETE";
  key: string;
  credentials: TigrisCredentials;
  query?: Record<string, string>;
}): Promise<Response> {
  const { amzDate, dateStamp } = amzDates();
  const credentialScope = `${dateStamp}/${TIGRIS_REGION}/s3/aws4_request`;
  const payloadHash = "UNSIGNED-PAYLOAD";
  const query = options.query || {};
  const canonicalQuery = Object.keys(query)
    .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))
    .map((name) => `${encodeRfc3986(name)}=${encodeRfc3986(query[name])


}`)
    .join("&");
  const signedHeaders = "host;x-amz-content-sha256;x-amz-date";
  const canonicalHeaders = `host:${TIGRIS_HOST}\n` +
    `x-amz-content-sha256:${payloadHash}\n` +
    `x-amz-date:${amzDate}\n`;
  const canonicalRequest = [
    options.method,
    canonicalUri(options.key),
    canonicalQuery,
    canonicalHeaders,
    signedHeaders,
    payloadHash,
  ].join("\n");
  const stringToSign = [
    "AWS4-HMAC-SHA256",
    amzDate,
    credentialScope,
    await sha256Hex(canonicalRequest),
  ].join("\n");
  const signature = hex(
    await hmac(
      await signingKey(options.credentials.secretAccessKey, dateStamp),
      stringToSign,
    ),
  );
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 15_000);
  try {
    return await fetch(
      `https://${TIGRIS_HOST}${canonicalUri(options.key)}${
        canonicalQuery ? `?${canonicalQuery}` : ""
      }`,
      {
        method: options.method,
        headers: {
          "x-amz-content-sha256": payloadHash,
          "x-amz-date": amzDate,
          Authorization:
            `AWS4-HMAC-SHA256 Credential=${options.credentials.accessKeyId}/${credentialScope}, SignedHeaders=${signedHeaders}, Signature=${signature}`,
        },
        signal: controller.signal,
        redirect: "manual",
      },
    );
  } finally {
    clearTimeout(timeout);
  }
}

function decodeXmlText(value: string): string {
  return value
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, "&");
}

// Best-effort removal of the user's private Tigris submissions under
// audio/submissions/<userId>/ in TIGRIS_BUCKET. Skips silently when no
// credentials are configured; never throws (errors are logged as a
// warning without any secret or signed value).
async function deleteTigrisSubmissions(userId: string, deadline: number): Promise<void> {
  const credentials = tigrisWriteCredentials();
  if (!credentials) return;
  const prefix = `audio/submissions/${userId}/`;
  try {
    let continuation: string | null = null;
    // Paginate ListObjectsV2 (>1000 keys): follow continuation-token
    // until IsTruncated is false; cap pages to bound runtime.
    for (let page = 0; page < 100; page++) {
      if (Date.now() > deadline) {
        console.warn("delete-account: tigris cleanup budget exhausted");
        return;
      }
      const query: Record<string, string> = {
        "list-type": "2",
        "max-keys": String(TIGRIS_MAX_DELETE),
        prefix,
      };
      if (continuation) query["continuation-token"] = continuation;
      const list = await tigrisSignedRequest({ method: "GET", key: "", credentials, query });
      if (!list.ok) {
        console.warn(`delete-account: ${TIGRIS_BUCKET} list failed`, list.status);
        return;
      }
      const xml = await list.text();
      const keys = [...xml.matchAll(/<Key>([^<]*)<\/Key>/g)]
        .map((match) => decodeXmlText(match[1]))
        .filter((key) => key.startsWith(prefix) && !key.includes(".."))
        .slice(0, TIGRIS_MAX_DELETE);
      for (const key of keys) {
        if (Date.now() > deadline) {
          console.warn("delete-account: tigris cleanup budget exhausted");
          return;
        }
        try {
          const removed = await tigrisSignedRequest({ method: "DELETE", key, credentials });
          if (!removed.ok && removed.status !== 404) {
            console.warn("delete-account: tigris delete failed", removed.status);
          }
        } catch (e) {
          console.warn("delete-account: tigris delete failed", String(e));
        }
      }
      const truncated = /<IsTruncated>true<\/IsTruncated>/.test(xml);
      const token = xml.match(/<NextContinuationToken>([^<]*)<\/NextContinuationToken>/);
      if (!truncated || !token) break;
      continuation = decodeXmlText(token[1]);
    }
  } catch (e) {
    console.warn("delete-account: tigris cleanup failed", String(e));
  }
}

export async function handleRequest(req: Request): Promise<Response> {
  const origin = req.headers.get("Origin");
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders(origin) });
  }
  if (req.method !== "POST") {
    return new Response(JSON.stringify({ ok: false, error: "method_not_allowed" }), {
      status: 405,
      headers: { ...corsHeaders(origin), "Content-Type": "application/json" },
    });
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!supabaseUrl || !anonKey || !serviceRoleKey) {
    return new Response(JSON.stringify({ ok: false, error: "misconfigured" }), {
      status: 500,
      headers: { ...corsHeaders(origin), "Content-Type": "application/json" },
    });
  }

  // Verify the caller's JWT with the anon client — the user id comes
  // from this verified token, never from the request body.
  const authHeader = req.headers.get("Authorization") || "";
  const userClient = createClient(supabaseUrl, anonKey, {
    global: { headers: { Authorization: authHeader } },
    auth: { persistSession: false },
  });
  const { data: { user }, error: userError } = await userClient.auth.getUser();
  if (userError || !user) {
    return new Response(JSON.stringify({ ok: false, error: "unauthorized" }), {
      status: 401,
      headers: { ...corsHeaders(origin), "Content-Type": "application/json" },
    });
  }

  // Admin client (service_role) — deletes the user's rows, then the user.
  const admin = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false },
  });
  const userId = user.id;

  const fail = (error: string, status = 500) =>
    new Response(JSON.stringify({ ok: false, error }), {
      status,
      headers: { ...corsHeaders(origin), "Content-Type": "application/json" },
    });

  // FIX P1-12 (sole admin): never let the last admin delete themself —
  // that would orphan the admin console with no way back in.
  const { data: roleRows, error: roleError } = await admin
    .from("user_roles")
    .select("user_id, role")
    .eq("role", "admin");
  if (roleError) return fail("role_check_failed");
  const admins = (roleRows || []).map((r: { user_id: string }) => r.user_id);
  if (admins.includes(userId) && admins.length <= 1) {
    return fail("sole_admin", 409);
  }

  // FIX (review): service_role has no SELECT on the library tables, so
  // filtered DELETEs failed with 42501 and blocked every deletion.
  // liked_tracks / followed_artists / recent_searches CASCADE from
  // auth.users, and migration 027 makes user playlists cascade too —
  // deleting the auth user below removes them all.

  // Orphans: remove the user's own artist submissions from the legacy
  // Supabase bucket AND from Tigris. Best-effort — storage errors are
  // logged, they must not trap the user in the account. (Restored
  // 10 Dec 2026: an earlier edit accidentally dropped this block, so
  // deleteTigrisSubmissions was defined but never called.)
  const deadline = Date.now() + CLEANUP_BUDGET_MS;
  try {
    const prefix = `audio/submissions/${userId}`;
    for (let page = 0; page < 100 && Date.now() <= deadline; page++) {
      const { data: files } = await admin.storage.from("audio").list(prefix, { limit: 1000, offset: 0 });
      const paths = (files || []).map((f: { name: string }) => `${prefix}/${f.name}`);
      if (paths.length === 0) break;
      await admin.storage.from("audio").remove(paths);
      if (paths.length < 1000) break;
    }
  } catch (e) {
    console.warn("delete-account: submission cleanup failed", String(e));
  }
  await deleteTigrisSubmissions(userId, deadline);

  const { error: deleteError } = await admin.auth.admin.deleteUser(userId);
  if (deleteError) {
    return new Response(JSON.stringify({ ok: false, error: "delete_failed" }), {
      status: 500,
      headers: { ...corsHeaders(origin), "Content-Type": "application/json" },
    });
  }

  // M2 (full audit, batch 2): the self-deletion is logged server-side
  // in admin_audit_log (migration 020 adds 'user.delete' to the
  // action CHECK). After deleteUser the auth row is gone, so this row
  // is the only record the account existed. The actor is the user
  // themselves — the id comes from the verified JWT, never the body.
  // Best-effort with a console warning: a log failure must never
  // trap the user in an account they asked to delete (the 200 is
  // returned either way).
  try {
    const { error: logError } = await admin.from("admin_audit_log").insert({
      actor_id: userId,
      actor_email: user.email ?? null,
      action: "user.delete",
      entity: "user",
      entity_id: userId,
      details: { email: user.email ?? null, via: "delete-account" },
    });
    if (logError) console.warn("delete-account: audit log failed", logError.message);
  } catch (e) {
    console.warn("delete-account: audit log failed", String(e));
  }

  return new Response(JSON.stringify({ ok: true }), {
    headers: { ...corsHeaders(origin), "Content-Type": "application/json" },
  });
}

// Exported for tests (supabase/functions/delete-account/index.test.ts):
// importing this module must NOT start a server — serve() only runs
// when the file is the Deno entrypoint.
if (import.meta.main) {
  serve(handleRequest);
}

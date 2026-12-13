// Cloudflare Pages Function: CSP violation report collector.
// _headers points report-uri / report-to at /api/csp-report; before
// this file existed that path 404'd and reports were dropped.
// Accept the report, log a bounded summary (never the raw body —
// reports can carry URLs with query strings), answer 204.
// SECURITY FIX (9 Dec 2026): unauthenticated endpoint — cap logged
// reports per isolate per minute so a flood cannot spam the logs.
// Always 204 (browsers must not retry); extra reports are dropped.
const LOG_LIMIT_PER_MIN = 60
let windowStart = 0
let logged = 0

export async function onRequestPost({ request }) {
  const now = Date.now()
  if (now - windowStart > 60_000) {
    windowStart = now
    logged = 0
  }
  if (logged >= LOG_LIMIT_PER_MIN) return new Response(null, { status: 204 })
  logged += 1
  try {
    // Reject oversized bodies before buffering them.
    const declared = Number(request.headers.get('content-length') || 0)
    if (declared > 16384) return new Response(null, { status: 204 })
    const text = await request.text();
    if (text.length <= 16384) {
      const parsed = JSON.parse(text);
      const first = Array.isArray(parsed) ? parsed[0] : parsed;
      const report = first?.['csp-report'] ?? first?.body ?? first;
      console.log('csp-report', JSON.stringify({
        directive: report?.['violated-directive'] ?? report?.effectiveDirective ?? null,
        blocked: typeof (report?.['blocked-uri'] ?? report?.blockedURL) === 'string'
          ? String(report?.['blocked-uri'] ?? report?.blockedURL).slice(0, 200)
          : null,
      }));
    }
  } catch {
    // Malformed report: still 204 — browsers must not retry/noise.
  }
  return new Response(null, { status: 204 });
}

export function onRequest() {
  return new Response(null, { status: 204 });
}

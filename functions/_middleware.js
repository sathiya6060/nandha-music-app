// Soft-404 fix: Cloudflare Pages SPA fallback serves index.html (200)
// for every unknown path. Known SPA routes pass through; unknown
// routes get the same shell with a REAL 404 status (React renders
// NotFound), and unknown asset-like paths get a plain 404 instead of
// HTML masquerading as JS/CSS/images.
const KNOWN = [
  /^\/$/, /^\/(discover|search|library|liked|playlists|epk|profile|submit|settings|login|signup|press|artist|about|forgot-password|reset-password|privacy|terms|cookies|refund)\/?$/,
  /^\/(playlist|artist|album|track|mix)\/[^/]+\/?$/,
  /^\/admin(\/.*)?$/,
]
export function isKnownRoute(pathname) {
  return KNOWN.some((re) => re.test(pathname))
}
export async function onRequest(context) {
  const url = new URL(context.request.url)
  const { pathname } = url
  if (pathname.startsWith('/api/') || isKnownRoute(pathname)) return context.next()
  const last = pathname.split('/').pop() || ''
  if (last.includes('.')) {
    // Asset-like: serve it if it really exists, else real 404.
    const res = await context.next()
    const type = res.headers.get('content-type') || ''
    if (res.status === 200 && !type.includes('text/html')) return res
    return new Response('Not found', { status: 404, headers: { 'content-type': 'text/plain; charset=utf-8' } })
  }
  // Unknown page route: SPA shell (NotFound UI) with real 404 status.
  try {
    const shell = await context.env.ASSETS.fetch(new URL('/index.html', url))
    const headers = new Headers(shell.headers)
    headers.set('content-type', 'text/html; charset=utf-8')
    headers.set('cache-control', 'no-cache')
    return new Response(shell.body, { status: 404, headers })
  } catch {
    return new Response('Not found', { status: 404, headers: { 'content-type': 'text/plain; charset=utf-8' } })
  }
}

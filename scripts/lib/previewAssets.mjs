// Preview propagation helpers (deploy run 50502866307: PageSpeed best-practices
// 0.96 from a stale JS asset 404 while Cloudflare preview propagated).
export function parseAssetUrls(html, base) {
  const urls = new Set()
  for (const m of String(html).matchAll(/(?:src|href)="([^"]+\.(?:js|css)(?:\?[^"]*)?)"/g)) {
    try { urls.add(new URL(m[1], base).href) } catch { /* ignore malformed */ }
  }
  return [...urls]
}
export function isAllowedPreviewBase(value) {
  try {
    const u = new URL(value)
    return u.protocol === 'https:' && (u.hostname === 'nandhamusic.pages.dev' || u.hostname.endsWith('.nandhamusic.pages.dev'))
  } catch { return false }
}
export function versionMatches(json, expectedSha) {
  if (!expectedSha) return Boolean(json && json.version)
  const sha = String((json && (json.commitSha || json.commit)) || '')
  return sha.length >= 7 && (expectedSha.startsWith(sha) || sha.startsWith(expectedSha))
}

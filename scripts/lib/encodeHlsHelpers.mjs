// Pure helpers for scripts/encode-hls.mjs, split out so they can be unit-tested
// without running the encoder (which reads env and exits on import).

/**
 * Trim an env value, falling back when it is unset, empty, or whitespace-only.
 * Workflow inputs often expand to "" rather than being absent, and a blank
 * bucket/endpoint must not shadow the default.
 */
export function envValue(raw, fallback = '') {
  const value = String(raw ?? '').trim()
  return value || String(fallback ?? '').trim()
}

/**
 * Parse a PostgREST response body already read as text. Successful writes
 * with `Prefer: return=minimal` can come back 201/204 with an empty (or
 * whitespace-only) body, where res.json() would throw on an otherwise
 * successful request; empty means "no representation", i.e. null.
 */
export function parseRestBodyText(text) {
  if (!String(text ?? '').trim()) return null
  return JSON.parse(text)
}

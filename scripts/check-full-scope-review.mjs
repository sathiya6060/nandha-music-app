// Full-scope review gate: every PR must attest the whole surface was
// reviewed, not only files in the diff. The line must name every area.
import { readFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'

export const FULL_SCOPE_AREAS = ['migrations', 'edge functions', 'lib', 'admin', 'pages', 'workflows', 'gap-register']

export function evaluateFullScopeReview(body = '') {
  const line = String(body).split(/\r?\n/).find((entry) => /^- \[x\] Full-scope review:/i.test(entry.trim()))
  if (!line) return { ok: false, missing: [...FULL_SCOPE_AREAS], reason: 'missing full-scope review acknowledgement in PR body' }
  const text = line.toLowerCase()
  const missing = FULL_SCOPE_AREAS.filter((area) => !text.includes(area))
  if (!/\bchecked\b/.test(text)) missing.push('checked')
  return missing.length
    ? { ok: false, missing, reason: `full-scope review acknowledgement is missing: ${missing.join(', ')}` }
    : { ok: true, missing: [], reason: 'full-scope review acknowledgement covers all areas' }
}

function prBodyFromEvent() {
  if (!process.env.GITHUB_EVENT_PATH) return ''
  try { return JSON.parse(readFileSync(process.env.GITHUB_EVENT_PATH, 'utf8'))?.pull_request?.body ?? '' } catch { return '' }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const result = evaluateFullScopeReview(prBodyFromEvent())
  console.log(`${result.ok ? 'PASS' : 'FAIL'} full-scope review gate: ${result.reason}`)
  if (!result.ok) process.exit(1)
}

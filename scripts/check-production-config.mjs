#!/usr/bin/env node
// Fails (exit 1) when the PRODUCTION build in ./dist is not the build the
// deploy secrets describe. Run by deploy.yml (and by `PREDEPLOY_PRODUCTION=1
// bash scripts/pre-deploy-check.sh` for a manual deploy).
//   EXPECTED_SUPABASE_URL=<VITE_SUPABASE_URL> \
//   EXPECTED_TURNSTILE_SITE_KEY=<VITE_TURNSTILE_SITE_KEY> \
//   node scripts/check-production-config.mjs
// No CLI arguments: the scanned folder is always <repo>/dist/assets
// (resolved from this file's location), so no user-supplied path is read.
// Why: the app is deliberately fail-open without VITE_TURNSTILE_SITE_KEY
// (forms work, no widget). v1.2.4 went live with no Turnstile widget because
// the key was absent from the build environment.
// What it proves: the bundle contains EXACTLY the Supabase URL and Turnstile
// site key that the deploy environment declares, and no Turnstile test key.
// What it cannot prove: that the key is valid in Cloudflare, that the
// Supabase dashboard enforces CAPTCHA/confirmation, or that SMTP works.
import { readdirSync, readFileSync, existsSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const assets = join(dirname(fileURLToPath(import.meta.url)), '..', 'dist', 'assets')
const problems = []
const expectedUrl = (process.env.EXPECTED_SUPABASE_URL || '').trim().replace(/\/+$/, '')
const expectedKey = (process.env.EXPECTED_TURNSTILE_SITE_KEY || '').trim()
const expectedRedisUrl = (process.env.EXPECTED_UPSTASH_REDIS_REST_URL || process.env.VITE_UPSTASH_REDIS_REST_URL || '').trim().replace(/\/+$/, '')
const expectedRedisToken = (process.env.EXPECTED_UPSTASH_REDIS_REST_TOKEN || process.env.VITE_UPSTASH_REDIS_REST_TOKEN || '').trim()

if (!expectedUrl) problems.push('EXPECTED_SUPABASE_URL is not set (deploy secret VITE_SUPABASE_URL missing)')
if (!expectedKey) problems.push('EXPECTED_TURNSTILE_SITE_KEY is not set (deploy secret VITE_TURNSTILE_SITE_KEY missing)')
if (expectedKey && !/^0x4[A-Za-z0-9_-]{15,}$/.test(expectedKey)) {
  problems.push('EXPECTED_TURNSTILE_SITE_KEY is not a production Turnstile key (must start 0x4; 0x1/0x3 are test keys)')
}
if (!existsSync(assets)) {
  console.error(`no ${assets}; run the build first`)
  process.exit(2)
}

const text = readdirSync(assets)
  .filter((f) => f.endsWith('.js'))
  .map((f) => readFileSync(join(assets, f), 'utf8'))
  .join('\n')

if (expectedUrl && !text.includes(expectedUrl)) problems.push('build does not contain the expected Supabase URL')
if (expectedKey && !text.includes(expectedKey)) problems.push('build does not contain the expected Turnstile site key: signup would ship without the right CAPTCHA widget')
const analyticsProvider = (process.env.EXPECTED_ANALYTICS_PROVIDER || '').trim().toLowerCase()
const analyticsUrl = (process.env.EXPECTED_ANALYTICS_URL || '').trim().replace(/\/+$/, '')
const analyticsKey = (process.env.EXPECTED_ANALYTICS_KEY || '').trim()
if (analyticsProvider || analyticsUrl || analyticsKey) {
  // 16 Dec 2026: deploy.yml never passed VITE_ANALYTICS_*, so PostHog
  // silently shipped unconfigured ("PostHog unknown" in admin).
  if (!analyticsProvider || !analyticsUrl || (analyticsProvider !== 'plausible' && !analyticsKey)) {
    problems.push('analytics provider/url/key must all be set together (partial = silent off)')
  } else {
    if (!text.includes(analyticsUrl)) problems.push('build does not contain the expected analytics URL')
    if (analyticsKey && !text.includes(analyticsKey)) problems.push('build does not contain the expected analytics key')
  }
}
if (/\b0x[13][A-Za-z0-9_-]{15,}\b/.test(text)) problems.push('a Turnstile TEST key (0x1/0x3...) is present in the build')

if (expectedRedisUrl && !text.includes(expectedRedisUrl)) problems.push('build does not contain the expected Upstash Redis URL')
if (expectedRedisUrl || expectedRedisToken) {
  if (!expectedRedisUrl || !expectedRedisToken) {
    problems.push('Upstash Redis URL/token must both be set (one missing = silent fallback)')
  } else {
    try {
      const ping = await fetch(`${expectedRedisUrl}/ping`, { headers: { Authorization: `Bearer ${expectedRedisToken}` } })
      if (!ping.ok) problems.push(`Upstash Redis PING failed status ${ping.status} — wrong/rotated read token, deploy refused`)
    } catch { problems.push('Upstash Redis PING network error — deploy refused') }
  }
}

if (problems.length) {
  console.error('production config check FAILED:\n- ' + problems.join('\n- '))
  process.exit(1)
}
console.log('production config check: OK (expected Supabase URL + Turnstile site key present, no test key)')

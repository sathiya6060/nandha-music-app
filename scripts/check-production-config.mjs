#!/usr/bin/env node
// Fails (exit 1) when a PRODUCTION build is missing the config that makes
// signup safe. Run by deploy.yml after the build.
//   node scripts/check-production-config.mjs [distDir]
// Why: the app is deliberately fail-open without VITE_TURNSTILE_SITE_KEY
// (forms work, no widget). That is right for dev/CI, wrong for production:
// v1.2.4 went live with no Turnstile widget because the key was absent from
// the build environment. A deploy must never ship that silently.
import { readdirSync, readFileSync, existsSync } from 'node:fs'
import { join } from 'node:path'

const dist = process.argv[2] || 'dist'
const assets = join(dist, 'assets')
if (!existsSync(assets)) { console.error(`no ${assets}; run the build first`); process.exit(2) }

const js = readdirSync(assets).filter((f) => f.endsWith('.js'))
const text = js.map((f) => readFileSync(join(assets, f), 'utf8')).join('\n')
const problems = []
if (!/https:\/\/[a-z0-9]+\.supabase\.co/.test(text)) problems.push('no Supabase project URL in the build (VITE_SUPABASE_URL missing)')
// Turnstile site keys start with 0x4 (managed) / 0x1 (always-pass test) / 0x3 (always-fail test).
const key = text.match(/\b0x4[A-Za-z0-9_-]{15,}\b/)
if (!key) problems.push('no Cloudflare Turnstile site key (0x4...) in the build (VITE_TURNSTILE_SITE_KEY missing): signup would ship with no CAPTCHA widget')
if (/\b0x[13][A-Za-z0-9_-]{15,}\b/.test(text) && !key) problems.push('only a Turnstile TEST key is present')
if (problems.length) { console.error('production config check FAILED:\n- ' + problems.join('\n- ')); process.exit(1) }
console.log('production config check: OK (Supabase URL + Turnstile site key present)')

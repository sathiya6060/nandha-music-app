#!/usr/bin/env node
// Verifies the PUBLIC Supabase Auth settings that protect signup.
//   SUPABASE_URL=https://<ref>.supabase.co SUPABASE_ANON_KEY=<anon> node scripts/check-auth-settings.mjs [siteUrl]
// - GET /auth/v1/settings (public): email signup on, auto-confirm OFF
//   (otherwise the confirmed-email gate in get-audio-url is meaningless).
// - Optional siteUrl: the live bundle must reference Turnstile (client side wired).
//   Only the production origin is accepted, so a caller-supplied URL can
//   never turn this monitor into an SSRF probe.
// It cannot prove server-side CAPTCHA enforcement or SMTP delivery — those
// need the dashboard / a mailbox (see docs/signup-security.md). It never
// creates an account.
const PRODUCTION_SITE = 'https://nandhamusic.pages.dev'

function stripTrailingSlashes(value) {
  let end = value.length
  while (end > 0 && value[end - 1] === '/') end -= 1
  return value.slice(0, end)
}

function hasTurnstileSiteKey(js) {
  const marker = '0x4'
  let index = js.indexOf(marker)
  while (index !== -1) {
    let valid = 0
    for (let i = index + marker.length; i < js.length; i += 1) {
      const code = js.charCodeAt(i)
      const isAlphaNumeric =
        (code >= 48 && code <= 57) ||
        (code >= 65 && code <= 90) ||
        (code >= 97 && code <= 122)
      if (!isAlphaNumeric && js[i] !== '_' && js[i] !== '-') break
      valid += 1
    }
    if (valid >= 15) return true
    index = js.indexOf(marker, index + marker.length)
  }
  return false
}

const url = process.env.SUPABASE_URL
const key = process.env.SUPABASE_ANON_KEY
if (!url || !key) { console.error('SUPABASE_URL and SUPABASE_ANON_KEY are required'); process.exit(2) }
const site = process.argv[2]
if (site && stripTrailingSlashes(site) !== PRODUCTION_SITE) {
  console.error(`siteUrl must be ${PRODUCTION_SITE}`)
  process.exit(2)
}
const problems = []
const res = await fetch(`${stripTrailingSlashes(url)}/auth/v1/settings`, { headers: { apikey: key } })
if (!res.ok) { console.error(`auth settings HTTP ${res.status}`); process.exit(1) }
const s = await res.json()
const emailEnabled = s.external?.email === true
const autoConfirm = s.mailer_autoconfirm === true
const autoConfirmKnownOff = s.mailer_autoconfirm === false
const signupDisabled = s.disable_signup === true
if (!autoConfirmKnownOff) problems.push('mailer_autoconfirm is not false: email confirmation is OFF')
if (!emailEnabled) problems.push('email provider is not enabled')
if (signupDisabled) problems.push('signup is disabled (expected open)')
console.log(`auth: email=${emailEnabled} autoconfirm=${autoConfirm} disable_signup=${signupDisabled}`)

if (site) {
  // The site key is inlined in the entry bundle, but the Turnstile
  // script URL lives in the lazily loaded TurnstileWidget chunk, so
  // both markers must be aggregated across the whole bundle graph —
  // requiring them in the entry file alone false-fails the monitor.
  const html = await (await fetch(PRODUCTION_SITE)).text()
  const queue = [...html.matchAll(/src="(\/assets\/[A-Za-z0-9_.-]+\.js)"/g)].map((m) => m[1])
  const seen = new Set()
  let foundScript = false
  let foundKey = false
  while (queue.length > 0 && seen.size < 200 && !(foundScript && foundKey)) {
    const path = queue.shift()
    if (seen.has(path)) continue
    seen.add(path)
    const js = await (await fetch(PRODUCTION_SITE + path)).text()
    if (js.includes('challenges.cloudflare.com/turnstile')) foundScript = true
    if (hasTurnstileSiteKey(js)) foundKey = true
    for (const m of js.matchAll(/(?:^|["'`(/])((?:assets\/|\.\/)[A-Za-z0-9_.-]+\.js)/g)) {
      const chunk = '/assets/' + m[1].split('/').pop()
      if (!seen.has(chunk)) queue.push(chunk)
    }
  }
  const found = foundScript && foundKey
  console.log(`turnstile in bundle: ${found} (script=${foundScript} key=${foundKey} files=${seen.size})`)
  if (!found) problems.push('Turnstile script + site key not found in the live bundle')
}
if (problems.length) { console.error('FAILED:\n- ' + problems.join('\n- ')); process.exit(1) }
console.log('auth settings: OK')

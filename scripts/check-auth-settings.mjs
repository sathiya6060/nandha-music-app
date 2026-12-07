#!/usr/bin/env node
// Verifies the PUBLIC Supabase Auth settings that protect signup.
//   SUPABASE_URL=https://<ref>.supabase.co SUPABASE_ANON_KEY=<anon> node scripts/check-auth-settings.mjs [siteUrl]
// - GET /auth/v1/settings (public): email signup on, auto-confirm OFF
//   (otherwise the confirmed-email gate in get-audio-url is meaningless).
// - Optional siteUrl: the live bundle must reference Turnstile (client side wired).
// It cannot prove server-side CAPTCHA enforcement or SMTP delivery — those
// need the dashboard / a mailbox (see docs/signup-security.md). It never
// creates an account.
const url = process.env.SUPABASE_URL
const key = process.env.SUPABASE_ANON_KEY
if (!url || !key) { console.error('SUPABASE_URL and SUPABASE_ANON_KEY are required'); process.exit(2) }
const problems = []
const res = await fetch(`${url.replace(/\/+$/, '')}/auth/v1/settings`, { headers: { apikey: key } })
if (!res.ok) { console.error(`auth settings HTTP ${res.status}`); process.exit(1) }
const s = await res.json()
if (s.mailer_autoconfirm !== false) problems.push('mailer_autoconfirm is not false: email confirmation is OFF')
if (s.external?.email !== true) problems.push('email provider is not enabled')
if (s.disable_signup === true) problems.push('signup is disabled (expected open)')
console.log(`auth: email=${s.external?.email} autoconfirm=${s.mailer_autoconfirm} disable_signup=${s.disable_signup}`)

const site = process.argv[2]
if (site) {
  const html = await (await fetch(site)).text()
  const m = html.match(/src="(\/assets\/[^"]+\.js)"/g) || []
  let found = false
  for (const tag of m) {
    const js = await (await fetch(site.replace(/\/+$/, '') + tag.slice(5, -1))).text()
    if (/challenges\.cloudflare\.com\/turnstile/.test(js) && /0x4[A-Za-z0-9_-]{15,}/.test(js)) { found = true; break }
  }
  console.log(`turnstile in bundle: ${found}`)
  if (!found) problems.push('Turnstile script + site key not found in the live bundle')
}
if (problems.length) { console.error('FAILED:\n- ' + problems.join('\n- ')); process.exit(1) }
console.log('auth settings: OK')

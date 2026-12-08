# Signup security — what protects full-song access (and how to verify it)

Full songs are signed only for signed-in users whose email is confirmed
(accounts created on/after 2026-11-30; `EMAIL_CONFIRMATION_CUTOFF` in
`supabase/functions/get-audio-url`). That gate is only real if Supabase
Auth really requires confirmation, Turnstile blocks bots, and mail is
delivered. Check all three.

## 1. Automatic (monitor.yml, every 15 min)
`scripts/check-auth-settings.mjs` reads the public
`/auth/v1/settings` and FAILS when `mailer_autoconfirm` is not `false`
(confirmation switched off), email signup is off, or the live bundle has no
Turnstile script + site key. Secrets for the workflow: `SUPABASE_URL`,
`SUPABASE_ANON_KEY` (both public values).
It never creates an account.

## 1b. Deploy gate (deploy.yml / manual deploys)
`scripts/check-production-config.mjs` (no CLI arguments; always scans
`dist/assets`) fails the deploy unless the bundle contains EXACTLY the
Supabase URL and Turnstile site key declared in the `production` Environment
secrets (`EXPECTED_*` = the `VITE_*` secrets), the declared key is a
production key (`0x4...`), and no Turnstile test key is present. The app is
fail-open without the key (dev/CI), so without this gate v1.2.4 shipped with
no CAPTCHA widget (verified live 8 Dec 2026).

Limits, stated plainly:
- It proves the bundle matches what you declared, not that the key is valid in
  Cloudflare or that the Supabase dashboard enforces CAPTCHA (section 2).
- It protects `deploy.yml` and `PREDEPLOY_PRODUCTION=1 bash
  scripts/pre-deploy-check.sh` only. Nothing technical stops someone with a
  Cloudflare token from running `wrangler pages deploy` by hand and skipping
  it. Mitigation: keep the Cloudflare API token ONLY in the GitHub
  `production` Environment (not on laptops), and let `monitor.yml` flag a
  live site that lacks the Turnstile key within 15 minutes.

## 2. Manual (dashboard — cannot be read from outside)
- [ ] Supabase -> Authentication -> Sign In / Providers -> Email:
      **Confirm email = ON**.
- [ ] Supabase -> Authentication -> Attack Protection: **CAPTCHA protection =
      ON, provider Cloudflare Turnstile, secret key = Turnstile secret**.
      (Without this the widget is cosmetic: a script can call the Auth API
      directly and skip it.)
- [ ] Cloudflare -> Turnstile: widget hostnames include the production domain;
      `VITE_TURNSTILE_SITE_KEY` in the deploy secrets equals the site key.
- [ ] Authentication -> Rate Limits: sign-ups/hour per IP set to a low value
      (e.g. 10-20), email sends/hour matched to your SMTP plan.

## 3. SMTP (confirmation + reset mails)
Supabase's built-in sender is only for testing (very small limit, shared
domain, often spam-foldered). Use custom SMTP with no card, e.g. Brevo free
(300 mails/day) or Resend free (100/day) with your own domain (SPF + DKIM).
- [ ] Authentication -> SMTP Settings: custom SMTP **enabled**, sender on your
      domain.
- [ ] Sign up with a mailbox YOU own: confirmation mail arrives < 1 min, not
      in spam, "show original" shows SPF=PASS and DKIM=PASS.
- [ ] Forgot-password mail arrives and the link works once.
- [ ] Record date + result below.

| Date | Check | Result |
|---|---|---|
| (not yet run) | SMTP delivery / SPF / DKIM | |
| (not yet run) | CAPTCHA enforced server-side | |

## 4. Known limit
Anyone can still create many confirmed accounts with disposable mailboxes;
the per-user mint limit (60/h, flag at 200/h) and the burst alert
(`audio_mint_burst_alert` view) are the throttle. Offline pins are capped at
10 tracks / 7 days per browser. This raises the cost of bulk ripping; it
does not make a streamed MP3 impossible to copy.

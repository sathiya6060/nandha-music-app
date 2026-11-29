# Auth — Nandha Music

Supabase Auth (email + password only; Google OAuth is disabled in the
dashboard and its button is hidden — see `src/pages/Login.jsx`).
Admin access is the `officialnandhamusic@gmail.com` allowlist plus the
`is_admin()` RPC — never a shared password, never a password-based
admin grant. Nothing in this document changes that.

Status (29 Nov 2026): the code in this repo implements everything
below. The dashboard toggles and third-party sign-ups in
[Morning steps](#morning-steps-blocked--do-not-do-at-night) are NOT
done — they need Sathiya in the morning, in the dashboards.

## What the app does (item 06, 29 Nov 2026)

- **Forgot password** — `/forgot-password` sends a reset email via
  `resetPasswordForEmail` (redirect to `/reset-password`).
  The success copy is neutral on purpose: *"If an account exists for
  this email, a reset link is on its way"* — the page never confirms
  or denies whether an address has an account.
- **Reset page** — `/reset-password` exchanges the emailed link for a
  recovery session (`detectSessionInUrl` + `getSession()`), then
  `updateUser({ password })`. An expired / already-used / malformed
  link shows *"This reset link is expired or invalid"* with a
  request-a-new-link action — never the password form.
- **Email-not-confirmed resend** — when sign-in fails with the
  unconfirmed-email error, `/login` offers a *Resend confirmation
  email* button (`supabase.auth.resend({ type: 'signup' })`). It is
  offered ONLY for that failure, never as a blind probe.
- **Distinct error messages** — `authErrorKind()` in
  `src/lib/authHelpers.js` maps each failure to its own message:
  wrong password, unconfirmed email, already-registered (sign-up),
  weak password, sign-in rate limit, email-send limit, built-in
  sender refusing a non-team address, expired link, failed CAPTCHA,
  blocked account, config error. One deliberate exception — see
  [the enumeration tradeoff](#the-enumeration-tradeoff) below.
- **CAPTCHA / Turnstile** — Cloudflare Turnstile widget on sign-in,
  sign-up and forgot-password, gated on `VITE_TURNSTILE_SITE_KEY`.
  With no key configured the forms work exactly as today (no widget,
  submit never blocked). With a key, submit waits for the token and
  passes it as `captchaToken` to Supabase, which verifies it
  server-side. The widget alone is NOT protection — see
  [Turnstile](#turnstile-cloudflare-free).
- **Session expiry** — Supabase refreshes tokens silently
  (`autoRefreshToken: true`). When the refresh token itself is dead
  (expired / revoked), supabase-js emits `SIGNED_OUT`; `auth.jsx`
  then shows a *"Your session expired. Sign in again"* banner
  (dismissable, never a crash, never a silent drop to guest). An
  explicit sign-out never triggers the banner.

## Supabase Auth rate limits

Source: Supabase docs, "Rate limits"
(`supabase.com/docs/guides/auth/rate-limits`), checked 29 Nov 2026.
Limits are configurable in the dashboard under
**Authentication > Rate Limits**; the table below is the default.

| Operation | Limited by | Default limit |
|---|---|---|
| Emails sent by Supabase Auth (all email-sending endpoints) | Project | **2 emails/hour with the built-in sender.** Configurable only with custom SMTP or a Send Email hook (starts at 30/hour). |
| SMS sent by Supabase Auth | Project | 30 SMS/hour |
| Sign-ups and sign-ins (`/signup`, `/recover`, `/resend`, `/magiclink`, `/otp`, `/user`) | IP address | 30 requests / 5 minutes, bursts up to 30 |
| Send OTPs / magic links (`/otp`) | User | 60-second window before a new request for the same user |
| Signup confirmation request (`/signup`) | User | 60-second window before a new request for the same user |
| Password reset request (`/recover`) | User | 60-second window before a new request for the same user |
| Verification requests (`/verify`) | IP address | 30 requests / 5 minutes, bursts up to 30 |
| Token endpoint (`/token` — password, refresh, ID token, PKCE) | IP address | 150 requests / 5 minutes, bursts up to 30 |
| MFA challenge create / verify | IP address | 15 requests / minute, bursts up to 30 (not configurable) |
| Anonymous sign-ins | IP address | 30 / hour |

What this means for this app, in practice:

- **The 2-emails/hour built-in cap is the binding constraint.**
  One sign-up + one password reset in the same hour exhausts the
  whole project's email allowance. Every reset/resend click after
  that fails with `over_email_send_rate_limit` (HTTP 429) until the
  hour rolls over. The app surfaces this as its own message
  (*"Too many emails sent right now…"*), distinct from the sign-in
  rate limit.
- **The 60-second per-user cooldown** is why the resend button can
  fail immediately after a sign-up: the user must wait 60 seconds
  between two emails of the same kind to the same address.
- **The 30-requests/5-minutes per-IP sign-in limit** is per IP, not
  per account — a shared network (one house, one office NAT) shares
  one bucket. The app surfaces it as *"Too many attempts. Wait a
  few minutes and try again."*
- **Token refresh (150 / 5 min per IP)** is far above what one
  browser needs; a refresh failure in practice means the refresh
  token is dead (expiry/revocation), not the rate limit — hence the
  session-expired banner instead of a retry loop.

## SMTP — the built-in sender is not for production

Supabase's own docs say the default email service is not meant for
production use:

- It only delivers to addresses in the Supabase organization's
  **Team** settings. Anyone else gets `email_address_not_authorized`
  — the app surfaces this as its own message (*"Password resets are
  not available yet — the email service is still being set up…"*).
- It sends at most **2 emails per hour** across the whole project,
  and Supabase says that number can change without notice.

Until custom SMTP is configured, password reset and confirmation
emails only work for team addresses, and barely even then. The code
is ready; the sender is the blocker.

### Free SMTP options (free tier only — no card)

Prices checked 29 Nov 2026 against the vendors' own pricing pages
(via public comparisons dated Oct–Nov 2026). Re-check the pricing
page on the day — free tiers change.

| Provider | Free tier | Notes |
|---|---|---|
| **Resend** (recommended — simplest) | 3,000 emails/month, max **100/day**, 3 domains, 30-day log retention | SMTP relay included; no card for free. |
| **Brevo** | **300 emails/day** (~9,000/month if spread evenly), no card | Highest daily free allowance; account must be approved for sending before it works. |
| Mailjet | 6,000/month, 200/day | Also free, no card. |
| Mailgun | 100/day | Free tier is 100/day; paid starts $15/mo. |

Recommendation: **Resend** first (simplest setup, enough for a
label's auth mail: sign-ups + resets are a handful a day), Brevo if
daily volume ever passes 100/day. Either is fine — the Supabase side
is identical (host, port 587, username, SMTP password/API key).

## Turnstile (Cloudflare, free)

- Turnstile is **free with unlimited challenges** on the standard
  plan — no request caps, no paid plan required, works without
  Cloudflare DNS.
- Supabase supports Turnstile natively (Auth > Bot and Abuse
  Protection > Enable CAPTCHA protection, provider: Cloudflare
  Turnstile). The **secret key** goes in the Supabase dashboard
  only; the **site key** (public) goes in `VITE_TURNSTILE_SITE_KEY`
  (`.env`, never committed with a real value — see `.env.example`).
- The frontend already passes `captchaToken` on sign-up, sign-in,
  password reset and confirmation resend. **Deploy the frontend
  first, then enable the dashboard toggle** — once Supabase requires
  a CAPTCHA, any sign-in without a token is refused, including from
  users still running the previous build.
- The widget fails open if `challenges.cloudflare.com` is
  unreachable (the form still submits; Supabase rejects token-less
  calls once enforcement is on, and the user sees the mapped
  CAPTCHA error). A client-side-only block would be security
  theatre that costs availability — the server-side check is the
  real gate.
- Tokens expire after 5 minutes and are single-use; the widget
  clears its token on expiry and the form blocks until it completes
  again.
- **CSP already allows it.** `public/_headers` permits
  `https://challenges.cloudflare.com` in `script-src`, `frame-src`
  and `connect-src` (added with this PR) — without that, the
  browser would block the widget script and its iframe even with a
  key configured. Nothing else in the CSP changed.

## The enumeration tradeoff

**Wrong password and unknown email show the same message, on
purpose.** Supabase returns the identical error (`Invalid login
credentials`) for both, because distinguishing them would let
anyone probe which email addresses have accounts on this site.
This app keeps that behaviour: the sign-in copy says *"Wrong email
or password"* without naming which half.

What IS distinguished (because Supabase itself distinguishes it,
and it leaks nothing beyond what the API already reveals):

- unconfirmed email (the sign-in attempt itself proves the caller
  knows the address + password path — the resend button only
  appears after that failed sign-in, never on a cold form);
- already-registered on sign-up (Supabase's sign-up endpoint
  reveals this by design; the message points at sign-in instead);
- rate limits, email-send limits, expired links, CAPTCHA failures,
  blocked accounts.

The forgot-password success copy stays neutral for the same reason:
it never confirms whether the address has an account. The only
exceptions are transient/setup failures (config error, rate limit,
sender not set up) — those describe the *service*, not the account.

## Morning steps (BLOCKED — do not do at night)

No sign-ups were made for any service. Each step needs Sathiya,
in the dashboards, in this order:

1. **Redirect URL (5 min, Supabase dashboard, free).**
   Authentication > URL Configuration > Redirect URLs — add
   `https://nandhamusic.pages.dev/reset-password`
   (and `http://localhost:4173/reset-password` for local testing).
   Without this, Supabase refuses to send reset emails at all.
   Also confirm **Site URL** is `https://nandhamusic.pages.dev`.
2. **SMTP provider (15 min + approval wait, free tier).**
   Create a free **Resend** account (resend.com — 3,000/mo,
   100/day, no card) or **Brevo** (brevo.com — 300/day, no card,
   needs account approval). Verify the sending domain (or use the
   provider's sandbox domain first), create an SMTP credential /
   API key, then in Supabase: Authentication > Emails > SMTP
   Settings > Enable Custom SMTP, enter host / port 587 / username /
   password. Then raise the email limit in Authentication > Rate
   Limits from 30/hour to fit the busiest hour (start at 30/hour;
   raise only as volume grows). Test with a reset to a non-team
   address.
3. **Turnstile keys (10 min, free).**
   Cloudflare dashboard (free account) > Turnstile > Add widget:
   name `Nandha Music`, hostnames `nandhamusic.pages.dev` and
   `localhost`, widget mode Managed. Copy the **Site key** into
   `VITE_TURNSTILE_SITE_KEY` in `.env` (rebuild + deploy — the
   frontend must ship first), then paste the **Secret key** in
   Supabase: Authentication > Bot and Abuse Protection > Enable
   CAPTCHA protection > Cloudflare Turnstile > Save. Test sign-in
   with the new build; test that a token-less sign-in is refused
   only AFTER the frontend is live.
4. **Auth dashboard toggles — decisions still open (do NOT flip
   without Sathiya's call).**
   - **Confirm email**: currently OFF (users can sign in
     immediately). Turning it ON makes the resend flow live for
     every new sign-up — decide with the SMTP step, since
     confirmations need working email.
   - **Leaked-password protection**: currently DISABLED. Turning it
     ON (HaveIBeenPwned check on sign-up / password change) costs
     nothing and blocks known-breached passwords — recommended when
     SMTP lands.
   - **CAPTCHA protection**: covered by step 3 — OFF until then.
   None of these is flipped by this PR; the code works correctly
   under every combination (no key = no widget; confirmation OFF =
   resend button simply never triggers).

## Rollback

All of item 06 is frontend-only (routes, error mapping, widget).
No migration, no Edge Function change, no dashboard change ships
with it. Rollback is a normal revert + redeploy of the previous
build; the old build's auth behaviour (generic errors, no reset
page) returns with it. The `/reset-password` links already emailed
(if any) simply stop resolving to a page — Supabase links are
single-use and short-lived, so nothing lingers.

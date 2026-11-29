# Privacy-friendly product analytics (item #5)

Product analytics for Nandha Music, behind the consent banner. No
analytics exists in production today; this change adds the code and
the wiring, but **no provider account exists yet** — until one is
created and the env vars below are set, the module is a no-op and the
app behaves exactly as before.

## Design

- **Provider-agnostic.** One API — `track(event, props)` in
  `src/lib/analytics.js` — with a small adapter per provider. The
  provider is chosen by env config, not by code changes.
- **Consent-gated.** Nothing is sent before the user clicks Accept on
  the consent banner (`src/components/ConsentBanner.jsx` calls
  `recordConsent()`, which stores the choice plus an ISO timestamp in
  localStorage under `nandha-consent-record`; the plain
  `nandha-consent` key is kept for back-compat). Declining changes
  nothing about the app — analytics simply never fires.
- **No third-party script is ever loaded.** Events go to the
  provider's HTTP ingestion endpoint via `fetch` (keepalive). There is
  no tracker script to leak data before consent, and no new dependency.
- **No PII, by construction.** Props pass an allowlist
  (`trackId`, `genre`, `source`, `guest`, `liked`, `queryLength`).
  Emails, user ids, names and tokens are dropped, never hashed-and-sent
  (there is no legitimate use for them in product analytics). Search
  queries are never sent — only the query *length*. Playlist names are
  never sent. PostHog uses the fixed distinct id `anonymous`.
- **Best-effort, never blocking.** A failed send is swallowed; a
  misconfigured provider is a no-op. Analytics can never break
  playback, sign-up, or any other main function.
- **Free tier only.** PostHog EU (1M events/mo free) and self-hosted
  Umami (free) fit the free-tier-only rule; Plausible Cloud does not
  (trial-only, $9/mo after) and is documented as such below.

## Events

| Event | When | Props |
|---|---|---|
| `play_start` | `PlayerContext.play()` (double-tap deduped) | `trackId`, `genre`, `guest` |
| `gate_hit` | 5s guest gate fires (timeupdate or seek clamp) | `trackId` |
| `signup` | Sign-up completes with a session (`Login.jsx`) | — |
| `like` | A track is liked (`TrackRow.jsx`) | `trackId` |
| `playlist_create` | A user playlist is created (`Playlists.jsx`) | — |
| `search_no_results` | A settled search returns 0 results (`Search.jsx`) | `queryLength` |

## Provider options

All three are GDPR-friendly (EU hosting available, no cookies by
default, no cross-site tracking). Pick one in the morning — the code
supports all three, so the choice is an account + env vars, not a
rebuild of the feature.

### Plausible (simplest — but NOT free)

- **What:** Lightweight, open-source, cookie-free analytics.
- **Hosting:** Cloud at https://plausible.io (servers in Germany,
  EU) or self-hosted.
- **Free tier:** Plausible Cloud has **no free tier** ($9/mo after a
  30-day trial) — it breaks the free-tier-only rule for ongoing use.
  Self-hosting is free forever (needs a server). Use it only via the
  trial for evaluation, or self-hosted.
- **Setup:** create account → add site `nandhamusic.pages.dev` →
  copy nothing (no script needed — we use the Events API).
- **Env:**
  - `VITE_ANALYTICS_PROVIDER=plausible`
  - `VITE_ANALYTICS_URL=https://plausible.io`
  - `VITE_ANALYTICS_DOMAIN=nandhamusic.pages.dev`
  - `VITE_ANALYTICS_KEY=` (leave empty)

### Umami (recommended if self-hosting is preferred)

- **What:** Open-source, cookie-free, self-hosted-first analytics.
- **Hosting:** Self-hosted (free; needs a small server / free-tier
  host) or Umami Cloud (paid, US-hosted — prefer self-host for EU).
- **Free tier:** Self-hosted is free. Umami Cloud has no free tier.
- **Setup:** deploy Umami → create website → copy the website ID.
- **Env:**
  - `VITE_ANALYTICS_PROVIDER=umami`
  - `VITE_ANALYTICS_URL=https://<your-umami-host>`
  - `VITE_ANALYTICS_KEY=<website id>`

### PostHog EU (recommended — the genuine free tier)

- **What:** Full product analytics (funnels, retention, session
  replay). Heavier than needed for six events, but the free tier is
  generous and it is the only option here with a real free tier that
  needs no server of our own.
- **Hosting:** EU cloud at https://eu.i.posthog.com (data stays in
  the EU). **Do not use the US cloud (`us.i.posthog.com`).**
- **Free tier:** 1M events/month free — far above this app's volume.
- **Setup:** create project in the EU region → copy the project API
  key (`phc_…`). Keep autocapture and session replay **off** (we send
  only the six events above).
- **Env:**
  - `VITE_ANALYTICS_PROVIDER=posthog`
  - `VITE_ANALYTICS_URL=https://eu.i.posthog.com`
  - `VITE_ANALYTICS_KEY=phc_…`

## Morning signup steps (BLOCKED — needs the user / a browser)

> ⚠️ No account was created by the agent (no browser access, no
> sign-up done). Do these in the morning, then set the env vars.

1. **Pick a provider** (recommendation: **PostHog EU** — the only
   option with a genuine free tier and no server to run; **Umami
   self-hosted** if a free-forever host is preferred; Plausible Cloud
   is trial-only, not free, so it is not the pick under the
   free-tier-only rule).
2. **Create the account** on the provider's site and add the site:
   domain `nandhamusic.pages.dev`.
3. **Copy the values** the provider gives you (domain for Plausible,
   website ID for Umami, `phc_…` API key for PostHog EU).
4. **Set the env vars** in both places (Vite embeds `VITE_*` at build
   time — the values must be present *before* the build):
   - Local `.env` (for the next build), and
   - Cloudflare Pages → nandhamusic project → Settings →
     Environment variables (production): `VITE_ANALYTICS_PROVIDER`,
     `VITE_ANALYTICS_URL`, `VITE_ANALYTICS_DOMAIN` (Plausible),
     `VITE_ANALYTICS_KEY` (Umami/PostHog).
5. **Rebuild + redeploy** (the normal flow: pre-deploy-check →
   wrangler deploy → live-verify). No code change is needed.
6. **Verify live:** accept the consent banner in the browser, play a
   song, and confirm the event appears in the provider dashboard
   (Plausible Realtime / Umami realtime / PostHog Live events). Then
   decline the banner in a fresh private window and confirm nothing
   is recorded.

## Testing

- Unit: `src/lib/__tests__/analytics.test.js` — no events before
  consent, events fire after consent, no-op without provider config,
  no PII in payloads, consent record round-trips, failed sends never
  throw. Run with `npm test`.
- Manual (after a provider is configured): accept the banner, play a
  track, like it, create a playlist, search a nonsense string — each
  should appear once in the provider dashboard; decline the banner and
  repeat — nothing should appear.

## Privacy notes (for item #15's privacy page)

- Lawful basis: consent (the banner). No data is collected before it.
- Data collected: six event names + the allowlisted props above.
  No IP-based profiling is done by the app; providers are configured
  cookie-free (Plausible/Umami) or with autocapture off (PostHog).
- Retention: whatever the provider's default is; Plausible/Umami keep
  aggregated stats indefinitely, PostHog EU defaults apply — state
  the provider's retention in the privacy page once chosen.
- Deletion: there is no per-user data to delete (anonymous events,
  no user ids) — note this in the privacy page.

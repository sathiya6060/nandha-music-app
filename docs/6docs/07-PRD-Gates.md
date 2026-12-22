# 07. PRD Gate Matrix — every PRD line and what enforces it

Version: v1.2.53 · 19 Dec 2026 · Source: `01-PRD.md` (v1.2.28 state) · Owner: Sathiya

Rule: a PRD requirement without a gate is a promise, not a guarantee. Every
line of the PRD is listed once. Status is honest:

- **GATE** = a test or workflow fails CI/deploy by itself when it breaks.
- **PARTIAL** = something checks part of it (named), the rest is open.
- **MANUAL** = a person must check; nothing blocks it.
- **NONE** = no check found (action named).
- **UNVERIFIED** = never proven on the live site.

"Where": PR = pull-request CI (mock backend), PREVIEW = deploy-stop on the
Cloudflare preview, LIVE = after deploy on the live site (failure rolls back),
SCHED = scheduled workflow. Evidence paths are checked to exist by
`src/lib/__tests__/prdGatesContract.test.js`, so this table cannot rot.

## A. Roles
| # | PRD line | Gate / evidence | Where | Status |
|---|---|---|---|---|
| A1 | Guest: browse, search | `e2e/guest.spec.js`, `e2e/search-server.spec.js`, `e2e/live-cover.spec.js` | PR, PREVIEW, LIVE | GATE |
| A2 | Guest: 5-second preview per song, gate sheet, sign in for full song | `e2e/security.spec.js`, `e2e/guest.spec.js`, `supabase/functions/get-audio-url/index.test.ts`, `scripts/live-playback-check.mjs` | PR, LIVE | GATE |
| A3 | Listener: full songs, likes, playlists, library, queue, repeat/shuffle | `e2e/listener.spec.js`, `e2e/playlists.spec.js`, `src/lib/__tests__/userLibrary.test.js` | PR | GATE (mock). Live signed-in: UNVERIFIED (`synthetic.yml` needs the E2E_LISTENER secrets) |
| A4 | Artist: edit only own tracks/albums/lyrics (RLS) | `supabase/tests/018_audit_batch1_artist_surface.test.sql`, `supabase/tests/029_revoke_review_columns_authenticated.test.sql` | PR | GATE |
| A5 | Admin: all content, roles, curated playlists, release status | `e2e/admin.spec.js` (12 sections), `supabase/tests/016_fix_admin_self_protection.test.sql` | PR | GATE (mock). Live admin: UNVERIFIED (Turnstile blocks automation) |
| A6 | Admin only via signed-in email allowlist | `src/lib/__tests__/auth.test.js`, `src/lib/__tests__/securitySourceScan.test.js`, `docs/admin-authorisation-audit.md` | PR | GATE |

## B. Scope (live)
| # | PRD line | Gate / evidence | Where | Status |
|---|---|---|---|---|
| B1 | Home feed | `e2e/live-cover.spec.js`, `e2e/visual.spec.js` | PR, PREVIEW, LIVE | GATE |
| B2 | Search Tamil + English, as you type | `e2e/search-server.spec.js`, `e2e/live-cover.spec.js`, `e2e/protection-gates.spec.js` | PR, PREVIEW, LIVE | GATE |
| B3 | Albums / artists / playlists pages | `e2e/live-cover.spec.js` (detail pages found from Home), `e2e/playlists.spec.js` | PR, PREVIEW, LIVE | GATE |
| B4 | Player: play, pause, next, previous, card toggle | `e2e/live-cover.spec.js` | PR, PREVIEW, LIVE | GATE (card toggle on a card already playing: PARTIAL) |
| B5 | Queue | `e2e/listener.spec.js`, `src/lib/__tests__/` queue tests | PR | GATE |
| B6 | Liked songs | `e2e/listener.spec.js`, `src/lib/__tests__/userLibrary.test.js` | PR | GATE (mock) |
| B7 | Daily Mix | `e2e/visual.spec.js` (screenshot), `e2e/live-cover.spec.js` (card play) | PR | PARTIAL: no test asserts the mix content rule |
| B8 | Guest 5-sec gate + signed audio | see A2; `supabase/functions/get-audio-url/index.test.ts` | PR, LIVE | GATE |
| B9 | Signed-in full playback | `e2e/signed-playback.spec.js` | SCHED | UNVERIFIED (workflow never green; owner secrets) |
| B10 | Tamil-only lyrics: one `ta` row, 40 lines, no English | no test found asserting this | none | UNVERIFIED: add an SQL test (language = 'ta' only, <= 40 lines) |
| B11 | Aarti alarm: time validation | `e2e/a11y.spec.js`, `e2e/permanent-gate.spec.js`, unit tests | PR | PARTIAL; required-or-not decision PENDING (owner) |
| B12 | Admin panel: tracks/albums/artists/playlists/lyrics, release scheduling | `e2e/admin.spec.js`, `e2e/release-scheduling.spec.js`, `supabase/tests/023_p0_catalog_hygiene_and_server_plays.test.sql` | PR | GATE (mock). Scheduled-publish live: UNVERIFIED |
| B13 | Catalog: real songs only, no demo data | `e2e/no-demo-data.spec.js`, `supabase/tests/023_p0_catalog_hygiene_and_server_plays.test.sql` | PR | GATE |

## C. Success criteria
| # | PRD line | Gate / evidence | Where | Status |
|---|---|---|---|---|
| C1 | Click-to-play under 1.5 s every deploy | `scripts/live-playback-check.mjs`, `e2e/live-cover.spec.js` (PLAY_BUDGET_MS = 1500), `e2e/permanent-gate.spec.js` | PREVIEW, LIVE | GATE. Phone-real-device: UNVERIFIED |
| C2 | Redis HIT verified | `e2e/redis-cache-auth.spec.js` | SCHED | UNVERIFIED (synthetic never green) |
| C3 | Zero app console errors/warnings | `e2e/gate.js`, `e2e/permanent-gate.spec.js`, `e2e/live-cover.spec.js` | PR, PREVIEW, LIVE | GATE (auth pages: one exact Turnstile 401 allowlist) |
| C4 | Zero Sonar open issues | CI job "SonarCloud Code Analysis" | PR | GATE |
| C5 | Free tier only, no paid service/card | `src/lib/__tests__/freeTierContract.test.js` | PR | PARTIAL: blocks paid SDKs in dependencies; cannot see console plan changes (owner) |
| C6 | Admin publishes a song end-to-end without code | `e2e/admin.spec.js`, `e2e/release-scheduling.spec.js` | PR | PARTIAL (mock only; live UNVERIFIED) |

## D. Hold / out of scope
| # | PRD line | Gate / evidence | Status |
|---|---|---|---|
| D1 | No new features until app is issue-free | PR template checkbox, `scripts/check-pr-rules.mjs` (R1/R2) | MANUAL |
| D2 | PR #72 new UI on hold | none | MANUAL |
| D3 | Never claim production-ready / 100% download blocking | `docs/audio-security.md` honest limits | MANUAL |
| D4 | HLS_ENFORCE stays OFF until segment proof + pin decision | `supabase/functions/get-audio-url/index.test.ts` tests both modes | PARTIAL: the OFF setting itself is not gated (console env) |

## E. Pending / unverified (PRD list) and their gate
| # | PRD item | Gate that would close it | Status |
|---|---|---|---|
| E1 | Signed-in HLS / direct-segment proof | `e2e/signed-playback.spec.js` on SCHED | UNVERIFIED |
| E2 | Guest 401 console source | `e2e/live-cover.spec.js` fails on any 4xx on non-auth pages | GATE for new ones; known auth-page Turnstile 401 allowlisted |
| E3 | Card aria-label Play/Pause | `e2e/live-cover.spec.js` (control names), `e2e/a11y.spec.js` | GATE |
| E4 | Phone notification / deep link, fresh APK | none (device) | MANUAL |
| E5 | Confirmation-mail proof | none | MANUAL (owner, Supabase SMTP) |
| E6 | Backup-restore proof | `docs/backups.md` | MANUAL (owner, restore drill) |
| E7 | Scheduled-publish proof | `.github/workflows/publish-scheduled.yml`, `e2e/release-scheduling.spec.js` (mock) | UNVERIFIED live |

## F. Maintenance rule
| # | PRD line | Gate / evidence | Status |
|---|---|---|---|
| F1 | Every change updates affected docs (version/date/changelog) | `scripts/check-pr-rules.mjs` R2 (runtime change needs a `docs/6docs` change) | GATE |
| F2 | This matrix stays true | `src/lib/__tests__/prdGatesContract.test.js` (every evidence path exists) | GATE |

## Open actions from this matrix
1. B10: SQL test for Tamil-only / 40-line lyrics (UNVERIFIED today).
2. B7: assert the Daily Mix content rule.
3. B11 + owner: decide if Aarti song selection is required.
4. C2/E1/B9/A3: owner adds `E2E_LISTENER_EMAIL` / `E2E_LISTENER_PASSWORD`, one green `synthetic.yml` run.
5. D4: record `HLS_ENFORCE` state in the gap register after each console change.

## Changelog
- 19 Dec 2026 (v1.2.53): matrix created from PRD v1.2.28 state; every evidence path checked by a contract test.

- 19 Dec 2026 v1.2.58: deploy #34 CLS source fix (captcha settings-loading hide, topbar/footer/discover reserves) + gate-rules audit. PR gates 10/10 on #149; deploy #34 cover 44/48 CLS fail, production skipped, live v1.2.44. Security Scan disabled by owner, preview-only.

- Gate-vs-code audit 113 checks: 99 PASS, 14 MISS = 3 e2e gate.js imports (fixed v1.2.58), 10 private routes not in _routes include by design (static SPA, no Function quota; public SEO routes included), 1 deploy-step name expectation (actual step exists with different name). PRD PARTIAL/UNVERIFIED rows unchanged, no fake green.


## 20-row mismatch resolution (20 Dec 2026, v1.2.58)

| Row | Resolution | Status |
|---|---|---|
| A3 signed-in live | E2E listener secrets empty = exact blocker, never invent | UNVERIFIED |
| A5 admin live | live smoke after deploy; secrets blocker for full E2E | UNVERIFIED |
| B4 card toggle | cover player play/pause + pause-buffering unit; card-specific live assert pending | PARTIAL |
| B7 Daily Mix | daypart content contract in prdGatesContract | GATE |
| B9 signed-in playback | secrets blocker as A3 | UNVERIFIED |
| B10 Tamil lyrics | supabase/tests/039_tamil_lyrics.test.sql in SQL CI | GATE |
| B11 Aarti | song optional is current decision; alarm save contract | GATE |
| B12 admin scheduled | publish-scheduled workflow history + live smoke after deploy | UNVERIFIED |
| C1 phone | physical device manual, owner | UNVERIFIED |
| C5 free tier | freeTierContract + service list; console tier owner-verified | PARTIAL |
| C6 admin MFA | owner console manual | UNVERIFIED |
| D1 no new features | PR template checklist contract | GATE |
| D2 PR72 rule | PR template + pr-rules R1/R2 | GATE |
| D3 never claim | doc claim contract, UNVERIFIED rows stay | GATE |
| D4 HLS_ENFORCE OFF | code default OFF contract; live env value not readable | GATE code / UNVERIFIED live env |
| E1 HLS live | signed playback after deploy | UNVERIFIED |
| E2 guest 401 | redis-cache-auth + protection gates | GATE |
| E4 rollback drill | manual drill pending owner window | UNVERIFIED |
| E5 private audio | manual proof pending | UNVERIFIED |
| E6 stale cache | phone manual pending | UNVERIFIED |
| E7 scheduled publish | workflow run history checked after deploy | UNVERIFIED |

- 20 Dec 2026 v1.2.65: deploy #40 async CLS fix - delayed-mock CI CLS enforcement (<=0.05), layout reserves, captcha slot; Security Scan disabled preview-only.

- v1.2.67 (20 Dec 2026): deploy #43 CLS source fix (topbar selector, captcha slot, detail/discover reserves).

- v1.2.69 (20 Dec 2026): inline CLS reserves topbar/auth/captcha.

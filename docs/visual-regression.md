# Visual regression + axe-core accessibility (backlog #9, 29 Nov 2026)

## What runs

| Spec | What it does |
|---|---|
| `e2e/visual.spec.js` | Full-page screenshots at 390 / 768 / 1440px for `/`, `/search`, `/library`, `/discover`, `/track/vaazhvinil-orumurayenum`, `/login`, compared against baselines in `e2e/visual-baselines/`. |
| `e2e/a11y.spec.js` | `@axe-core/playwright` on every route above (plus the `/admin` → `/login` redirect target). Asserts **zero serious/critical** violations (WCAG 2.0/2.1/2.2 A + AA). |

Both run in `npm run test:e2e` locally and in CI (`.github/workflows/ci.yml`).
`playwright.config.js` maps screenshots to `e2e/visual-baselines/<route>-<width>.png`
via `snapshotPathTemplate`, and honours `E2E_PORT` (default 4173) so a
preview server on another port can be used for parallel local runs.

## Baselines are the loaded state

Baselines are committed screenshots of the app with the real backend
answering. In CI there is no backend (no env vars), so backend routes
(`/`, `/search`, `/discover`, `/track/:slug`) render their honest error
state there. The visual spec **never compares the error state against
the loaded-state baseline**: in CI it saves the error-state screenshot
to `test-results/visual-capture/` and skips the comparison. Static
routes (`/library`, `/login`) compare in both environments. `/admin`
has no signed-in session in E2E, so it redirects to `/login`; there is
no admin baseline — the test skips cleanly instead of screenshotting
the login page twice under the admin name.

## Masking (why those boxes are blank in the diff)

Playwright blanks the masked regions before comparing. Home is the
only route with masks — its content rotates on a calendar:

| Masked region | Why it must be masked |
|---|---|
| Song of the Day (`data-testid="song-of-the-day"`) | A different track (different cover art) every day. |
| Daily Mix (`data-testid="daily-mix"`) | Day-seeded shuffle — same tracks, different order each day. |
| Daypart section (`data-testid="daypart-section"`) | Heading + genre rows follow the time of day (morning / afternoon / evening). |

The transient player notice (`.player-notice`, "Could not play this
track — try again" when a signed-audio mint fails behind the proxy)
is deliberately **not** masked: masking a conditionally present
element backfires — the baseline (captured without it) shows the text
underneath, while a run with it shows the magenta mask box, and the
mask rectangle itself becomes the diff (seen 29 Nov 2026 on
discover-390). The spec instead waits for the notice to auto-dismiss
(4s, see `PlayerContext.jsx`) before screenshotting. Discover also
waits for the mini player bar (its autoplay) before screenshotting,
for the same determinism reason.

The `data-testid` hooks are on the three sections in `src/pages/Home.jsx`
— one attribute each, no visual or behavioural change.

Everything else compares unmasked, with `maxDiffPixelRatio: 0.01`
(absorbs sub-pixel font/cover rendering differences, e.g. the Daylist
subtitle following the daypart). Animations are disabled for every
screenshot so spinners and transitions cannot flake the comparison.
Covers are lazy-loaded remote images: the spec waits for them
(`waitForImages` in `e2e/mode.js`) before screenshotting.

## Known residual flake risks

- **Aarti alarm auto-play**: on a fresh profile the default 06:00
  alarm is already due, so the app-shell watcher would auto-play a
  devotional song 30s after load and pop the mini player bar into
  screenshots nondeterministically. Both specs call
  `suppressAartiAlarm()` (in `e2e/mode.js`) before the first
  navigation, seeding the "fired today" flag so the alarm never fires
  during the run — the displayed alarm time stays at its default.
  Baselines are therefore bar-free by design; the bar state is
  covered functionally by `e2e/guest.spec.js`, and `e2e/a11y.spec.js`
  has a dedicated test that plays a track and runs axe with the bar
  open (backend only).

- **Popular/Trending row order** is sorted by live play counts. If the
  relative order changes (e.g. a track overtakes another), the row
  re-orders and the diff fails. Refresh the baselines (below) — do not
  mask the row, it is real content worth catching.
- **Streak hero** reads localStorage; Playwright uses a fresh profile
  per run, so the count is deterministically 0.

## Updating baselines

Only refresh baselines after reviewing the diff — a changed screenshot
is the test doing its job. View the new screenshot first (it must show
the real loaded app, not skeletons or an error state), then:

```bash
# From the repo root, with the preview server running (E2E_PROXY set
# locally — see playwright.config.js):
E2E_PROXY=http://127.0.0.1:18080 E2E_PORT=4174 npx playwright test e2e/visual.spec.js --update-snapshots
git status e2e/visual-baselines/   # review exactly what changed
```

Each committed `.png` has a `.png.b64` mirror used by the Playwright
global setup. Keep both files byte-identical when updating a baseline;
the setup now fails on a mismatch rather than silently replacing the PNG
with stale screenshot data.

Never run `--update-snapshots` in CI (no backend there) or against an
error state — that would bake the error page in as the baseline.

## CI artifacts

The `check` job uploads an artifact named `visual-and-e2e-evidence`
on every run (`if: always()`), containing:

- `e2e/visual-baselines/` — the committed baselines the run compared against.
- `test-results/` — Playwright failure traces/screenshots and the
  `visual-capture/` error-state shots from backend routes in CI.

Download it from the run page to inspect a red visual diff.

## Accessibility policy

No axe rule is disabled and no violation is suppressed. A
serious/critical violation fails the spec — fix the component. If a
genuine violation cannot be fixed inside the item that found it, list
it explicitly in the PR body and keep the assertion red until it is
fixed; do not weaken the assertion. Moderate/minor findings are
printed to the test output (`[axe:<route>] non-blocking …`) so the
next item can pick them up.

## CI Linux baseline rule (26 Dec 2026, visual-testing gate)

- Screenshot baselines are generated ONLY on CI Linux: dispatch
  `.github/workflows/update-visual-baselines.yml` (ubuntu-latest,
  manual only). It runs `playwright test e2e/visual.spec.js
  --update-snapshots`, encodes `.png.b64` twins and uploads an
  artifact for review; it never auto-commits. Playwright official
  docs (playwright.dev/docs/test-snapshots): rendering varies by
  host OS, baselines must be generated in the same environment that
  compares them. Never generate baselines on local Windows/macOS.
- Mask dynamic content mandatory: `song-of-the-day`, `daily-mix`,
  `daypart-section` masked, frozen clock `FROZEN_TIME`, animations
  disabled, `maxDiffPixelRatio: 0.05`. Locked by
  `src/lib/__tests__/visualGate.test.js` (at least 19 baselines).
- Free limits verified official 26 Dec 2026 before any signup:
  GitHub Docs billing says standard GitHub-hosted runners are
  free for public repositories (docs.github.com billing,
  GitHub Actions); Playwright visual comparisons are built-in.
  No third-party visual service signup (Percy/Chromatic) needed;
  their free limits remain UNVERIFIED and unused.



















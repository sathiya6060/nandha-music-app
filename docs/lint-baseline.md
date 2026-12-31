# Lint baseline (S10, 27 Nov 2026 — zeroed by item 10, 29 Nov 2026)

`npx oxlint` — **0 warnings, 0 errors** (was 35 warnings on 29 Nov
2026 before item 10; 36 on 27 Nov 2026; 233 on 27 Nov 2026 before
the S10 pass). `scripts/pre-deploy-check.sh` gates on
`--max-warnings 0`, so no warning can ever land again — a new
warning fails the deploy check, it is not documented away.

## Item 10 (29 Nov 2026) — count 35 → 0

All 35 warnings were fixed genuinely in code — no `eslint-disable`
suppressions added, no code deleted to cut the count. The fixes, by
rule (each preserves behaviour; vitest 407/407 + e2e green after):

### `react(only-export-components)` — 14

A component file must only export components. Two shapes of fix,
both the split the rule itself suggests:

- **Helpers moved to a lib file** (the component stays, its
  importers change one line each): `TrackRow.jsx` helpers
  (`getLikedIds`, `isLiked`, `toggleLiked`, `formatDuration`) →
  `src/lib/trackUtils.js`; `Library.jsx` helpers
  (`getUserPlaylists`, `getFollowedArtistIds`, `USER_PLAYLISTS_KEY`,
  `FOLLOWED_KEY`) → `src/lib/libraryData.js`.
- **Provider moved to its own file** (the hook stays, one importer
  changes): `AuthProvider` → `src/lib/AuthProvider.jsx`,
  `ToastProvider` → `src/lib/ToastProvider.jsx`.
- **PlayerContext split three ways** (the provider is 1400 lines, so
  the helpers + hook moved instead): pure helpers + consts
  (`PREVIEW_SECONDS`, `DOUBLE_TAP_GRACE_MS`, `guestPreviewEnded`,
  `stoppedPlayerState`, `resolvePlayTarget`, `isPlayable`,
  `formatTime`) → `src/player/playerHelpers.js`; the context object
  → `src/player/playerContext.js` (the rule flags a context
  exported from a component file — verified by probe); the hook →
  `src/player/usePlayer.js`. `PlayerContext.jsx` now exports only
  `PlayerProvider`.

### `react(set-state-in-effect)` — 11

All fixed with the documented React patterns — no effect that
syncs with an external system was touched (those are not flagged):

- **Adjust during render** (the "adjusting state when a prop
  changes" pattern): `TopBar.jsx` (URL query + focus), `Search.jsx`
  (deep-link query), `PlaylistDetail.jsx` (playlist derived via
  `useMemo`, reorder reset on id/curated change), `Artist.jsx`
  (follow state on artist change), `PlayerBar.jsx` (popovers on
  full-player open), `MobilePlayer.jsx` (panels/view on track
  change — the close-timer clear stays in an effect, it reads a
  ref), `PlayerContext.jsx` (queue re-resolve on catalog version;
  preview-gate clear on sign-in — the ref follows via the existing
  sync effect in the same commit).
- **Lazy init**: `AuthProvider.jsx` (`configError`,
  `loading` — both fixed for the session, env vars are build-time),
  `ConsentBanner.jsx` (`visible` from localStorage).
- **Derive during render**: `Search.jsx` (`searching` is exactly
  `query !== debounced` — what the old effect's set/unset did).

### `react-hooks(exhaustive-deps)` — 6

- **Fake `version` deps made real** (5): the admin `version`
  counter only existed to force a memo to re-read localStorage.
  The overrides now live in state: `adminStore.js` exports the
  raw loaders (`loadAdminTracks/Albums/Artists/Playlists`) and the
  four `getMerged*` take an optional `overrides` param (null =
  old behaviour, read localStorage); each admin page holds its
  overrides in state and `bumpVersion` re-reads them into it.
  Same for `SiteSettings.jsx`: the Song of the Day override lives
  in state (`loadSongOfDay()`), passed to `getSongOfTheDayFrom`
  via a new optional 3rd param.
- **Missing dep added** (1): `MixPage.jsx` subtitle memo now lists
  `lang` — behaviourally identical (`t`/`tp` identities already
  change with `lang`), it just states the dep honestly.

### `react(refs)` — 2

- `useUnsavedGuard.jsx`: `dirtyRef` sync moved into an effect
  (declared first, so the unmount-save cleanup below reads the
  fresh value).
- `Discover.jsx`: `isPlayingRef` sync moved into an effect declared
  BEFORE the autoplay effect, so the autoplay tick always reads
  the value from the latest committed render.

### `react(purity)` — 2

- `SiteSettings.jsx`, `Dashboard.jsx`: the `today` label now comes
  from a shared `useToday()` hook (`src/admin/lib/useToday.js`) —
  the date lives in state (initialized once per mount, refreshed
  at midnight), so the render stays pure and the label stays
  current. (Probe: `useState(() => new Date())` and
  `date.toLocaleDateString()` are NOT flagged; `useMemo(() =>
  new Date()…)` IS.)

## History (kept: how the count got to 35)

## Demo-removal batch (27 Nov 2026) — count 39 → 36

The count had drifted to 39 since the items 5–12 batch (+3 gross from
the two one-off `mobile-verify/debug-marakka-source*.js` scripts created
during the 3-song verification, −1 for `DEMO_ROLES` removed with demo
mode). The approved Ponytail delete-list for this batch removed both
debug scripts (−3), so the count is back to **36**.

- `mobile-verify/debug-marakka-source.js` — 1 `no-unused-vars`
  warning, deleted (one-off Marakka diagnosis scratch).
- `mobile-verify/debug-marakka-source2.js` — 2 `no-unused-vars`
  warnings (unused `fs` import, unused catch param), deleted.
- `src/lib/auth.jsx` — `DEMO_ROLES` export removed with demo mode, so
  the `only-export-components` count for `auth.jsx` drops from 3 to 2
  (`ADMIN_EMAILS`, `useAuth`).

## OCR review of the prod sweep (27 Nov 2026) — count 36 → 37

- `src/player/PlayerBar.jsx:115` — `react(set-state-in-effect)` (+1,
  accepted, same pattern as the other 10): the review fix closes the
  mini-bar sleep sheet + queue popover when the full player opens
  (`isPlayerOpen` effect). It synchronizes local popover state with a
  context-owned state change — exactly what effects are for, and it
  covers every `openPlayer` caller (PlayerBar's two buttons AND
  `Track.jsx:66,91`), which per-button close handlers would miss. The
  alternative (lifting popover state into context) is a refactor out of
  scope for a review fix.

## Items 5–12 batch (27 Nov 2026) — count 34 → 36

The Ponytail audit of this batch added two new accepted warnings
(+3 gross, −1 fixed by the approved deletions):

- `src/lib/toast.jsx:42` — `react(only-export-components)` (+1): `useToast`
  exported alongside `ToastProvider`, same accepted pattern as the
  other 14. The hook is used (App.jsx + 6 pages), not dead.
- `src/pages/MixPage.jsx:77` — `react-hooks(exhaustive-deps)` (+1,
  **false positive**, DO NOT "fix"): the subtitle memo reads `lang`
  but lists `[mix, id, t, tp]`; `t`/`tp` identities change with `lang`
  via the i18n `useMemo(..., [lang])`, so the memo recomputes on
  language switch.
- `src/lib/__tests__/localData.test.js:3` — unused `beforeEach` import
  (−1): deleted by the approved Ponytail delete-list, so the count
  drops from 37 to **36**.

## Spotify batch (27 Nov 2026) — count held at 34

The batch briefly pushed the count to 41 warnings + 1 error; all of it
was fixed in the batch, not documented away:

- `src/pages/MixPage.jsx` — `react-hooks(rules-of-hooks)` ERROR: the
  `sub` useMemo sat after an `if (!meta) return …`. All hooks now run
  before the early returns.
- `react(purity)` ×2 — `new Date()` in `Home.jsx` MadeForYou and
  `MixPage.jsx` memos. Fixed by not passing `date` at all: `buildMix`
  defaults to `new Date()` internally.
- `react(set-state-in-effect)` ×1 — the sleep-countdown effect reset
  `sleepRemainingSec` synchronously. The reset moved into the
  `clearSleepTimer` event handler.
- `eslint(no-unused-vars)` ×4 in `mobile-verify/` (left by the
  test-case analysis batch, not the app): dead `sec` helper in
  `full-suite.js` removed, `groupPwa(page, vp, errors)` params renamed
  `_vp`/`_errors`, unused `catch (e)` in `diag-deploy-1280.js` → bare
  `catch {`.

## What was fixed in this pass (199 warnings)

| Fix | Count | How |
|---|---|---|
| Vendored Chrome DevTools files linted by accident | 187 | `mobile-verify/.cache/**` added to `.oxlintrc.json` `ignorePatterns` — that directory is Puppeteer's downloaded Chrome (`inspector_overlay/main.js`, `gdocs_script.js`, …), not project code. Its `no-unused-expressions` (182), `no-eval`, `const-comparisons`, `constructor-super` and one `no-unused-vars` were never ours. |
| Unused vars in `mobile-verify/` scripts | 13 | Renamed to `_`-prefixed names (`_t`, `_reg`, `_started`, …) or removed the binding (`catch {` for unused catch params — oxlint does not exempt `_`-prefixed catch params). Scripts are ad-hoc headless checks; behaviour unchanged. |
| `react(use-memo)` in `PlayerContext.jsx` | 1 | `useMemo(readQueue, [])` → `useMemo(() => readQueue(), [])`. |
| New test exports in `PlayerContext.jsx` | +2 | `guestPreviewEnded` and `stoppedPlayerState` are exported for the Vitest suite; each adds one `only-export-components` warning (accepted, see below). (`PREVIEW_SECONDS` is a const export, allowed by `.oxlintrc.json`.) Net: 233 − 187 − 13 − 1 + 2 = **34**. |


## TrackEditor oxlint react rules (31 Dec 2026)

Grouped oxlint bump (PR #244) flagged 5 new warnings in `src/admin/TrackEditor.jsx`: refs accessed during render x2 and setState in effect x3. Fixed in PR #247: ref sync moved to `useEffect`, waveform guard no longer calls setState in the effect, and the two intentional external-system syncs (DB row load, localStorage draft offer) carry justified `oxlint-disable-line react/set-state-in-effect` comments. Lint gate remains max 0 warnings.

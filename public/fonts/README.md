# Self-hosted fonts — public/fonts/

## Status: ⚠️ BINARY UPLOAD BLOCKED — needs the GitHub web UI (morning)

The four `.woff2` files below are **NOT in this PR**. They are binary
files and cannot be pushed through the GitHub Contents API flow this
repo uses for PR branches (text only). Until they are uploaded, the
`@font-face` rules in `fonts.css` 404 and the app falls back to
`system-ui` — readable, but not the brand fonts.

**DO NOT MERGE this PR until the four files are uploaded.**
Morning steps (GitHub web UI, branch `item13/csp-fonts`):
1. Open the repo → branch `item13/csp-fonts` → `public/fonts/` → **Add file → Upload files**.
2. Upload exactly these four files (names must match byte-for-byte):
   - `inter-latin.woff2`
   - `inter-latin-ext.woff2`
   - `noto-sans-tamil.woff2`
   - `noto-sans-tamil-latin.woff2`
3. Commit to `item13/csp-fonts` (one commit, message e.g. `Add self-hosted font files (woff2)`).
4. Verify: each file's page on GitHub shows the size below, and the
   preview deployment serves `https://<preview>/fonts/inter-latin.woff2`
   with HTTP 200 and `content-type: font/woff2`.

## Files (all variable fonts, weight range 400–800)

Downloaded 29 Nov 2026 from `fonts.gstatic.com` (the files Google
Fonts serves for the css2 request
`family=Inter:wght@400..800&family=Noto+Sans+Tamil:wght@400..800`).
Same files, same weights as the old CDN links — only the host changed.

| Filename | Source URL | Size (bytes) | SHA-256 |
|---|---|---|---|
| `inter-latin.woff2` | https://fonts.gstatic.com/s/inter/v20/UcC73FwrK3iLTeHuS_nVMrMxCp50SjIa1ZL7.woff2 | 48256 | `3100e775e8616cd2611beecfa23a4263d7037586789b43f035236a2e6fbd4c62` |
| `inter-latin-ext.woff2` | https://fonts.gstatic.com/s/inter/v20/UcC73FwrK3iLTeHuS_nVMrMxCp50SjIa25L7SUc.woff2 | 85068 | `34b9c504cab7a73e37b746343a449132e56cf7b5481af2cb81dc74dcff25c956` |
| `noto-sans-tamil.woff2` | https://fonts.gstatic.com/s/notosanstamil/v31/ieVp2YdFI3GCY6SyQy1KfStzYKZgzN1z4LKDbeZce-048cFpwEFI.woff2 | 50468 | `98e5b968b0e64d56a5833e1f8059453784190564ceeeda96613fd87282d3d8a1` |
| `noto-sans-tamil-latin.woff2` | https://fonts.gstatic.com/s/notosanstamil/v31/ieVp2YdFI3GCY6SyQy1KfStzYKZgzN1z4LKDbeZce-048ddpwA.woff2 | 31928 | `b65962351491579a406cc33d9374feda885e64c516f6954ccdb2bedeef2c9124` |

Verify a downloaded file before uploading:

```sh
sha256sum <file>   # must match the table above
file <file>        # must say "Web Open Font Format (Version 2)"
```

## Why variable fonts, why four files

- The app only ever uses weights 400 / 600 / 700 / 800 (see the
  `font-weight` declarations in `src/`), and the old CDN links
  requested exactly those weights for Inter and Noto Sans Tamil.
  One variable font per family covers the whole 400–800 range, so
  two families × latin/tamil subsets = four files instead of eight
  static-weight files.
- `inter-latin-ext` covers accented Latin characters; `noto-sans-tamil-latin`
  preserves the old stack order (`'Noto Sans Tamil', 'Inter', ...`),
  where Latin glyphs resolve to Noto's Latin subset first — same
  rendering as the CDN setup.
- Total: 215,720 bytes, served same-origin with the immutable cache
  headers the app already applies to `/assets/*` (woff2 under
  `/fonts/` is covered by the service worker's font cache).

## What changed around the fonts (item #13)

- `index.html`: Google Fonts `<link>` tags removed; loads
  `/fonts/fonts.css` instead.
- `src/styles/theme.css`: the Google Fonts `@import` removed.
- `public/sw.js`: the service worker no longer special-cases
  `fonts.googleapis.com` / `fonts.gstatic.com`; same-origin
  `/fonts/*.woff2` requests use the existing font cache.
- `public/_headers`: `font-src 'self'` only — no Google Fonts origins.

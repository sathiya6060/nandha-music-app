# 4. Design Brief — Nandha Music

Version: v1.2.71 state · 23 Dec 2026

## Brand (locked — do not change)
- Logo: bare orange N + two dots, exact normal logo, no tile, no box, no outline, no badge, no glow (18 Dec permanent rule). Never redesign/replace/recolour; rejected black-background gold NM logo never re-pushed. Actual logo only.
- Colours (exact): Amber Gold #F59E0B · Charcoal Slate #1E293B · Warm Sand #FEF3C7 · Steel Grey #64748B · Pure White #FFFFFF.
- Tamil: Noto Sans Tamil Bold, check every word letter-by-letter. English: clean bold sans.
- No AI slop in any poster/image/thumbnail; no Canva AI (manual only). Logo only at song end in songs/videos (thumbnails/covers approved exception).

## Sony design model (permanent, 16 Dec 2026)
Cinematic unique background (no repeat, no blur), dress-matching studio background, periya white+amber text, small actual orange N logo + NANDHA MUSIC clearly at top with no overlap, OFFICIAL LYRIC VIDEO small, text safe, no cropping of text/logo, title never overlapping statue/pedestal. 1:1 post (1080×1080) / 9:16 Short (1080×1920), statue front zoomed screen-fit, uniform seamless background, complete head halo where present. Check ALL items before declaring ok, not one. Fix only the item named.
- Thumbnail geometry (Vaazhvinil reference): 1920×1080, 116px both lines, left pad 92px, baselines 676/825, line gap 149px, stroke 3px, official line y900. No date/weekday plaques.
- Reels: true 9:16, text centre safe (L/R 12%, top 15%, bottom 20% clear), cover grid-safe centre 75%, high voice first 3 seconds.

## App UI
Mobile-first 390px, responsive 320/390/1280. No flicker, no UI bugs, ultra fast. Screenshot-viewed testing at 390 + 1280, rendered boxes measured — DOM checks alone are not testing. PR #72 new UI ON HOLD; live UI as-is. docs/design-direction.md proposal (Tamil poster direction, Anek Tamil) is PROPOSAL only, not approved/live — do not treat as current design.
- v1.2.63 loading-state check: Home lazy fallback keeps its footer below the viewport at 320px (y=2667), 390px (y=2811), and 1280px (y=2782); screenshot-reviewed at each width. No settled-page design tokens or visual baselines changed.

## Changelog
- 19 Dec 2026 (v1.2.63, issue #155): loading-state-only reserve for Home's lazy chunk; mobile Slow-4G local CLS 0/0/0 after the fix, threshold unchanged.
- 20 Dec 2026 (v1.2.64, issue #155): auth and artist placeholders reserve the final form/detail structure; the Turnstile slot remains 186px. The cover gate emits source/box measurements at 320/390/1280px. Local mock screenshots measured CLS 0.000 on both routes at every width; remote preview screenshots and CLS remain pending because preview DNS is unavailable here.
- 16 Dec 2026: pack created from brand guidelines + Sony model rules.

---
**Maintenance rule (permanent, 16 Dec 2026): every change/deploy updates affected docs in the same work — version/date/changelog, no stale doc.**

## UI/UX v1.2.44 (17 Dec 2026)
- Tap targets >=44px: `.tap-link`, `.settings-links a`, standalone mailto links.
- Meaningful cover alt text on Discover/Playlists/Album/Artist/PlaylistDetail/Search.

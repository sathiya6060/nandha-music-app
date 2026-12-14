# Audio security — what protects the MP3 files

Honest scope: a browser that can play a song can also record it. No free
(or paid, short of DRM) measure makes ripping impossible. The goal here is
to make **bulk download, link sharing, hot-linking and catalogue scraping**
hard and noisy, using only the free tier.

## Layers in place

1. **Private bucket.** Full audio lives in private Tigris; there is no
   public URL (`audio/<slug>.mp3`, `audio/submissions/<uid>/<slug>.mp3`).
2. **Short-lived signed URLs.** `get-audio-url` (Verify JWT ON) signs a
   60 s URL per play. A copied link is dead after a minute.
3. **Who can mint.** Signed-in, email-confirmed (accounts created on/after
   2026-11-30), not blocked. Guests only get the 5 s preview clip.
4. **Mint limits (`record_audio_mint`).**
   - 60 successful mints / hour, flag at >200 attempts / hour (027).
   - Same track within 60 s is a dedupe, not a new mint (025).
   - NEW in 037: at most 40 distinct tracks per hour and 150 per 24 h.
     A listener plays ~15-20 songs an hour; walking the catalogue trips
     this within minutes. Refused attempts are still counted.
5. **CSP / headers.** `media-src` pinned to the exact Supabase and Tigris
   hosts; `X-Content-Type-Options: nosniff`; `object-src 'none'`.
6. **Offline pins.** Signed-in only, max 10 tracks, 7-day expiry, owner
   gate on playback (see docs/offline.md). A pin is a limited device copy,
   not DRM.

## Not covered (be honest with artists)

- A signed-in user can still capture what they play (screen/audio capture,
  dev tools on the 60 s URL). Per-track watermarking would make a leak
  traceable; it is not implemented.
- HLS + AES-128 (v1.2.22) is implemented but OFF until the owner runs the
  setup below. The key reaches the signed-in browser, so it removes the
  single-file `Save as` and bulk scraping, not recording of playback.

## Owner setup

- Apply migration `037_audio_mint_distinct_caps.sql` on production.
- Restrict the Tigris bucket CORS to `https://nandhamusic.pages.dev`.
- HLS setup, in order (nothing is relied on until step 5 passes):
  1. Apply migration `038_audio_keys.sql`, then deploy get-audio-url.
  2. Add GitHub secrets SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY,
     TIGRIS_ACCESS_KEY_ID, TIGRIS_SECRET_ACCESS_KEY.
  3. Tigris bucket CORS: allow GET from `https://nandhamusic.pages.dev`
     (segments are fetched by XHR).
  4. Run the `encode-hls` workflow with TRACK_SLUG for ONE song (DRY_RUN
     first).
  5. Sign in, play that song; Network tab must show `seg-*.ts` requests and
     audio must play. Other songs keep using the MP3 path automatically.
  6. Only after every song is encoded and proven, set `HLS_ENFORCE=true`
     (the offline pin uses the MP3 mint, so pinning stops for protected
     tracks — decide first).

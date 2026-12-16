// Nandha Music — cover variants (M1 — OpenCodeReview, 27 Nov 2026).
//
// S9 generated an 800px WebP for the seeded cover
// (/assets/vaazhvinil-cover-800.webp, ~119 KB vs the 1.5 MB 3000px JPG)
// but only the old local catalog used it: the Supabase path passed the
// stored cover_url straight through, so every card and the player
// downloaded the full 3000px file.
//
// Rules:
// - Cards / player / lists use cardCoverUrl(): the 800px WebP sibling
//   for local /assets covers. Admin-uploaded covers are already
//   downscaled to 800px WebP at upload time (supabaseAdmin.js
//   uploadCover), so Supabase covers bucket URLs pass through
//   unchanged — they ARE the small variant.
// - OG / social sharing uses ogCoverUrl(): the original (3000px JPG)
//   for scrapers, which want the largest image.
// - Invariant: every local cover shipped under /assets must have a
//   `-800.webp` sibling (same basename). Today exactly one local cover
//   exists (vaazhvinil-cover.jpg) and its sibling is verified present.
//   If a local cover ever ships without a sibling, this maps to a 404
//   — do not add local covers without generating the variant.

/** Small variant for cards/player. Leaves non-local and .webp URLs alone. */
/** @param {string | null | undefined} cover @returns {string | null} */
export function cardCoverUrl(cover) {
  if (!cover || typeof cover !== 'string') return cover || null
  if (!cover.startsWith('/assets/')) return cover
  if (/\.webp$/i.test(cover)) return cover
  const m = cover.match(/^(.*)\.(jpe?g|png)$/i)
  if (!m) return cover
  return `${m[1]}-800.webp`
}

/** 400px card variant (16 Dec 2026, free resize route).
 * Cloudflare /cdn-cgi/image 404s on pages.dev (no zone) and Supabase
 * image transforms return 403 on the free plan, so the small variant
 * is generated at upload time instead: uploadCover stores a
 * `-v2-400.webp` sibling next to the 800px `-v2.webp` cover
 * (adminUploads.js). Only `-v2.webp` covers map to a sibling —
 * older covers have none and pass through unchanged, so no card
 * ever requests a missing file. Cards/rows fall back to `cover`
 * on img error as a second guard. */
/** @param {string | null | undefined} cover @returns {string | null} */
export function smallCoverUrl(cover) {
  if (!cover || typeof cover !== 'string') return cover || null
  if (!/-v2\.webp$/i.test(cover)) return cover
  return cover.replace(/-v2\.webp$/i, '-v2-400.webp')
}

/** Original (full-size) cover for OG/social — never the small variant. */
/** @param {string | null | undefined} cover @returns {string | null} */
export function ogCoverUrl(cover) {
  return cover || null
}

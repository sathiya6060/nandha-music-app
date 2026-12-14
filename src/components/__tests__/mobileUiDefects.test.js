// Mobile UI defects (30 Nov 2026) — CSS-guard tests.
//
// jsdom has no layout, so the 390/320px crushes and overlaps cannot be
// measured here — these tests guard the CSS rules themselves (the
// readFileSync + regex-on-rule-block precedent from
// addToPlaylistPicker.test.js), and the live visual pass measures the
// real boxes. Each test FAILS on today's code (verified by stash).
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const themeCss = readFileSync(
  fileURLToPath(new URL('../../styles/theme.css', import.meta.url)),
  'utf8',
)
const playerCss = readFileSync(
  fileURLToPath(new URL('../../player/player.css', import.meta.url)),
  'utf8',
)

// All @media blocks matching `query`, brace-counted (a file can hold
// several blocks with the same query — e.g. two ≤360px blocks).
function mediaBlocks(css, query) {
  const blocks = []
  let from = 0
  for (;;) {
    const start = css.indexOf(query, from)
    if (start === -1) break
    const open = css.indexOf('{', start)
    let depth = 0
    let end = -1
    for (let i = open; i < css.length; i++) {
      if (css[i] === '{') depth++
      else if (css[i] === '}') {
        depth--
        if (depth === 0) {
          end = i
          break
        }
      }
    }
    expect(end).toBeGreaterThan(open)
    blocks.push(css.slice(open + 1, end))
    from = end + 1
  }
  return blocks
}

// First top-level rule block for `selector` (e.g. '.hero-card__title').
function ruleBlock(css, selector) {
  const start = css.indexOf(selector)
  expect(start).toBeGreaterThan(-1)
  const open = css.indexOf('{', start)
  const end = css.indexOf('}', open)
  expect(end).toBeGreaterThan(open)
  return css.slice(open + 1, end)
}

// Every top-level rule block for `selector` (a selector can appear in
// several rules, e.g. a base rule + a media-query override + :active).
function ruleBlocks(css, selector) {
  const blocks = []
  let from = 0
  for (;;) {
    const start = css.indexOf(selector, from)
    if (start === -1) break
    const open = css.indexOf('{', start)
    const end = css.indexOf('}', open)
    expect(end).toBeGreaterThan(open)
    blocks.push(css.slice(open + 1, end))
    from = end + 1
  }
  return blocks
}

describe('mobile UI defects (30 Nov 2026)', () => {
  it('D2: topbar stays one row at ≤360px, Sign up CTA stays, ghost hides', () => {
    const blocks = mediaBlocks(themeCss, '@media (max-width: 360px)')
    expect(blocks.length).toBeGreaterThan(0)
    const topbar = blocks.find((b) => b.includes('.topbar__auth .btn-ghost'))
    expect(topbar).toBeTruthy()
    expect(topbar).toMatch(/\.topbar\s*\{\s*flex-wrap:\s*nowrap/)
    expect(topbar).toMatch(/\.topbar__actions\s*\{\s*flex-wrap:\s*nowrap/)
    expect(topbar).toMatch(/\.topbar__auth\s+\.btn-ghost\s*\{\s*display:\s*none/)
    expect(topbar).not.toMatch(/btn-primary[^}]*display:\s*none/)
  })

  it('D2: no ≤339px Discover-feed rule hardcodes a 116px topbar', () => {
    expect(themeCss).not.toMatch(/@media \(max-width: 339px\)/)
    expect(themeCss).not.toMatch(/100dvh - 116px/)
    expect(themeCss).not.toMatch(/100svh - 116px/)
  })

  it('D4: EPK photos keep their aspect ratio (object-fit: contain)', () => {
    expect(ruleBlock(themeCss, '.epk-photo')).toMatch(/object-fit:\s*contain/)
  })

  it('D4: EPK logo + lockup imgs carry intrinsic width/height (no 34×34 collapse at 320)', () => {
    const epk = readFileSync(
      fileURLToPath(new URL('../../pages/EPK.jsx', import.meta.url)),
      'utf8',
    )
    expect(epk).toMatch(/src=\{LOGO\}[^>]*width=\{1080\}\s+height=\{1080\}/)
    expect(epk).toMatch(/src=\{LOCKUP\}[^>]*width=\{2048\}\s+height=\{1024\}/)
  })

  it('D6: hero-card title wraps (no clip) and the card stacks at ≤390px', () => {
    const title = ruleBlock(themeCss, '.hero-card__title')
    expect(title).toMatch(/overflow-wrap:\s*anywhere/)
    expect(title).toMatch(/text-wrap:\s*balance/)
    const blocks = mediaBlocks(themeCss, '@media (max-width: 390px)')
    expect(blocks.length).toBeGreaterThan(0)
    expect(blocks.some((b) => /\.hero-card\s*\{\s*flex-wrap:\s*wrap/.test(b))).toBe(true)
  })

  it('D5: consent buttons, consent legal links and topbar auth buttons are ≥44px', () => {
    const has44 = (blocks) => blocks.some((b) => /min-height:\s*44px/.test(b))
    expect(has44(ruleBlocks(themeCss, '.consent-banner .btn'))).toBe(true)
    expect(has44(ruleBlocks(themeCss, '.consent-banner__links a'))).toBe(true)
    expect(has44(ruleBlocks(themeCss, '.topbar__auth-btn'))).toBe(true)
  })

  it('D5: "More actions" is 44px and the mini-player bar is 44px at ≤360px', () => {
    const has44 = (blocks) => blocks.some((b) => /min-height:\s*44px/.test(b))
    expect(has44(ruleBlocks(playerCss, '.mobile-player-more-btn'))).toBe(true)
    const blocks360 = mediaBlocks(playerCss, '@media (max-width: 360px)')
    expect(blocks360.length).toBeGreaterThan(0)
    expect(
      blocks360.some((b) => /\.player-bar-cover\s*\{[^}]*width:\s*44px/.test(b)),
    ).toBe(true)
    expect(
      blocks360.some((b) => /\.player-bar-main\s*\{[^}]*min-height:\s*44px/.test(b)),
    ).toBe(true)
  })

  it('N1: search input shows a single gold ring on the wrapper, not a double border', () => {
    expect(ruleBlock(themeCss, '.search-box input:focus-visible')).toMatch(
      /outline:\s*none/,
    )
    expect(ruleBlock(themeCss, '.search-box:focus-within')).toMatch(
      /box-shadow:\s*0 0 0 3px rgba\(245,\s*158,\s*11,\s*0\.18\)/,
    )
  })

  it('N2: /epk video-card text wraps instead of clipping mid-word', () => {
    expect(ruleBlock(themeCss, '.video-card__text')).toMatch(/overflow-wrap:\s*anywhere/)
  })

  it('D5 regression: the ≤360px Privacy-link hide beats the D5 links rule', () => {
    // The D5 `.consent-banner__links a` rule is (0,1,1); a bare
    // `.consent-banner__links-privacy` hide is (0,1,0) and loses, so the
    // Privacy link un-hid at ≤360px and overlapped the buttons in Tamil.
    const blocks = mediaBlocks(themeCss, '@media (max-width: 360px)')
    expect(blocks.length).toBeGreaterThan(0)
    expect(
      blocks.some((b) =>
        /\.consent-banner__links\s+a\.consent-banner__links-privacy\s*\{\s*display:\s*none/.test(
          b,
        ),
      ),
    ).toBe(true)
  })

  it('D1/D5: the consent row wraps so long Tamil/Hindi labels never paint over the buttons', () => {
    expect(ruleBlock(themeCss, '.consent-banner__row')).toMatch(
      /flex-wrap:\s*wrap/,
    )
  })

  it('Home tap targets are 44px: track-card title link, avatar, streak Settings link (1.2.7)', () => {
    const link = ruleBlock(themeCss, '.track-card__title a')
    expect(link).toMatch(/display:\s*inline-block/)
    expect(link).toMatch(/min-height:\s*44px/)
    expect(link).toMatch(/max-width:\s*100%/)
    expect(link).toMatch(/text-overflow:\s*ellipsis/)
    const avatar = ruleBlock(themeCss, '.topbar__avatar')
    expect(avatar).toMatch(/width:\s*44px/)
    expect(avatar).toMatch(/height:\s*44px/)
    const settings = ruleBlock(themeCss, '.streak-hero__settings-link')
    expect(settings).toMatch(/min-height:\s*44px/)
  })

  it('player-bar height contract: reservation covers the measured bar (65px mobile / 73px desktop), bar locked to it', () => {
    // Overlap/tap reported 3x: --playerbar-h was 60px while the bar
    // measures 65/73px, so main padding + scroll-padding + banner
    // offsets all under-reserved and the bar covered tap targets.
    const base = themeCss.match(/--playerbar-h:\s*(\d+)px/)
    expect(Number(base[1])).toBeGreaterThanOrEqual(68)
    const desktop = mediaBlocks(themeCss, '@media (min-width: 1024px)')
    expect(
      desktop.some((b) => /--playerbar-h:\s*(7[6-9]|[8-9]\d)px/.test(b)),
    ).toBe(true)
    expect(playerCss).toMatch(/\.player-bar\s*\{[^}]*min-height:\s*var\(--playerbar-h/)
  })

  it('P2-23: the footer carries the bottom-chrome reservation below itself (legal links never under nav/player/banner)', () => {
    // .main's padding-bottom reserves the chrome ABOVE the footer, so the
    // footer used to end under the fixed bottom chrome at page end.
    const footer = ruleBlock(themeCss, '.app-layout .app-footer')
    expect(footer).toMatch(
      /--footer-chrome:\s*calc\(var\(--chrome-bottom\)\s*\+\s*var\(--consent-banner-h, 0px\)\s*\+\s*env\(safe-area-inset-bottom, 0px\)\)/,
    )
    expect(footer).toMatch(/margin-top:\s*calc\(-1 \* var\(--footer-chrome\)\)/)
    expect(footer).toMatch(/padding-bottom:\s*calc\(8px \+ var\(--footer-chrome\)\)/)
    // The pull-up must never exceed what .main reserves (chrome + banner
    // + inset + 24px), or the footer would ride over page content.
    expect(themeCss).toContain(
      'padding: 0 16px calc(var(--chrome-bottom) + 24px + var(--consent-banner-h, 0px) + env(safe-area-inset-bottom, 0px));',
    )
  })

  it('P2-23: bottom-nav labels wrap inside their tab instead of spilling over the next one', () => {
    const link = ruleBlock(themeCss, '.bottom-nav__link {')
    expect(link).toMatch(/overflow-wrap:\s*anywhere/)
    expect(link).toMatch(/text-align:\s*center/)
    expect(link).toMatch(/font-size:\s*0\.75rem/)
  })

  it('A-M1: the viewport reserves the fixed bottom chrome so focused elements never land under it (WCAG 2.4.11)', () => {
    // scroll-padding-bottom on html, built from the same variables
    // the layout already publishes: --chrome-bottom (player + nav)
    // and --consent-banner-h (banner height when visible).
    expect(themeCss).toMatch(
      /html\s*\{[^}]*scroll-padding-bottom:\s*calc\(var\(--chrome-bottom[^)]*\)\s*\+\s*var\(--consent-banner-h/,
    )
  })
})

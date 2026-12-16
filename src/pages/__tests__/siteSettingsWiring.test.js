// 16 Dec 2026 regression: Admin -> Site Settings saved to DB but
// announcement/Artist Pick/bio/press photos/contact rendered nowhere
// ("site settings la yathum work agala"). Guard the wiring.
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const home = readFileSync(new URL('../Home.jsx', import.meta.url), 'utf8')
const epk = readFileSync(new URL('../EPK.jsx', import.meta.url), 'utf8')
const deploy = readFileSync(new URL('../../../.github/workflows/deploy.yml', import.meta.url), 'utf8')

describe('site settings wiring', () => {
  it('Home renders announcement banner + Artist Pick from settings', () => {
    expect(home).toContain('announcement-banner')
    expect(home).toContain('siteSettings?.announcement')
    expect(home).toContain('artistPickTrack')
    expect(home).toContain("t('home.artistPick')")
  })
  it('EPK renders settings bio, press photos and contact email', () => {
    expect(epk).toContain('siteSettings?.bioTa')
    expect(epk).toContain('siteSettings?.bioEn')
    expect(epk).toContain('epk-press-photos')
    expect(epk).toContain('mailto:${contactEmail}')
  })
  it('deploy workflow passes analytics env to the build (PostHog unknown root cause)', () => {
    for (const name of ['VITE_ANALYTICS_PROVIDER', 'VITE_ANALYTICS_URL', 'VITE_ANALYTICS_DOMAIN', 'VITE_ANALYTICS_KEY']) {
      expect(deploy).toContain(name)
    }
  })
})

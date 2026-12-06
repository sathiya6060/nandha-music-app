import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { jsxFiles, scanTags } from './jsxScanHelpers.js'

const formTags = (source) => scanTags(source, /<(input|select|textarea)(?=[\s/>])/g)

describe('console issue regressions', () => {
  it('every form field has an id or name (Chrome DevTools issue)', () => {
    const missing = []
    for (const file of jsxFiles('src')) {
      for (const tag of formTags(readFileSync(file, 'utf8'))) {
        if (!/\b(id|name)\s*=/.test(tag)) missing.push(`${file}: ${tag.slice(0, 80)}`)
      }
    }
    expect(missing).toEqual([])
  })

  it('does not defer beforeinstallprompt without a custom install UI', () => {
    const pwa = readFileSync('src/lib/pwa.js', 'utf8')
    expect(pwa).not.toContain("addEventListener('beforeinstallprompt'")
    expect(pwa).not.toContain('event.preventDefault()')
  })

  it('desktop main reserves consent-banner height', () => {
    const css = readFileSync('src/styles/theme.css', 'utf8')
    expect(css).toContain(
      '.main { padding-bottom: calc(var(--chrome-bottom) + 40px + var(--consent-banner-h, 0px)); }',
    )
  })
})

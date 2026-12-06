import { describe, expect, it } from 'vitest'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'

function jsxFiles(dir) {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name)
    if (statSync(path).isDirectory()) return name === '__tests__' ? [] : jsxFiles(path)
    return path.endsWith('.jsx') ? [path] : []
  })
}

function formTags(source) {
  const tags = []
  const pattern = /<(input|select|textarea)(?=[\s/>])/g
  let match
  while ((match = pattern.exec(source))) {
    let i = pattern.lastIndex
    let depth = 0
    let quote = null
    while (i < source.length) {
      const char = source[i]
      if (quote) {
        if (char === '\\') i += 1
        else if (char === quote) quote = null
      } else if (char === '"' || char === "'" || char === '`') quote = char
      else if (char === '{') depth += 1
      else if (char === '}') depth = Math.max(0, depth - 1)
      else if (char === '>' && depth === 0) break
      i += 1
    }
    tags.push(source.slice(match.index, i + 1))
  }
  return tags
}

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

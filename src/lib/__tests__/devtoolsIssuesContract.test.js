import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { buildSuggestionParams } from '../serverSearch.js'
import { jsxFiles, scanTags } from './jsxScanHelpers.js'

// Permanent gate for the two Chrome DevTools MCP findings on v1.1.6
// (6 Dec 2026): Press Kit lazy images without explicit dimensions,
// and search_suggestions 404 from a client/server param mismatch.
// If either class returns, CI must fail before merge.

const imgTags = (source) => scanTags(source, /<img(?=[\s/>])/g)

describe('DevTools issue regressions (v1.1.7)', () => {
  it('every lazy-loaded image has explicit width and height', () => {
    const missing = []
    for (const file of jsxFiles('src')) {
      for (const tag of imgTags(readFileSync(file, 'utf8'))) {
        if (!/loading\s*=\s*["{]\s*['"]?lazy/.test(tag)) continue
        if (!/\bwidth\s*=/.test(tag) || !/\bheight\s*=/.test(tag)) {
          missing.push(`${file}: ${tag.slice(0, 100)}`)
        }
      }
    }
    expect(missing).toEqual([])
  })

  it('Press Kit grid images reserve aspect-ratio space (no CLS jump)', () => {
    const epk = readFileSync('src/pages/EPK.jsx', 'utf8')
    const gridImages = imgTags(epk).filter((tag) => tag.includes('loading="lazy"'))
    expect(gridImages).toHaveLength(4) // +1 settings press photo (v1.2.32)
    for (const tag of gridImages) {
      expect(tag).toContain('aspectRatio')
      expect(tag).toMatch(/width:\s*'100%'/)
    }
  })

  it('search_suggestions params match the codified SQL signature exactly', () => {
    const migration = readFileSync('supabase/migrations/014_search_fts.sql', 'utf8')
    const signature = migration.match(
      /create or replace function public\.search_suggestions\(([^)]*)\)/,
    )
    expect(signature).not.toBeNull()
    const sqlParams = signature[1]
      .split(',')
      .map((part) => part.trim().split(/\s+/)[0])
      .filter(Boolean)
      .sort((a, b) => a.localeCompare(b))
    const clientParams = Object.keys(buildSuggestionParams('vaazhvinl')).sort((a, b) => a.localeCompare(b))
    // PostgREST resolves RPCs by named-argument set: any extra or
    // missing key is a live 404 (PGRST202), as on v1.1.6.
    expect(clientParams).toEqual(sqlParams)
    expect(buildSuggestionParams('  vaazhvinl  ')).toEqual({
      p_query: 'vaazhvinl',
      p_limit: 5,
    })
  })

  it('e2e mock rejects wrong search_suggestions params like PostgREST', () => {
    const mock = readFileSync('e2e/mock-backend.js', 'utf8')
    expect(mock).toContain("name === 'search_suggestions'")
    expect(mock).toMatch(/search_suggestions[\s\S]{0,400}PGRST202/)
  })
})

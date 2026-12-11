// Cookie list accuracy (item 15): every key the /cookies page
// lists must actually be used in the app's code — the page renders
// from STORAGE_INVENTORY, so this test is what keeps the page honest
// when a key is renamed or removed.
import { describe, it, expect } from 'vitest'
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { STORAGE_INVENTORY } from '../cookieInventory.js'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..')

function collectFiles(dir, out = []) {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name)
    if (statSync(path).isDirectory()) {
      if (name === '__tests__' || name === 'node_modules') continue
      collectFiles(path, out)
    } else if (/[.](js|jsx|ts)$/.test(name)) {
      out.push(path)
    }
  }
  return out
}

// App source plus the service worker (the Cache API entries live
// there, not in src).
const SOURCE_FILES = [
  ...collectFiles(join(ROOT, 'src')),
  join(ROOT, 'public', 'sw.js'),
]
const SOURCE_TEXT = SOURCE_FILES.map((f) => readFileSync(f, 'utf8')).join('\n')

describe('cookie inventory accuracy (item 15)', () => {
  it('has no duplicate keys', () => {
    const keys = STORAGE_INVENTORY.map((e) => e.key)
    expect(new Set(keys).size).toBe(keys.length)
  })

  it('every entry has a storage kind, a purpose and a setter', () => {
    for (const entry of STORAGE_INVENTORY) {
      expect(entry.key, 'key').toBeTruthy()
      expect(['localStorage', 'sessionStorage', 'Cache API']).toContain(entry.storage)
      expect(entry.purpose, entry.key).toBeTruthy()
      expect(entry.setBy, entry.key).toBeTruthy()
    }
  })

  it('every literal key is actually used in the app source', () => {
    const inventoryPath = join(ROOT, 'src', 'lib', 'cookieInventory.js')
    const inventoryText = readFileSync(inventoryPath, 'utf8')
    const missing = []
    for (const entry of STORAGE_INVENTORY) {
      if (entry.pattern) continue
      // The key must appear in real code — not only in this inventory.
      const elsewhere = SOURCE_TEXT.replace(inventoryText, '')
      if (!elsewhere.includes(entry.key)) missing.push(entry.key)
    }
    expect(missing).toEqual([])
  })

  it('every pattern key documents where its shape comes from', () => {
    for (const entry of STORAGE_INVENTORY.filter((e) => e.pattern)) {
      expect(entry.key, 'pattern key').toContain('<')
      expect(entry.codeRef, entry.key).toBeTruthy()
    }
  })

  // P1-18 (10 Dec 2026): the /cookies page claimed "no sessionStorage"
  // while src/lib/pwa.js writes two sessionStorage keys, and four
  // localStorage keys were missing from the list. Every literal
  // localStorage/sessionStorage key constant written by the app must be
  // listed here, under the right storage kind.
  it('lists the sessionStorage keys pwa.js writes, as sessionStorage', () => {
    const byKey = new Map(STORAGE_INVENTORY.map((e) => [e.key, e.storage]))
    for (const key of ['nandha-sw-update-reload-at', 'nandha-update-resume']) {
      expect(byKey.get(key), key).toBe('sessionStorage')
    }
    for (const key of [
      'nandha-pinned-expired',
      'nandha-follow-tombstones',
      'nandha-play-queue-v1',
      'nandha-sleep-default',
    ]) {
      expect(byKey.get(key), key).toBe('localStorage')
    }
  })

  it('covers the keys the task names: consent, auth session, library, searches', () => {
    const keys = STORAGE_INVENTORY.map((e) => e.key)
    for (const needed of [
      'nandha-consent',
      'nandha-liked',
      'nandha-user-playlists',
      'nandha-recent-searches',
    ]) {
      expect(keys).toContain(needed)
    }
    expect(keys.some((k) => k.startsWith('sb-') && k.includes('auth-token'))).toBe(true)
  })
})

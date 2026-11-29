// Offline storage helpers (item 19) — pure logic for the storage
// meter, pin expiry and per-track sizes. No DOM, no Cache API: the
// callers (pwa.js / OfflineStorage) supply plain data.
import { describe, it, expect } from 'vitest'
import {
  PIN_TTL_MS,
  PIN_TTL_DAYS,
  formatBytes,
  isPinExpired,
  pinExpiresAt,
  splitPins,
  storageUsagePercent,
  sumPinSizes,
} from '../offline.js'

const DAY = 24 * 60 * 60 * 1000

describe('formatBytes', () => {
  it('formats bytes', () => {
    expect(formatBytes(0)).toBe('0 B')
    expect(formatBytes(512)).toBe('512 B')
    expect(formatBytes(1023)).toBe('1023 B')
  })

  it('formats kilobytes with one decimal', () => {
    expect(formatBytes(1024)).toBe('1 KB')
    expect(formatBytes(1536)).toBe('1.5 KB')
  })

  it('formats megabytes and gigabytes', () => {
    expect(formatBytes(3.2 * 1024 * 1024)).toBe('3.2 MB')
    expect(formatBytes(1.5 * 1024 * 1024 * 1024)).toBe('1.5 GB')
  })

  it('treats non-finite / negative input as 0 B', () => {
    expect(formatBytes(NaN)).toBe('0 B')
    expect(formatBytes(-5)).toBe('0 B')
    expect(formatBytes(null)).toBe('0 B')
  })
})

describe('pin expiry (7-day TTL)', () => {
  it('PIN_TTL_MS is 7 days', () => {
    expect(PIN_TTL_DAYS).toBe(7)
    expect(PIN_TTL_MS).toBe(7 * DAY)
  })

  it('a fresh pin is not expired', () => {
    expect(isPinExpired({ pinnedAt: Date.now() })).toBe(false)
    expect(isPinExpired({ pinnedAt: Date.now() - 6 * DAY })).toBe(false)
  })

  it('a pin exactly 7 days old is expired', () => {
    expect(isPinExpired({ pinnedAt: Date.now() - 7 * DAY })).toBe(true)
  })

  it('a pin older than 7 days is expired', () => {
    expect(isPinExpired({ pinnedAt: Date.now() - 8 * DAY })).toBe(true)
  })

  it('a pin with no pinnedAt is expired', () => {
    expect(isPinExpired({})).toBe(true)
    expect(isPinExpired(null)).toBe(true)
  })

  it('pinExpiresAt is pinnedAt + 7 days', () => {
    const pinnedAt = 1_000_000
    expect(pinExpiresAt({ pinnedAt })).toBe(pinnedAt + 7 * DAY)
    expect(pinExpiresAt({})).toBeNull()
  })

  it('splitPins separates live from expired', () => {
    const now = Date.now()
    const meta = [
      { trackId: 'a', pinnedAt: now },
      { trackId: 'b', pinnedAt: now - 8 * DAY },
      { trackId: 'c', pinnedAt: now - 3 * DAY },
      { trackId: 'd' },
    ]
    const { live, expired } = splitPins(meta, now)
    expect(live.map((m) => m.trackId)).toEqual(['a', 'c'])
    expect(expired.map((m) => m.trackId)).toEqual(['b', 'd'])
  })

  it('splitPins tolerates a non-array', () => {
    expect(splitPins(null)).toEqual({ live: [], expired: [] })
    expect(splitPins('nope')).toEqual({ live: [], expired: [] })
  })
})

describe('storage meter math', () => {
  it('storageUsagePercent rounds to a whole percent', () => {
    expect(storageUsagePercent(50, 100)).toBe(50)
    expect(storageUsagePercent(1, 3)).toBe(33)
    expect(storageUsagePercent(0, 100)).toBe(0)
  })

  it('storageUsagePercent is null when the quota is unknown', () => {
    expect(storageUsagePercent(50, null)).toBeNull()
    expect(storageUsagePercent(50, 0)).toBeNull()
    expect(storageUsagePercent(50, undefined)).toBeNull()
  })

  it('sumPinSizes adds per-track bytes, skipping unknown sizes', () => {
    expect(
      sumPinSizes([
        { trackId: 'a', bytes: 100 },
        { trackId: 'b', bytes: null },
        { trackId: 'c', bytes: 250 },
      ]),
    ).toBe(350)
    expect(sumPinSizes([])).toBe(0)
    expect(sumPinSizes(null)).toBe(0)
  })
})

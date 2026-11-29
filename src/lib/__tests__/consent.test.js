// Consent record (item 15): the choice is stored with a timestamp
// and a policy version, legacy plain-string values still count as
// recorded, and clearing the record asks again.
import { describe, it, expect, beforeEach } from 'vitest'
import { installDom } from './testHelpers.js'
import {
  CONSENT_KEY,
  CONSENT_VERSION,
  CONSENT_CHANGED_EVENT,
  getConsent,
  hasConsent,
  recordConsent,
  clearConsent,
} from '../consent.js'

beforeEach(() => {
  installDom('https://nandhamusic.pages.dev/')
  localStorage.clear()
})

describe('consent record (item 15)', () => {
  it('no record before any choice', () => {
    expect(getConsent()).toBeNull()
    expect(hasConsent()).toBe(false)
  })

  it('records accept with timestamp and version', () => {
    const before = Date.now()
    const record = recordConsent('accepted')
    expect(record.choice).toBe('accepted')
    expect(record.version).toBe(CONSENT_VERSION)
    expect(record.version).toBe(1)
    const ts = Date.parse(record.timestamp)
    expect(Number.isNaN(ts)).toBe(false)
    expect(ts).toBeGreaterThanOrEqual(before - 1000)
    expect(ts).toBeLessThanOrEqual(Date.now() + 1000)
    expect(getConsent()).toEqual(record)
    expect(hasConsent()).toBe(true)
  })

  it('records decline the same way', () => {
    expect(recordConsent('declined').choice).toBe('declined')
    expect(getConsent().choice).toBe('declined')
  })

  it('stores JSON, not the bare choice string', () => {
    recordConsent('accepted')
    const raw = localStorage.getItem(CONSENT_KEY)
    expect(raw.startsWith('{')).toBe(true)
    expect(JSON.parse(raw).choice).toBe('accepted')
  })

  it('rejects anything but accepted/declined and writes nothing', () => {
    expect(recordConsent('maybe')).toBeNull()
    expect(recordConsent('')).toBeNull()
    expect(recordConsent(null)).toBeNull()
    expect(localStorage.getItem(CONSENT_KEY)).toBeNull()
  })

  it('honours a legacy plain-string record (version 0, no timestamp)', () => {
    localStorage.setItem(CONSENT_KEY, 'accepted')
    expect(getConsent()).toEqual({ choice: 'accepted', timestamp: null, version: 0 })
    expect(hasConsent()).toBe(true)
    localStorage.setItem(CONSENT_KEY, 'declined')
    expect(getConsent().choice).toBe('declined')
  })

  it('garbage in the key counts as no consent (banner asks again)', () => {
    localStorage.setItem(CONSENT_KEY, 'not-json{{{')
    expect(getConsent()).toBeNull()
    localStorage.setItem(CONSENT_KEY, JSON.stringify({ choice: 'maybe' }))
    expect(getConsent()).toBeNull()
  })

  it('clearConsent removes the record and notifies listeners', () => {
    recordConsent('accepted')
    let events = 0
    window.addEventListener(CONSENT_CHANGED_EVENT, () => {
      events += 1
    })
    clearConsent()
    expect(getConsent()).toBeNull()
    expect(events).toBe(1)
  })

  it('recordConsent notifies listeners (banner hides)', () => {
    let events = 0
    window.addEventListener(CONSENT_CHANGED_EVENT, () => {
      events += 1
    })
    recordConsent('declined')
    expect(events).toBe(1)
  })
})

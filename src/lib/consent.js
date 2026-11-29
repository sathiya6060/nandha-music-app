// Cookie-consent record (item 15, 29 Nov 2026).
//
// The banner's choice is stored in localStorage under 'nandha-consent'
// as JSON — { choice, timestamp, version } — so the choice is
// auditable: WHEN it was made and under WHICH policy version. This is
// the same contract the analytics work (item 5) records against:
// localStorage key + timestamp + version. Analytics reads this record
// and stays off until choice === 'accepted'.
//
// Legacy values: before this change the banner stored the plain
// strings 'accepted' / 'declined'. Those are still honoured (the
// banner must NOT re-appear for users who already chose) and read
// back as version 0 with no timestamp; the next change writes the
// versioned record.
//
// The record never leaves the device. Clearing it (Settings →
// "Change cookie choices") makes the banner ask again.
export const CONSENT_KEY = 'nandha-consent'

/** Policy version the current banner text was accepted/declined under. */
export const CONSENT_VERSION = 1

/** Dispatched on window whenever the record changes (banner re-show). */
export const CONSENT_CHANGED_EVENT = 'nandha-consent-changed'

const CHOICES = new Set(['accepted', 'declined'])

function isRecord(value) {
  return (
    value !== null &&
    typeof value === 'object' &&
    CHOICES.has(value.choice) &&
    typeof value.timestamp === 'string' &&
    typeof value.version === 'number'
  )
}

/**
 * The stored consent record, or null when no choice has been made.
 * A legacy plain-string value ('accepted' / 'declined') reads back as
 * version 0 with timestamp null — recorded, but undated.
 */
export function getConsent() {
  let raw = null
  try {
    raw = localStorage.getItem(CONSENT_KEY)
  } catch {
    return null
  }
  if (raw == null || raw === '') return null
  if (CHOICES.has(raw)) {
    return { choice: raw, timestamp: null, version: 0 }
  }
  try {
    const parsed = JSON.parse(raw)
    return isRecord(parsed) ? parsed : null
  } catch {
    return null
  }
}

/** True once a choice (any version) is recorded. */
export function hasConsent() {
  return getConsent() !== null
}

function dispatchChange() {
  try {
    window.dispatchEvent(new CustomEvent(CONSENT_CHANGED_EVENT))
  } catch {
    /* ignore */
  }
}

/**
 * Record a choice with the current timestamp and policy version.
 * Returns the record written, or null when storage is unavailable.
 */
export function recordConsent(choice) {
  if (!CHOICES.has(choice)) return null
  const record = {
    choice,
    timestamp: new Date().toISOString(),
    version: CONSENT_VERSION,
  }
  try {
    localStorage.setItem(CONSENT_KEY, JSON.stringify(record))
  } catch {
    return null
  }
  dispatchChange()
  return record
}

/** Forget the choice — the banner asks again on the next render. */
export function clearConsent() {
  try {
    localStorage.removeItem(CONSENT_KEY)
  } catch {
    /* ignore */
  }
  dispatchChange()
}

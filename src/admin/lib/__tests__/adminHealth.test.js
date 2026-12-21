// Admin health probes (item #4) — unit tests.
//
// getHealthSnapshot's new database / edgeFunction fields, plus
// checkDatabaseHealth and checkEdgeFunctionHealth against fake
// clients/fetch so no network is involved. The three states
// (ok / fail / unknown) are asserted for every probe: 'unknown' is
// the honest "cannot tell" state (no client, unconfigured, or timed
// out), never an error. checkStorageHealth itself is covered by the
// existing src/lib/__tests__/adminHealth.test.js — not duplicated here.
import { describe, it, expect, vi } from 'vitest'
import {
  getHealthSnapshot,
  checkDatabaseHealth,
  checkEdgeFunctionHealth,
  checkRedisHealth,
  checkAuthHealth,
  probeWithRetry,
  mergeHealthStatus,
} from '../adminHealth.js'

const EDGE_URL = 'https://example.supabase.co/functions/v1/get-audio-url'

function abortableHang() {
  // A fetch that never resolves on its own, but rejects with
  // AbortError when its signal aborts (what the probe's timeout does).
  return (url, { signal } = {}) =>
    new Promise((_, reject) => {
      if (!signal) return
      signal.addEventListener('abort', () => {
        const err = new Error('aborted')
        err.name = 'AbortError'
        reject(err)
      })
    })
}

describe('getHealthSnapshot', () => {
  it('defaults every new signal to unknown', () => {
    const snap = getHealthSnapshot({})
    expect(snap.database).toEqual({ status: 'unknown' })
    expect(snap.edgeFunction).toEqual({ status: 'unknown' })
    expect(snap.storage).toEqual({ status: 'unknown' })
  })

  it('passes database and edge-function ok/fail through', () => {
    const snap = getHealthSnapshot({ database: 'ok', edgeFunction: 'fail' })
    expect(snap.database).toEqual({ status: 'ok' })
    expect(snap.edgeFunction).toEqual({ status: 'fail' })
  })

  it('maps unrecognised database/edge values to unknown, never an error', () => {
    const snap = getHealthSnapshot({ database: 'live', edgeFunction: 'yes' })
    expect(snap.database).toEqual({ status: 'unknown' })
    expect(snap.edgeFunction).toEqual({ status: 'unknown' })
  })

  it('keeps the existing data-source / role / storage mapping', () => {
    const snap = getHealthSnapshot({
      catalogSource: 'supabase',
      roleWarning: false,
      storage: 'ok',
      database: 'ok',
      edgeFunction: 'ok',
    })
    expect(snap.dataSource).toEqual({ status: 'live', labelKey: 'admin.statusDataLive' })
    expect(snap.role).toEqual({ status: 'ok' })
    expect(snap.storage).toEqual({ status: 'ok' })
    const errorSnap = getHealthSnapshot({
      catalogSource: 'error',
      roleWarning: true,
      storage: 'fail',
      database: 'fail',
      edgeFunction: 'fail',
    })
    expect(errorSnap.dataSource.status).toBe('error')
    expect(errorSnap.role.status).toBe('missing')
    expect(errorSnap.storage.status).toBe('fail')
  })
})

describe('checkDatabaseHealth', () => {
  it('is unknown with no client', async () => {
    expect(await checkDatabaseHealth(null)).toBe('unknown')
    expect(await checkDatabaseHealth({})).toBe('unknown')
  })

  it('is ok when PostgREST answers without an error', async () => {
    const from = vi.fn(() => ({
      select: vi.fn(async () => ({ error: null, count: 4 })),
    }))
    expect(await checkDatabaseHealth({ from })).toBe('ok')
    expect(from).toHaveBeenCalledWith('tracks')
  })

  it('is fail when PostgREST answers with an error', async () => {
    const client = {
      from: () => ({
        select: async () => ({ error: { message: '42501', code: '42501' } }),
      }),
    }
    expect(await checkDatabaseHealth(client)).toBe('fail')
  })

  it('is fail when the client throws', async () => {
    const client = {
      from: () => {
        throw new Error('network down')
      },
    }
    expect(await checkDatabaseHealth(client)).toBe('fail')
  })

  it('is unknown when the probe never answers (timeout), not fail', async () => {
    const client = {
      from: () => ({ select: () => new Promise(() => {}) }),
    }
    expect(await checkDatabaseHealth(client, { timeoutMs: 10 })).toBe('unknown')
  })
})

describe('checkEdgeFunctionHealth', () => {
  it('is unknown with no URL and never calls fetch', async () => {
    const fetchFn = vi.fn()
    expect(await checkEdgeFunctionHealth({ fetchFn, url: '' })).toBe('unknown')
    expect(fetchFn).not.toHaveBeenCalled()
  })

  it('probes with OPTIONS — zero console error/warning rule: a GET probe 401s in the console', async () => {
    const fetchFn = vi.fn(async () => ({ status: 405, ok: false }))
    expect(await checkEdgeFunctionHealth({ fetchFn, url: EDGE_URL })).toBe('fail')
    expect(fetchFn).toHaveBeenCalledTimes(1)
    const [url, options] = fetchFn.mock.calls[0]
    expect(url).toBe(EDGE_URL)
    expect(options.method).toBe('OPTIONS')
  })

  it('is fail on a network failure', async () => {
    const fetchFn = vi.fn(async () => {
      throw new TypeError('Failed to fetch')
    })
    expect(await checkEdgeFunctionHealth({ fetchFn, url: EDGE_URL })).toBe('fail')
  })

  it('is unknown when the probe never answers (timeout abort), not fail', async () => {
    expect(
      await checkEdgeFunctionHealth({ fetchFn: abortableHang(), url: EDGE_URL, timeoutMs: 10 }),
    ).toBe('unknown')
  })
})

describe('redis + auth heartbeat (16 Dec 2026 silent-fallback fix)', () => {
  it('redis ok only on PONG, fail on 401, unknown unconfigured', async () => {
    const okFetch = vi.fn(async () => ({ ok: true, status: 200, json: async () => ({ result: 'PONG' }) }))
    expect(await checkRedisHealth({ fetchFn: okFetch, url: 'https://x.upstash.io', token: 't' })).toBe('ok')
    const badFetch = vi.fn(async () => ({ ok: false, status: 401, json: async () => ({}) }))
    expect(await checkRedisHealth({ fetchFn: badFetch, url: 'https://x.upstash.io', token: 't' })).toBe('fail')
    expect(await checkRedisHealth({ fetchFn: okFetch, url: '', token: '' })).toBe('unknown')
  })
  it('auth ok with session, fail on error, unknown without', async () => {
    expect(await checkAuthHealth({ auth: { getSession: async () => ({ data: { session: {} }, error: null }) } })).toBe('ok')
    expect(await checkAuthHealth({ auth: { getSession: async () => ({ data: {}, error: new Error('x') }) } })).toBe('fail')
    expect(await checkAuthHealth(null)).toBe('unknown')
  })
  it('snapshot stale when last check old', () => {
    expect(getHealthSnapshot({ redis: 'fail', lastCheckedAt: 0, nowMs: 999999 }).stale).toBe(true)
    expect(getHealthSnapshot({ redis: 'ok', lastCheckedAt: 999999, nowMs: 999999 }).redis.status).toBe('ok')
  })
})

describe('21 Dec 2026 unknown-flake gate', () => {
  it('retries unknown once and returns ok', async () => {
    let n = 0
    expect(await probeWithRetry(async () => (++n === 1 ? 'unknown' : 'ok'))).toBe('ok')
    expect(n).toBe(2)
  })
  it('does not retry ok/fail', async () => {
    let n = 0
    expect(await probeWithRetry(async () => { n++; return 'fail' })).toBe('fail')
    expect(n).toBe(1)
  })
  it('never downgrades ok to unknown, fail overrides', () => {
    expect(mergeHealthStatus('ok', 'unknown')).toBe('ok')
    expect(mergeHealthStatus('ok', 'fail')).toBe('fail')
    expect(mergeHealthStatus('unknown', 'ok')).toBe('ok')
  })
  it('track editor inputs are light surface with dark ink (no dark-on-dark)', async () => {
    const { readFileSync } = await import('node:fs')
    const css = readFileSync(new URL('../../editor.css', import.meta.url), 'utf8')
    const block = css.match(/\.track-editor \.admin-input \{([^}]+)\}/)[1]
    expect(block).toContain('background: var(--te-white)')
    expect(block).toContain('color: var(--te-ink)')
  })
})

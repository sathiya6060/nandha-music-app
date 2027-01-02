// deleteAccount() sign-out + cache-clear contract (gate-rules PR, 2 Jan 2027).
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

const { getSessionState, signOutMock, clearLocalDataMock } = vi.hoisted(() => ({
  getSessionState: { session: { access_token: 'test-token' } },
  signOutMock: vi.fn(async () => ({ error: null })),
  clearLocalDataMock: vi.fn(),
}))

vi.mock('../config.js', async (importOriginal) => {
  const actual = await importOriginal()
  return { ...actual, config: { ...actual.config, supabaseUrl: 'https://example.supabase.co' } }
})

vi.mock('../supabase.js', () => ({
  supabase: {
    auth: {
      getSession: async () => ({ data: { session: getSessionState.session } }),
      signOut: signOutMock,
    },
  },
}))

vi.mock('../localData.js', () => ({ clearLocalData: clearLocalDataMock }))

import { deleteAccount } from '../deleteAccount.js'

function mockFetch(status, body) {
  const fetchMock = vi.fn(async () => ({ status, ok: status >= 200 && status < 300, text: async () => body }))
  vi.stubGlobal('fetch', fetchMock)
  return fetchMock
}

beforeEach(() => {
  getSessionState.session = { access_token: 'test-token' }
  signOutMock.mockClear()
  clearLocalDataMock.mockClear()
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('deleteAccount() signs out and clears local data on success', () => {
  it('calls supabase.auth.signOut() after a successful (204) deletion', async () => {
    mockFetch(204, '')
    await deleteAccount()
    expect(signOutMock).toHaveBeenCalledTimes(1)
  })

  it('clears local library/player caches after a successful deletion', async () => {
    mockFetch(200, JSON.stringify({ ok: true }))
    await deleteAccount()
    expect(clearLocalDataMock).toHaveBeenCalledTimes(1)
  })

  it('signs out and clears data BEFORE returning ok:true (caller can safely redirect immediately)', async () => {
    mockFetch(204, '')
    const result = await deleteAccount()
    expect(result).toEqual({ ok: true })
    expect(signOutMock).toHaveBeenCalled()
    expect(clearLocalDataMock).toHaveBeenCalled()
  })

  it('does NOT sign out or clear data when the deletion fails', async () => {
    mockFetch(500, 'boom')
    await deleteAccount()
    expect(signOutMock).not.toHaveBeenCalled()
    expect(clearLocalDataMock).not.toHaveBeenCalled()
  })

  it('does NOT sign out when there was no session to begin with', async () => {
    getSessionState.session = null
    await deleteAccount()
    expect(signOutMock).not.toHaveBeenCalled()
    expect(clearLocalDataMock).not.toHaveBeenCalled()
  })

  it('does NOT sign out when the function is not deployed (404)', async () => {
    mockFetch(404, 'not found')
    await deleteAccount()
    expect(signOutMock).not.toHaveBeenCalled()
  })
})

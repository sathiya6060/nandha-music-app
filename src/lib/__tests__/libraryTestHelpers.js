import { vi } from 'vitest'

export const LIBRARY_KEYS = ['nandha-liked', 'nandha-followed-artists', 'nandha-user-playlists', 'nandha-playlist-remote-ids', 'nandha-recent-searches']

export function createQueryBuilder(calls) {
  const methods = ['select', 'eq', 'neq', 'in', 'is', 'order', 'limit', 'range', 'insert', 'upsert', 'update', 'delete', 'maybeSingle', 'single']
  return (table, result) => {
    const builder = {}
    for (const method of methods) {
      builder[method] = (...args) => {
        calls.push([table, method, ...args])
        return builder
      }
    }
    builder.then = (onFulfilled, onRejected) => Promise.resolve(result).then(onFulfilled, onRejected)
    return builder
  }
}

export function stubStorage() {
  const map = new Map()
  vi.stubGlobal('localStorage', {
    get length() { return map.size },
    key: (index) => [...map.keys()][index] ?? null,
    getItem: (key) => (map.has(key) ? map.get(key) : null),
    setItem: (key, value) => map.set(key, String(value)),
    removeItem: (key) => map.delete(key),
    clear: () => map.clear(),
  })
  vi.stubGlobal('window', { dispatchEvent: () => {} })
  return map
}

export function seedLibrary(store, owner, artist) {
  const entries = {
    'nandha-liked': ['song-one'],
    'nandha-followed-artists': [artist],
    'nandha-user-playlists': [{ id: 'user-1', title: 'Mine', trackIds: ['song-one'] }],
    'nandha-playlist-remote-ids': { 'user-1': artist },
    'nandha-recent-searches': ['murugan'],
  }
  for (const [key, value] of Object.entries(entries)) store.set(key, JSON.stringify(value))
  if (owner) store.set('nandha-library-owner', owner)
}

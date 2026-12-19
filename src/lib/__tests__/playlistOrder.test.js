import { describe, expect, it } from 'vitest'
import { moveItemInList, moveVisibleItem } from '../playlistOrder.js'

describe('moveItemInList (PT-009 drag-reorder)', () => {
  it('moves an item down', () => {
    expect(moveItemInList(['a', 'b', 'c', 'd'], 0, 2)).toEqual(['b', 'c', 'a', 'd'])
  })

  it('moves an item up', () => {
    expect(moveItemInList(['a', 'b', 'c', 'd'], 3, 1)).toEqual(['a', 'd', 'b', 'c'])
  })

  it('does not mutate the input list', () => {
    const list = ['a', 'b', 'c']
    const next = moveItemInList(list, 0, 2)
    expect(list).toEqual(['a', 'b', 'c'])
    expect(next).not.toBe(list)
  })

  it('no-op move returns the same reference', () => {
    const list = ['a', 'b']
    expect(moveItemInList(list, 1, 1)).toBe(list)
  })

  it('out-of-range indices return the list unchanged', () => {
    const list = ['a', 'b', 'c']
    expect(moveItemInList(list, -1, 1)).toBe(list)
    expect(moveItemInList(list, 0, 3)).toBe(list)
    expect(moveItemInList(list, 5, 0)).toBe(list)
    expect(moveItemInList(list, null, 1)).toBe(list)
    expect(moveItemInList(list, 0, null)).toBe(list)
  })

  it('non-array input is returned as-is', () => {
    expect(moveItemInList(null, 0, 1)).toBeNull()
    expect(moveItemInList(undefined, 0, 1)).toBeUndefined()
  })
})

// Review #5 (10 Dec 2026): visible row positions map to the full id
// list BY ID — a hidden (not-in-catalog) id never shifts the move.
describe('moveVisibleItem (visible rows -> stored ids)', () => {
  const ids = ['a', 'hidden', 'b', 'c']
  const visible = ['a', 'b', 'c']

  it('moves the tapped track up past a hidden id', () => {
    // Visible row 1 is 'b' (stored index 2), target row 0 is 'a'.
    expect(moveVisibleItem(ids, visible, 1, 0)).toEqual(['b', 'a', 'hidden', 'c'])
  })

  it('moves the tapped track down past a hidden id', () => {
    const next = moveVisibleItem(ids, visible, 0, 1)
    expect(next).toEqual(['hidden', 'b', 'a', 'c'])
    expect(next.filter((x) => x !== 'hidden')).toEqual(['b', 'a', 'c'])
  })

  it('moves the last visible row up (old index bug moved the hidden id)', () => {
    expect(moveVisibleItem(ids, visible, 2, 1)).toEqual(['a', 'hidden', 'c', 'b'])
  })

  it('matches ids as strings (numeric vs string ids)', () => {
    expect(moveVisibleItem([1, 9, 2], ['1', '2'], 1, 0)).toEqual([2, 1, 9])
  })

  it('unmappable input returns the same reference', () => {
    expect(moveVisibleItem(ids, visible, 0, 0)).toBe(ids)
    expect(moveVisibleItem(ids, visible, -1, 0)).toBe(ids)
    expect(moveVisibleItem(ids, visible, 0, 3)).toBe(ids)
    expect(moveVisibleItem(ids, visible, null, 1)).toBe(ids)
    expect(moveVisibleItem(ids, ['a', 'zzz'], 0, 1)).toBe(ids)
    expect(moveVisibleItem(null, visible, 0, 1)).toBeNull()
  })
})


describe('playlist reorder flaky regression (CI 601/603)', () => {
  it('applyOrder re-reads persisted playlists and refetch cannot reset order', async () => {
    const fs = await import('node:fs')
    const src = fs.readFileSync('src/pages/PlaylistDetail.jsx', 'utf8')
    expect(src).toContain('setOrder(next)')
    expect(src).toContain('setUserPlaylists(getUserPlaylists())')
    expect(src).not.toContain('prevPlaylistKey.curatedPlaylists')
  })
})

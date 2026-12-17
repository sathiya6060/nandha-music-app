/**
 * Pure list-reorder helper (Spotify batch, 27 Nov 2026 — PT-009).
 * moveItemInList(list, from, to) returns a NEW list with the item at
 * `from` moved to `to`. Out-of-range indices, nulls and no-op moves
 * return the input list unchanged (same reference). The drag wiring in
 * PlaylistDetail.jsx calls this; the ordering itself is unit-tested
 * here because the live catalog (1 track) cannot show a visible order
 * change until a second song exists.
 */
/** @template T @param {T[]} list @param {number | null | undefined} from
 * @param {number | null | undefined} to @returns {T[]} */
export function moveItemInList(list, from, to) {
  if (!Array.isArray(list)) return list
  // Strict equality: from/to are array indices, never null/undefined here.
  if (from === null || from === undefined || to === null || to === undefined || from === to) return list
  if (from < 0 || from >= list.length || to < 0 || to >= list.length) return list
  const next = [...list]
  const [moved] = next.splice(from, 1)
  next.splice(to, 0, moved)
  return next
}

/**
 * Review #5 (10 Dec 2026): the rendered playlist can hide ids that are
 * not in the catalog (deleted / unpublished / scheduled tracks), so a
 * VISIBLE row position is not an index into the stored id list.
 * moveVisibleItem(ids, visibleIds, from, to) maps both visible
 * positions to their positions in `ids` BY ID, then moves there —
 * hidden ids keep their slots and are never moved or dropped. Any
 * index or id that cannot be mapped returns `ids` unchanged (same
 * reference), like moveItemInList.
 */
/** @param {(string | number)[]} ids @param {(string | number)[]} visibleIds
 * @param {number} from @param {number} to @returns {(string | number)[]} */
export function moveVisibleItem(ids, visibleIds, from, to) {
  if (!Array.isArray(ids) || !Array.isArray(visibleIds)) return ids
  if (!Number.isInteger(from) || !Number.isInteger(to) || from === to) return ids
  if (from < 0 || from >= visibleIds.length || to < 0 || to >= visibleIds.length) return ids
  const fromId = String(visibleIds[from])
  const toId = String(visibleIds[to])
  const fullFrom = ids.findIndex((x) => String(x) === fromId)
  const fullTo = ids.findIndex((x) => String(x) === toId)
  if (fullFrom < 0 || fullTo < 0) return ids
  return moveItemInList(ids, fullFrom, fullTo)
}

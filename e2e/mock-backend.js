const RESPONSE_DELAYS = { siteSettings: 700, session: 450, artists: 300, tracks: 600, albums: 900 }
const responseDelayMs = (route) => { const u = route.request().url(); if (u.includes('site_settings')) return RESPONSE_DELAYS.siteSettings; if (u.includes('/auth/v1/')) return RESPONSE_DELAYS.session; if (u.includes('/artists')) return RESPONSE_DELAYS.artists; if (u.includes('/tracks')) return RESPONSE_DELAYS.tracks; if (u.includes('/albums')) return RESPONSE_DELAYS.albums; return 0 }
let delaysEnabled = false; const delayedFulfill = async (route, options) => { const d = delaysEnabled ? responseDelayMs(route) : 0; if (d) await new Promise((r) => setTimeout(r, d)); return route.fulfill(options) }
// Deterministic mock Supabase backend for the CORE Playwright suite
// (5 Dec 2026, owner order: no skips, 100% test).
//
// Why: the core suite used to run in CI with no backend configured,
// so 62 of 106 tests skipped (backend/credential-only). Skipped tests
// prove nothing. Now the core build points at https://e2e.supabase.co
// (CSP already allows *.supabase.co; see playwright.config.js
// webServer) and EVERY request to that host is intercepted here and
// answered from an in-memory seeded database — no real network, no
// real account, no secrets, same result on every run.
//
// What this proves: the full client flow (UI -> supabase-js ->
// PostgREST/Auth/Storage/Functions shapes -> UI) with real
// assertions. What it does NOT prove: the live backend itself. Live
// proof stays in playwright.synthetic.config.js (signed playback +
// live Edge Function auth gates), which FAILS LOUDLY when its
// secrets/env are missing instead of skipping.
//
// State is per-test (fresh seed), so tests cannot leak into each
// other and CRUD flows (admin create/edit/delete, playlist sync,
// likes) run against a database that actually mutates.
import { test as base, expect } from '@playwright/test'

export const MOCK_SUPABASE_URL = 'https://e2e.supabase.co'
export const MOCK_TIGRIS_URL = 'https://nandha-music-audio.t3.tigrisfiles.io'
export const LISTENER = { email: 'listener@e2e.test', password: 'e2e-listener-pass' }
export const ADMIN = { email: 'officialnandhamusic@gmail.com', password: 'e2e-admin-pass' }

const ARTIST_ID = '24f966e7-6182-4ee9-aab8-668b64ff96c0'
const ALBUM_ID = 'fbb9ed80-6e06-409d-a9a5-f0ced14a1c63'
const LISTENER_ID = '11111111-2222-3333-4444-555555555555'
const ADMIN_ID = 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee'

function track(id, slug, titleEn, titleTa, extra = {}) {
  return {
    id,
    slug,
    title_en: titleEn,
    title_ta: titleTa,
    artist_id: ARTIST_ID,
    album_id: ALBUM_ID,
    composer: 'Siddha Guruji',
    lyricist: null,
    genre: 'Devotional',
    language: 'Tamil',
    duration_sec: 224,
    audio_128_url: `audio/${slug}.mp3`,
    audio_320_url: `audio/${slug}.mp3`,
    cover_url: `${MOCK_SUPABASE_URL}/storage/v1/object/public/covers/${slug}.webp`,
    status: 'published',
    plays: 10,
    release_date: '2026-11-01',
    hook_start_sec: 0,
    hook_duration_sec: 30,
    description: null,
    story: null,
    scheduled_at: null,
    review_status: 'approved',
    review_note: null,
    submitted_by: null,
    created_at: '2026-11-01T00:00:00.000Z',
    ...extra,
  }
}

function seedDb() {
  return {
    tracks: [
      track('02bf3f77-0b5c-4dfc-8d68-030ff076d47e', 'vaazhvinil-orumurayenum', 'Vaazhvinil Orumurayenum', 'வாழ்வினில் ஒருமுறையேனும்'),
      track('8e0efaed-0b28-4c12-b3bb-f7bffc9cd4ab', 'malaiyoram-veesiya-kaatre', 'Malaiyoram Veesiya Kaatre', 'மலையோரம் வீசிய காற்றே', { genre: 'Love', duration_sec: 351, plays: 14 }),
      track('8ec456e3-b32f-467f-a1e6-d91af9dc498e', 'marakka-mudiyuma', 'Marakka Mudiyuma', 'மறக்க முடியுமா?', { genre: 'Love', duration_sec: 254, plays: 4 }),
    ],
    artists: [
      { id: ARTIST_ID, name: 'Nandha Music', name_ta: 'நந்தா மியூசிக்', bio_en: '', bio_ta: '', socials: {}, owner_id: null, created_at: '2026-11-01T00:00:00.000Z' },
    ],
    albums: [
      { id: ALBUM_ID, title_en: 'Annamalaiyar', title_ta: 'அண்ணாமலையார்', artist_id: ARTIST_ID, genre: 'Devotional', cover_url: `${MOCK_SUPABASE_URL}/storage/v1/object/public/covers/album.webp`, release_date: '2026-11-01', status: 'published', created_at: '2026-11-01T00:00:00.000Z' },
    ],
    playlists: [],
    playlist_tracks: [],
    lyrics: [
      { id: 'lyr-1', track_id: '02bf3f77-0b5c-4dfc-8d68-030ff076d47e', lang: 'ta', lines: ['வாழ்வினில் ஒருமுறையேனும்'], synced: null },
    ],
    liked_tracks: [],
    followed_artists: [],
    play_events: [],
    recent_searches: [],
    profiles: [
      { id: LISTENER_ID, email: LISTENER.email, display_name: 'E2E Listener', blocked: false },
      { id: ADMIN_ID, email: ADMIN.email, display_name: 'Nandha Music', blocked: false },
    ],
    slug_redirects: [],
    track_preview_tokens: [],
    admin_audit_log: [],
    site_settings: [],
    search_misses: [],
    users: [
      { id: LISTENER_ID, email: LISTENER.email, password: LISTENER.password, role: 'listener', blocked: false, created_at: '2026-11-01T00:00:00.000Z' },
      { id: ADMIN_ID, email: ADMIN.email, password: ADMIN.password, role: 'admin', blocked: false, created_at: '2026-11-01T00:00:00.000Z' },
    ],
  }
}

let uuidCounter = 0
function newUuid() {
  uuidCounter += 1
  return `00000000-0000-4000-8000-${String(uuidCounter).padStart(12, '0')}`
}

function jwtFor(user) {
  const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url')
  const exp = Math.floor(Date.now() / 1000) + 3600
  return `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub: user.id, email: user.email, role: 'authenticated', aud: 'authenticated', exp })}.mock-signature`
}

function userFromAuthHeader(db, headers) {
  const auth = headers.authorization || headers.Authorization || ''
  const token = auth.replace(/^Bearer\s+/i, '')
  try {
    const payload = JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString())
    return db.users.find((u) => u.id === payload.sub) || null
  } catch {
    return null
  }
}

function sessionFor(user) {
  return {
    access_token: jwtFor(user),
    refresh_token: 'mock-refresh-token',
    expires_in: 3600,
    expires_at: Math.floor(Date.now() / 1000) + 3600,
    token_type: 'bearer',
    user: publicUser(user),
  }
}

function publicUser(user) {
  return {
    id: user.id,
    email: user.email,
    aud: 'authenticated',
    role: 'authenticated',
    app_metadata: {},
    user_metadata: {},
    created_at: user.created_at,
    email_confirmed_at: user.created_at,
  }
}

// --- PostgREST-ish query handling -------------------------------------------

function parseFilters(searchParams) {
  const filters = []
  for (const [key, value] of searchParams.entries()) {
    if (['select', 'order', 'limit', 'offset', 'on_conflict'].includes(key)) continue
    const dot = value.indexOf('.')
    if (dot < 0) continue
    filters.push({ column: key, op: value.slice(0, dot), raw: value.slice(dot + 1) })
  }
  return filters
}

function matchFilter(row, { column, op, raw }) {
  const cell = row[column]
  if (op === 'eq') return String(cell ?? '') === raw
  if (op === 'neq') return String(cell ?? '') !== raw
  if (op === 'in') {
    const list = raw.replace(/^\(|\)$/g, '').split(',').map((s) => s.trim().replace(/^"|"$/g, ''))
    return list.includes(String(cell ?? ''))
  }
  if (op === 'is') return raw === 'null' ? cell == null : String(cell) === raw
  if (op === 'ilike' || op === 'like') {
    const needle = raw.replaceAll('%', '').toLowerCase()
    return String(cell ?? '').toLowerCase().includes(needle)
  }
  if (op === 'gt') return Number(cell) > Number(raw)
  if (op === 'gte') return Number(cell) >= Number(raw)
  if (op === 'lt') return Number(cell) < Number(raw)
  if (op === 'lte') return Number(cell) <= Number(raw)
  return true
}

function applyOrder(rows, orderParam) {
  if (!orderParam) return rows
  const [column, direction] = orderParam.split('.')
  const sign = direction === 'desc' ? -1 : 1
  return [...rows].sort((a, b) => {
    const av = a[column]
    const bv = b[column]
    if (av == null && bv == null) return 0
    if (av == null) return 1
    if (bv == null) return -1
    return (av < bv ? -1 : av > bv ? 1 : 0) * sign
  })
}

// Project select columns; supports one embedded relation
// `playlist_tracks(track_id, position)` (the only embed the app uses).
function project(db, table, row, selectParam) {
  if (!selectParam || selectParam === '*') return { ...row }
  const out = {}
  // Embed is `relation(col, col)` as ONE select item among plain
  // columns — match just that item, never the whole select string
  // (slicing to the closing paren swallowed every plain column
  // before it, so e.g. a playlist's title_en came back missing).
  const embedMatch = selectParam.match(/([A-Za-z_][\w]*)\(([^)]*)\)/)
  const embed = embedMatch ? [embedMatch[0], embedMatch[1], embedMatch[2]] : null
  const plain = (embed ? selectParam.replace(embed[0], '') : selectParam).split(',').map((s) => s.trim()).filter(Boolean)
  for (const col of plain) {
    const name = col.includes(':') ? col.split(':')[1] : col
    out[name] = row[name] ?? null
  }
  if (embed) {
    const [, relation, cols] = embed
    const fk = `${table.replace(/s$/, '')}_id`
    const children = (db[relation] || []).filter((c) => c[fk] === row.id)
    out[relation] = children.map((c) => {
      const child = {}
      for (const col of cols.split(',').map((s) => s.trim()).filter(Boolean)) child[col] = c[col] ?? null
      return child
    })
  }
  return out
}

function json(route, status, body, headers = {}) {
  return delayedFulfill(route, {
    status,
    contentType: 'application/json',
    headers: { 'Access-Control-Allow-Origin': '*', ...headers },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  })
}

async function handleRest(db, route, url) {
  const req = route.request()
  const method = req.method()
  const table = url.pathname.replace('/rest/v1/', '')
  const rows = db[table]
  if (!rows) return json(route, 404, { code: 'PGRST205', message: `relation ${table} does not exist` })
  const filters = parseFilters(url.searchParams)
  const matched = rows.filter((r) => filters.every((f) => matchFilter(r, f)))
  const prefer = req.headers().prefer || ''
  const wantsObject = (req.headers().accept || '').includes('vnd.pgrst.object')

  if (method === 'GET' || method === 'HEAD') {
    let result = applyOrder(matched, url.searchParams.get('order'))
    const limit = Number(url.searchParams.get('limit'))
    if (limit > 0) result = result.slice(0, limit)
    const projected = result.map((r) => project(db, table, r, url.searchParams.get('select')))
    const headers = prefer.includes('count=exact')
      ? { 'Content-Range': `0-${Math.max(projected.length - 1, 0)}/${projected.length}` }
      : {}
    if (wantsObject) {
      if (projected.length === 0) {
        // maybeSingle sends the object accept too; PostgREST answers
        // 406 PGRST116 and supabase-js maps it to data:null for
        // maybeSingle, error for single. Mirror that exactly.
        return json(route, 406, { code: 'PGRST116', message: 'JSON object requested, multiple (or no) rows returned', details: 'The result contains 0 rows' }, headers)
      }
      return json(route, 200, projected[0], headers)
    }
    return json(route, 200, projected, headers)
  }

  const payload = req.postDataJSON?.() ?? null
  if (method === 'POST') {
    const items = Array.isArray(payload) ? payload : [payload]
    const inserted = []
    for (const item of items) {
      const conflictCols = (url.searchParams.get('on_conflict') || '').split(',').filter(Boolean)
      const existing = conflictCols.length
        ? rows.find((r) => conflictCols.every((c) => String(r[c] ?? '') === String(item[c] ?? '')))
        : null
      if (existing && prefer.includes('merge-duplicates')) {
        Object.assign(existing, item)
        inserted.push(existing)
      } else if (existing && prefer.includes('ignore-duplicates')) {
        inserted.push(existing)
      } else {
        const row = { id: item.id || newUuid(), created_at: new Date().toISOString(), ...item }
        rows.push(row)
        inserted.push(row)
      }
    }
    if (prefer.includes('return=representation')) {
      const projected = inserted.map((r) => project(db, table, r, url.searchParams.get('select')))
      return json(route, 201, wantsObject ? projected[0] : projected)
    }
    return json(route, 201, [])
  }
  if (method === 'PATCH') {
    for (const row of matched) Object.assign(row, payload)
    if (prefer.includes('return=representation')) {
      const projected = matched.map((r) => project(db, table, r, url.searchParams.get('select')))
      return json(route, 200, wantsObject ? projected[0] ?? null : projected)
    }
    return json(route, 204, '')
  }
  if (method === 'DELETE') {
    db[table] = rows.filter((r) => !matched.includes(r))
    if (prefer.includes('return=representation')) {
      return json(route, 200, matched.map((r) => project(db, table, r, url.searchParams.get('select'))))
    }
    return json(route, 204, '')
  }
  return json(route, 405, { message: 'method not allowed' })
}

function searchRows(db, query, folded) {
  const q = String(query || '').toLowerCase()
  const f = String(folded || '').toLowerCase()
  return db.tracks
    .filter((t) => t.status === 'published')
    .filter((t) =>
      [t.title_ta, t.title_en, t.genre].some((v) => String(v || '').toLowerCase().includes(q) || (f && String(v || '').toLowerCase().includes(f))),
    )
    .map((t) => ({ ...t, artist: 'Nandha Music', album: 'Annamalaiyar', rank: 1, similarity: 1 }))
}

async function handleRpc(db, route, url) {
  const name = url.pathname.replace('/rest/v1/rpc/', '')
  const args = route.request().postDataJSON?.() ?? {}
  const caller = userFromAuthHeader(db, route.request().headers())
  if (name === 'is_admin') return json(route, 200, caller?.role === 'admin')
  if (name === 'is_artist') return json(route, 200, caller?.role === 'artist')
  if (name === 'is_blocked') return json(route, 200, caller?.blocked === true)
  if (name === 'search_tracks') return json(route, 200, searchRows(db, args.p_query, args.p_folded))
  if (name === 'search_suggestions') {
    // PostgREST resolves RPCs by named-argument set: the live
    // signature is search_suggestions(p_query, p_limit). Any extra
    // key (the v1.1.6 p_folded bug) is a real 404 PGRST202 — the
    // mock must reject it too, or e2e stays green while live fails.
    const keys = Object.keys(args).sort((a, b) => a.localeCompare(b))
    if (keys.join(',') !== 'p_limit,p_query') {
      return json(route, 404, {
        code: 'PGRST202',
        message: `Could not find the function public.search_suggestions(${keys.join(', ')}) in the schema cache`,
      })
    }
    return json(route, 200, searchRows(db, args.p_query, args.p_query))
  }
  if (name === 'record_plays') {
    // Migration 023: exact named-argument set, signed-in caller only,
    // published tracks only, 120 s dedupe and 500/day cap.
    if (Object.keys(args).join(',') !== 'p_plays' || !Array.isArray(args.p_plays) || args.p_plays.length > 50) {
      return json(route, 404, { code: 'PGRST202', message: 'function record_plays(p_plays) does not exist' })
    }
    if (!caller) return json(route, 401, { code: '42501', message: 'sign in required' })
    let counted = 0
    for (const item of args.p_plays) {
      const track = db.tracks.find((t) => t.id === item?.track_id && t.status === 'published')
      if (!track) continue
      const now = Date.now()
      const recent = db.play_events.some((e) =>
        e.user_id === caller.id && e.track_id === track.id && now - Date.parse(e.played_at) <= 120000)
      const daily = db.play_events.filter((e) =>
        e.user_id === caller.id && now - Date.parse(e.played_at) <= 86400000).length
      if (recent || daily >= 500) continue
      db.play_events.push({
        id: newUuid(), track_id: track.id, user_id: caller.id, count: 1,
        played_at: new Date(now).toISOString(),
      })
      track.plays += 1
      counted += 1
    }
    return json(route, 200, counted)
  }
  if (name === 'tracks_review_info') {
    // Migration 029: review fields for an admin or the owner artist only.
    if (!caller || caller.blocked) return json(route, 200, [])
    const ids = new Set(Array.isArray(args.p_tracks) ? args.p_tracks : [])
    const owned = new Set(db.artists.filter((a) => a.owner_id === caller.id).map((a) => a.id))
    return json(route, 200, db.tracks
      .filter((t) => ids.has(t.id) && (caller.role === 'admin' || (caller.role === 'artist' && owned.has(t.artist_id))))
      .map((t) => ({
        id: t.id, review_status: t.review_status, review_note: t.review_note,
        submitted_by: t.submitted_by, reviewed_by: t.reviewed_by ?? null, reviewed_at: t.reviewed_at ?? null,
      })))
  }
  if (name === 'record_search_miss') { db.search_misses.push({ id: newUuid(), query: args.p_query ?? '', created_at: new Date().toISOString() }); return json(route, 200, null) }
  if (name === 'validate_preview_token') return json(route, 200, [])
  if (name === 'log_admin_action') return json(route, 200, null)
  if (name === 'admin_list_users') {
    return json(route, 200, db.users.map((u) => ({
      id: u.id, email: u.email, display_name: u.email, role: u.role,
      blocked: u.blocked, created_at: u.created_at, last_sign_in_at: u.created_at,
    })))
  }
  if (name === 'admin_set_user') {
    const target = db.users.find((u) => u.id === args.p_user_id)
    if (!target) return json(route, 200, [])
    if (args.p_role) target.role = args.p_role
    if (args.p_blocked != null) target.blocked = args.p_blocked
    return json(route, 200, [{ id: target.id, email: target.email, role: target.role, blocked: target.blocked }])
  }
  return json(route, 404, { code: 'PGRST202', message: `function ${name} does not exist` })
}

async function handleAuth(db, route, url) {
  const req = route.request()
  const path = url.pathname
  const body = req.postDataJSON?.() ?? {}
  if (path.endsWith('/token')) {
    const user = db.users.find((u) => u.email === body.email && u.password === body.password)
    if (!user) {
      return json(route, 400, { error: 'invalid_grant', error_description: 'Invalid login credentials', msg: 'Invalid login credentials', code: 'invalid_credentials' })
    }
    return json(route, 200, sessionFor(user))
  }
  if (path.endsWith('/signup')) {
    let user = db.users.find((u) => u.email === body.email)
    if (!user) {
      user = { id: newUuid(), email: body.email, password: body.password, role: 'listener', blocked: false, created_at: new Date().toISOString() }
      db.users.push(user)
      db.profiles.push({ id: user.id, email: user.email, display_name: '', blocked: false })
    }
    return json(route, 200, sessionFor(user))
  }
  if (path.endsWith('/logout')) return json(route, 204, '')
  if (path.endsWith('/recover') || path.endsWith('/resend')) return json(route, 200, {})
  if (path.endsWith('/user')) {
    const caller = userFromAuthHeader(db, req.headers())
    if (!caller) return json(route, 401, { msg: 'invalid JWT' })
    if (req.method() === 'PUT') return json(route, 200, publicUser(caller))
    return json(route, 200, publicUser(caller))
  }
  return json(route, 404, { msg: 'not found' })
}

// 6 s of silence as WAV bytes (Chromium sniffs the container even
// under an .mp3 name) — long enough for the 5 s guest gate to trip
// on currentTime, exactly like the real preview clip.
function silentWav(seconds = 6) {
  const rate = 8000
  const buf = Buffer.alloc(44 + rate * seconds * 2)
  buf.write('RIFF', 0)
  buf.writeUInt32LE(36 + rate * seconds * 2, 4)
  buf.write('WAVEfmt ', 8)
  buf.writeUInt32LE(16, 16)
  buf.writeUInt16LE(1, 20)
  buf.writeUInt16LE(1, 22)
  buf.writeUInt32LE(rate, 24)
  buf.writeUInt32LE(rate * 2, 28)
  buf.writeUInt16LE(2, 32)
  buf.writeUInt16LE(16, 34)
  buf.write('data', 36)
  buf.writeUInt32LE(rate * seconds * 2, 40)
  return buf
}

const ONE_PX_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFAAH/q842iQAAAABJRU5ErkJggg==',
  'base64',
)

async function handleStorage(route, url) {
  const req = route.request()
  if (req.method() === 'POST' || req.method() === 'PUT') {
    return json(route, 200, { Key: url.pathname.replace('/storage/v1/object/', '') })
  }
  if (req.method() === 'DELETE') return json(route, 200, [])
  return delayedFulfill(route, {
    status: 200,
    contentType: 'image/png',
    headers: { 'Access-Control-Allow-Origin': '*' },
    body: ONE_PX_PNG,
  })
}

async function handleFunction(db, route, url) {
  const name = url.pathname.replace('/functions/v1/', '')
  const caller = userFromAuthHeader(db, route.request().headers())
  if (name === 'get-audio-url') {
    const body = route.request().postDataJSON?.() ?? {}
    const track = String(body.track || 'track.mp3')
    if (!/^[A-Za-z0-9][A-Za-z0-9._-]*\.mp3$/.test(track)) {
      return json(route, 403, { ok: false, error: 'track_not_allowed' })
    }
    if (body.action === 'preview') {
      const preview = track.replace(/\.mp3$/i, '-preview.mp3')
      return json(route, 200, {
        url: `${MOCK_TIGRIS_URL}/previews/${preview}?X-Amz-Expires=30&X-Amz-Signature=mock`,
        expiresIn: 30,
        provider: 'tigris',
      })
    }
    if (!caller) return json(route, 401, { ok: false, error: 'unauthorized' })
    if (body.action === 'upload-url') {
      if (caller.role !== 'admin' && body.kind === 'admin') {
        return json(route, 403, { ok: false, error: 'forbidden' })
      }
      const path = body.kind === 'submission'
        ? `audio/submissions/${caller.id}/${body.slug}.mp3`
        : `audio/${body.slug}.mp3`
      return json(route, 200, {
        provider: 'tigris',
        path,
        url: `${MOCK_TIGRIS_URL}/${path}?X-Amz-Expires=180&X-Amz-Signature=mock`,
        expiresIn: 180,
        contentType: body.contentType,
        size: body.size,
      })
    }
    if (body.action === 'verify-upload') {
      const path = body.kind === 'submission'
        ? `audio/submissions/${caller.id}/${body.slug}.mp3`
        : `audio/${body.slug}.mp3`
      return json(route, 200, { ok: true, provider: 'tigris', path })
    }
    if (body.action === 'move-submission') {
      if (caller.role !== 'admin') return json(route, 403, { ok: false, error: 'forbidden' })
      const row = db.tracks.find((t) => t.id === body.trackId)
      return json(route, 200, {
        ok: true,
        provider: 'tigris',
        path: `audio/${row?.slug || 'track'}.mp3`,
      })
    }
    return json(route, 200, {
      url: `${MOCK_TIGRIS_URL}/audio/${track}?X-Amz-Expires=60&X-Amz-Signature=mock`,
      expiresIn: 60,
      provider: 'tigris',
    })
  }
  if (name === 'redis-cache') {
    if (!caller) return json(route, 401, { ok: false, error: 'unauthorized' })
    return json(route, 200, { ok: true })
  }
  if (name === 'delete-account') {
    if (!caller) return json(route, 401, { ok: false, error: 'unauthorized' })
    db.users = db.users.filter((u) => u.id !== caller.id)
    return json(route, 200, { ok: true })
  }
  if (name === 'publish-scheduled') return json(route, 200, { ok: true, published: 0 })
  return json(route, 404, { ok: false, error: 'not_found' })
}

/** Install the mock backend on a page or browser context. */
export async function installMockBackend(target) {
  const db = seedDb()
  // Stub SW registration: a live worker would re-issue API fetches
  // from its own context, escaping route interception to the real
  // network. Resolving a fake registration keeps the app boot path
  // identical with no console noise (offline pin tests use the
  // Cache API directly, not the worker).
  if (typeof target.addInitScript === 'function') {
    await target.addInitScript(() => {
      try {
        navigator.serviceWorker.register = () =>
          Promise.resolve({ scope: '/', addEventListener: () => {} })
      } catch {
        // container not patchable — route interception still applies
      }
    })
  }
  await target.route(`${MOCK_TIGRIS_URL}/**`, async (route) => {
    const req = route.request()
    if (req.method() === 'OPTIONS') {
      return delayedFulfill(route, {
        status: 204,
        headers: {
          'Access-Control-Allow-Origin': '*',
          'Access-Control-Allow-Headers': '*',
          'Access-Control-Allow-Methods': 'GET, PUT, HEAD',
        },
      })
    }
    if (req.method() === 'PUT') {
      return delayedFulfill(route, { status: 200, headers: { 'Access-Control-Allow-Origin': '*' } })
    }
    return delayedFulfill(route, {
      status: 200,
      contentType: 'audio/mpeg',
      headers: {
        'Access-Control-Allow-Origin': '*',
        'Accept-Ranges': 'bytes',
        'Cache-Control': 'private, no-store',
      },
      body: silentWav(10),
    })
  })
  await target.route(`${MOCK_SUPABASE_URL}/**`, async (route) => {
    const url = new URL(route.request().url())
    if (route.request().method() === 'OPTIONS') {
      return delayedFulfill(route, {
        status: 204,
        headers: {
          'Access-Control-Allow-Origin': '*',
          'Access-Control-Allow-Headers': '*',
          'Access-Control-Allow-Methods': '*',
        },
      })
    }
    if (url.pathname.startsWith('/rest/v1/rpc/')) return handleRpc(db, route, url)
    if (url.pathname.startsWith('/rest/v1/')) return handleRest(db, route, url)
    if (url.pathname.startsWith('/auth/v1/')) return handleAuth(db, route, url)
    if (url.pathname.startsWith('/storage/v1/')) return handleStorage(route, url)
    if (url.pathname.startsWith('/functions/v1/')) return handleFunction(db, route, url)
    return json(route, 404, { message: 'mock: unknown path' })
  })
  return db
}

// Core-suite test: mock backend auto-installed on every page.
export const test = base.extend({
  mockBackend: [
    async ({ page }, use, testInfo) => { delaysEnabled = testInfo.file.includes('live-cover');
      await installMockBackend(page)
      await use(); delaysEnabled = false
    },
    { auto: true },
  ],
})

export { expect }

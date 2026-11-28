// Shared PlayerProvider module mocks — side-effect import (28 Nov
// 2026, PR #17).
//
// Import this ONCE at the top of each player render test, before
// anything imports PlayerContext:
//
//   import './playerTestMocks.js'
//
// The nine vi.mock calls used to be copied into every player render
// test, and the one-line async factories that replaced them were
// still identical across files — SonarQube flagged those 11 lines
// as duplicated new code on PR #17. The mocks now live here once;
// the mock implementations live in testHelpers.js
// (playerMockModules / playerMockState). The vi.mock calls are
// hoisted within THIS module, so they register before the test
// file's dynamic import of PlayerContext (the render harness
// imports PlayerContext after installDom). Each test file gets its
// own module registry (vitest isolates files), so the mutable
// playerMockState never leaks between files.
import { vi } from 'vitest'

vi.mock('../../lib/auth.jsx', async () => (await import('../../lib/__tests__/testHelpers.js')).playerMockModules.auth)
vi.mock('../../lib/cache.js', async () => (await import('../../lib/__tests__/testHelpers.js')).playerMockModules.cache)
vi.mock('../../lib/supabaseCatalog.js', async () => (await import('../../lib/__tests__/testHelpers.js')).playerMockModules.supabaseCatalog)
vi.mock('../../lib/mixes.js', async () => (await import('../../lib/__tests__/testHelpers.js')).playerMockModules.mixes)
vi.mock('../../lib/pwa.js', async () => (await import('../../lib/__tests__/testHelpers.js')).playerMockModules.pwa)
vi.mock('../../lib/i18n.js', async () => (await import('../../lib/__tests__/testHelpers.js')).playerMockModules.i18n)
vi.mock('../../lib/toast.jsx', async () => (await import('../../lib/__tests__/testHelpers.js')).playerMockModules.toast)
vi.mock('../../lib/userLibrary.js', async () => (await import('../../lib/__tests__/testHelpers.js')).playerMockModules.userLibrary)
vi.mock('../../lib/signedAudio.js', async () => (await import('../../lib/__tests__/testHelpers.js')).playerMockModules.signedAudio)

// Mutation gate (22 Dec 2026): scoped to the 5 critical pure-logic
// modules where a survived mutant = silent regression (guest gate,
// admin gate, Redis guard, signed audio, cover URLs). First scoped
// run scored 52.57% — tests passed even when conditions flipped.
// Boundary tests raised it to 82.80% (22 Dec 2026 rerun: redisGuard
// 78.57%, signedAudio 83.49%, coverUrl 93.24%, guest/admin 100%).
// thresholds.break=80 below is the
// weekly CI gate (.github/workflows/mutation.yml, Mondays + manual).
// Weekly, not per-PR: a full scoped run takes ~9 minutes.
// Raise `break` as survivors are killed; never lower it to go green.
export default {
  testRunner: 'vitest',
  vitest: { configFile: 'vitest.config.js' },
  mutate: [
    'src/lib/guestGate.js',
    'src/lib/adminGate.js',
    'src/lib/redisGuard.js',
    'src/lib/signedAudio.js',
    'src/lib/coverUrl.js',
  ],
  reporters: ['clear-text', 'json', 'progress'],
  jsonReporter: { fileName: 'reports/mutation/mutation.json' },
  thresholds: { high: 85, low: 80, break: 80 },
  concurrency: 2,
  timeoutMS: 60000,
  coverageAnalysis: 'perTest',
};

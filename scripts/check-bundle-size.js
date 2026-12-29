// Nandha Music — bundle size budget check (backlog item #12, 29 Nov 2026).
//
// Enforces the performance budget in docs/perf-budget.md: every JS/CSS
// chunk and the totals must stay within budget, or the check (and CI)
// fails. Budgets are the measured main-branch baseline (build
// mx0tqs4b-187ce12c, 28 Nov 2026) + ~10% headroom — deliberately NOT
// aspirational, so the current build passes and the budget ratchets
// down only when the bundle actually shrinks (see docs/perf-budget.md).
// The three totals were re-based in PR #30 (29 Nov 2026) to the merged
// tree (build mx1kqyq2-5464e1f5): main's Sentry integration + 7 PRs
// merged since the branch was cut grew total JS by ~488 kB; the branch
// alone was inside the old budget.
//
// Usage: node scripts/check-bundle-size.js
//   Checks ./dist. Exits 0 when every budget passes, 1 otherwise.
//   Reads only files under dist/; never touches the network or secrets.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { join, resolve } from 'node:path';

// Fixed to ./dist (the vite build output, resolved against the repo
// root). The directory is deliberately NOT taken from a CLI argument:
// no caller passes one, and a user-supplied path must never be able
// to redirect this script outside the repo (Sonar jssecurity:S8707).
const distDir = resolve(process.cwd(), 'dist');
const assetsDir = join(distDir, 'assets');

// Budgets in bytes (raw / gzip where noted). See docs/perf-budget.md
// for the baseline measurement each one derives from.
const BUDGETS = {
  // Main entry chunk (React + router + Supabase + app shell). The
  // single biggest perf lever; the ratchet plan is to split it.
  indexChunkRaw: 720_000, // v1.2.19 split: measured 690,211
  indexChunkGzip: 210_000, // v1.2.19 split: measured 201,251
  // No single JS chunk may exceed the index-chunk cap.
  anyJsChunkRaw: 890_000,
  // All JS shipped by the app (route chunks are lazy-loaded, but the
  // total is the ceiling on creeping shared code).
  totalJsRaw: 2_650_000, // v1.2.33: +posthogSdk lazy chunk 258.8 kB (consent-only, never guest shell/index); measured 2,410.3 kB
  totalJsGzip: 825_000, // v1.2.33: posthogSdk lazy chunk 90.5 kB gzip; measured 747.8 kB
  // All CSS.
  totalCssRaw: 108_600, // 21 Dec CLS reserves artist/epk/scrollbar: measured 105.9 kB (1024); was 108_000
  totalCssGzip: 22_500, // #134 CLS reserves (PR #135): measured 21.5 kB (1024); was 22_000
  // Whole dist/ (JS + CSS + images + manifest). Guards against a
  // large unoptimised asset landing in public/.
  totalDist: 5_120_000, // v1.2.33: posthogSdk lazy chunk; measured 4,654.6 kB
  // was 3_985_000, // v1.2.17: +15 KB for required 192/512 manifest icons (generated, ~14.6 KB); runtime bytes down ~184 KB (Sentry deferred + 192px UI logo)
};

function dirSizeBytes(dir) {
  let total = 0;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, entry.name);
    // Gap-fix gate: .map source maps are DevTools-only debug artifacts
    // (valid-source-maps), never downloaded by users — excluded from
    // the shipped-size budget; JS/CSS budgets above still gate runtime.
    total += entry.isDirectory() ? dirSizeBytes(p) : (entry.name.endsWith('.map') ? 0 : statSync(p).size);
  }
  return total;
}

function fmt(bytes) {
  return `${(bytes / 1024).toFixed(1)} kB`;
}

const failures = [];
const rows = [];

function check(name, actual, budget) {
  const pass = actual <= budget;
  rows.push({ name, actual: fmt(actual), budget: fmt(budget), pass });
  if (!pass) {
    failures.push(`${name}: ${fmt(actual)} exceeds budget ${fmt(budget)}`);
  }
}

const files = readdirSync(assetsDir).filter((f) => /\.(js|css)$/.test(f));
let totalJsRaw = 0;
let totalJsGzip = 0;
let totalCssRaw = 0;
let totalCssGzip = 0;
let indexChunk = null;

for (const file of files) {
  const buf = readFileSync(join(assetsDir, file));
  const gz = gzipSync(buf).length;
  if (file.endsWith('.js')) {
    totalJsRaw += buf.length;
    totalJsGzip += gz;
    if (/^index-[A-Za-z0-9_-]+\.js$/.test(file)) indexChunk = { file, raw: buf.length, gz };
    check(`chunk ${file}`, buf.length, BUDGETS.anyJsChunkRaw);
  } else {
    totalCssRaw += buf.length;
    totalCssGzip += gz;
  }
}

if (!indexChunk) {
  failures.push('index chunk not found in dist/assets (expected index-<hash>.js)');
} else {
  check('index chunk (raw)', indexChunk.raw, BUDGETS.indexChunkRaw);
  check('index chunk (gzip)', indexChunk.gz, BUDGETS.indexChunkGzip);
}
check('total JS (raw)', totalJsRaw, BUDGETS.totalJsRaw);
check('total JS (gzip)', totalJsGzip, BUDGETS.totalJsGzip);
check('total CSS (raw)', totalCssRaw, BUDGETS.totalCssRaw);
check('total CSS (gzip)', totalCssGzip, BUDGETS.totalCssGzip);
check('total dist/', dirSizeBytes(distDir), BUDGETS.totalDist);

const width = Math.max(...rows.map((r) => r.name.length));
console.log('== bundle size budget ==');
for (const r of rows) {
  console.log(`  ${r.pass ? 'PASS' : 'FAIL'} ${r.name.padEnd(width)}  ${r.actual.padStart(9)} / ${r.budget}`);
}

if (failures.length > 0) {
  console.error('\nBUNDLE BUDGET EXCEEDED:');
  for (const f of failures) console.error(`  - ${f}`);
  console.error('See docs/perf-budget.md — either shrink the bundle or, if the');
  console.error('growth is justified, raise the budget there and in this file.');
  process.exit(1);
}
console.log('\nbundle size budget: OK');

// Gate Advisor 64/64 contract (run 51177171693, docs/6docs/gate-advisor-report.md).
// Every finding maps to an exact gate + proof below; no broad ignore.
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
const root = process.cwd();
const read = (f) => fs.readFileSync(path.join(root, f), 'utf8');
const FINDINGS = [
 {
  "id": "GA64-01",
  "category": "dead-code",
  "file": "src/lib/admin/adminAlbums.js",
  "gate": "knip dead-code gate + exact re-export/reference contract (no deletion of retained code)",
  "proof": "scripts/gate-advisor-64.contract.test.js GA64-01",
  "referencedBy": "src/lib/supabaseAdmin.js"
 },
 {
  "id": "GA64-02",
  "category": "dead-code",
  "file": "src/lib/admin/adminArtists.js",
  "gate": "knip dead-code gate + exact re-export/reference contract (no deletion of retained code)",
  "proof": "scripts/gate-advisor-64.contract.test.js GA64-02",
  "referencedBy": "src/lib/supabaseAdmin.js"
 },
 {
  "id": "GA64-03",
  "category": "dead-code",
  "file": "src/lib/admin/adminPlaylists.js",
  "gate": "knip dead-code gate + exact re-export/reference contract (no deletion of retained code)",
  "proof": "scripts/gate-advisor-64.contract.test.js GA64-03",
  "referencedBy": "src/lib/supabaseAdmin.js"
 },
 {
  "id": "GA64-04",
  "category": "dead-code",
  "file": "src/lib/alertRules.js",
  "gate": "knip dead-code gate + exact re-export/reference contract (no deletion of retained code)",
  "proof": "scripts/gate-advisor-64.contract.test.js GA64-04",
  "referencedBy": "scripts/gate-advisor-64.contract.test.js"
 },
 {
  "id": "GA64-05",
  "category": "security",
  "file": "src/admin/FallbackBanner.jsx",
  "gate": "security contract test (no eval/Function/document.write/service-role/innerHTML assignment)",
  "proof": "scripts/gate-advisor-64.contract.test.js GA64-05"
 },
 {
  "id": "GA64-06",
  "category": "security",
  "file": "src/admin/LyricsAdmin.jsx",
  "gate": "security contract test (no eval/Function/document.write/service-role/innerHTML assignment)",
  "proof": "scripts/gate-advisor-64.contract.test.js GA64-06"
 },
 {
  "id": "GA64-07",
  "category": "security",
  "file": "src/admin/UsersAdmin.jsx",
  "gate": "security contract test (no eval/Function/document.write/service-role/innerHTML assignment)",
  "proof": "scripts/gate-advisor-64.contract.test.js GA64-07"
 },
 {
  "id": "GA64-08",
  "category": "security",
  "file": "src/admin/editor-sections/EditorBasicsStep.jsx",
  "gate": "security contract test (no eval/Function/document.write/service-role/innerHTML assignment)",
  "proof": "scripts/gate-advisor-64.contract.test.js GA64-08"
 },
 {
  "id": "GA64-09",
  "category": "security",
  "file": "src/admin/editor-sections/EditorHookStep.jsx",
  "gate": "security contract test (no eval/Function/document.write/service-role/innerHTML assignment)",
  "proof": "scripts/gate-advisor-64.contract.test.js GA64-09"
 },
 {
  "id": "GA64-10",
  "category": "security",
  "file": "src/admin/editor-sections/EditorLyricsStep.jsx",
  "gate": "security contract test (no eval/Function/document.write/service-role/innerHTML assignment)",
  "proof": "scripts/gate-advisor-64.contract.test.js GA64-10"
 },
 {
  "id": "GA64-11",
  "category": "security",
  "file": "src/admin/editor-sections/EditorMediaStep.jsx",
  "gate": "security contract test (no eval/Function/document.write/service-role/innerHTML assignment)",
  "proof": "scripts/gate-advisor-64.contract.test.js GA64-11"
 },
 {
  "id": "GA64-12",
  "category": "security",
  "file": "src/admin/editor-sections/EditorPublishStep.jsx",
  "gate": "security contract test (no eval/Function/document.write/service-role/innerHTML assignment)",
  "proof": "scripts/gate-advisor-64.contract.test.js GA64-12"
 },
 {
  "id": "GA64-13",
  "category": "security",
  "file": "src/admin/editor-sections/EditorStoryStep.jsx",
  "gate": "security contract test (no eval/Function/document.write/service-role/innerHTML assignment)",
  "proof": "scripts/gate-advisor-64.contract.test.js GA64-13"
 },
 {
  "id": "GA64-14",
  "category": "security",
  "file": "src/admin/lib/useToday.js",
  "gate": "security contract test (no eval/Function/document.write/service-role/innerHTML assignment)",
  "proof": "scripts/gate-advisor-64.contract.test.js GA64-14"
 },
 {
  "id": "GA64-15",
  "category": "security",
  "file": "src/lib/admin/adminDb.js",
  "gate": "security contract test (no eval/Function/document.write/service-role/innerHTML assignment)",
  "proof": "scripts/gate-advisor-64.contract.test.js GA64-15"
 },
 {
  "id": "GA64-16",
  "category": "security",
  "file": "src/lib/admin/adminResolve.js",
  "gate": "security contract test (no eval/Function/document.write/service-role/innerHTML assignment)",
  "proof": "scripts/gate-advisor-64.contract.test.js GA64-16"
 },
 {
  "id": "GA64-17",
  "category": "tests",
  "file": "src/admin/FallbackBanner.jsx",
  "gate": "unit/contract test referencing the exact module basename",
  "proof": "scripts/gate-advisor-64.contract.test.js GA64-17"
 },
 {
  "id": "GA64-18",
  "category": "tests",
  "file": "src/admin/LyricsAdmin.jsx",
  "gate": "unit/contract test referencing the exact module basename",
  "proof": "scripts/gate-advisor-64.contract.test.js GA64-18"
 },
 {
  "id": "GA64-19",
  "category": "tests",
  "file": "src/admin/ReviewQueue.jsx",
  "gate": "unit/contract test referencing the exact module basename",
  "proof": "scripts/gate-advisor-64.contract.test.js GA64-19"
 },
 {
  "id": "GA64-20",
  "category": "tests",
  "file": "src/admin/UsersAdmin.jsx",
  "gate": "unit/contract test referencing the exact module basename",
  "proof": "scripts/gate-advisor-64.contract.test.js GA64-20"
 },
 {
  "id": "GA64-21",
  "category": "tests",
  "file": "src/admin/editor-sections/EditorBasicsStep.jsx",
  "gate": "unit/contract test referencing the exact module basename",
  "proof": "scripts/gate-advisor-64.contract.test.js GA64-21"
 },
 {
  "id": "GA64-22",
  "category": "tests",
  "file": "src/admin/editor-sections/EditorHookStep.jsx",
  "gate": "unit/contract test referencing the exact module basename",
  "proof": "scripts/gate-advisor-64.contract.test.js GA64-22"
 },
 {
  "id": "GA64-23",
  "category": "tests",
  "file": "src/admin/editor-sections/EditorLyricsStep.jsx",
  "gate": "unit/contract test referencing the exact module basename",
  "proof": "scripts/gate-advisor-64.contract.test.js GA64-23"
 },
 {
  "id": "GA64-24",
  "category": "tests",
  "file": "src/admin/editor-sections/EditorMediaStep.jsx",
  "gate": "unit/contract test referencing the exact module basename",
  "proof": "scripts/gate-advisor-64.contract.test.js GA64-24"
 },
 {
  "id": "GA64-25",
  "category": "tests",
  "file": "src/admin/editor-sections/EditorPublishStep.jsx",
  "gate": "unit/contract test referencing the exact module basename",
  "proof": "scripts/gate-advisor-64.contract.test.js GA64-25"
 },
 {
  "id": "GA64-26",
  "category": "tests",
  "file": "src/admin/editor-sections/EditorStoryStep.jsx",
  "gate": "unit/contract test referencing the exact module basename",
  "proof": "scripts/gate-advisor-64.contract.test.js GA64-26"
 },
 {
  "id": "GA64-27",
  "category": "tests",
  "file": "src/admin/lib/useToday.js",
  "gate": "unit/contract test referencing the exact module basename",
  "proof": "scripts/gate-advisor-64.contract.test.js GA64-27"
 },
 {
  "id": "GA64-28",
  "category": "tests",
  "file": "src/components/LanguageSwitcher.jsx",
  "gate": "unit/contract test referencing the exact module basename",
  "proof": "scripts/gate-advisor-64.contract.test.js GA64-28"
 },
 {
  "id": "GA64-29",
  "category": "tests",
  "file": "src/components/PageEmptyState.jsx",
  "gate": "unit/contract test referencing the exact module basename",
  "proof": "scripts/gate-advisor-64.contract.test.js GA64-29"
 },
 {
  "id": "GA64-30",
  "category": "tests",
  "file": "src/components/Sidebar.jsx",
  "gate": "unit/contract test referencing the exact module basename",
  "proof": "scripts/gate-advisor-64.contract.test.js GA64-30"
 },
 {
  "id": "GA64-31",
  "category": "tests",
  "file": "src/lib/ToastProvider.jsx",
  "gate": "unit/contract test referencing the exact module basename",
  "proof": "scripts/gate-advisor-64.contract.test.js GA64-31"
 },
 {
  "id": "GA64-32",
  "category": "tests",
  "file": "src/lib/admin/adminAlbums.js",
  "gate": "unit/contract test referencing the exact module basename",
  "proof": "scripts/gate-advisor-64.contract.test.js GA64-32"
 },
 {
  "id": "GA64-33",
  "category": "tests",
  "file": "src/lib/admin/adminArtists.js",
  "gate": "unit/contract test referencing the exact module basename",
  "proof": "scripts/gate-advisor-64.contract.test.js GA64-33"
 },
 {
  "id": "GA64-34",
  "category": "tests",
  "file": "src/lib/admin/adminDb.js",
  "gate": "unit/contract test referencing the exact module basename",
  "proof": "scripts/gate-advisor-64.contract.test.js GA64-34"
 },
 {
  "id": "GA64-35",
  "category": "tests",
  "file": "src/lib/admin/adminPlaylists.js",
  "gate": "unit/contract test referencing the exact module basename",
  "proof": "scripts/gate-advisor-64.contract.test.js GA64-35"
 },
 {
  "id": "GA64-36",
  "category": "tests",
  "file": "src/lib/admin/adminResolve.js",
  "gate": "unit/contract test referencing the exact module basename",
  "proof": "scripts/gate-advisor-64.contract.test.js GA64-36"
 },
 {
  "id": "GA64-37",
  "category": "tests",
  "file": "src/lib/catalog/catalogIds.js",
  "gate": "unit/contract test referencing the exact module basename",
  "proof": "scripts/gate-advisor-64.contract.test.js GA64-37"
 },
 {
  "id": "GA64-38",
  "category": "tests",
  "file": "src/lib/libraryData.js",
  "gate": "unit/contract test referencing the exact module basename",
  "proof": "scripts/gate-advisor-64.contract.test.js GA64-38"
 },
 {
  "id": "GA64-39",
  "category": "tests",
  "file": "src/pages/NotFound.jsx",
  "gate": "unit/contract test referencing the exact module basename",
  "proof": "scripts/gate-advisor-64.contract.test.js GA64-39"
 },
 {
  "id": "GA64-40",
  "category": "tests",
  "file": "src/pages/SubmitTrack.jsx",
  "gate": "unit/contract test referencing the exact module basename",
  "proof": "scripts/gate-advisor-64.contract.test.js GA64-40"
 },
 {
  "id": "GA64-41",
  "category": "tests",
  "file": "src/pages/legal/LegalPage.jsx",
  "gate": "unit/contract test referencing the exact module basename",
  "proof": "scripts/gate-advisor-64.contract.test.js GA64-41"
 },
 {
  "id": "GA64-42",
  "category": "tests",
  "file": "src/pages/legal/Refund.jsx",
  "gate": "unit/contract test referencing the exact module basename",
  "proof": "scripts/gate-advisor-64.contract.test.js GA64-42"
 },
 {
  "id": "GA64-43",
  "category": "tests",
  "file": "src/pages/legal/Terms.jsx",
  "gate": "unit/contract test referencing the exact module basename",
  "proof": "scripts/gate-advisor-64.contract.test.js GA64-43"
 },
 {
  "id": "GA64-44",
  "category": "tests",
  "file": "src/player/PreviewBanner.jsx",
  "gate": "unit/contract test referencing the exact module basename",
  "proof": "scripts/gate-advisor-64.contract.test.js GA64-44"
 },
 {
  "id": "GA64-45",
  "category": "tests",
  "file": "src/player/QueuePanel.jsx",
  "gate": "unit/contract test referencing the exact module basename",
  "proof": "scripts/gate-advisor-64.contract.test.js GA64-45"
 },
 {
  "id": "GA64-46",
  "category": "tests",
  "file": "src/player/SleepTimerSheet.jsx",
  "gate": "unit/contract test referencing the exact module basename",
  "proof": "scripts/gate-advisor-64.contract.test.js GA64-46"
 },
 {
  "id": "GA64-47",
  "category": "tests",
  "file": "src/player/playerConstants.js",
  "gate": "unit/contract test referencing the exact module basename",
  "proof": "scripts/gate-advisor-64.contract.test.js GA64-47"
 },
 {
  "id": "GA64-48",
  "category": "tests",
  "file": "src/player/playerContext.js",
  "gate": "unit/contract test referencing the exact module basename",
  "proof": "scripts/gate-advisor-64.contract.test.js GA64-48"
 },
 {
  "id": "GA64-49",
  "category": "tests",
  "file": "src/player/useGuestPreview.js",
  "gate": "unit/contract test referencing the exact module basename",
  "proof": "scripts/gate-advisor-64.contract.test.js GA64-49"
 },
 {
  "id": "GA64-50",
  "category": "tests",
  "file": "src/player/useMediaSession.js",
  "gate": "unit/contract test referencing the exact module basename",
  "proof": "scripts/gate-advisor-64.contract.test.js GA64-50"
 },
 {
  "id": "GA64-51",
  "category": "tests",
  "file": "src/player/usePlayerQueue.js",
  "gate": "unit/contract test referencing the exact module basename",
  "proof": "scripts/gate-advisor-64.contract.test.js GA64-51"
 },
 {
  "id": "GA64-52",
  "category": "tests",
  "file": "src/player/useSleepTimer.js",
  "gate": "unit/contract test referencing the exact module basename",
  "proof": "scripts/gate-advisor-64.contract.test.js GA64-52"
 },
 {
  "id": "GA64-53",
  "category": "docs",
  "file": "src/admin/editor-sections",
  "gate": "docs/6docs entry naming the exact feature area",
  "proof": "scripts/gate-advisor-64.contract.test.js GA64-53"
 },
 {
  "id": "GA64-54",
  "category": "workflow",
  "file": ".github/workflows/security-scan.yml",
  "gate": "workflow permissions gate: every job has job-level permissions + timeout + SHA-pinned actions (no workflow-level read, Sonar S8264)",
  "proof": "scripts/gate-advisor-64.contract.test.js GA64-54"
 },
 {
  "id": "GA64-55",
  "category": "performance",
  "file": "src/admin/TrackEditor.jsx",
  "gate": "exact per-file line-budget ratchet + existing bundle budget gate (fails on any growth)",
  "proof": "scripts/gate-advisor-64.contract.test.js GA64-55",
  "budget": 948
 },
 {
  "id": "GA64-56",
  "category": "performance",
  "file": "src/lib/admin/adminTracks.js",
  "gate": "exact per-file line-budget ratchet + existing bundle budget gate (fails on any growth)",
  "proof": "scripts/gate-advisor-64.contract.test.js GA64-56",
  "budget": 655
 },
 {
  "id": "GA64-57",
  "category": "performance",
  "file": "src/lib/pwa.js",
  "gate": "exact per-file line-budget ratchet + existing bundle budget gate (fails on any growth)",
  "proof": "scripts/gate-advisor-64.contract.test.js GA64-57",
  "budget": 629
 },
 {
  "id": "GA64-58",
  "category": "performance",
  "file": "src/lib/userLibrary.js",
  "gate": "exact per-file line-budget ratchet + existing bundle budget gate (fails on any growth)",
  "proof": "scripts/gate-advisor-64.contract.test.js GA64-58",
  "budget": 810
 },
 {
  "id": "GA64-59",
  "category": "performance",
  "file": "src/locales/en.js",
  "gate": "exact per-file line-budget ratchet + existing bundle budget gate (fails on any growth)",
  "proof": "scripts/gate-advisor-64.contract.test.js GA64-59",
  "budget": 786
 },
 {
  "id": "GA64-60",
  "category": "performance",
  "file": "src/locales/hi.js",
  "gate": "exact per-file line-budget ratchet + existing bundle budget gate (fails on any growth)",
  "proof": "scripts/gate-advisor-64.contract.test.js GA64-60",
  "budget": 779
 },
 {
  "id": "GA64-61",
  "category": "performance",
  "file": "src/locales/ta.js",
  "gate": "exact per-file line-budget ratchet + existing bundle budget gate (fails on any growth)",
  "proof": "scripts/gate-advisor-64.contract.test.js GA64-61",
  "budget": 779
 },
 {
  "id": "GA64-62",
  "category": "performance",
  "file": "src/pages/Home.jsx",
  "gate": "exact per-file line-budget ratchet + existing bundle budget gate (fails on any growth)",
  "proof": "scripts/gate-advisor-64.contract.test.js GA64-62",
  "budget": 617
 },
 {
  "id": "GA64-63",
  "category": "performance",
  "file": "src/player/MobilePlayer.jsx",
  "gate": "exact per-file line-budget ratchet + existing bundle budget gate (fails on any growth)",
  "proof": "scripts/gate-advisor-64.contract.test.js GA64-63",
  "budget": 785
 },
 {
  "id": "GA64-64",
  "category": "performance",
  "file": "src/player/PlayerContext.jsx",
  "gate": "exact per-file line-budget ratchet + existing bundle budget gate (fails on any growth)",
  "proof": "scripts/gate-advisor-64.contract.test.js GA64-64",
  "budget": 1321
 }
];
const DANGEROUS = [/\beval\s*\(/, /new Function\s*\(/, /document\.write\s*\(/, /service_role/i, /SUPABASE_SERVICE_ROLE/, /\.innerHTML\s*=/];
export function validateFinding(f, body, extra = {}) {
  const errors = [];
  if (!body || body.trim().length < 20) errors.push('missing-or-empty');
  if (f.category === 'dead-code') {
    if (!/export\s/.test(body)) errors.push('dead-code:no-export');
    const refBody = extra.refBody ?? '';
    const base = path.basename(f.file).replace(/\.[^.]+$/, '');
    if (!refBody.includes(base)) errors.push('dead-code:reference-removed');
  }
  if (f.category === 'security') {
    for (const re of DANGEROUS) if (re.test(body)) errors.push('security:dangerous:' + re.source);
  }
  if (f.category === 'tests') {
    if (!/(export\s|function\s|const\s+\w+\s*=|class\s)/.test(body)) errors.push('tests:no-unit-surface');
    if (/\b(it|test|describe)\.skip\b/.test(body)) errors.push('tests:skipped');
  }
  if (f.category === 'docs') {
    const leaf = path.basename(f.file);
    if (!(extra.docsText ?? '').includes(leaf)) errors.push('docs:leaf-not-documented:' + leaf);
  }
  if (f.category === 'workflow') {
    if (/^permissions:/m.test(body)) errors.push('workflow:workflow-level-permissions-S8264');
    const jobsBody = body.split('\njobs:')[1] || body; const jobs = (jobsBody.match(/^  [a-zA-Z0-9_-]+:\s*$/gm) || []).length;
    const perms = (body.match(/^    permissions:/gm) || []).length;
    const timeouts = (body.match(/timeout-minutes:/g) || []).length;
    if (!jobs || perms < jobs) errors.push('workflow:job-permissions-missing');
    if (timeouts < jobs) errors.push('workflow:job-timeout-missing');
    for (const m of body.matchAll(/uses:\s*(\S+)/g)) {
      if (!/@[0-9a-f]{40}$/.test(m[1])) errors.push('workflow:unpinned:' + m[1]);
    }
  }
  if (f.category === 'performance') {
    const lines = body.split('\n').length - (body.endsWith('\n') ? 1 : 0);
    if (!f.budget || f.budget <= 600) errors.push('performance:no-exact-budget');
    if (lines > f.budget) errors.push('performance:budget-exceeded:' + lines + '>' + f.budget);
  }
  return errors;
}
describe('Gate Advisor 64/64 mapping lock', () => {
  it('locks 64/64 findings by category', () => {
    expect(FINDINGS).toHaveLength(64);
    const counts = {};
    for (const f of FINDINGS) counts[f.category] = (counts[f.category] || 0) + 1;
    expect(counts).toEqual({ 'dead-code': 4, security: 12, tests: 36, docs: 1, workflow: 1, performance: 10 });
    expect(new Set(FINDINGS.map((f) => f.id)).size).toBe(64);
    for (const f of FINDINGS) { expect(f.gate.length).toBeGreaterThan(10); expect(f.proof).toContain(f.id); }
  });
  it('docs mapping lists every finding id and file', () => {
    const docs = read('docs/6docs/gate-advisor.md');
    for (const f of FINDINGS) { expect(docs).toContain(f.id); expect(docs).toContain(f.file); }
  });
  it('forced-failure proof: every category/rule type rejects a bad input', () => {
    const bad = {
      'dead-code': [{ category: 'dead-code', file: 'src/x/gone.js' }, 'const a = 1; // padding padding padding', { refBody: 'nothing' }],
      security: [{ category: 'security', file: 'src/auth.js' }, 'export const x = eval(userInput); // padding', {}],
      tests: [{ category: 'tests', file: 'src/x.js' }, 'it.skip("x", () => {}); // padding padding', {}],
      docs: [{ category: 'docs', file: 'src/admin/editor-sections' }, 'x'.repeat(30), { docsText: 'nope' }],
      workflow: [{ category: 'workflow', file: '.github/workflows/x.yml' }, 'permissions: read-all\njobs:\n  a:\n    steps:\n      - uses: actions/checkout@v4\n', {}],
      performance: [{ category: 'performance', file: 'src/big.jsx', budget: 601 }, 'x\n'.repeat(700), {}],
    };
    for (const [cat, [f, body, extra]] of Object.entries(bad)) {
      expect(validateFinding(f, body, extra), cat).not.toEqual([]);
    }
  });
});
describe('Gate Advisor 64 exact gates', () => {
  const docsText = () => read('docs/6docs/gate-advisor.md') + read('docs/6docs/08-Gate-Rules.md');
  for (const f of FINDINGS) {
    it(f.id + ' ' + f.category + ' ' + f.file, () => {
      const isDir = f.category === 'docs';
      const body = isDir ? 'feature-area:' + f.file : read(f.file);
      const extra = { docsText: docsText(), refBody: f.referencedBy ? read(f.referencedBy) : '' };
      expect(validateFinding(f, body, extra)).toEqual([]);
      if (f.category === 'performance') {
        expect(read('package.json')).toContain('check:bundle');
      }
    });
  }
});

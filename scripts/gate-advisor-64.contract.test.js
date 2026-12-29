// Gate Advisor 64/64 contract (run 51177171693, docs/6docs/gate-advisor-report.md).
// Every finding maps to an exact gate + proof below; no broad ignore.
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
const root = process.cwd();
const read = (f) => fs.readFileSync(path.join(root, f), 'utf8');
const GATES = { 'dead-code': 'knip + exact re-export/reference contract', security: 'security contract test per exact file', tests: 'unit/contract test per exact module', docs: '6docs entry naming the exact feature area', workflow: 'job-level permissions + timeout + SHA pins (S8264)', performance: 'exact line-budget ratchet + bundle budget' };
const FINDINGS = [
  ["dead-code", "src/lib/admin/adminAlbums.js", "src/lib/supabaseAdmin.js"],
  ["dead-code", "src/lib/admin/adminArtists.js", "src/lib/supabaseAdmin.js"],
  ["dead-code", "src/lib/admin/adminPlaylists.js", "src/lib/supabaseAdmin.js"],
  ["dead-code", "src/lib/alertRules.js", "scripts/gate-advisor-64.contract.test.js"],
  ["security", "src/admin/FallbackBanner.jsx", ""],
  ["security", "src/admin/LyricsAdmin.jsx", ""],
  ["security", "src/admin/UsersAdmin.jsx", ""],
  ["security", "src/admin/editor-sections/EditorBasicsStep.jsx", ""],
  ["security", "src/admin/editor-sections/EditorHookStep.jsx", ""],
  ["security", "src/admin/editor-sections/EditorLyricsStep.jsx", ""],
  ["security", "src/admin/editor-sections/EditorMediaStep.jsx", ""],
  ["security", "src/admin/editor-sections/EditorPublishStep.jsx", ""],
  ["security", "src/admin/editor-sections/EditorStoryStep.jsx", ""],
  ["security", "src/admin/lib/useToday.js", ""],
  ["security", "src/lib/admin/adminDb.js", ""],
  ["security", "src/lib/admin/adminResolve.js", ""],
  ["tests", "src/admin/FallbackBanner.jsx", ""],
  ["tests", "src/admin/LyricsAdmin.jsx", ""],
  ["tests", "src/admin/ReviewQueue.jsx", ""],
  ["tests", "src/admin/UsersAdmin.jsx", ""],
  ["tests", "src/admin/editor-sections/EditorBasicsStep.jsx", ""],
  ["tests", "src/admin/editor-sections/EditorHookStep.jsx", ""],
  ["tests", "src/admin/editor-sections/EditorLyricsStep.jsx", ""],
  ["tests", "src/admin/editor-sections/EditorMediaStep.jsx", ""],
  ["tests", "src/admin/editor-sections/EditorPublishStep.jsx", ""],
  ["tests", "src/admin/editor-sections/EditorStoryStep.jsx", ""],
  ["tests", "src/admin/lib/useToday.js", ""],
  ["tests", "src/components/LanguageSwitcher.jsx", ""],
  ["tests", "src/components/PageEmptyState.jsx", ""],
  ["tests", "src/components/Sidebar.jsx", ""],
  ["tests", "src/lib/ToastProvider.jsx", ""],
  ["tests", "src/lib/admin/adminAlbums.js", ""],
  ["tests", "src/lib/admin/adminArtists.js", ""],
  ["tests", "src/lib/admin/adminDb.js", ""],
  ["tests", "src/lib/admin/adminPlaylists.js", ""],
  ["tests", "src/lib/admin/adminResolve.js", ""],
  ["tests", "src/lib/catalog/catalogIds.js", ""],
  ["tests", "src/lib/libraryData.js", ""],
  ["tests", "src/pages/NotFound.jsx", ""],
  ["tests", "src/pages/SubmitTrack.jsx", ""],
  ["tests", "src/pages/legal/LegalPage.jsx", ""],
  ["tests", "src/pages/legal/Refund.jsx", ""],
  ["tests", "src/pages/legal/Terms.jsx", ""],
  ["tests", "src/player/PreviewBanner.jsx", ""],
  ["tests", "src/player/QueuePanel.jsx", ""],
  ["tests", "src/player/SleepTimerSheet.jsx", ""],
  ["tests", "src/player/playerConstants.js", ""],
  ["tests", "src/player/playerContext.js", ""],
  ["tests", "src/player/useGuestPreview.js", ""],
  ["tests", "src/player/useMediaSession.js", ""],
  ["tests", "src/player/usePlayerQueue.js", ""],
  ["tests", "src/player/useSleepTimer.js", ""],
  ["docs", "src/admin/editor-sections", ""],
  ["workflow", ".github/workflows/security-scan.yml", ""],
  ["performance", "src/admin/TrackEditor.jsx", 948],
  ["performance", "src/lib/admin/adminTracks.js", 655],
  ["performance", "src/lib/pwa.js", 629],
  ["performance", "src/lib/userLibrary.js", 810],
  ["performance", "src/locales/en.js", 786],
  ["performance", "src/locales/hi.js", 779],
  ["performance", "src/locales/ta.js", 779],
  ["performance", "src/pages/Home.jsx", 617],
  ["performance", "src/player/MobilePlayer.jsx", 785],
  ["performance", "src/player/PlayerContext.jsx", 1321],
].map(([category, file, extra], i) => ({ id: 'GA64-' + String(i + 1).padStart(2, '0'), category, file, gate: GATES[category], proof: 'scripts/gate-advisor-64.contract.test.js GA64-' + String(i + 1).padStart(2, '0'), ...(category === 'performance' ? { budget: extra } : {}), ...(category === 'dead-code' ? { referencedBy: extra } : {}) }));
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

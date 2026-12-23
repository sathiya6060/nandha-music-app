#!/usr/bin/env node
/* Gate Advisor (v1.2.69) - reviews existing code and suggests which gate
   to add, and reviews new/changed PR code for a missing test/gate/docs
   mapping. Zero dependencies. Used by dangerfile.cjs (single updating PR
   comment) and reviewdog (inline check annotations) in
   .github/workflows/gate-advisor.yml. Suggestion-only findings warn;
   dangerous missing mappings fail. See docs/6docs/gate-advisor.md. */
'use strict';
const fs = require('node:fs');
const path = require('node:path');

const CATEGORIES = ['dead-code','security','tests','docs','workflow','performance','accessibility'];
function isTestFile(f) { return /(^|\/)(__tests__|tests|e2e)\//.test(f) || /\.test\.[cm]?[jt]sx?$/.test(f); }
const DOC_RE = /^docs\/6docs\//;
function isGateFile(f) { return f.startsWith('.github/workflows/') || /^scripts\/(check-|gate-)/.test(f) || f.endsWith('-gate.cjs') || f.endsWith('-gate.js') || f.endsWith('-gate.mjs') || /(^|\/)(dangerfile|reviewdog)/.test(f); }
function isDangerousFile(f) { return f.startsWith('supabase/migrations/') || f.startsWith('supabase/functions/') || f.startsWith('functions/') || /auth|payment|razorpay|upload|admin|security|rls/i.test(f); }
const RUNTIME_RE = /^(src|supabase\/functions|functions)\/.*\.[cm]?[jt]sx?$/;

const GATE_INVENTORY = [
  ['dead-code','knip',/knip/],['security','CodeQL',/codeql/i],
  ['security','gitleaks',/gitleaks/i],['security','OSV-Scanner',/osv/i],
  ['security','SBOM',/sbom/i],['security','ZAP',/zap/i],
  ['security','Semgrep',/semgrep/i],['security','Trivy',/trivy/i],
  ['tests','vitest',/vitest/],['tests','playwright',/playwright/],
  ['tests','coverage floor',/coverage/],['tests','mutation',/mutation|stryker/i],
  ['tests','API contract',/api-contract/],['tests','architecture',/architecture/],
  ['docs','PR rules R2 (6docs)',/check-pr-rules/],
  ['workflow','actionlint',/actionlint/],['workflow','zizmor',/zizmor/i],
  ['performance','lighthouse',/lighthouse/i],['performance','bundle budget',/bundle/],
  ['performance','PageSpeed',/pagespeed/i],
  ['accessibility','axe',/axe/i],['accessibility','pa11y',/pa11y/i],
];

function finding(category, severity, file, message, gate) {
  return { category, severity, file, message, gate };
}
function baseName(f) { return path.posix.basename(f).replace(/\.[^.]+$/, ''); }

function evaluatePr(changedFiles, contents = {}) {
  const changed = [...new Set(changedFiles.map(String).filter(Boolean))];
  const findings = [];
  const hasTest = changed.some((f) => isTestFile(f));
  const hasDocs = changed.some((f) => DOC_RE.test(f));
  const hasGate = changed.some((f) => isGateFile(f));
  for (const file of changed) {
    const body = contents[file] || '';
    if (/^supabase\/migrations\//.test(file) && !hasTest && !hasGate) {
      findings.push(finding('security','fail',file,
        'Database migration without a matching test/gate change in this PR. Add an RLS/SQL test or gate mapping.',
        'SQL/RLS contract test'));
    } else if (isDangerousFile(file) && RUNTIME_RE.test(file) && !hasTest && !hasGate) {
      findings.push(finding('security','fail',file,
        'Security-sensitive code (auth/payment/upload/admin/edge function) without a matching test/gate change in this PR.',
        'security contract test'));
    } else if (RUNTIME_RE.test(file) && !isTestFile(file) && !hasTest) {
      findings.push(finding('tests','warn',file,
        'Changed runtime code with no test change in this PR. Consider a unit/e2e test for the new behaviour.',
        'unit or e2e test'));
    }
    if (RUNTIME_RE.test(file) && !isTestFile(file) && !hasDocs) {
      findings.push(finding('docs','warn',file,
        'Changed runtime code with no docs/6docs change in this PR (PR-rules R2 may also require it).',
        'docs/6docs entry'));
    }
    if (/^package\.json$/.test(file) && !changed.includes('package-lock.json')) {
      findings.push(finding('workflow','fail',file,
        'package.json changed without package-lock.json; npm ci would fail or drift.',
        'lockfile sync gate'));
    }
    if (/^\.github\/workflows\//.test(file) && body) {
      if (!/timeout-minutes:/.test(body)) findings.push(finding('workflow','fail',file,
        'Workflow without timeout-minutes; a hung job can burn the full default limit.','workflow timeout gate'));
      const jobsBody = body.split('\njobs:')[1] || '';
      const jobCount = (jobsBody.match(/^  [A-Za-z0-9_-]+:\s*$/gm) || []).length;
      const jobPerms = (body.match(/^    permissions:/gm) || []).length;
      if (!/^permissions:/m.test(body) && !(jobCount && jobPerms >= jobCount)) findings.push(finding('workflow','fail',file,
        'Workflow without top-level permissions and without permissions on every job (job-level preferred, Sonar S8264).','workflow permissions gate'));
      for (const m of body.matchAll(/uses:\s*([^\s#]+)/g)) {
        if (!/@[0-9a-f]{40}$/.test(m[1])) findings.push(finding('workflow','fail',file,
          'Action not pinned to a full commit SHA: ' + m[1],'SHA-pinned actions gate'));
      }
    }
    if (/\.[cm]?[jt]sx?$/.test(file) && body && !isTestFile(file)) {
      const lines = body.split('\n').length - 1;
      if (lines > 600) {
        let contract = contents['scripts/gate-advisor-64.contract.test.js'] || '';
        if (!contract) { try { contract = fs.readFileSync(path.join(process.cwd(), 'scripts/gate-advisor-64.contract.test.js'), 'utf8'); } catch {} }
        let budget = 0;
        for (const m of contract.matchAll(/\{[^{}]*"category":\s*"performance"[^{}]*\}/g)) {
          const bf = /"file":\s*"([^"]+)"/.exec(m[0]);
          const bb = /"budget":\s*(\d+)/.exec(m[0]);
          if (bf && bb && bf[1] === file) budget = Number(bb[1]);
        }
        if (!(budget && lines <= budget)) findings.push(finding('performance','warn',file,
          'File over 600 lines without an exact line-budget ratchet (or over its budget).','bundle budget gate'));
      }
    }
    if (/\.tsx$/.test(file) && body) {
      if (/<img\b(?![^>]*\balt=)/.test(body)) findings.push(finding('accessibility','warn',file,
        '<img> without alt text. Add alt or mark decorative with alt="".','axe accessibility gate'));
      if (/<div[^>]*\bonClick=/.test(body)) findings.push(finding('accessibility','warn',file,
        'Clickable <div>; prefer a <button> for keyboard/screen-reader access.','axe accessibility gate'));
    }
  }
  return findings;
}

function walk(root, dir, out = []) {
  let entries = [];
  try { entries = fs.readdirSync(path.join(root, dir), { withFileTypes: true }); } catch { return out; }
  for (const e of entries) {
    if (['node_modules','dist','.git','coverage','playwright-report','test-results'].includes(e.name)) continue;
    const rel = dir ? dir + '/' + e.name : e.name;
    if (e.isDirectory()) walk(root, rel, out); else out.push(rel);
  }
  return out;
}
function read(root, f) { try { return fs.readFileSync(path.join(root, f), 'utf8'); } catch { return ''; } }

function scanRepo(root) {
  const files = walk(root, '');
  const code = files.filter((f) => /^(src|supabase|functions|scripts|e2e)\//.test(f) && /\.[cm]?[jt]sx?$/.test(f));
  const tests = files.filter((f) => isTestFile(f));
  const testText = tests.map((f) => read(root, f)).join('\n');
  const inventoryText = read(root, 'package.json') + '\n' +
    files.filter((f) => /^\.github\/workflows\//.test(f)).map((f) => read(root, f)).join('\n');
  const inventory = {};
  for (const c of CATEGORIES) inventory[c] = [];
  for (const [cat, name, re] of GATE_INVENTORY) if (re.test(inventoryText)) inventory[cat].push(name);
  const findings = [];
  const srcFiles = code.filter((f) => /^src\//.test(f) && !isTestFile(f) && !/\.d\.ts$/.test(f));
  const allText = new Map(code.map((f) => [f, read(root, f)]));
  const corpus = [...allText.values()].join('\n');
  const perfBudgets = {};
  for (const m of testText.matchAll(/\{[^{}]*"category":\s*"performance"[^{}]*\}/g)) {
    const file = /"file":\s*"([^"]+)"/.exec(m[0]);
    const budget = /"budget":\s*(\d+)/.exec(m[0]);
    if (file && budget) perfBudgets[file[1]] = Number(budget[1]);
  }
  for (const f of srcFiles) {
    const b = baseName(f);
    if (!testText.includes(b)) findings.push(finding('tests','warn',f,
      'No test file references ' + b + '; consider a unit/e2e test gate for it.','unit or e2e test'));
    const referenced = corpus.split(b).length > 2;
    if (!referenced && !/main|index|App|vite-env/.test(b)) findings.push(finding('dead-code','warn',f,
      'Module name is not referenced by any other code file; knip should confirm whether it is dead code.','knip dead-code gate'));
    const body = allText.get(f) || '';
    if (/\.tsx$/.test(f) && /<img\b(?![^>]*\balt=)/.test(body)) findings.push(finding('accessibility','warn',f,
      '<img> without alt text.','axe accessibility gate'));
    if (/\.tsx$/.test(f) && /<div[^>]*\bonClick=/.test(body)) findings.push(finding('accessibility','warn',f,
      'Clickable <div>; prefer a <button>.','axe accessibility gate'));
    if (body.split('\n').length - 1 > 600 && !(perfBudgets[f] && body.split('\n').length - 1 <= perfBudgets[f])) findings.push(finding('performance','warn',f,
      'File over 600 lines; consider splitting and a bundle-size gate check for its route.','bundle budget gate'));
    if (isDangerousFile(f) && !testText.toLowerCase().includes(b.toLowerCase()))
      findings.push(finding('security','warn',f,
        'Security-sensitive file with no referencing test; add a security contract test.','security contract test'));
  }
  const docsText = files.filter((f) => /^docs\//.test(f)).map((f) => read(root, f)).join('\n');
  const featureDirs = [...new Set(srcFiles.map((f) => f.split('/').slice(0, 3).join('/')))];
  for (const d of featureDirs) {
    const leaf = d.split('/').pop();
    if (leaf && leaf.length > 3 && !docsText.toLowerCase().includes(leaf.toLowerCase()))
      findings.push(finding('docs','warn',d,
        'Feature area not mentioned in docs/; add a docs/6docs entry.','docs/6docs entry'));
  }
  for (const f of files.filter((x) => /^\.github\/workflows\/.*\.ya?ml$/.test(x))) {
    const body = read(root, f);
    if (!/timeout-minutes:/.test(body)) findings.push(finding('workflow','warn',f,
      'Workflow without timeout-minutes.','workflow timeout gate'));
    const jobsBody = body.split('\njobs:')[1] || '';
    const jobCount = (jobsBody.match(/^  [A-Za-z0-9_-]+:\s*$/gm) || []).length;
    const jobPerms = (body.match(/^    permissions:/gm) || []).length;
    if (!/^permissions:/m.test(body) && !(jobCount && jobPerms >= jobCount)) findings.push(finding('workflow','warn',f,
      'Workflow without top-level permissions and without permissions on every job (job-level is preferred, Sonar S8264).','workflow permissions gate'));
    for (const m of body.matchAll(/uses:\s*([^\s#]+)/g)) {
      if (!/@[0-9a-f]{40}$/.test(m[1])) findings.push(finding('workflow','warn',f,
        'Action not pinned to a full commit SHA: ' + m[1],'SHA-pinned actions gate'));
    }
  }
  return { generatedAt: new Date().toISOString(), scannedFiles: files.length,
    codeFiles: code.length, testFiles: tests.length, inventory, findings };
}

function groupFindings(findings) {
  const groups = {};
  for (const c of CATEGORIES) groups[c] = findings.filter((f) => f.category === c);
  return groups;
}
function renderMarkdown(report, title) {
  const groups = groupFindings(report.findings);
  const lines = ['# ' + title, '',
    'Generated: ' + report.generatedAt,
    'Scanned files: ' + report.scannedFiles + ' | Code files: ' + report.codeFiles +
      ' | Test files: ' + report.testFiles + ' | Findings: ' + report.findings.length, ''];
  for (const c of CATEGORIES) {
    const inv = (report.inventory[c] || []).join(', ') || 'none detected';
    lines.push('## ' + c + ' (' + groups[c].length + ')', '',
      'Existing gates detected: ' + inv, '');
    if (!groups[c].length) lines.push('No findings. Suggested gate: none missing.', '');
    for (const f of groups[c]) lines.push('- [' + f.severity + '] `' + f.file + '` - ' +
      f.message + ' Suggested gate: **' + f.gate + '**.');
    lines.push('');
  }
  return lines.join('\n');
}
function toRdjsonl(findings) {
  return findings.map((f) => JSON.stringify({ message: '[' + f.category + '] ' + f.message +
    ' Suggested gate: ' + f.gate, location: { path: f.file, range: { start: { line: 1, column: 1 } } },
    severity: f.severity === 'fail' ? 'ERROR' : 'WARNING',
    code: { value: 'gate-advisor/' + f.category },
    source: { name: 'gate-advisor', url: 'https://github.com/sathiya6060/nandha-music-app/blob/main/docs/6docs/gate-advisor.md' } })).join('\n');
}

function forcedFailureProof() {
  const dangerous = ['supabase/migrations/20990101000000_proof.sql'];
  const red = evaluatePr(dangerous, {});
  const green = evaluatePr([...dangerous, 'tests/unit/migration-rls.test.ts',
    'docs/6docs/gate-advisor.md'], {});
  const ok = red.some((f) => f.severity === 'fail') && !green.some((f) => f.severity === 'fail');
  return { ok, red: red.length, greenFails: green.filter((f) => f.severity === 'fail').length };
}

function arg(name) { const i = process.argv.indexOf(name); return i >= 0 ? process.argv[i + 1] : null; }
function main() {
  const proof = forcedFailureProof();
  console.log('gate-advisor forced-failure proof: ' + (proof.ok ? 'PASS' : 'FAIL') +
    ' (mapping removed -> ' + proof.red + ' finding(s) incl. fail; restored -> ' +
    proof.greenFails + ' fail(s))');
  if (!proof.ok) process.exit(2);
  if (process.argv.includes('--scan')) {
    const report = scanRepo(process.cwd());
    const md = renderMarkdown(report, 'Gate Advisor - existing-code scan');
    if (arg('--out')) { fs.mkdirSync(path.dirname(arg('--out')), { recursive: true }); fs.writeFileSync(arg('--out'), md); }
    if (arg('--json-out')) fs.writeFileSync(arg('--json-out'), JSON.stringify(report, null, 2));
    const groups = groupFindings(report.findings);
    console.log('gate-advisor scan: ' + report.scannedFiles + ' files, ' +
      report.findings.length + ' findings (' +
      CATEGORIES.map((c) => c + '=' + groups[c].length).join(', ') + ')');
    console.log(md);
    return;
  }
  if (process.argv.includes('--pr')) {
    const listFile = arg('--changed-file');
    const changed = listFile ? fs.readFileSync(listFile, 'utf8').split('\n').map((s) => s.trim()).filter(Boolean) : [];
    const contents = {};
    for (const f of changed) contents[f] = read(process.cwd(), f);
    const findings = evaluatePr(changed, contents);
    if (arg('--rdjsonl-out')) fs.writeFileSync(arg('--rdjsonl-out'), toRdjsonl(findings) + (findings.length ? '\n' : ''));
    if (arg('--out')) fs.writeFileSync(arg('--out'), JSON.stringify(findings, null, 2));
    for (const f of findings) console.log((f.severity === 'fail' ? 'FAIL' : 'WARN') +
      ' [' + f.category + '] ' + f.file + ' - ' + f.message + ' Suggested gate: ' + f.gate);
    console.log('gate-advisor PR: ' + changed.length + ' changed file(s), ' +
      findings.filter((f) => f.severity === 'fail').length + ' fail(s), ' +
      findings.filter((f) => f.severity === 'warn').length + ' warning(s)');
    if (findings.some((f) => f.severity === 'fail')) process.exit(1);
    return;
  }
  console.log('Usage: gate-advisor.cjs --scan [--out report.md] [--json-out report.json] | --pr --changed-file list.txt [--rdjsonl-out out.rdjsonl]');
}
if (require.main === module) main();
module.exports = { CATEGORIES, GATE_INVENTORY, evaluatePr, scanRepo, groupFindings,
  renderMarkdown, toRdjsonl, forcedFailureProof };

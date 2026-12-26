/* Danger JS gate suggestions (v1.2.69). Danger maintains ONE updating
   comment per PR, so re-runs never create noisy duplicate comments.
   Logic lives in scripts/gate-advisor.cjs and is contract-tested.
   Dangerous missing test/gate mappings fail; suggestion-only cases warn. */
'use strict';
const fs = require('node:fs');
const { evaluatePr } = require('./scripts/gate-advisor.cjs');

const changed = [
  ...(danger.git.created_files || []),
  ...(danger.git.modified_files || []),
];
const contents = {};
for (const f of changed) {
  try { contents[f] = fs.readFileSync(f, 'utf8'); } catch { contents[f] = ''; }
}
const findings = evaluatePr(changed, contents);
const fails = findings.filter((f) => f.severity === 'fail');
const warns = findings.filter((f) => f.severity === 'warn');

if (!findings.length) {
  message('Gate Advisor: no missing test/gate/docs mapping suggested for this PR.');
} else {
  const rows = findings.slice(0, 30).map((f) =>
    '| ' + f.severity + ' | ' + f.category + ' | `' + f.file + '` | ' +
    f.message + ' | **' + f.gate + '** |');
  markdown([
    '### Gate Advisor suggestions',
    '',
    fails.length + ' dangerous missing mapping(s) must be fixed; ' +
      warns.length + ' suggestion(s) are warning-only.',
    '',
    '| Severity | Category | File | Finding | Suggested gate |',
    '|---|---|---|---|---|',
    ...rows,
    findings.length > 30 ? '\n_And ' + (findings.length - 30) + ' more in the workflow log / reviewdog check._' : '',
    '',
    'Rules: `docs/6docs/gate-advisor.md`. Existing-code report: run the Gate Advisor workflow (workflow_dispatch) for the saved artifact.',
  ].join('\n'));
}
for (const f of fails) fail('[' + f.category + '] ' + f.file + ': ' + f.message + ' Suggested gate: ' + f.gate);
for (const f of warns.slice(0, 30)) warn('[' + f.category + '] ' + f.file + ': ' + f.message + ' Suggested gate: ' + f.gate);

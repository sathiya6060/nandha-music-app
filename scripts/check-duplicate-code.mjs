// Duplicate-code gate (shared-helper rule).
// Fails when a block of >=10 normalized code lines is duplicated across the
// files changed in this PR, or when SonarCloud duplication on new code for
// this PR head exceeds the 3% quality-gate limit. Fix by extracting a
// shared helper -- do NOT add sonar.cpd.exclusions or exclusion weakening.
import { execFileSync } from 'node:child_process';
import { readFileSync, existsSync } from 'node:fs';
const BLOCK = 10;
const SONAR_LIMIT = 3;
const CODE_EXT = /\.(?:mjs|cjs|js|jsx|ts|tsx|sql|yml|yaml|sh|css|html)$/;
const base = process.env.BASE_SHA;
const head = process.env.HEAD_SHA || 'HEAD';
const pr = process.env.PR_NUMBER;
function changedFiles() {
  if (!base) return [];
  const out = execFileSync('git', ['diff', '--name-only', `${base}...${head}`], { encoding: 'utf8', env: { ...process.env, PATH: '/usr/local/bin:/usr/bin:/bin' } });
  return out.split('\n').filter((f) => CODE_EXT.test(f) && existsSync(f));
}
function normalizedLines(file) {
  return readFileSync(file, 'utf8').split('\n')
    .map((line, i) => ({ n: i + 1, text: line.trim().replace(/\s+/g, ' ') }))
    .filter(({ text }) => text && !/^(?:\/\/|--|#|\/\*|\*)/.test(text) && !/^[{}()[\];,]+$/.test(text));
}
function findDuplicates(files) {
  const seen = new Map();
  const dups = [];
  for (const file of files) {
    const lines = normalizedLines(file);
    for (let i = 0; i + BLOCK <= lines.length; i++) {
      const key = lines.slice(i, i + BLOCK).map((l) => l.text).join('\n');
      const at = `${file}:${lines[i].n}`;
      if (seen.has(key) && seen.get(key) !== at) dups.push([seen.get(key), at]);
      else seen.set(key, at);
    }
  }
  return dups;
}
async function sonarDuplication() {
  if (!pr) return null;
  const api = 'https://sonarcloud.io/api';
  const project = 'sathiya6060_nandha-music-app';
  for (let attempt = 0; attempt < 40; attempt++) {
    try {
      const analyses = await (await fetch(`${api}/project_analyses/search?project=${project}&pullRequest=${pr}&ps=1`)).json();
      if (analyses.analyses?.[0]?.revision === head) {
        const data = await (await fetch(`${api}/measures/component?component=${project}&pullRequest=${pr}&metricKeys=new_duplicated_lines_density`)).json();
        const value = data.component?.measures?.[0]?.value;
        if (value !== undefined) return Number(value);
      }
    } catch { /* retry below */ }
    await new Promise((r) => setTimeout(r, 15000));
  }
  return null;
}
const files = changedFiles();
const dups = findDuplicates(files);
let failed = false;
if (dups.length) {
  failed = true;
  console.error(`Duplicate-code gate: ${dups.length} duplicated block(s) of >=${BLOCK} lines in changed files.`);
  for (const [a, b] of dups.slice(0, 20)) console.error(`  ${a} == ${b}`);
  console.error('Shared-helper rule: extract the duplicated block into one shared helper and call it from both places. Do not add exclusions.');
} else {
  console.log(`Duplicate-code gate: no duplicated blocks of >=${BLOCK} lines in ${files.length} changed code file(s).`);
}
const sonar = await sonarDuplication();
if (sonar === null) {
  console.log('Duplicate-code gate: SonarCloud analysis for this head not available yet; SonarCloud Quality Gate check still enforces the limit.');
} else if (sonar > SONAR_LIMIT) {
  failed = true;
  console.error(`Duplicate-code gate: SonarCloud duplication on new code is ${sonar}% (> ${SONAR_LIMIT}% limit). Extract shared helpers; do not add exclusions.`);
} else {
  console.log(`Duplicate-code gate: SonarCloud duplication on new code is ${sonar}% (<= ${SONAR_LIMIT}% limit).`);
}
process.exit(failed ? 1 : 0);

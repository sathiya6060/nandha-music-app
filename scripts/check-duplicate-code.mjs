// Duplicate-code gate (shared-helper rule).
// Fails when a block of >=10 normalized code lines added in this PR is
// duplicated, or when SonarCloud duplication on new code for this PR
// exceeds the 3% quality-gate limit. Fix by extracting a shared helper --
// do NOT add sonar.cpd.exclusions or other exclusion weakening.
import { execFileSync } from 'node:child_process';
const BLOCK = 10;
const SONAR_LIMIT = 3;
const CODE_EXT = /\.(?:mjs|cjs|js|jsx|ts|tsx|sql|yml|yaml|sh|css|html)$/;
const base = process.env.BASE_SHA;
const head = process.env.HEAD_SHA || 'HEAD';
const pr = process.env.PR_NUMBER;
const gitEnv = { ...process.env, PATH: '/usr/local/bin:/usr/bin:/bin' };
function git(args) {
  return execFileSync('/usr/bin/git', args, { encoding: 'utf8', env: gitEnv, maxBuffer: 64 * 1024 * 1024 });
}
function addedLines() {
  if (!base) return [];
  const diff = git(['diff', '-U0', `${base}...${head}`]);
  const out = [];
  let file = null;
  let lineNo = 0;
  for (const line of diff.split('\n')) {
    if (line.startsWith('+++ b/')) file = line.slice(6);
    else if (line.startsWith('@@')) lineNo = Number(/\+(\d+)/.exec(line)?.[1] || 0);
    else if (file && CODE_EXT.test(file) && line.startsWith('+') && !line.startsWith('+++')) {
      const text = line.slice(1).trim().replace(/\s+/g, ' ');
      if (text && !/^(?:\/\/|--|#|\/\*|\*)/.test(text) && !/^[{}()[\];,]+$/.test(text)) out.push({ file, n: lineNo, text });
      lineNo++;
    }
  }
  return out;
}
function findDuplicates(lines) {
  const seen = new Map();
  const dups = [];
  for (let i = 0; i + BLOCK <= lines.length; i++) {
    const window = lines.slice(i, i + BLOCK);
    if (window.some((l, j) => j && (l.file !== window[0].file || l.n !== window[j - 1].n + 1))) continue;
    const key = window.map((l) => l.text).join('\n');
    const at = `${window[0].file}:${window[0].n}`;
    if (seen.has(key) && seen.get(key) !== at) dups.push([seen.get(key), at]);
    else seen.set(key, at);
  }
  return dups;
}
async function sonarDuplication() {
  if (!pr) return null;
  const api = 'https://sonarcloud.io/api';
  const project = 'sathiya6060_nandha-music-app';
  const headTime = Date.parse(git(['show', '-s', '--format=%cI', head]).trim());
  for (let attempt = 0; attempt < 24; attempt++) {
    try {
      const analyses = await (await fetch(`${api}/project_analyses/search?project=${project}&pullRequest=${pr}&ps=1`)).json();
      const latest = analyses.analyses?.[0];
      if (latest && Date.parse(latest.date) >= headTime) {
        const data = await (await fetch(`${api}/measures/component?component=${project}&pullRequest=${pr}&metricKeys=new_duplicated_lines_density`)).json();
        const value = data.component?.measures?.[0]?.value;
        if (value !== undefined) return Number(value);
      }
    } catch { /* retry below */ }
    await new Promise((r) => setTimeout(r, 15000));
  }
  return null;
}
const lines = addedLines();
const dups = findDuplicates(lines);
let failed = false;
if (dups.length) {
  failed = true;
  console.error(`Duplicate-code gate: ${dups.length} duplicated block(s) of >=${BLOCK} added lines.`);
  for (const [a, b] of dups.slice(0, 20)) console.error(`  ${a} == ${b}`);
  console.error('Shared-helper rule: extract the duplicated block into one shared helper and call it from both places. Do not add exclusions.');
} else {
  console.log(`Duplicate-code gate: no duplicated blocks of >=${BLOCK} lines among ${lines.length} added code line(s).`);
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

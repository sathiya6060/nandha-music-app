import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// Gate inventory: every category must stay wired to a real workflow/job/spec.
export const GATE_INVENTORY = [
  ['security scan', '.github/workflows/security-scan.yml', 'pull_request'],
  ['synthetic', '.github/workflows/synthetic.yml', 'schedule'],
  ['console visual accessibility e2e', '.github/workflows/ci.yml', 'playwright'],
  ['API contract', 'scripts/check-api-contract.mjs', ''],
  ['performance lighthouse', '.github/workflows/ci.yml', 'lighthouse'],
  ['mutation on PR', '.github/workflows/mutation.yml', 'pull_request'],
  ['docs links', '.github/workflows/missing-gates.yml', 'check-missing-gates'],
  ['architecture', 'scripts/check-architecture.mjs', ''],
];

export function extractRelativeLinks(markdown) {
  const links = [];
  for (const match of markdown.matchAll(/\[[^\]]*\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g)) {
    const target = match[1].replace(/^<|>$/g, '');
    if (/^(https?:|mailto:|#|data:)/.test(target)) continue;
    links.push(target.split('#')[0]);
  }
  return links.filter(Boolean);
}

function walkMarkdown(dir, out = []) {
  for (const name of readdirSync(dir)) {
    if (['node_modules', '.git', 'dist', 'coverage'].includes(name)) continue;
    const path = join(dir, name);
    if (statSync(path).isDirectory()) walkMarkdown(path, out);
    else if (name.endsWith('.md')) out.push(path);
  }
  return out;
}

export function findBrokenDocLinks(root) {
  const broken = [];
  for (const file of walkMarkdown(root)) {
    for (const link of extractRelativeLinks(readFileSync(file, 'utf8'))) {
      let decoded = link;
      try { decoded = decodeURIComponent(link); } catch { decoded = link; }
      if (!existsSync(resolve(dirname(file), decoded))) broken.push(file + ': ' + link);
    }
  }
  return broken;
}

export function findMissingGates(root) {
  const missing = [];
  for (const [label, file, needle] of GATE_INVENTORY) {
    const path = join(root, file);
    if (!existsSync(path)) missing.push(label + ': missing ' + file);
    else if (needle && !readFileSync(path, 'utf8').includes(needle)) missing.push(label + ': ' + file + ' no longer contains ' + needle);
  }
  return missing;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
  const problems = [...findMissingGates(root), ...findBrokenDocLinks(root)];
  if (problems.length) {
    console.error('Missing-gates check failed:\n' + problems.join('\n'));
    process.exit(1);
  }
  console.log('Gate inventory OK (' + GATE_INVENTORY.length + ' categories) and all relative docs links resolve.');
}

import { readFileSync } from 'node:fs';

const file = process.argv[2] || 'sbom.spdx.json';
let doc;
try {
  doc = JSON.parse(readFileSync(file, 'utf8'));
} catch (error) {
  console.error(`SBOM validation FAILED: cannot parse ${file}: ${error.message}`);
  process.exit(1);
}
const errors = [];
if (!/^SPDX-2\.[23]$/.test(doc.spdxVersion || '')) errors.push(`spdxVersion=${doc.spdxVersion}`);
if (doc.dataLicense !== 'CC0-1.0') errors.push(`dataLicense=${doc.dataLicense}`);
if (doc.SPDXID !== 'SPDXRef-DOCUMENT') errors.push(`SPDXID=${doc.SPDXID}`);
if (!doc.name) errors.push('missing document name');
if (!doc.documentNamespace) errors.push('missing documentNamespace');
if (!doc.creationInfo?.created || !Array.isArray(doc.creationInfo?.creators)) errors.push('missing creationInfo');
const packages = Array.isArray(doc.packages) ? doc.packages : [];
if (packages.length < 20) errors.push(`only ${packages.length} packages (expected >= 20)`);
const named = packages.filter((p) => p.name && p.versionInfo);
if (named.length < 20) errors.push(`only ${named.length} packages with name+versionInfo`);
for (const required of ['react', '@supabase/supabase-js']) {
  if (!packages.some((p) => p.name === required)) errors.push(`missing package ${required}`);
}
if (errors.length > 0) {
  console.error(`SBOM validation FAILED (${file}): ${errors.join('; ')}`);
  process.exit(1);
}
console.log(`SBOM validation PASS: ${file} spdxVersion=${doc.spdxVersion} packages=${packages.length} namedVersioned=${named.length}`);

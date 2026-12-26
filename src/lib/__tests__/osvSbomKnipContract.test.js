import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const root = process.cwd();
const read = (p) => readFileSync(join(root, p), 'utf8');
const security = read('.github/workflows/security-scan.yml');

// OSV-Scanner + SBOM (Syft) + Knip gates (23 Dec 2026). These three were
// the missing free tools; this contract fails if any job, pin, permission,
// timeout, or fail-closed behaviour is removed or weakened.
describe('OSV/SBOM/Knip gate contract', () => {
  it('OSV-Scanner job is pinned, checksum-verified, least-privilege, fail-on-vuln', () => {
    expect(security).toContain('osv-scanner:');
    expect(security).toContain('OSV-Scanner v2.8.1');
    expect(security).toContain('osv-scanner_SHA256SUMS');
    expect(security).toContain('sha256sum -c -');
    expect(security).toContain('scan source --recursive --lockfile=package-lock.json');
  });
  it('SBOM job generates SPDX JSON, validates it, uploads artifact, pinned action', () => {
    expect(security).toContain('sbom:');
    expect(security).toContain('anchore/sbom-action@dfcb83b97731532d72be422cbc51ee64adb6fd56');
    expect(security).toContain('format: spdx-json');
    expect(security).toContain('node scripts/validate-sbom.mjs sbom.spdx.json');
    expect(security).toContain('actions/upload-artifact@cf430e030ddbb5b0abf93d22962f4752f3646cd9');
    expect(security).toContain('if-no-files-found: error');
    const validator = read('scripts/validate-sbom.mjs');
    expect(validator).toContain('SBOM validation FAILED');
    expect(validator).toContain('process.exit(1)');
  });
  it('Knip job is version-pinned with exact config and no broad ignores', () => {
    expect(security).toContain('knip:');
    expect(security).toContain('npx --yes --ignore-scripts knip@6.57.0 --config knip.json');
    const knip = JSON.parse(read('knip.json'));
    expect(knip.entry).toContain('src/main.jsx');
    expect(knip.project).toContain('src/**/*.{js,jsx}');
    const serialized = JSON.stringify(knip);
    expect(serialized).not.toContain('"**/*"');
    for (const key of ['ignore', 'ignoreFiles', 'ignoreExports']) {
      for (const pattern of knip[key] || []) {
        expect(pattern).not.toMatch(/^\*\*/);
        expect(pattern).not.toContain('src/**');
      }
    }
  });
  it('all three jobs keep contents:read and a timeout, no continue-on-error', () => {
    for (const job of ['osv-scanner:', 'sbom:', 'knip:']) {
      const start = security.indexOf(`\n  ${job}`);
      expect(start).toBeGreaterThan(-1);
      const block = security.slice(start, start + 2200);
      expect(block).toContain('contents: read');
      expect(block).toContain('timeout-minutes: 10');
      expect(block).not.toContain('continue-on-error');
    }
  });
});

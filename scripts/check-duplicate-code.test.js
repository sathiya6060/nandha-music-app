import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const source = readFileSync(new URL('./check-duplicate-code.mjs', import.meta.url), 'utf8');

describe('check-duplicate-code gate', () => {
  it('scopes duplication detection to lines added in the PR', () => {
    expect(source).toContain("git(['diff', '-U0'");
    expect(source).toContain('addedLines()');
    expect(source).not.toContain('changedFiles()');
  });

  it('enforces the Sonar 3% duplication limit without exclusions', () => {
    expect(source).toContain('const SONAR_LIMIT = 3;');
    expect(source).toContain('new_duplicated_lines_density');
    expect(source).not.toContain('sonar.cpd.exclusions=');
  });

  it('accepts Sonar analysis at or after head commit time', () => {
    expect(source).toContain('Date.parse(latest.date) >= headTime');
  });
});

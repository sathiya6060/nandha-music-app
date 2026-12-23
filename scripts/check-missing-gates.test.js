import { describe, expect, it } from 'vitest';
import { extractRelativeLinks, findMissingGates, GATE_INVENTORY } from './check-missing-gates.mjs';

describe('check-missing-gates', () => {
  it('keeps only relative docs links, stripping anchors', () => {
    const md = '[a](docs/x.md#top) [b](https://example.com) [c](#local) [d](../README.md "t")';
    expect(extractRelativeLinks(md)).toEqual(['docs/x.md', '../README.md']);
  });
  it('inventory covers every audited category', () => {
    expect(GATE_INVENTORY.map(([label]) => label)).toEqual(expect.arrayContaining([
      'security scan', 'synthetic', 'mutation weekly', 'docs links', 'architecture',
    ]));
  });
  it('reports missing gates for an empty root', () => {
    expect(findMissingGates('/nonexistent-root').length).toBe(GATE_INVENTORY.length);
  });
});

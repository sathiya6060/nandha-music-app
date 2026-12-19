import { describe, expect, it } from 'vitest';
import { previewMintTrack } from './apiGateMint.mjs';
describe('api gate signed-audio mint payload', () => {
  it('sends <slug>.mp3, not the track UUID', () => {
    expect(previewMintTrack({ id: '11111111-1111-4111-8111-111111111111', slug: 'vaazhvinil-orumurayenum' })).toBe('vaazhvinil-orumurayenum.mp3');
  });
  it('refuses missing or malformed slugs', () => {
    expect(previewMintTrack({ id: 'x' })).toBe('');
    expect(previewMintTrack({ slug: '../etc/passwd' })).toBe('');
    expect(previewMintTrack(null)).toBe('');
  });
});

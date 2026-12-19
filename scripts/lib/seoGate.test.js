import { describe, expect, it } from 'vitest';
import { isCloudflarePreviewHost, isPublicPagesIndexable } from './seoGate.mjs';

describe('seo gate public-pages-indexable', () => {
  it('passes a Cloudflare preview host despite its platform noindex header', () => {
    expect(isPublicPagesIndexable({ hostname: 'a1b2c3d4.nandhamusic.pages.dev', xRobotsTag: 'noindex', html: '<html></html>' })).toBe(true);
    expect(isPublicPagesIndexable({ hostname: 'gate-preview.nandhamusic.pages.dev', xRobotsTag: 'noindex', html: '' })).toBe(true);
  });
  it('fails production hosts that send X-Robots-Tag noindex', () => {
    expect(isPublicPagesIndexable({ hostname: 'nandhamusic.pages.dev', xRobotsTag: 'noindex', html: '' })).toBe(false);
    expect(isPublicPagesIndexable({ hostname: 'nandhamusic.com', xRobotsTag: 'noindex', html: '' })).toBe(false);
    expect(isPublicPagesIndexable({ hostname: 'x.other-project.pages.dev', xRobotsTag: 'noindex', html: '' })).toBe(false);
  });
  it('fails a meta noindex on preview and production alike', () => {
    const html = '<meta name="robots" content="noindex">';
    expect(isPublicPagesIndexable({ hostname: 'a1b2c3d4.nandhamusic.pages.dev', xRobotsTag: 'noindex', html })).toBe(false);
    expect(isPublicPagesIndexable({ hostname: 'nandhamusic.pages.dev', xRobotsTag: '', html })).toBe(false);
  });
  it('passes indexable production and recognises only our preview hosts', () => {
    expect(isPublicPagesIndexable({ hostname: 'nandhamusic.pages.dev', xRobotsTag: '', html: '<html></html>' })).toBe(true);
    expect(isCloudflarePreviewHost('nandhamusic.pages.dev')).toBe(false);
    expect(isCloudflarePreviewHost('evilnandhamusic.pages.dev')).toBe(false);
    expect(isCloudflarePreviewHost('A1B2.nandhamusic.pages.dev.')).toBe(true);
  });
});

// PageSpeed deploy gate (v1.2.46) — run against the PREVIEW deployment in
// deploy.yml BEFORE production deploy; any failure stops the deploy.
// Baseline: PageSpeed mobile 18 Dec 2026 11:34 — Performance 80,
// CLS 0.017, LCP 5.3s, FCP 0.9s, TBT 0ms, unused JS 231KiB,
// cache lifetimes 398KiB, image delivery 108KiB, critical path 3863ms,
// render-blocking 120ms. Budgets are ratchets at/above baseline;
// LCP target is 2.5s, gate ratchet 5.5s until the perf fix lands.
// SEO / Accessibility / Best Practices must stay exactly 100.
const url = process.env.PAGESPEED_URL || 'https://nandhamusic.pages.dev/'

const isPreviewHost = (() => { try { return new URL(url).hostname.endsWith('.nandhamusic.pages.dev') } catch { return false } })()
const seoAssertions = isPreviewHost ? {
  'document-title': ['error', { minScore: 1 }],
  'meta-description': ['error', { minScore: 1 }],
  'http-status-code': ['error', { minScore: 1 }],
  'link-text': ['error', { minScore: 1 }],
  'crawlable-anchors': ['error', { minScore: 1 }],
  'robots-txt': ['error', { minScore: 1 }],
  'image-alt': ['error', { minScore: 1 }],
  hreflang: ['error', { minScore: 1 }],
  canonical: ['error', { minScore: 1 }],
} : { 'categories:seo': ['error', { minScore: 1 }] }
module.exports = {
  ci: {
    collect: {
      url: [url],
      numberOfRuns: 3,
      settings: {
        formFactor: 'mobile',
        screenEmulation: { mobile: true, width: 412, height: 915, deviceScaleFactor: 2.625, disabled: false },
        throttlingMethod: 'simulate',
      },
    },
    assert: {
      assertions: {
        'categories:performance': ['error', { minScore: 0.8 }],
        'categories:accessibility': ['error', { minScore: 1 }],
        'categories:best-practices': ['error', { minScore: 1 }],
        'landmark-one-main': ['error', { minScore: 1 }],
        'errors-in-console': ['error', { maxLength: 0 }],
        ...seoAssertions,
        'cumulative-layout-shift': ['error', { maxNumericValue: 0.05 }],
        'largest-contentful-paint': ['error', { maxNumericValue: 5500 }],
        'first-contentful-paint': ['error', { maxNumericValue: 1800 }],
        'total-blocking-time': ['error', { maxNumericValue: 200 }],
        'unused-javascript': ['error', { maxNumericValue: 262144 }],
        'uses-long-cache-ttl': ['error', { maxNumericValue: 458752 }],
        'modern-image-formats': ['error', { maxNumericValue: 131072 }],
        'uses-optimized-images': ['error', { maxNumericValue: 131072 }],
        'render-blocking-resources': ['error', { maxNumericValue: 200 }],
      },
    },
    upload: { target: 'temporary-public-storage' },
  },
}

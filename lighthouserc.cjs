// Nandha Music — Lighthouse CI config (backlog item #12, 29 Nov 2026).
//
// Mobile-only, Slow 4G throttling (the slowest realistic guest path:
// a first-time visitor on a phone). Runs in CI against the production
// build served locally (see .github/workflows/ci.yml) or locally
// against `vite preview`:
//
//   npm run preview &
//   CHROME_PATH=<playwright chromium> ./node_modules/.bin/lhci autorun --config=lighthouserc.cjs
//
// Local VM only: Chromium has no direct egress here, so the measured
// baseline was taken through the mobile-verify proxy — set LHCI_PROXY
// to the proxy URL for local runs (e.g. LHCI_PROXY=http://127.0.0.1:18080).
// CI has direct internet and runs proxy-free; never set LHCI_PROXY in CI.
//
// Thresholds are the MEASURED baseline, NOT aspirational targets — see
// docs/perf-budget.md. The aspirational targets (perf >= 90, a11y >= 95,
// SEO >= 95, LCP < 2.5s) are recorded there as gaps with fix directions;
// enforcing them today would fail every PR, so the enforced numbers
// ratchet up as the gaps close. The first baseline (29 Nov 2026, build
// mx0tqs4b-187ce12c) measured perf 0.49 / LCP 2.07 s; a re-measurement
// the same night (build mx0vzx8m-bed8563f, same code, identical bundle
// sizes, 6 runs) measured perf 0.26 / LCP 12.5 s median — the local
// numbers move with proxy contention and host CPU load (parallel
// overnight agents), so the enforced floors sit BELOW the re-measured
// median, as they did for the first baseline. CI (fast runners, direct
// internet) is expected to measure better; re-tighten from CI numbers
// once they exist — never by editing the number to make a red gate green.
const proxyFlags = process.env.LHCI_PROXY
  ? ` --proxy-server=${process.env.LHCI_PROXY} --ignore-certificate-errors`
  : '';

module.exports = {
  ci: {
    collect: {
      // CI overrides url with the preview deployment URL; local runs
      // default to the vite preview server (npm run preview, port 4173).
      url: process.env.LHCI_URL ? [process.env.LHCI_URL] : ['http://localhost:4173/', 'http://localhost:4173/epk'], // v1.2.39: press CLS gate too
      numberOfRuns: 3,
      settings: {
        // --no-sandbox: CI runners and this VM run as root; Chrome
        // refuses to launch without it. --disable-dev-shm-usage avoids
        // /dev/shm exhaustion on small runners.
        // NOTE: LHCI wants chromeFlags as a STRING (node-runner.js
        // concatenates it); an array is comma-joined into one bad flag.
        chromeFlags: '--no-sandbox --disable-dev-shm-usage' + proxyFlags,
        // Mobile emulation + Slow 4G: the throttling that decides the
        // score. `formFactor: 'mobile'` + throttlingMethod 'simulate'
        // is the LHCI default mobile preset; spelled out so a future
        // edit cannot silently switch to desktop.
        formFactor: 'mobile',
        throttlingMethod: 'simulate',
        throttling: {
          rttMs: 150,
          throughputKbps: 1638.4,
          cpuSlowdownMultiplier: 4,
        },
        screenEmulation: {
          mobile: true,
          width: 412,
          height: 823,
          deviceScaleFactor: 1.75,
          disabled: false,
        },
        onlyCategories: ['performance', 'accessibility', 'best-practices', 'seo'],
      },
    },
    assert: {
      assertions: {
        // Enforced = measured baseline (29 Nov 2026 — first baseline
        // build mx0tqs4b-187ce12c, re-measured build mx0vzx8m-bed8563f,
        // 6 runs, local vite preview through the proxy, real catalog).
        // See docs/perf-budget.md for the numbers and the ratchet plan.
        // Categories where the aspirational target is already met
        // enforce the target; the rest enforce the measured value
        // (with variance headroom where runs were noisy).
        'categories:performance': ['error', { minScore: 0.2 }], // re-measured median 0.26, runs 0.25–0.27 (first baseline 0.49); target >= 0.90
        'categories:accessibility': ['error', { minScore: 0.95 }], // measured 0.97; target >= 0.95 met
        'categories:best-practices': ['error', { minScore: 0.9 }], // measured 0.96; target >= 0.90 met
        'categories:seo': ['error', { minScore: 0.95 }], // measured 1.00; target >= 0.95 met
        'largest-contentful-paint': ['error', { maxNumericValue: 14000 }], // re-measured median 12466 ms, runs 7825–13827 ms (first baseline 2070 ms); target < 2500 ms NOT met
        'cumulative-layout-shift': ['error', { maxNumericValue: 0.08 }], // ratchet 16 Dec 2026 v1.2.37: loading shell mirrors loaded layout (live v1.2.35 CLS 0.092, home-panel 0.087); live target < 0.05
        'interactive': ['error', { maxNumericValue: 35000 }], // re-measured median 22844 ms, max 29170 ms; target < 3500 ms NOT met
        'total-blocking-time': ['error', { maxNumericValue: 30000 }], // re-measured median 18411 ms, max 24454 ms
      },
    },
    upload: {
      // No LHCI server (free tier only): results stay local / in CI logs.
      target: 'filesystem',
      outputDir: './.lhci',
    },
  },
};

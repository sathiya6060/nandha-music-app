// Pre-paint consent reserve (v1.2.44, CLS fix).
// Synchronous head script (no defer): runs before first paint. theme.css
// reserves --consent-banner-h by default so a first-visit page does not
// shift when ConsentBanner mounts; users who already stored a choice
// ('nandha-consent', src/lib/consent.js CONSENT_KEY) get an explicit 0px
// here so no reserve is ever painted for them. ConsentBanner overwrites
// the inline value with the measured banner height once mounted.
(function () {
  try {
    if (window.localStorage.getItem('nandha-consent')) {
      document.documentElement.style.setProperty('--consent-banner-h', '0px')
    }
  } catch {
    // Storage unavailable (private mode): keep the CSS default reserve;
    // ConsentBanner corrects it on mount. Never break the page here.
  }
})()

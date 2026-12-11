import { useEffect, useRef, useState } from 'react'
import { TURNSTILE_SCRIPT_URL } from '../lib/turnstile.js'

// Cloudflare Turnstile widget — item 06, 29 Nov 2026.
//
// Renders nothing when no siteKey is configured (the auth forms then
// work exactly as today). With a key, loads the Turnstile script once
// and renders the widget; onToken receives the token on success and
// null when it expires, errors, or is reset.
//
// Fail-open on script load failure (deliberate, documented in
// docs/auth.md): if challenges.cloudflare.com is unreachable, the
// form still submits without a token instead of bricking sign-in.
// The real gate is server-side — Supabase rejects token-less calls
// once CAPTCHA protection is enabled in the dashboard, and the user
// then sees the mapped captcha error. A client-side-only block would
// be security theatre that costs availability.
export default function TurnstileWidget({ siteKey, onToken, onUnavailable }) {
  const hostRef = useRef(null)
  const widgetIdRef = useRef(null)
  const onTokenRef = useRef(onToken)
  const onUnavailableRef = useRef(onUnavailable)
  // Keep the latest callback without writing the ref during render.
  useEffect(() => {
    onTokenRef.current = onToken
    onUnavailableRef.current = onUnavailable
  })
  const [loadFailed, setLoadFailed] = useState(false)

  useEffect(() => {
    if (!siteKey) return undefined
    let cancelled = false

    function renderWidget() {
      if (cancelled || !hostRef.current || !window.turnstile) return
      if (widgetIdRef.current !== null) return
      try {
        widgetIdRef.current = window.turnstile.render(hostRef.current, {
          sitekey: siteKey,
          callback: (token) => onTokenRef.current(token),
          'expired-callback': () => onTokenRef.current(null),
          'error-callback': () => onTokenRef.current(null),
          theme: 'auto',
        })
      } catch {
        // Widget could not render (e.g. blocked script) — fail open;
        // the server-side CAPTCHA check is the real gate.
        if (!cancelled) { setLoadFailed(true); onUnavailableRef.current?.() }
      }
    }

    if (window.turnstile) {
      renderWidget()
    } else if (document.querySelector('script[data-turnstile]')) {
      // Script tag already present (another form mounted first) —
      // wait for its load event instead of adding a second tag.
      const existing = document.querySelector('script[data-turnstile]')
      existing.addEventListener('load', renderWidget, { once: true })
      existing.addEventListener('error', () => {
        if (!cancelled) { setLoadFailed(true); onUnavailableRef.current?.() }
      }, { once: true })
    } else {
      const script = document.createElement('script')
      script.src = TURNSTILE_SCRIPT_URL
      script.async = true
      script.defer = true
      script.setAttribute('data-turnstile', '')
      script.onload = renderWidget
      script.onerror = () => {
        if (!cancelled) { setLoadFailed(true); onUnavailableRef.current?.() }
      }
      document.head.appendChild(script)
    }

    return () => {
      cancelled = true
      if (widgetIdRef.current !== null && window.turnstile) {
        try {
          window.turnstile.remove(widgetIdRef.current)
        } catch {
          // Already gone — nothing to clean up.
        }
        widgetIdRef.current = null
      }
    }
  }, [siteKey])

  if (!siteKey || loadFailed) return null
  // The widget fills this host div. data-testid lets e2e assert the
  // widget renders when a key IS configured (and that nothing renders
  // when it is not — the div below is never mounted then).
  return <div ref={hostRef} data-testid="turnstile-widget" />
}

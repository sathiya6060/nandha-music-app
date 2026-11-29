// ToastProvider (item 10, 29 Nov 2026): moved verbatim out of
// lib/toast.jsx, which must only export the useToast hook
// (react/only-export-components). App.jsx imports it from here;
// the hook stays in toast.jsx.
import { useCallback, useEffect, useRef, useState } from 'react'
import { ToastContext } from './toast.jsx'
import { nextToastId } from './toastId.js'
import { resolveToastOptions } from './toastOptions.js'

export function ToastProvider({ children }) {
  const [toast, setToast] = useState(null)
  const timerRef = useRef(null)
  const regionRef = useRef(null)

  // Lift the toast above the consent banner while it is visible.
  useEffect(() => {
    const region = regionRef.current
    if (!toast || !region) return
    const banner = document.querySelector('.consent-banner')
    if (!banner) {
      region.style.bottom = ''
      return
    }
    const top = banner.getBoundingClientRect().top
    region.style.bottom = `${Math.max(0, window.innerHeight - top + 12)}px`
  }, [toast])

  const dismissToast = useCallback(() => {
    if (timerRef.current) {
      clearTimeout(timerRef.current)
      timerRef.current = null
    }
    setToast(null)
  }, [])

  // Backwards compatible: showToast(message) behaves exactly as
  // before (3.5s, no action, single toast replaces the last).
  // showToast(message, { actionLabel, onAction, durationMs }) adds
  // an action button (Undo use-case passes durationMs: 8000).
  const showToast = useCallback((message, options) => {
    if (!message) return
    if (timerRef.current) clearTimeout(timerRef.current)
    const resolved = resolveToastOptions(options)
    setToast({ id: nextToastId(), message, ...resolved })
    timerRef.current = setTimeout(() => setToast(null), resolved.durationMs)
  }, [])

  const handleAction = () => {
    const action = toast?.onAction
    try {
      action?.()
    } finally {
      // The action runs first, then the toast dismisses — even if
      // the action throws, the toast must not stick around.
      dismissToast()
    }
  }

  return (
    <ToastContext.Provider value={showToast}>
      {children}
      {toast && (
        <div className="toast-region" role="status" aria-live="polite" ref={regionRef}>
          <div className={`toast${toast.actionLabel ? ' toast--with-action' : ''}`} key={toast.id}>
            <span className="toast__message">{toast.message}</span>
            {toast.actionLabel && (
              <button type="button" className="toast__action" onClick={handleAction}>
                {toast.actionLabel}
              </button>
            )}
          </div>
        </div>
      )}
    </ToastContext.Provider>
  )
}

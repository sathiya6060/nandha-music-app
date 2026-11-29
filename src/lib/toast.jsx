import { createContext, useContext } from 'react'

/**
 * Toast system (item 9, 27 Nov 2026): one small, transient status
 * message for library/account actions — like, follow, playlist
 * create, alarm save, share-copy. A single toast replaces the last;
 * it auto-dismisses after 3.5s. Playback feedback keeps using the
 * player notice (PlayerContext.setNotice) — the two channels have
 * different owners, so a toast never fights a playback message.
 *
 * Prod sweep (27 Nov 2026): the toast region sits just above the
 * bottom chrome (player bar + nav), which is exactly where the
 * cookie consent banner lives on a first visit — a toast fired
 * while the banner was up (e.g. liking a song) overlapped the
 * banner's text. When the banner is present the region is lifted
 * above it, measured from the banner's actual top edge, so the
 * Accept/Decline buttons are never covered.
 *
 * Usage: const showToast = useToast(); showToast(t('toast.followed'))
 * The provider must wrap the app (App.jsx) so every page can toast.
 *
 * Item 10 (29 Nov 2026): the ToastProvider component lives in
 * ToastProvider.jsx — this file only exports the context + the
 * useToast hook (react/only-export-components).
 */
export const ToastContext = createContext(null)

// L12: useToast() outside the provider used to return null, so a
// caller doing showToast(msg) threw. The provider does wrap the app
// (App.jsx), but a toast call from outside it must be a silent no-op,
// never a crash.
const noopToast = () => {}

export function useToast() {
  return useContext(ToastContext) ?? noopToast
}

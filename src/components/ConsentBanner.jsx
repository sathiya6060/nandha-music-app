import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { useI18n } from '../lib/i18n.js'
import { usePlayer } from '../player/PlayerContext.jsx'
import {
  CONSENT_CHANGED_EVENT,
  getConsent,
  recordConsent,
} from '../lib/consent.js'

/**
 * Cookie consent banner (Fix 9). Shown on first visit only; the choice is
 * stored in localStorage under 'nandha-consent' as a versioned record
 * { choice, timestamp, version } (src/lib/consent.js — the same
 * contract the analytics work records against). Declining changes nothing
 * about how the app works — consent only governs optional/marketing
 * cookies, and the app sets none (see /cookies). The banner never blocks
 * the app: it sits above the bottom nav and can be dismissed either way.
 *
 * Re-opening: Settings → "Change cookie choices" clears the record,
 * which dispatches CONSENT_CHANGED_EVENT — this banner listens for it
 * and asks again without a reload.
 *
 * 27 Nov 2026 (mobile audit, item 1): the old banner was ~220px tall on
 * phones — the text links carried min-height:44px inline-flex, which
 * inflated the text line to 44px, and the text itself was 3 lines. It is
 * now a compact two-row card (≤96px): a short text line, then one row
 * holding the legal links (padded, no min-height) and the Accept/Decline
 * actions. It also hides while the guest gate prompt or a player notice
 * is showing — both sit above the mini-player at a higher z-index and
 * used to cover this banner's Accept button.
 */
export default function ConsentBanner() {
  const { t } = useI18n()
  const { previewEnded, notice } = usePlayer()
  // Item 10 (29 Nov 2026): lazy init instead of a mount effect that
  // called setVisible (react/set-state-in-effect). The choice is
  // fixed for the visit — it only changes via choose() below or via
  // CONSENT_CHANGED_EVENT (Settings → "Change cookie choices" clears
  // the record). getConsent() is storage-safe (returns null when
  // localStorage is unavailable), so no try/catch is needed here.
  const [visible, setVisible] = useState(() => getConsent() === null)

  useEffect(() => {
    const check = () => setVisible(getConsent() === null)
    window.addEventListener(CONSENT_CHANGED_EVENT, check)
    return () => window.removeEventListener(CONSENT_CHANGED_EVENT, check)
  }, [])

  // Never cover (or be covered over) the gate prompt / notice buttons:
  // the prompt lives inside the player bar (z-index 95) above this
  // banner (z-index 90). The banner returns as soon as the prompt or
  // notice clears; the choice is still asked on the next visit if none
  // was made. The notice auto-clears after 4s (PlayerContext).
  if (!visible || previewEnded || notice) return null

  const choose = (value) => {
    // recordConsent (consent.js) stores { choice, timestamp, version }
    // and dispatches the change event — the banner hides for this visit
    // either way, even if storage is unavailable (then it simply asks
    // again next visit). No analytics event or script loads before this
    // accept (item #5 reads the same record — see analytics.js).
    recordConsent(value)
    setVisible(false)
  }

  return (
    <div className="consent-banner" role="region" aria-label={t('consent.title')}>
      <p className="consent-banner__text">{t('consent.text')}</p>
      <div className="consent-banner__row">
        <div className="consent-banner__links">
          <Link to="/cookies">{t('legal.cookiesShort')}</Link>
          <Link to="/privacy" className="consent-banner__links-privacy">{t('legal.privacyShort')}</Link>
        </div>
        <div className="consent-banner__actions">
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => choose('accepted')}
          >
            {t('consent.accept')}
          </button>
          <button
            type="button"
            className="btn btn-ghost"
            onClick={() => choose('declined')}
          >
            {t('consent.decline')}
          </button>
        </div>
      </div>
    </div>
  )
}

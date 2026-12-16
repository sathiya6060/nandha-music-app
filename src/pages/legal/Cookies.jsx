import { Link } from 'react-router-dom'
import LegalPage from './LegalPage.jsx'
import { STORAGE_INVENTORY } from '../../lib/cookieInventory.js'

/**
 * Cookie Policy — the complete, audited list of what the app stores
 * on your device. It renders from src/lib/cookieInventory.js, and a
 * unit test asserts every key listed there is actually used in the
 * app's code, so this page cannot drift from reality.
 *
 * Honest summary: the app sets NO HTTP cookies of its own. Everything
 * below is browser localStorage (essentials + preferences), two
 * short-lived sessionStorage keys used around an app-update reload, or
 * the service worker's offline caches (Cache API). No advertising
 * cookies, no marketing cookies, no social-media trackers.
 *
 * P1-18 (10 Dec 2026): the page used to say "no sessionStorage" (false —
 * src/lib/pwa.js writes two keys), "declining changes nothing" (false —
 * declining keeps PostHog analytics off, src/lib/analytics.js) and "no
 * third-party analytics" (PostHog EU runs after Accept). It now also
 * names Cloudflare Turnstile, the only third-party script the app loads
 * (auth forms only, src/components/TurnstileWidget.jsx), and states that
 * the Sentry and analytics code store nothing on the device.
 */
export default function Cookies() {
  const local = STORAGE_INVENTORY.filter((e) => e.storage === 'localStorage')
  const session = STORAGE_INVENTORY.filter((e) => e.storage === 'sessionStorage')
  const caches = STORAGE_INVENTORY.filter((e) => e.storage === 'Cache API')
  return (
    <LegalPage
      title="Cookie Policy"
      updated="Last updated: 10 December 2026"
      tamilSummary="இந்தச் செயலி விளம்பர குக்கீகளைப் பயன்படுத்துவதில்லை, HTTP குக்கீகளையும் அமைப்பதில்லை. உங்கள் உள்நுழைவு, விருப்பங்கள், மொழி போன்ற அத்தியாவசியத் தகவல்கள் மட்டுமே உங்கள் உலாவியின் local storage-இல் சேமிக்கப்படும். நீங்கள் மறுத்தாலும் செயலி முழுமையாக இயங்கும். கீழே உள்ள பட்டியல் செயலி உண்மையில் சேமிக்கும் ஒவ்வொரு விசையையும் காட்டுகிறது. நீங்கள் ஏற்றுக்கொண்டால் மட்டுமே PostHog (EU) அநாமதேய பயன்பாட்டு எண்ணிக்கைகளைப் பெறும்; அது உங்கள் சாதனத்தில் எதையும் சேமிப்பதில்லை. உள்நுழைவுப் படிவங்களில் மட்டும் Cloudflare Turnstile சரிபார்ப்பு இயங்கலாம்."
    >
      <h2>What we use</h2>
      <p>
        We use your browser&apos;s local storage — not tracking cookies — for
        things the app needs to work. We set{' '}
        <strong>no HTTP cookies of our own</strong>. Two short-lived
        session-storage entries are used only while the app reloads
        itself after an update (listed below). Declining the cookie
        banner does not stop any part of the app from working — it only
        means no anonymous analytics counts are sent (see the{' '}
        <Link to="/privacy">Privacy Policy</Link>).
      </p>

      <h2>Everything stored on your device</h2>
      <p>
        The complete list, audited from the app&apos;s code. Keys marked
        “admin-only” are set only on the admin screens, never for
        listeners. Your consent choice is the first row.
      </p>
      <table className="cookie-table">
        <thead>
          <tr>
            <th scope="col">Stored as</th>
            <th scope="col">What it is for</th>
          </tr>
        </thead>
        <tbody>
          {local.map((entry) => (
            <tr key={entry.key}>
              <td><code>{entry.key}</code></td>
              <td>{entry.purpose}</td>
            </tr>
          ))}
        </tbody>
      </table>

      <h2>Session storage (cleared when you close the tab)</h2>
      <table className="cookie-table">
        <thead>
          <tr>
            <th scope="col">Stored as</th>
            <th scope="col">What it is for</th>
          </tr>
        </thead>
        <tbody>
          {session.map((entry) => (
            <tr key={entry.key}>
              <td><code>{entry.key}</code></td>
              <td>{entry.purpose}</td>
            </tr>
          ))}
        </tbody>
      </table>

      <h2>Offline caches (Cache API, not cookies)</h2>
      <p>
        The service worker keeps offline copies so the app opens
        without a network. These are caches, not cookies, and they
        hold no account or personal data — only the app itself, recent
        catalogue responses, and media you pinned for offline use.
      </p>
      <table className="cookie-table">
        <thead>
          <tr>
            <th scope="col">Cache</th>
            <th scope="col">What it holds</th>
          </tr>
        </thead>
        <tbody>
          {caches.map((entry) => (
            <tr key={entry.key}>
              <td><code>{entry.key}</code></td>
              <td>{entry.purpose}</td>
            </tr>
          ))}
        </tbody>
      </table>

      <h2>What we do not use</h2>
      <p>
        No advertising cookies, no marketing cookies and no social-media
        trackers. Nothing on this site follows you to other websites.
        Analytics and monitoring (PostHog, EU cloud) run only after you
        accept the banner: only then does the app download the PostHog
        code and send anonymous usage and health signals (see the
        Privacy Policy). It stores nothing on your device and sets no
        cookie for it — its temporary session id lives only in memory. Error reports (Sentry) also store
        nothing on your device.
      </p>

      <h2>Your choice</h2>
      <p>
        When you first visit, a banner asks you to accept or decline.
        Your choice — and the date you made it — is saved on this
        device, so we do not ask again. You can change it any time in
        Settings → Privacy → “Change cookie choices”: the banner will
        ask again. You can clear everything the app stored at any time
        from your browser&apos;s settings (clear site data for this
        site), and you can sign out to end your session.
      </p>

      <h2>Third-party cookies</h2>
      <p>
        We set no third-party cookies ourselves. Our hosting provider
        (Cloudflare) and authentication provider (Supabase) may set essential
        technical cookies needed to serve the site securely and keep you
        signed in; those are covered by their own privacy policies. When
        bot protection is switched on, the sign-in, sign-up and
        password-reset forms load Cloudflare Turnstile from
        challenges.cloudflare.com — the only third-party script the app
        loads. It runs in Cloudflare&apos;s own frame and may keep
        essential technical data there to tell people from bots; it is
        not loaded on any other page and is covered by Cloudflare&apos;s
        privacy policy.
      </p>
    </LegalPage>
  )
}

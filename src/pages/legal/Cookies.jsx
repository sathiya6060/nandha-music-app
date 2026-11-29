import LegalPage from './LegalPage.jsx'
import { STORAGE_INVENTORY } from '../../lib/cookieInventory.js'

/**
 * Cookie Policy — the complete, audited list of what the app stores
 * on your device. It renders from src/lib/cookieInventory.js, and a
 * unit test asserts every key listed there is actually used in the
 * app's code, so this page cannot drift from reality.
 *
 * Honest summary: the app sets NO HTTP cookies of its own and uses
 * no sessionStorage. Everything below is browser localStorage
 * (essentials + preferences) or the service worker's offline caches
 * (Cache API). No advertising cookies, no marketing cookies, no
 * third-party analytics beacons, no social-media trackers.
 */
export default function Cookies() {
  const local = STORAGE_INVENTORY.filter((e) => e.storage === 'localStorage')
  const caches = STORAGE_INVENTORY.filter((e) => e.storage === 'Cache API')
  return (
    <LegalPage
      title="Cookie Policy"
      updated="Last updated: 29 November 2026"
      tamilSummary="இந்தச் செயலி விளம்பர குக்கீகளைப் பயன்படுத்துவதில்லை, HTTP குக்கீகளையும் அமைப்பதில்லை. உங்கள் உள்நுழைவு, விருப்பங்கள், மொழி போன்ற அத்தியாவசியத் தகவல்கள் மட்டுமே உங்கள் உலாவியின் local storage-இல் சேமிக்கப்படும். நீங்கள் மறுத்தாலும் செயலி முழுமையாக இயங்கும். கீழே உள்ள பட்டியல் செயலி உண்மையில் சேமிக்கும் ஒவ்வொரு விசையையும் காட்டுகிறது."
    >
      <h2>What we use</h2>
      <p>
        We use your browser&apos;s local storage — not tracking cookies — for
        things the app needs to work. We set{' '}
        <strong>no HTTP cookies of our own</strong> and use no
        sessionStorage. Declining the cookie banner changes nothing
        about how the app works, because there are no optional or
        marketing cookies to switch off.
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
        No advertising cookies, no marketing cookies, no third-party
        analytics beacons and no social-media trackers. Nothing on this site
        follows you to other websites.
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
        signed in; those are covered by their own privacy policies.
      </p>
    </LegalPage>
  )
}

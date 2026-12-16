import LegalPage from './LegalPage.jsx'

/**
 * Privacy Policy — real and specific to this app. The app is free, has no
 * advertising trackers, and does not sell data. Every third-party service
 * the code actually talks to is named below with what it receives and
 * why (P1-18, 10 Dec 2026 — audited against src/lib/analytics.js,
 * src/lib/monitoring.js, src/lib/turnstile.js + TurnstileWidget.jsx,
 * src/lib/redisGuard.js, src/lib/signedAudio.js and the CSP in
 * public/_headers):
 * - Supabase: auth, database, storage, Edge Functions.
 * - Cloudflare: Pages hosting + Turnstile on the auth forms (the ONLY
 *   third-party script the app loads; only when a site key is set).
 * - Tigris: private audio storage, reached through short-lived signed
 *   links minted by the get-audio-url Edge Function.
 * - Upstash Redis: home-list cache (read-only from the browser).
 * - Sentry: error/performance reports, only when a DSN is configured;
 *   scrubbed (no emails/tokens/query strings), 10% traces, no replay.
 * - PostHog EU: anonymous monitoring (pageviews, masked clicks, web
 *   vitals, product events, errors, logs), only after the banner is
 *   accepted; slim SDK lazy-loaded then, memory-only persistence,
 *   no session recording, no email/account id, query strings stripped.
 * Keep this list in step with those files when a service changes.
 */
export default function Privacy() {
  return (
    <LegalPage
      title="Privacy Policy"
      updated="Last updated: 16 December 2026"
      tamilSummary="இந்தச் செயலி கணக்குக்காக உங்கள் மின்னஞ்சல் மற்றும் கடவுச்சொல்லை மட்டுமே சேமிக்கிறது. உள்நுழைந்திருந்தால், நீங்கள் விரும்பும் பாடல்கள், பின்தொடர்வுகள், பட்டியல்கள் மற்றும் சமீபத்திய தேடல்கள் சேவையகத்தில் ஒத்திசைக்கப்படும் — விருந்தினராக இருந்தால் அவை உங்கள் சாதனத்தில் மட்டுமே இருக்கும். விளம்பர குக்கீகள் இல்லை, உங்கள் தகவல் யாருக்கும் விற்கப்படுவதில்லை. உங்கள் தகவலை அமைப்புகளில் இருந்து பதிவிறக்கலாம், உங்கள் கணக்கை சுயவிவரப் பக்கத்தில் இருந்து நீக்கலாம் — அல்லது officialnandhamusic@gmail.com என்ற முகவரிக்கு மின்னஞ்சல் அனுப்பலாம். செயலியை இயக்க Supabase (கணக்கு, தரவுத்தளம்), Cloudflare (இணையதள ஹோஸ்டிங் மற்றும் உள்நுழைவுப் படிவங்களில் Turnstile தானியங்கி-நிரல் சரிபார்ப்பு), Tigris (பாடல் ஒலிக் கோப்புகள்), Upstash Redis (முகப்புப் பக்கத் தற்காலிகச் சேமிப்பு), Sentry (மின்னஞ்சல், கடவுச்சொல் நீக்கப்பட்ட பிழை அறிக்கைகள்) ஆகிய சேவைகளைப் பயன்படுத்துகிறோம்; நீங்கள் குக்கீ பேனரை ஏற்றுக்கொண்டால் மட்டுமே PostHog (EU) அநாமதேய பயன்பாட்டு எண்ணிக்கைகளைப் பெறும்."
    >
      <h2>What we collect</h2>
      <ul>
        <li>
          <strong>Account details (only if you sign up):</strong> your email
          address and password. Passwords are stored hashed by our
          authentication provider and are never visible to us in plain text.
        </li>
        <li>
          <strong>Likes, follows and playlists — synced when you sign in:</strong>{' '}
          if you are signed in, the songs you like, the artists you
          follow and the playlists you create are saved to our servers
          (Supabase) so they follow you across devices. If you use the
          app as a guest, they are kept only in your browser&apos;s local
          storage on this device and do <strong>not</strong> follow you
          across devices. Your recent searches are kept on your device
          and, while you are signed in, also saved to our servers
          (Supabase) so they follow you across devices too. Your queue,
          your play history and your preferences always stay on your
          device (if you accept analytics, an anonymous &ldquo;song
          started&rdquo; count with the song&apos;s id is sent — see
          Analytics below). Play counts are
          anonymous totals per song (how many times a song was played
          overall); they carry no account, email or device information
          and cannot be traced back to you.
        </li>
        <li>
          <strong>Searches with no results:</strong> when a search finds
          nothing, the search text itself (lowercased, up to 100
          characters) is stored on our server (Supabase) so we can see
          what listeners looked for and add missing songs. It is stored
          with only a timestamp — no account, email, IP address or device
          identifier is attached, so it cannot be traced back to you.
          These records are automatically deleted after 90 days.
        </li>
        <li>
          <strong>On your device only:</strong> your language choice,
          queue, volume and cookie-consent choice are kept in your
          browser&apos;s local storage. They never leave your device.
          The consent choice is stored together with the date you made
          it, so we can show it back to you in Settings.
        </li>
      </ul>
      <p>
        We do <strong>not</strong> run advertising trackers, we do{' '}
        <strong>not</strong> sell personal data to anyone, and we do{' '}
        <strong>not</strong> collect payment details — the app is free and
        takes no payments.
      </p>

      <h2>Third-party services</h2>
      <p>
        These are all the outside services the app uses. Like any server
        your browser connects to, each one sees your IP address and basic
        browser information when it is contacted.
      </p>
      <ul>
        <li>
          <strong>Supabase</strong> (authentication, database, storage and
          server functions): receives your email address and your hashed
          password. If you
          are signed in it also receives your liked songs, followed
          artists, playlists and recent searches, so they sync across
          your devices. It
          also receives anonymous play counts — totals per song, with no
          account or device attached. When bot protection is switched
          on, it also receives the one-time Cloudflare Turnstile check
          result from the sign-in form, to verify it.
        </li>
        <li>
          <strong>Cloudflare Pages</strong> (hosting): receives your IP
          address and standard request logs when it serves the site, as any
          web host does. If your browser blocks something under the
          site&apos;s security policy, it sends a short report (the page
          address and the blocked address) to our own reporting address on
          Cloudflare, so we can fix it.
        </li>
        <li>
          <strong>Cloudflare Turnstile</strong> (bot protection on the
          sign-in, sign-up and password-reset forms only): when it is
          switched on, those forms load a script and a small check from
          challenges.cloudflare.com. Cloudflare receives your IP address
          and technical signals from your browser to tell people from
          bots, and gives the form a one-time result that Supabase
          verifies. It is not loaded on any other page, and it is not
          used for advertising.
        </li>
        <li>
          <strong>Tigris</strong> (audio storage): the songs are stored
          privately with Tigris. When you press play, our Supabase server
          function gives your browser a link that works for only a short
          time, and your browser fetches the audio from Tigris with it —
          so Tigris sees your IP address and which audio file was
          requested, but no account or email. If you submit a song as an
          artist, the file you upload is stored there too, and it is
          removed when you delete your account.
        </li>
        <li>
          <strong>Upstash Redis</strong> (home-page cache): the app
          caches the home track list so it loads fast. Your browser
          fetches that cache directly, so Upstash sees your IP address
          like any server you connect to — but the cached list holds no
          account, email or personal data, only public track
          information. Cache writes go through our own server, never
          from your browser.
        </li>
        <li>
          <strong>Sentry</strong> (error and performance monitoring): when
          something breaks, the app sends an error report — the error
          message, where in the code it happened, the app version, your
          browser and system type, the page address without anything
          after the &ldquo;?&rdquo;, and a short trail of the pages, buttons
          and network requests used just before the error (addresses
          without anything after the &ldquo;?&rdquo;, never what you
          typed).
          Before it is sent, the report is cleaned of email addresses,
          passwords, sign-in tokens and keys, and it carries no account
          or email. Performance measurements, if any, are limited to
          about 1 in 10 and contain timings only. There is no screen or
          session recording. These reports help keep the app working, so
          they are sent whether or not you accept the cookie banner.
        </li>
        <li>
          <strong>Analytics and monitoring — only if you agree, and
          only after you agree:</strong> we use PostHog, on its EU cloud
          (eu.i.posthog.com), to see whether the app works end to end.
          Nothing is sent and no analytics code is even downloaded until
          you accept the cookie banner, and declining means no analytics
          runs at all. After you accept, the app sends anonymous usage
          and health signals: page views (page address without anything
          after the &ldquo;?&rdquo;), clicks with all visible text and
          element attributes masked out, page-speed measurements, a few
          named counts (a song started, the 5-second guest preview
          ended, a sign-up or sign-in completed, a song was liked, a
          playlist was created, a search found nothing — the length of
          the search only, never the words — a song was shared or
          submitted, an account was deleted), error reports, and short
          technical log lines. It never sends your email, your account
          id, playlist names or what you typed, and there is no screen
          or session recording. The analytics code stores nothing on
          your device and sets no cookie: its temporary session id
          lives only in memory and is gone when you close the app.
        </li>
      </ul>
      <p>
        No other third-party service receives your data. We do not embed
        advertising networks or social-media trackers. The only
        third-party scripts the app ever loads are Cloudflare Turnstile
        (sign-in, sign-up and password-reset forms) and, only after you
        accept the cookie banner, the PostHog monitoring code described
        above.
      </p>

      <h2>Your rights (India — DPDP Act, 2023)</h2>
      <p>
        Under India&apos;s Digital Personal Data Protection Act, 2023 you may
        ask us to show you the personal data we hold about you, correct it,
        or delete it. You can do it yourself, right in the app:
      </p>
      <ul>
        <li>
          <strong>Export your data:</strong> Settings → Privacy →
          “Export my data” downloads a JSON file with your account,
          liked songs, followed artists, playlists, recent searches and
          device settings.
          Play history is not in the file — plays are counted only as
          anonymous totals per song, so there is no per-user play
          history to export.
        </li>
        <li>
          <strong>Delete your account:</strong> Profile → “Delete
          account” removes your account and your synced likes, follows,
          playlists and recent searches from our servers, and clears the data on this
          device too.
        </li>
        <li>
          <strong>Change your cookie choice:</strong> Settings →
          Privacy → “Change cookie choices” — the banner asks again,
          and your new choice (with the date) is saved on this device.
        </li>
      </ul>
      <p>
        Or email{' '}
        <a href="mailto:officialnandhamusic@gmail.com">
          officialnandhamusic@gmail.com
        </a>{' '}
        from the email address on your account, and we will act on the
        verified request within a reasonable time. Anything kept only
        on your device (language, queue, volume, and — for guests —
        likes, follows, playlists and recent searches) is removed by clearing the
        app&apos;s data in Settings or by clearing your browser
        storage; anonymous play totals cannot be traced back to you.
      </p>

      <h2>Children</h2>
      <p>
        The app is a general music service. Children under 18 should use it
        only with a parent or guardian&apos;s permission.
      </p>

      <h2>Changes</h2>
      <p>
        If this policy changes, the updated date above will change and the new
        version will apply from the date it is published here.
      </p>
    </LegalPage>
  )
}

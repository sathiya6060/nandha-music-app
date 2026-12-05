// Permanent zero-error gate fixture.
//
// Any spec importing `test` from here fails when the page produces:
// - any console output (log/info/debug/warning/error; exact text +
//   source location kept, so
//   a cookie warning names the document/iframe that emitted it),
// - an uncaught page error,
// - a failed network request,
// - an HTTP response with status >= 400, or
// - a CSP securitypolicyviolation event.
//
// There is deliberately no allowlist. If a third-party embed starts
// warning, the gate goes red and the source in the failure message is
// the evidence needed to fix or remove that embed — the test is never
// weakened to make CI green.
import { test as base, expect } from './mock-backend.js'

export {
  ADMIN,
  LISTENER,
  MOCK_SUPABASE_URL,
  installMockBackend,
} from './mock-backend.js'

function stripQuery(url) {
  return String(url || '').split('?')[0].split('#')[0]
}

export const test = base.extend({
  // Exact violations a test deliberately provokes (e.g. wrong-password
  // 400). Declared per test via test.use({ expectedViolations: [...] })
  // and matched exactly — anything undeclared still fails, and a
  // declared violation that stops occurring also fails. This is an
  // assertion, not an allowlist: normal flows declare nothing.
  expectedViolations: [[], { option: true }],
  zeroErrorGate: [
    async ({ page, expectedViolations }, use) => {
      const violations = []

      await page.addInitScript(() => {
        window.__nandhaCspViolations = []
        document.addEventListener('securitypolicyviolation', (event) => {
          window.__nandhaCspViolations.push({
            blockedURI: event.blockedURI,
            violatedDirective: event.violatedDirective,
            effectiveDirective: event.effectiveDirective,
            sourceFile: event.sourceFile,
            lineNumber: event.lineNumber,
          })
        })
      })

      page.on('console', (message) => {
        const location = message.location()
        violations.push(
          `console ${message.type()}: ${message.text()} ` +
            `@ ${stripQuery(location.url)}:${location.lineNumber}:${location.columnNumber}`,
        )
      })
      page.on('pageerror', (error) => {
        violations.push(`pageerror: ${error.message}`)
      })
      page.on('requestfailed', (request) => {
        // ERR_ABORTED is the browser cancelling in-flight requests on
        // navigation — not an error, no console output. Every other
        // failure (DNS, refused, reset) still fails the gate.
        if (request.failure()?.errorText === 'net::ERR_ABORTED') return
        violations.push(
          `requestfailed: ${request.method()} ${stripQuery(request.url())} ` +
            `${request.failure()?.errorText || ''}`.trim(),
        )
      })
      page.on('response', (response) => {
        const setCookie = response.headers()['set-cookie']
        if (setCookie) {
          violations.push(`set-cookie: ${stripQuery(response.url())}`)
        }
        if (response.status() >= 400) {
          violations.push(`http ${response.status()}: ${stripQuery(response.url())}`)
        }
      })

      await use()

      const cookies = await page.context().cookies().catch(() => [])
      if (cookies.length > 0) {
        violations.push(
          `cookies present: ${cookies.map((cookie) => cookie.name).join(', ')}`,
        )
      }
      const cspViolations = await page
        .evaluate(() => window.__nandhaCspViolations || [])
        .catch(() => [])
      for (const violation of cspViolations) {
        violations.push(
          `csp: ${violation.effectiveDirective || violation.violatedDirective} ` +
            `blocked ${stripQuery(violation.blockedURI)} ` +
            `@ ${stripQuery(violation.sourceFile)}:${violation.lineNumber}`,
        )
      }

      expect(
        violations.sort((a, b) => a.localeCompare(b)),
        `zero-console/network gate violations:\n${violations.join('\n')}`,
      ).toEqual([...expectedViolations].sort((a, b) => a.localeCompare(b)))
    },
    { auto: true },
  ],
})

export { expect }

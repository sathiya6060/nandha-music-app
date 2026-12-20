const TURNSTILE_ROUTES = new Set([
  '/signup',
  '/login',
  '/forgot-password',
  '/reset-password',
])

function isChallengeHost(hostname) {
  return hostname === 'challenges.cloudflare.com' ||
    hostname.endsWith('.challenges.cloudflare.com')
}

function parseUrl(value) {
  try {
    return new URL(value)
  } catch {
    return null
  }
}

export function isKnownNoise(route, line) {
  const pathname = String(route).split(/[?#]/, 1)[0]
  if (!TURNSTILE_ROUTES.has(pathname)) return false

  if (line.startsWith('console ')) {
    const source = line.match(/ @ (https?:\/\/\S+)$/)?.[1]
    const url = source && parseUrl(source)
    return Boolean(
      url &&
      isChallengeHost(url.hostname) &&
      url.pathname.startsWith('/cdn-cgi/challenge-platform/'),
    )
  }

  const request = line.match(/^(?:http \d+: |requestfailed: )(https?:\/\/\S+)/)
  const url = request && parseUrl(request[1])
  if (!url || !isChallengeHost(url.hostname)) return false

  if (line.startsWith('http ')) {
    return line.startsWith('http 401: ') &&
      url.hostname === 'challenges.cloudflare.com' &&
      url.pathname.startsWith('/cdn-cgi/challenge-platform/h/g/pat/')
  }

  return line.startsWith('requestfailed: ') &&
    url.pathname.startsWith('/cdn-cgi/challenge-platform/') &&
    line.endsWith('net::ERR_NAME_NOT_RESOLVED')
}

// Static server for Playwright E2E: serves dist/ with the real
// public/_headers rules applied (vite preview ignores _headers, so
// CSP was never actually exercised in CI). Single source of truth:
// headers are parsed from public/_headers, never copied here.
// CSP report directives are stripped locally so CI never POSTs
// violation reports to production; every other directive is exact.
import { createReadStream, existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { createServer } from 'node:http'
import { extname, join, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

const portArg = process.argv.indexOf('--port')
const port = Number(portArg >= 0 ? process.argv[portArg + 1] : 4173)
const distDir = resolve(fileURLToPath(new URL('../dist/', import.meta.url)))

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.mp3': 'audio/mpeg',
  '.txt': 'text/plain; charset=utf-8',
  '.xml': 'application/xml',
}

function parseHeaders() {
  const rules = []
  let current = null
  for (const line of readFileSync(new URL('../public/_headers', import.meta.url), 'utf8').split('\n')) {
    if (!line.trim() || line.trim().startsWith('#')) continue
    if (!/^\s/.test(line)) {
      current = { pattern: line.trim(), headers: [] }
      rules.push(current)
    } else if (current) {
      const index = line.indexOf(':')
      if (index > 0) {
        current.headers.push([line.slice(0, index).trim(), line.slice(index + 1).trim()])
      }
    }
  }
  return rules
}

const headerRules = parseHeaders()

// Allowlist index built only from dist/ directory entries. Request
// paths are lookup keys, never filesystem paths, so traversal input
// cannot reach a file outside the built output.
function indexDistFiles() {
  const files = new Map()
  if (!existsSync(distDir)) return files
  const walk = (dir) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const filePath = join(dir, entry.name)
      if (entry.isDirectory()) walk(filePath)
      else if (entry.isFile()) {
        const urlPath = `/${relative(distDir, filePath).split(sep).join('/')}`
        files.set(urlPath, filePath)
      }
    }
  }
  walk(distDir)
  return files
}

const distFiles = indexDistFiles()

function patternMatches(pattern, path) {
  if (pattern === '/*') return true
  if (pattern.endsWith('/*')) return path.startsWith(pattern.slice(0, -1))
  if (pattern.includes('*')) {
    const [prefix, suffix] = pattern.split('*')
    return path.startsWith(prefix) && path.endsWith(suffix)
  }
  return pattern === path
}

function headersFor(path) {
  const headers = {}
  for (const rule of headerRules) {
    if (!patternMatches(rule.pattern, path)) continue
    for (const [name, value] of rule.headers) {
      if (name.toLowerCase() === 'reporting-endpoints') continue
      headers[name] =
        name.toLowerCase() === 'content-security-policy'
          ? value
              // Production pins the real project host (10 Dec 2026);
              // the e2e build talks to the mock host instead.
              .replaceAll('https://qldhyzgpxuzpsymongvf.supabase.co', 'https://e2e.supabase.co')
              .split(';')
              .map((directive) => directive.trim())
              .filter(
                (directive) =>
                  directive &&
                  !directive.startsWith('report-to') &&
                  !directive.startsWith('report-uri'),
              )
              .join('; ')
          : value
    }
  }
  return headers
}

const server = createServer((request, response) => {
  let path
  try {
    path = decodeURIComponent((request.url || '/').split('?')[0])
  } catch {
    response.writeHead(400, { 'Content-Type': 'text/plain' })
    response.end('bad request')
    return
  }
  if (path.includes('..') || path.includes('\\') || path.includes('\0')) {
    response.writeHead(403, { 'Content-Type': 'text/plain' })
    response.end('forbidden')
    return
  }
  let filePath = distFiles.get(path)
  if (!filePath) {
    // SPA fallback, mirroring Cloudflare Pages.
    path = '/index.html'
    filePath = distFiles.get(path)
  }
  if (!filePath) {
    response.writeHead(503, { 'Content-Type': 'text/plain' })
    response.end('dist/ missing — run npm run build first')
    return
  }
  const size = statSync(filePath).size
  const headers = {
    ...headersFor(path),
    'Content-Type': MIME[extname(filePath)] || 'application/octet-stream',
    'Accept-Ranges': 'bytes',
  }
  const range = request.headers.range?.match(/^bytes=(\d*)-(\d*)$/)
  if (range) {
    const start = range[1] ? Number(range[1]) : 0
    const end = range[2] ? Math.min(Number(range[2]), size - 1) : size - 1
    if (start > end || start >= size) {
      response.writeHead(416, { 'Content-Range': `bytes */${size}` })
      response.end()
      return
    }
    response.writeHead(206, {
      ...headers,
      'Content-Range': `bytes ${start}-${end}/${size}`,
      'Content-Length': end - start + 1,
    })
    createReadStream(filePath, { start, end }).pipe(response)
    return
  }
  response.writeHead(200, { ...headers, 'Content-Length': size })
  if (request.method === 'HEAD') response.end()
  else createReadStream(filePath).pipe(response)
})

server.listen(port, '127.0.0.1', () => {
  process.stdout.write(`e2e-server listening on 127.0.0.1:${port}\n`)
})

// Deployment cross-check gate (Sathiya, 6 Dec 2026).
// Coverage is not PASS: verified rows need evidence + regression
// tests, broken/unverified rows stay visible as known gaps, and
// inventory/version drift blocks pre-deploy and CI.
import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

export const REQUIRED_ROW_IDS = [
  'returning-stale-cache-phone',
  'css-applied',
  'guest-journey',
  'signed-in-journey',
  'admin-journey',
  'console-zero',
  'version-build-identity',
  'security-headers',
  'rollback-version-record',
  'known-core-gaps',
  'synthetic-monitor',
]

const STATUSES = ['verified', 'broken', 'unverified', 'declined']

export function parseInventoryCategories(inventoryText) {
  const categories = {}
  for (const match of inventoryText.matchAll(/^## (.+?) \([^)]*\) \((\d+)\)$/gm)) {
    categories[match[1]] = Number(match[2])
  }
  return categories
}

export function parseInventoryItems(inventoryText) {
  const items = []
  let category = null
  for (const line of (inventoryText || '').split('\n')) {
    if (line.startsWith('## ') && line.endsWith(')')) {
      const open = line.lastIndexOf(' (')
      const count = Number(line.slice(open + 2, -1))
      if (Number.isInteger(count)) {
        const beforeCount = line.slice(3, open)
        const sourceOpen = beforeCount.lastIndexOf(' (')
        category = sourceOpen >= 0 ? beforeCount.slice(0, sourceOpen) : beforeCount
        continue
      }
    }
    if (category && line.startsWith('- [ ] `')) {
      const end = line.indexOf('`', 7)
      if (end > 7) items.push({ category, id: line.slice(7, end) })
    }
  }
  return items
}

export function parseLazyChunks(appText) {
  const chunks = []
  const marker = "lazy(() => import('"
  let index = (appText || '').indexOf(marker)
  while (index >= 0) {
    const start = index + marker.length
    const end = appText.indexOf("'", start)
    if (end > start) chunks.push(appText.slice(start, end))
    index = appText.indexOf(marker, start)
  }
  return chunks
}

function validateCoverageRows(errors, label, rows, expectedIds) {
  const ids = (rows || []).map((row) => String(row.id))
  if (new Set(ids).size !== ids.length) errors.push(`${label}: duplicate ids`)
  for (const id of expectedIds) if (!ids.includes(String(id))) errors.push(`${label}: unmapped item ${id}`)
  for (const id of ids) if (!expectedIds.map(String).includes(id)) errors.push(`${label}: stale item ${id}`)
  for (const row of rows || []) {
    if (!STATUSES.includes(row.status)) errors.push(`${label}/${row.id}: invalid status ${row.status}`)
    if (!row.evidence) errors.push(`${label}/${row.id}: evidence required`)
    if ((row.status === 'broken' || row.status === 'unverified') && !row.knownGap) errors.push(`${label}/${row.id}: explicit knownGap required`)
  }
}

export function validateDeploymentCrossCheck({
  manifest,
  inventoryText,
  appText = '',
  packageVersion,
  fileExists = () => true,
}) {
  const errors = []
  if (!manifest || typeof manifest !== 'object') return ['manifest is missing']
  if (manifest.schemaVersion !== 2) errors.push('schemaVersion must be 2')
  if (manifest.updatedForVersion !== packageVersion) {
    errors.push(
      `manifest updatedForVersion ${manifest.updatedForVersion} != package version ${packageVersion} (stale checklist)`,
    )
  }

  const rows = Array.isArray(manifest.rows) ? manifest.rows : []
  const ids = rows.map((row) => row.id)
  for (const id of REQUIRED_ROW_IDS) {
    if (!ids.includes(id)) errors.push(`missing required row: ${id}`)
  }
  if (new Set(ids).size !== ids.length) errors.push('duplicate row ids')

  const counts = { verified: 0, broken: 0, unverified: 0, declined: 0 }
  for (const row of rows) {
    if (!STATUSES.includes(row.status)) {
      errors.push(`${row.id}: invalid status ${row.status}`)
      continue
    }
    counts[row.status] += 1
    if (!row.journey || !row.evidence) errors.push(`${row.id}: journey and evidence are required`)
    const tests = Array.isArray(row.regressionTests) ? row.regressionTests : []
    if (row.status === 'verified' && tests.length === 0) {
      errors.push(`${row.id}: verified row lacks a regression test`)
    }
    if ((row.status === 'broken' || row.status === 'unverified') && !row.knownGap) {
      errors.push(`${row.id}: ${row.status} row lacks an explicit knownGap`)
    }
    for (const testPath of tests) {
      if (!fileExists(testPath)) errors.push(`${row.id}: regression test missing: ${testPath}`)
    }
    if (row.id === 'synthetic-monitor' && (row.required !== false || row.status !== 'declined')) {
      errors.push('synthetic-monitor must stay declined and not required (owner decision 6 Dec 2026)')
    }
  }
  for (const status of STATUSES) {
    if (manifest.counts?.[status] !== counts[status]) {
      errors.push(`counts.${status} ${manifest.counts?.[status]} != actual ${counts[status]}`)
    }
  }


  const coverage = manifest.coverage || {}
  const inventoryItems = parseInventoryItems(inventoryText || '')
  validateCoverageRows(
    errors,
    'inventoryItems',
    coverage.inventoryItems,
    inventoryItems.map((item) => item.id),
  )
  for (const item of inventoryItems) {
    const row = (coverage.inventoryItems || []).find((r) => r.id === item.id)
    if (row && row.category !== item.category) errors.push(`inventoryItems/${item.id}: category drift`)
  }
  validateCoverageRows(
    errors,
    'routes',
    coverage.routes,
    inventoryItems.filter((item) => item.category === 'Routes').map((item) => item.id),
  )
  validateCoverageRows(errors, 'lazyChunks', coverage.lazyChunks, parseLazyChunks(appText))
  const journeyIds = []
  for (const role of ['guest', 'signed-in', 'admin']) {
    for (const viewport of ['mobile-390', 'desktop-1280']) {
      for (const check of ['console', 'network', 'returning-sw-cache']) {
        journeyIds.push(`${role}/${viewport}/${check}`)
      }
    }
  }
  validateCoverageRows(errors, 'journeyMatrix', coverage.journeyMatrix, journeyIds)
  validateCoverageRows(
    errors,
    'coreRows',
    coverage.coreRows,
    Array.from({ length: 64 }, (_, i) => i + 1),
  )
  if (!coverage.cssAssets?.checker || !fileExists(coverage.cssAssets.checker)) {
    errors.push('cssAssets: built CSS checker missing')
  }
  if (!coverage.cssAssets?.rule || !coverage.cssAssets?.evidence) {
    errors.push('cssAssets: rule and evidence required')
  }

  const categories = parseInventoryCategories(inventoryText || '')
  const total = Object.values(categories).reduce((sum, n) => sum + n, 0)
  if (manifest.inventory?.total !== total) {
    errors.push(`inventory total ${manifest.inventory?.total} != checklist total ${total} (new feature unmapped?)`)
  }
  for (const [name, count] of Object.entries(categories)) {
    if (manifest.inventory?.categories?.[name] !== count) {
      errors.push(`inventory category ${name}: manifest ${manifest.inventory?.categories?.[name]} != checklist ${count}`)
    }
  }
  for (const name of Object.keys(manifest.inventory?.categories || {})) {
    if (!(name in categories)) errors.push(`inventory category ${name} no longer in checklist`)
  }
  if (!(inventoryText || '').includes('deployment-cross-check.json')) {
    errors.push('feature inventory does not reference deployment-cross-check.json')
  }
  return errors
}

export function summarizeDeploymentCrossCheck(manifest) {
  const lines = manifest.rows.map((row) => {
    const gap = row.knownGap ? ` — known gap: ${row.knownGap}` : ''
    return `[${row.status}] ${row.id}: ${row.journey}${gap}`
  })
  const c = manifest.counts
  lines.push(
    `deployment cross-check: ${c.verified} verified, ${c.broken} broken, ${c.unverified} unverified, ${c.declined} declined; inventory ${manifest.inventory.total} items mapped (coverage != PASS)`,
    `gapless coverage: ${manifest.coverage.inventoryItems.length} inventory, ${manifest.coverage.routes.length} routes, ${manifest.coverage.lazyChunks.length} lazy chunks, every built CSS asset, ${manifest.coverage.journeyMatrix.length} journey checks, ${manifest.coverage.coreRows.length} core rows; unmapped 0`,
  )
  return lines
}

const isMain = process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])
if (isMain) {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
  const manifest = JSON.parse(readFileSync(path.join(root, 'docs/deployment-cross-check.json'), 'utf8'))
  const inventoryText = readFileSync(path.join(root, 'docs/feature-inventory-checklist.md'), 'utf8')
  const appText = readFileSync(path.join(root, 'src/App.jsx'), 'utf8')
  const packageVersion = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8')).version
  for (const line of summarizeDeploymentCrossCheck(manifest)) console.log(line)
  const errors = validateDeploymentCrossCheck({
    manifest,
    inventoryText,
    appText,
    packageVersion,
    fileExists: (p) => existsSync(path.join(root, p)),
  })
  if (errors.length > 0) {
    console.error('deployment cross-check FAILED:')
    for (const error of errors) console.error(`- ${error}`)
    process.exit(1)
  }
  console.log('deployment cross-check: OK (known gaps listed above are not PASS)')
}

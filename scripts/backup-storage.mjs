#!/usr/bin/env node
// Nandha Music — storage bucket inventory (read-only).
// Usage:
//   node scripts/backup-storage.mjs [--dry-run|--live] [--out <file>] [--bucket <name> ...]
//
// Default mode is --dry-run: prints the exact list requests a live run
// would make and performs ZERO network calls and ZERO file writes.
// --live lists every object in the audio/covers/previews buckets via the
// Supabase Storage list API and writes one JSON inventory file.
// The script NEVER uploads, deletes, or modifies anything: the only
// request it can build is POST /storage/v1/object/list/<bucket> (a read;
// Supabase has no GET list API), enforced by assertReadOnlyRequest in
// src/lib/backupStorage.js and proven by src/lib/__tests__/backupStorage.test.js.
//
// Credentials (required even for --dry-run, so a live run can never be
// attempted half-configured):
//   SUPABASE_URL               e.g. https://<ref>.supabase.co
//   SUPABASE_SERVICE_ROLE_KEY  service_role key (the `audio` bucket is
//                              private — the anon key cannot list it).
// Set them in the environment. Never put them in this file, in a
// committed file, or on the command line (they would land in shell
// history). The key is sent only as an Authorization header and is
// never printed. See docs/backups.md for the full procedure.
import { writeFileSync, mkdirSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import {
  BACKUP_BUCKETS,
  runBackupInventory,
  validateBackupEnv,
} from '../src/lib/backupStorage.js'

function usageError(message) {
  console.error(`backup-storage: ${message}`)
  console.error(
    'Usage: node scripts/backup-storage.mjs [--dry-run|--live] [--out <file>] [--bucket <name> ...]',
  )
  process.exit(1)
}

function parseArgs(argv) {
  const args = { mode: 'dry-run', out: null, buckets: [] }
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]
    if (arg === '--dry-run') args.mode = 'dry-run'
    else if (arg === '--live') args.mode = 'live'
    else if (arg === '--out') {
      args.out = argv[i + 1]
      i += 1
      if (!args.out) usageError('--out needs a file path')
    } else if (arg === '--bucket') {
      const bucket = argv[i + 1]
      i += 1
      if (!bucket) usageError('--bucket needs a bucket name')
      args.buckets.push(bucket)
    } else if (arg === '--help' || arg === '-h') {
      console.log(
        'backup-storage: read-only Supabase Storage inventory.\n' +
          '  --dry-run (default)  print the plan; zero network calls, zero writes\n' +
          '  --live               list all objects; writes one JSON inventory file\n' +
          '  --out <file>         inventory path (default backups/storage-inventory-<date>.json)\n' +
          '  --bucket <name>      limit to one bucket (repeatable); default: audio covers previews',
      )
      process.exit(0)
    } else {
      usageError(`unknown argument "${arg}"`)
    }
  }
  return args
}

const args = parseArgs(process.argv.slice(2))
const buckets = args.buckets.length > 0 ? args.buckets : BACKUP_BUCKETS

const envCheck = validateBackupEnv(process.env)
if (!envCheck.ok) {
  console.error(
    `backup-storage: refusing to run — missing env: ${envCheck.missing.join(', ')}.`,
  )
  console.error(
    'Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in the environment (see docs/backups.md).',
  )
  process.exit(1)
}

let result
try {
  result = await runBackupInventory({ env: process.env, mode: args.mode, buckets })
} catch (error) {
  console.error(`backup-storage: ${error.message}`)
  process.exit(1)
}

if (result.mode === 'dry-run') {
  console.log('backup-storage: DRY RUN — no network calls made, nothing written.')
  console.log('A live run would make these read-only list requests:')
  for (const request of result.plan) {
    console.log(`  ${request.method} ${request.url}`)
  }
  console.log('Re-run with --live to list the buckets for real.')
  process.exit(0)
}

const date = result.generatedAt.slice(0, 10)
const outPath = resolve(args.out || `backups/storage-inventory-${date}.json`)
mkdirSync(dirname(outPath), { recursive: true })
writeFileSync(outPath, `${JSON.stringify(result, null, 2)}\n`)
console.log(`backup-storage: live inventory written to ${outPath}`)
console.log(
  `  requests: ${result.requestsMade} (list only) | objects: ${result.summary.totalObjects} | bytes: ${result.summary.totalBytes}`,
)
for (const [bucket, info] of Object.entries(result.summary.buckets)) {
  console.log(`  ${bucket}: ${info.objects} objects, ${info.bytes} bytes`)
}
console.log('This file is an INVENTORY only — it does not contain the files themselves.')
console.log('To keep actual copies, download the objects (see docs/backups.md § Storage).')

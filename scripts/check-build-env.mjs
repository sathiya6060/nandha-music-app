#!/usr/bin/env node
// Permanent env gate (14 Dec 2026): v1.2.25 shipped once with placeholder
// Supabase config — catalog dead. Fail any build whose bundle lacks a real
// Supabase project URL or still contains placeholder config.
import { readdirSync, readFileSync, existsSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
const assets = join(dirname(fileURLToPath(import.meta.url)), '..', 'dist', 'assets')
if (!existsSync(assets)) { console.error('no dist/assets; build first'); process.exit(2) }
const text = readdirSync(assets).filter(f => f.endsWith('.js')).map(f => readFileSync(join(assets, f), 'utf8')).join('\n')
const problems = []
if (!/https:\/\/[a-z0-9]{16,}\.supabase\.co/.test(text)) problems.push('no real Supabase project URL in bundle (env missing at build)')
if (/your-project\.supabase|example\.supabase|placeholder\.supabase/i.test(text)) problems.push('placeholder config present in bundle')
if (problems.length) { console.error('build env gate FAILED:\n- ' + problems.join('\n- ')); process.exit(1) }
console.log('build env gate: OK (real Supabase URL present, no placeholder)')

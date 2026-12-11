#!/usr/bin/env bash
# Nandha Music — pre-deploy check (S10, 27 Nov 2026).
# Runs lint + tests + build. Any step failing stops the deploy.
# Usage: npm run predeploy   (or: bash scripts/pre-deploy-check.sh)
set -euo pipefail
cd "$(dirname "$0")/.."

echo "== deployment cross-check (old problems must not repeat) =="
node scripts/check-deployment-cross-check.mjs

echo "== lint (oxlint, max 0 warnings — see docs/lint-baseline.md) =="
# S6505: never invoke via the package runner (it can install packages
# on-demand and run their lifecycle scripts) — use the locally
# installed binary.
./node_modules/.bin/oxlint --max-warnings 0

echo "== tests (vitest) =="
npm test

echo "== Edge Function tests (Deno) =="
npm run test:edge

echo "== build (vite) =="
npm run build

echo "== built CSS service-worker contract =="
node scripts/check-built-css-sw.mjs

echo "== bundle size budget (item #12 — see docs/perf-budget.md) =="
node scripts/check-bundle-size.js

echo "pre-deploy check: OK"

#!/usr/bin/env bash
# Nandha Music — pre-deploy check (S10, 27 Nov 2026).
# Runs lint + tests + build. Any step failing stops the deploy.
# Usage: npm run predeploy   (or: bash scripts/pre-deploy-check.sh)
# Manual production deploy: PREDEPLOY_PRODUCTION=1 EXPECTED_SUPABASE_URL=... \
#   EXPECTED_TURNSTILE_SITE_KEY=... bash scripts/pre-deploy-check.sh
set -euo pipefail
cd "$(dirname "$0")/.."

echo "== deployment cross-check (old problems must not repeat) =="
node scripts/check-deployment-cross-check.mjs

echo "== lint (oxlint, max 0 warnings — see docs/lint-baseline.md) =="
# S6505: never invoke via the package runner (it can install packages
# on-demand and run their lifecycle scripts) — use the locally
# installed binary.
./node_modules/.bin/oxlint --max-warnings 0

echo "== typecheck (tsc strict checkJS, gradual allowlist) =="
./node_modules/.bin/tsc --noEmit

echo "== tests (vitest) =="
npm test

echo "== build (vite) =="
npm run build

echo "== built CSS service-worker contract =="
node scripts/check-built-css-sw.mjs

echo "== bundle size budget (item #12 — see docs/perf-budget.md) =="
node scripts/check-bundle-size.js

if [ "${PREDEPLOY_PRODUCTION:-}" = "1" ]; then
  echo "== production config (Supabase URL + Turnstile site key in the build) =="
  : "${EXPECTED_SUPABASE_URL:?set EXPECTED_SUPABASE_URL (same as VITE_SUPABASE_URL)}"
  : "${EXPECTED_TURNSTILE_SITE_KEY:?set EXPECTED_TURNSTILE_SITE_KEY (same as VITE_TURNSTILE_SITE_KEY)}"
  node scripts/check-production-config.mjs
fi

if [[ -n "${VITE_SUPABASE_URL:-}" || "${PREDEPLOY_PRODUCTION:-}" = "1" ]]; then
  echo "== build env gate (real Supabase URL, no placeholder) =="
  node scripts/check-build-env.mjs
fi

echo "== architecture layer-violation lint =="; node scripts/check-architecture.mjs; echo "== API contract lint + breaking-change diff =="; node scripts/check-api-contract.mjs; echo "== coverage floor (vitest v8, json-summary) =="; ./node_modules/.bin/vitest run --coverage --coverage.provider=v8 --coverage.reporter=json-summary --coverage.reportsDirectory=coverage; node scripts/check-coverage-floor.mjs; echo "== race/shuffle test (seeded shuffle, parallel workers) =="; ./node_modules/.bin/vitest run --isolate --sequence.shuffle --sequence.seed=20261218; echo "pre-deploy check: OK"

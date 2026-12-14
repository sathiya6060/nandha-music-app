#!/usr/bin/env bash
# Permanent deploy: always THIS repo's fresh dist, env gate first.
# Never a hardcoded/stale dist path (14 Dec 2026 stale-dist incident).
set -euo pipefail
cd "$(dirname "$0")/.."
: "${VITE_SUPABASE_URL:?set VITE_SUPABASE_URL before deploy (env gate)}"
: "${VITE_SUPABASE_ANON_KEY:?set VITE_SUPABASE_ANON_KEY before deploy}"
PREDEPLOY_PRODUCTION=1 EXPECTED_SUPABASE_URL="$VITE_SUPABASE_URL" EXPECTED_TURNSTILE_SITE_KEY="${VITE_TURNSTILE_SITE_KEY:-}" bash scripts/pre-deploy-check.sh
node scripts/check-build-env.mjs
./node_modules/.bin/wrangler pages deploy dist --project-name nandhamusic

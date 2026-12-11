#!/usr/bin/env bash
# Nandha Music — run the SQL migrations + SQL tests against a THROWAWAY
# Postgres (CI service container or a local scratch server).
#   PGHOST/PGPORT/PGUSER/PGPASSWORD must point at a disposable server whose
#   user may CREATE ROLE / CREATE DATABASE. Never point this at Supabase.
# Applies supabase/tests/ci/00_supabase_shim.sql (auth/storage stubs + roles),
# every supabase/migrations/*.sql in order, the seed, then every
# supabase/tests/*.test.sql. Any error stops the run (non-zero exit).
set -euo pipefail
cd "$(dirname "$0")/.."
DB="${SQL_TEST_DB:-nm_sql_test}"
case "${PGHOST:-}" in
  *supabase.co*|*supabase.com*) echo "refusing to run against a Supabase host" >&2; exit 2 ;;
esac
psql -v ON_ERROR_STOP=1 -q -d postgres -c "drop database if exists $DB" -c "create database $DB"
P="psql -v ON_ERROR_STOP=1 -q -d $DB"
$P -f supabase/tests/ci/00_supabase_shim.sql
for f in supabase/migrations/*.sql; do
  echo "migration: $(basename "$f")"
  $P -f "$f"
done
$P -f supabase/tests/ci/10_seed.sql
fail=0
for f in supabase/tests/*.test.sql; do
  if out=$($P -f "$f" 2>&1); then
    echo "PASS $(basename "$f")"
  else
    echo "FAIL $(basename "$f")"; echo "$out" | grep -v "NOTICE" | head -20; fail=1
  fi
done
exit $fail

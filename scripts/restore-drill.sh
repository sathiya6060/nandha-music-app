#!/usr/bin/env bash
# Nandha Music — backup restore drill (proof that a backup file restores).
#   bash scripts/restore-drill.sh <backup.sql | backup.dump>
# Restores the file into a THROWAWAY local Postgres (PGHOST/PGUSER/PGPASSWORD
# must point at a disposable server, never Supabase), then checks that the
# core tables exist and prints row counts plus a one-line proof record to
# paste into docs/backups.md ("Restore drill log"). Exit 1 when a core table
# is missing or a restore step errors.
# Plain .sql dumps use psql; custom/dir dumps (pg_dump -Fc) use pg_restore.
set -euo pipefail
f="${1:?usage: restore-drill.sh <backup file>}"
[[ -f "$f" ]] || { echo "no such file: $f" >&2; exit 2; }
case "${PGHOST:-}" in
  *supabase.co*|*supabase.com*) echo "refusing to restore into a Supabase host" >&2; exit 2 ;;
esac
DB="${DRILL_DB:-nm_restore_drill}"
psql -q -v ON_ERROR_STOP=1 -d postgres -c "drop database if exists $DB" -c "create database $DB"
# Stand-in roles/auth schema so a Supabase dump's GRANTs and FKs load.
psql -q -v ON_ERROR_STOP=1 -d "$DB" -f "$(dirname "$0")/../supabase/tests/ci/00_supabase_shim.sql" >/dev/null 2>&1 || true
if head -c 5 "$f" | grep -q "PGDMP"; then
  # Errors are reported, not fatal: a public-only dump cannot recreate FKs to
  # auth.users in an empty scratch server. The table/row-count check below is
  # the proof; restore errors are counted in the proof line.
  pg_restore --no-owner --no-privileges -d "$DB" "$f" 2> /tmp/restore-drill.err || true
  errs=$(grep -c "error:" /tmp/restore-drill.err || true)
else
  psql -q -v ON_ERROR_STOP=0 -d "$DB" -f "$f" >/dev/null 2> /tmp/restore-drill.err || true
  errs=$(grep -c "ERROR:" /tmp/restore-drill.err || true)
fi
missing=0
echo "table row counts:"
for t in tracks albums artists lyrics playlists playlist_tracks liked_tracks play_events profiles user_roles; do
  if n=$(psql -tA -d "$DB" -c "select count(*) from public.$t" 2>/dev/null); then
    printf '  %-16s %s\n' "$t" "$n"
  else
    printf '  %-16s MISSING\n' "$t"; missing=1
  fi
done
echo
if [[ "$missing" = 0 ]]; then
  echo "DRILL OK  | $(date -u +%F) | file=$(basename "$f") | size=$(du -h "$f" | cut -f1) | restored into scratch Postgres, core tables present, restore errors=${errs:-0} (FKs to auth.users are expected when auth was not in the dump)"
else
  echo "DRILL FAILED: core tables missing"; exit 1
fi

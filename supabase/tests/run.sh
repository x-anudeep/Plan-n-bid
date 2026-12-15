#!/bin/sh
# Usage: PGURL=postgres://postgres@localhost:5432 sh supabase/tests/run.sh
# Applies every migration in supabase/migrations (in name order), then tests.sql and tests_NN_*.sql.
set -e
cd "$(dirname "$0")"
PGURL=${PGURL:-postgres://postgres@localhost:5432}
psql "$PGURL/postgres" -qc "drop database if exists pnb_test" -c "create database pnb_test"
psql "$PGURL/pnb_test" -q -v ON_ERROR_STOP=1 -f supabase_stub.sql
for f in ../migrations/*.sql; do psql "$PGURL/pnb_test" -q -v ON_ERROR_STOP=1 -f "$f"; done
# tests.sql, then tests_NN_*.sql (one session: they share the pg_temp helpers and the users seeded in tests.sql)
{ cat tests.sql tests_[0-9]*.sql 2>/dev/null; printf '%s\n' '\echo ALL TESTS PASSED'; } \
  | psql "$PGURL/pnb_test" -q -f - | grep -E "ok \(|FAILED|ALL TESTS PASSED|ERROR"

#!/bin/sh
# Usage: PGURL=postgres://postgres@localhost:5432 sh supabase/tests/run.sh
# Applies every migration in supabase/migrations (in name order), then tests.sql.
set -e
cd "$(dirname "$0")"
PGURL=${PGURL:-postgres://postgres@localhost:5432}
psql "$PGURL/postgres" -qc "drop database if exists pnb_test" -c "create database pnb_test"
psql "$PGURL/pnb_test" -q -v ON_ERROR_STOP=1 -f supabase_stub.sql
for f in ../migrations/*.sql; do psql "$PGURL/pnb_test" -q -v ON_ERROR_STOP=1 -f "$f"; done
psql "$PGURL/pnb_test" -q -f tests.sql | grep -E "ok \(|FAILED|ALL TESTS PASSED|ERROR"

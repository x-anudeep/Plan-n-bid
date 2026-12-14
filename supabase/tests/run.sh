#!/bin/sh
# Usage: PGURL=postgres://postgres@localhost:5432 sh supabase/tests/run.sh
set -e
cd "$(dirname "$0")"
PGURL=${PGURL:-postgres://postgres@localhost:5432}
psql "$PGURL/postgres" -qc "drop database if exists pnb_test" -c "create database pnb_test"
psql "$PGURL/pnb_test" -q -v ON_ERROR_STOP=1 -f supabase_stub.sql
psql "$PGURL/pnb_test" -q -v ON_ERROR_STOP=1 -f ../migrations/20261214000000_init.sql
psql "$PGURL/pnb_test" -q -f tests.sql | grep -E "ok \(blocked\)|ALL TESTS PASSED|ERROR"

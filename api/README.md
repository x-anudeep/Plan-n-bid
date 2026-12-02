# PLAN-N-BID API

Fastify + TypeScript + PostgreSQL. Staff routes under `/api/staff/v1`, customer routes under
`/api/customer/v1` (contracts in `handoff/*/docs/openapi.yaml`). Errors are always
`{ code, message, field }`.

## Run locally

```bash
docker-compose up -d            # Postgres 16 (or `docker compose up -d`)
cd api && cp .env.example .env && npm ci
npm run db:seed                 # migrate + seed.sql + demo.sql (safe to run again)
npm run dev                     # http://localhost:3000/health
```

No Docker? Set `DATABASE_URL=pglite:.data/pglite` in `.env` for an in-process Postgres.

| Script | |
|---|---|
| `npm run db:migrate` | apply pending `db/migrations/*.sql` (tracked in `schema_migrations`) |
| `npm run db:seed` | migrate, then load the seed fixture and demo data (`--no-demo` for the fixture only) |
| `npm test` / `lint` / `build` | Vitest on in-process PGlite, ESLint, tsc |

## Auth in development

With `NODE_ENV=development` and `DEV_AUTH=1`, the header `X-Dev-User-Id: <seeded user id>`
acts as that user (staff or customer). It is ignored in production and the server refuses
to start if it is forced on there. Seeded ids are in `db/seed/seed.sql` and
`src/test/helpers.ts`.

## Interfaces for modules (README §5.4)

```ts
import { requireStaff, requireCustomer, requirePermission } from './middleware/auth.js';
// request.ctx = { tenantId, subjectType, userId, roles, permissions }
import { withTenant } from './db/index.js';   // transaction with app.tenant_id set
```

Every query filters by `tenant_id = request.ctx.tenantId`.

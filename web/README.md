# web — PLAN-N-BID frontend (React + TypeScript + Vite)

```bash
npm install
npm run dev        # proxies /api to API_URL (default http://localhost:3000)
npm run dev:mock   # VITE_MOCK=1: no backend; answers from handoff/*/docs/sample-data.json
npm test && npm run lint && npm run build
```

## App shell (`src/app`, owned by Person B)

| Piece | Where | Use |
|---|---|---|
| Theme tokens | `app/theme.css` | `var(--ink)`, `--paper`, `--green`, `--orange`, `--sel`…; dark default, `.light` on `<html>` |
| API client | `app/api` | `apiClient.staff.get/post/put/patch/delete(path, …)` → `/api/staff/v1`; `apiClient.customer…` → `/api/customer/v1`. Errors are `ApiError { status, code, message, field }`. 401 redirects to sign-in (pass `redirectOn401: false` to opt out). |
| Mock mode | `app/mock` | `VITE_MOCK=1`. Add handlers with `registerMock('staff', 'GET', '/projects/:id', fn)`. Unhandled GETs fall back to the sample-data key named after the path. |
| Session | `app/session` | `useSession()` → `{ user, roles, permissions, tenant, portal, onboardingRequired, can(), refresh(), signOut() }` |
| Guards | `app/session/guards.tsx` | `<RequireStaff>`, `<RequireCustomer>`, `<RequirePermission perm="team.manage">` (`fallback={null}` hides in place) |
| Routes | `app/routes.tsx` | README §5.4. Person A: replace the placeholders from `app/shells/aPlaceholders.tsx` with your screens. |

**Dev user picker** (development / mock mode only): pick a seeded user from the menu in the top bar or on the sign-in placeholder. In mock mode this signs you in; against the dev backend it sends `X-Dev-User-Id` (README §5.4). Seed ids live in `app/mock/seed.ts` and should match `db/seed`.

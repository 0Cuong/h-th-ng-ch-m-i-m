# PRODUCTION HARDENING REPORT

**Repository:** 0Cuong/h-th-ng-ch-m-i-m  
**Branch:** hardening/production-readiness  
**Baseline:** 2947b201a023c5ebf230e65feaebfb9ebfe7b385  
**Assessment:** In progress — not approved for production

## Changes made

- Added migration 0007 for DRAFT-only session inserts, 100-point rubric gates, persistent idempotency key history, immutable ballot revision snapshots, same-key and same-evaluator/group advisory locking, consistent session/ballot lock order, target-group row locking, safe Storage UUID parsing, class-scoped profile visibility and management, class reassignment protection, and disabled-user self-profile read.
- Hardened Auth against stale profile/role leakage during account switching and disabled-user signout events.
- Added immediate recovery of persisted SYNCING items after an exclusive queue lease is acquired, preserving the original idempotency key.
- Replaced the non-atomic localStorage fallback with an IndexedDB readwrite-transaction lease (schema version 2), with periodic renewal and fail-closed behavior; added tab-visibility recovery.
- Added bounded exponential retry (up to six automatic attempts) for transient offline queue failures; permanent failures/conflicts remain manual-recovery items.
- Added unit coverage for stale offline queue recovery.
- Prevented local IndexedDB draft cleanup failures from being misreported as failed server submissions.
- Added clearer errors for draft restore/autosave and resilient System Status health checks.
- Expanded SQL regression tests for direct OPEN session inserts, invalid rubric totals, historic idempotency replay, cross-class reads/import, and scoped email lookup.
- Updated PRODUCTION_AUDIT.md to reflect the current source and verified CI evidence.

## Verification evidence

Baseline GitHub Actions run: https://github.com/0Cuong/h-th-ng-ch-m-i-m/actions/runs/46438251357

- npm ci: PASS
- TypeScript: PASS
- ESLint: PASS
- Unit tests: PASS
- Cloudflare base-path build: PASS
- GitHub Pages base-path build: PASS
- Pages artifact upload: PASS
- GitHub Pages deploy: FAIL (HTTP 404: Pages is not enabled/configured)

The hardening branch has several CI runs; check the latest run at the PR link for the current head. Database-backed acceptance tests remain unexecuted here.

## Not yet verified

1. Migration 0007 has not been applied to a live or local Supabase database in this environment.
2. SQL RLS regression tests have not been executed against PostgreSQL.
3. No production Supabase credentials/project are available here.
4. GitHub Pages must be enabled in repository Settings → Pages.
5. Cloudflare Pages deployment, environment variables and public URL are not verified.
6. Browser E2E, multi-user concurrency, Storage policy tests and backup restore rehearsal remain outstanding.

## Rollout instructions

1. Back up the Supabase test database.
2. Apply migrations 0001 through 0007 in order.
3. Run seed.sql twice and confirm no duplicate seed records.
4. Run supabase/tests/rls_verification.sql with the documented test environment.
5. Test all roles and queue recovery using separate browser profiles.
6. Enable GitHub Pages or configure Cloudflare Pages and verify the deployed URL.
7. Only merge to main when all P0/P1 acceptance gates pass.

Do not apply migration 0007 directly to a production database before validating it on a test project and taking a backup.

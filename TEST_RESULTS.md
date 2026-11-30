# TEST RESULTS — 0CUONG SCORING SYSTEM

**Last verified CI run:** 2026-11-30  
**Run:** https://github.com/0Cuong/h-th-ng-ch-m-i-m/actions/runs/46453850110  
**Commit:** 0fd79a4e6c7c1b9e1b91d2c9d0d9697a8c3b51ca  
**Branch:** hardening/production-readiness

## Verified PASS

### Frontend / static build job

- npm ci
- npm run typecheck
- npm run lint
- npm test
- Build with VITE_BASE_PATH=/
- Build with VITE_BASE_PATH=/h-th-ng-ch-m-i-m/

All steps completed successfully in run 46453850110.

### Supabase local database job

- Start local Supabase stack.
- Reset a clean database and apply migrations 001–014.
- Run seed.sql twice.
- Assert one demo class, five groups, one session, five rubric criteria, one session settings row, one session member, and four shared comment templates.
- Run supabase/tests/rls_verification.sql with psql ON_ERROR_STOP.

All steps completed successfully in run 46453850110.

The SQL regression includes checks for:

- RLS enabled on public tables.
- No broad FOR ALL policies.
- Audit log immutability.
- RPC EXECUTE grants and SECURITY DEFINER search paths in public/private.
- Session state / rubric total constraints.
- Active account and session eligibility.
- Cross-class isolation.
- Disabled account isolation.
- Anti-self-scoring.
- Expected evaluator identity binding.
- Idempotency replay and payload conflict.
- Revision history behavior.
- Session state transition restrictions.
- Transaction rollback behavior.

## Historical failures and fixes

These are retained for traceability and are not the current verified result:

- Run 46453001133 failed on malformed dollar quoting in migration 0007. The trigger body now uses a named dollar quote.
- Run 46453695746 failed on malformed DO block quoting in the SQL test file. The DO blocks were corrected.
- Run 46452427258 failed TypeScript parsing on a malformed formula-injection regex. The regex now uses an unambiguous character class and its tab/BOM cases are tested.
- Earlier database test attempts exposed an RLS recursion issue and a missing schema qualification for pgcrypto digest; these were fixed in migrations 0008–0011.
- Run 46453850110 is the latest fully verified end-to-end CI result currently recorded in this document. Subsequent docs/header-only commits must be checked against the latest Actions run before release.

## Not yet tested / not claimed

- Live Supabase Cloud project migrations and RLS behavior.
- Cross-connection concurrency and real multi-device stress tests.
- Browser E2E with Playwright or equivalent.
- Live GitHub Pages or Cloudflare Pages URL.
- Storage orphan reconciliation under injected failures.
- Backup restore rehearsal.
- Independent penetration test.
- Runtime npm audit classification of all advisories.

Do not treat "not tested" as PASS. Update this file whenever a newer complete CI run or external environment test is available.

# PRODUCTION HARDENING REPORT

**Project:** 0CUONG SCORING SYSTEM  
**Repository:** https://github.com/0Cuong/h-th-ng-ch-m-i-m  
**Branch:** hardening/production-readiness  
**Pull request:** https://github.com/0Cuong/h-th-ng-ch-m-i-m/pull/1 (DRAFT)  
**Baseline main:** 2947b201a023c5ebf230e65feaebfb9ebfe7b385  
**Assessment:** hardening CI PASS for verified commit; live production acceptance still incomplete.

## Executive summary

The hardening branch now contains database migrations 001–014, updated scoring permission checks, owner-bound offline submission, stable ballot idempotency, RLS recursion guards, private authorization helpers, export formula-injection protection, seed idempotency checks, and expanded CI regression tests.

Verified GitHub Actions run:

- [Run 46453850110](https://github.com/0Cuong/h-th-ng-ch-m-i-m/actions/runs/46453850110)
- Verified commit: 0fd79a4e6c7c1b9e1b91d2c9d0d9697a8c3b51ca
- Database job: PASS — clean local Supabase, migrations 001–014, seed twice, RLS/integrity regression.
- Verify job: PASS — npm ci, TypeScript, ESLint, unit tests, Cloudflare base path build, GitHub Pages base path build.
- Pages deploy job: skipped for PR, as intended.

After that verified commit, the branch received documentation/seed-header updates. CI for the latest head must be read from the PR before claiming the latest commit has been re-verified.

## Changes delivered

### Database and security

- Session starts DRAFT-only; rubric/settings requirements enforced before OPEN/PUBLISHED.
- Server-side submit validates active identity, session state, evaluator eligibility, target group, rubric, score range/increment, and computes total score.
- Stable idempotency and payload-hash handling; key replay cannot disclose another evaluator's data or alter an existing different payload.
- Transaction locks serialize submit with session transition and group reassignment.
- Revision history and void/correction auditing preserve previous scoring state.
- State machine restricts backward/terminal transitions and records exceptional reopen paths.
- RLS policy recursion fixed through separated membership/visibility helpers.
- SECURITY DEFINER helpers moved to a non-exposed private schema with restricted grants and pinned search paths; public wrappers are invoker-only.
- A database capability RPC decides whether the current user may submit; frontend no longer infers authorization from partial member lists.
- Realtime now observes session-member assignment changes.
- Seed script is ordered and tested for idempotency.
- RLS regression checks role isolation, disabled users, anti-self-scoring, RPC grants, immutable audit logs, and security-definer search paths.

### Frontend and offline recovery

- Auth states distinguish profile failure, disabled accounts and expired sessions.
- Pending submissions include the original owner identity.
- Queue sync supplies the original owner as expected evaluator and database RPC compares it with auth.uid().
- Draft stores a stable idempotency key and payload fingerprint before network submission.
- Timeout/retry reuses the same key.
- Queue state and recovery logic retain failed/conflict items rather than silently deleting them.
- Submit eligibility is queried from PostgreSQL and refreshed on membership Realtime events.
- CSV export guards whitespace/BOM-prefixed spreadsheet formulas.

### CI / documentation

- SQL regression runs with psql --set ON_ERROR_STOP=1 so multi-statement SQL is executed correctly.
- CI applies migrations to a clean local Supabase database.
- CI executes seed.sql twice and asserts stable counts.
- CI runs role-based RLS/integrity regression.
- SETUP_SUPABASE.md describes all 14 migrations, key handling, seed and safe rollout.
- PRODUCTION_AUDIT.md lists verified evidence, open gates and the current NO-GO decision.

## Remaining blockers — do not skip

1. **Live Supabase test project:** apply migrations to a separate Supabase Cloud test project, inspect migration history, and run the regression suite against it. CI local Docker does not prove remote project compatibility or current project state.
2. **Concurrency:** add two independent PostgreSQL connections/browser sessions for submit-vs-lock, submit-vs-void, two-device duplicate key, and payload-conflict races.
3. **Browser E2E:** exercise admin setup, evaluator login, scoring, realtime refresh, logout/account switch, offline queue, recovery, and export using separate browser contexts.
4. **Storage reconciliation:** test failed object upload/metadata insert and deletion; add a managed orphan cleanup/reconciliation process.
5. **Deployment:** GitHub Pages previously returned HTTP 404 because Pages was not enabled/configured. Enable it in repository Settings → Pages, or verify a live Cloudflare Pages deployment URL.
6. **Backup/restore:** complete a backup and restore rehearsal in the test project; validate both data and migration state.
7. **Dependency audit:** npm install logs reported four moderate advisories. Run and classify npm audit; update affected dependencies safely and record whether each finding affects production runtime or development tooling.

## Current verdict

- Source hardening: materially improved.
- Verified local CI: PASS on run 46453850110.
- Live cloud deployment: not verified.
- Production: **NO-GO** until the remaining acceptance gates are completed.
- Merge: keep PR #1 in draft until review and external environment verification.

Never copy a Supabase service_role key or database password into a VITE_* variable or frontend bundle.

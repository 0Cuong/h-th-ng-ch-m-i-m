# PRODUCTION HARDENING REPORT

**Project:** 0CUONG SCORING SYSTEM  
**Repository:** https://github.com/0Cuong/h-th-ng-ch-m-i-m  
**Branch:** `hardening/production-readiness`  
**Pull request:** https://github.com/0Cuong/h-th-ng-ch-m-i-m/pull/1 (DRAFT)  
**Supabase project:** `he thong cham diem luong van can` / `uiygresfbjlrytrhkcgi`  
**Assessment:** Live Supabase migrations 001–016 applied; production onboarding/deployment gates remain open.

## 1. Live Supabase connection

The connected Cloud project was verified as ACTIVE_HEALTHY in Singapore (`ap-southeast-1`).

- Project URL: `https://uiygresfbjlrytrhkcgi.supabase.co`
- Frontend branch `.env.production` contains the project's URL and Publishable key.
- No service-role key, Supabase secret key, database password or access token is placed in frontend configuration.
- Supabase migration history confirms all migrations 001–016 are applied.
- The Git migration filenames were aligned to the versions actually recorded by Supabase Cloud, so future CLI migration checks will not see duplicate pending versions.

### Live database verification

Confirmed using SQL against the Cloud project:

- 16 public tables; RLS enabled on every table.
- `ballot_idempotency_keys` and `ballot_revision_history` exist.
- Authenticated cannot SELECT either internal history table.
- Old five-argument `submit_ballot_tx` is not executable by authenticated; six-argument expected-evaluator wrapper is executable.
- `can_submit_session_ballot` exists.
- Authorization helpers exist in `private`, with public invoker wrappers.
- `private.guard_attachment_scope()` exists.
- No project data was overwritten.

Current row counts at verification time:

| Data | Rows |
|---|---:|
| auth.users | 0 |
| profiles | 0 |
| classes | 0 |
| scoring_sessions | 0 |
| ballots | 0 |

The database is connected and schema-ready, but has no registered user, Super Admin, class, scoring session, or ballot yet.

## 2. Applied database migrations

| Migration | Cloud version |
|---|---|
| 001 initial_schema | `202611300001` |
| 002 rpc_and_triggers | `202611300002` |
| 003 rls_policies | `202611300003` |
| 004 storage | `202611300004` |
| 005 production_hardening_enum | `202611300005` |
| 006 production_hardening | `202611300006` |
| 007 production_integrity_guards | `20261130163429` |
| 008 rls_recursion_fix | `20261130163839` |
| 009 ballot_expected_evaluator | `20261130164007` |
| 010 rls_policy_recursion_guards | `20261130164012` |
| 011 qualify_pgcrypto_digest | `20261130164019` |
| 012 authoritative_scoring_capability | `20261130164026` |
| 013 realtime_session_members | `20261130164032` |
| 014 private_authorization_helpers | `20261130164038` |
| 015 attachment_scope_guard | `20261130164045` |
| 016 disabled_account_destructive_guards | `20261130164052` |

Migrations 009–016 were applied in order, and each resulting version was read back from Supabase migration history.

## 3. CI evidence

Verified GitHub Actions run: [46463916405](https://github.com/0Cuong/h-th-ng-ch-m-i-m/actions/runs/46463916405)  
Verified commit: `ffb8df444b1329402495b62d0d258931d185553d`

- npm ci and dependency audit: PASS
- TypeScript: PASS
- ESLint: PASS
- Unit tests: PASS
- Cloudflare build base `/`: PASS
- GitHub Pages build base `/h-th-ng-ch-m-i-m/`: PASS
- Supabase local migrations 001–016: PASS
- Seed executed twice with stable counts: PASS
- Adversarial RLS/integrity regression: PASS
- Independent-connection concurrency regression: PASS
- PR Pages deployment: skipped, as intended

After this verified commit, migration filenames were aligned with live Cloud versions and documentation/seed header were updated. CI for the new head must pass before merge; do not treat run 46463916405 as proof of those later documentation/rename commits.

## 4. Hardening changes in source

- Session creation is DRAFT-only; rubric/settings are checked before opening/publishing.
- Ballot idempotency persists across revisions, including immutable revision snapshots.
- Submit, void, class/group changes and expected evaluator identity are checked server-side.
- Concurrent requests for the same evaluator/session/group are serialized.
- RLS recursion paths have been split and private authorization helpers moved out of the exposed API schema.
- Session scoring capability is decided by a server RPC and refreshed through membership Realtime.
- Attachment scope checks validate class/session/group and the Storage object path.
- Disabled accounts are restricted from destructive class/attachment/Storage actions.
- Offline queue is owner-bound, stable-keyed, recoverable and bounded-retry.
- Seed is idempotent and CI runs it twice.
- CSV export guards spreadsheet formula injection.

## 5. Supabase Advisor findings after migration 016

The latest Advisor run reported:

- 8 performance warnings: auth/RLS initialization calls are re-evaluated per row in selected policies. Optimize with scalar subqueries such as `(select auth.uid())` / equivalent safe wrappers, then re-check query plans.
- 10 warnings for authenticated execution of SECURITY DEFINER RPCs. These are intended public business RPCs (create class/session, submit, import, transition, etc.), not the private authorization helpers. Keep only the required authenticated grants and retain server-side authorization/input checks on every RPC.
- 2 INFO findings for RLS-enabled tables without client SELECT policies: `ballot_idempotency_keys` and `ballot_revision_history`. This is intentionally fail-closed; authenticated cannot read these tables. Do not add policies merely to silence the linter.

The warnings have been recorded, not hidden. A function-by-function grant/security review and RLS performance cleanup remain follow-up work.

## 6. Remaining production blockers

1. **First user and Super Admin:** the Cloud project currently has zero Auth users. Register the intended first account, then bootstrap exactly that email through `supabase/bootstrap_super_admin.sql`. Do not guess or fabricate the email.
2. **Live hosting:** GitHub Pages previously returned HTTP 404 because Pages was not enabled/configured. Enable it in repository Settings → Pages, or set up and verify a Cloudflare Pages deployment URL. PR workflow correctly skips deployment.
3. **Auth redirect configuration:** set Supabase Site URL and allowed redirect URLs only after the production domain is known; test real signup/login/logout.
4. **Browser E2E:** test two separate user/browser contexts for admin assignment, scoring, Realtime, account switch, offline recovery and exports.
5. **Storage E2E/reconciliation:** test real upload/download/delete and managed orphan-file recovery.
6. **Backup/restore:** rehearse backup restoration in a separate test project and verify migration/data integrity.
7. **Advisor cleanup:** optimize the 8 RLS initplan warnings and review the 10 intentionally callable SECURITY DEFINER RPCs with a function-level permission matrix.

## 7. Current decision

- Supabase live schema: **connected; migrations 001–016 applied**.
- Frontend configuration on hardening branch: **configured to the correct project using Publishable key**.
- Live website deployment: **not verified**.
- First login/Super Admin: **not set up**.
- Seed: **not run on Cloud** (intentionally; no active profile exists).
- Production: **NO-GO** until onboarding, deployment, E2E, backup/restore and advisor follow-ups pass.
- PR #1 remains **DRAFT**; `main` has not been modified.

Never put a Supabase service-role/secret key or database password in a frontend bundle or `VITE_*` variable.

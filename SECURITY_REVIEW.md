# SECURITY REVIEW — Dependency advisories

**Reviewed:** 2026-11-30  
**Branch:** hardening/production-readiness  
**Dependency state:** package-lock resolves vite-plugin-pwa 2.0.0 and workbox-build 7.4.1.

## Current npm audit result

Latest fully verified audit step on run 46455316650 reported:

- info: 0
- low: 0
- moderate: 4
- high: 0
- critical: 0

The package-level entries are `glob`, `minimatch`, `workbox-build`, and `vite-plugin-pwa`. These are not four independent vulnerability classes: the latter two are affected through the Workbox dependency chain.

### Root advisories

1. **GHSA-3g3m-2fjr-6pw4 — glob**
   - Affected range reported by the upstream Workbox investigation: `>=9.0.0 <=14.0.1`.
   - Patched release: `14.0.2` or later.
   - Current lockfile resolves `glob@11.1.0`.
2. **GHSA-g3hv-75wg-m249 — minimatch**
   - Affected range reported upstream: `<11.0.1`.
   - Patched release: `11.0.1` or later.
   - The lockfile contains vulnerable nested copies in the Workbox/filelist dependency paths; the root copy being patched does not prove every nested path is patched.

The upstream Workbox issue documents that `workbox-build@7.4.1` constrains glob to `^11.0.1`, so a normal semver resolution cannot select the patched glob major. It also documents the separate EJS/Jake/filelist minimatch path. See:

- https://github.com/GoogleChrome/workbox/issues/3599
- https://github.com/advisories/GHSA-3g3m-2fjr-6pw4
- https://github.com/advisories/GHSA-g3hv-75wg-m249

## Impact assessment for this repository

- `vite-plugin-pwa` is imported by `vite.config.ts`, not by browser application modules.
- `workbox-build`, `glob`, and `minimatch` are used in the build-time service-worker generation/dependency graph.
- They are not intended to be included as runtime dependencies in `dist/` or downloaded into the browser service worker.
- The current PWA Workbox configuration uses repository-controlled static asset patterns; it does not accept glob patterns from scoring users.
- The observed advisory classes are moderate resource exhaustion / path-pattern processing issues. The practical exposure is therefore principally on developer/CI build machines and would require adversarial build inputs or a compromised build context; it is not the same as a public runtime endpoint accepting arbitrary user glob patterns.

This is a bounded build-chain risk, **not a claim that the advisories are harmless**.

## Why no blind override or downgrade was applied

- `npm audit fix` proposes `vite-plugin-pwa@1.1.0`, a major-version change relative to the current `^2.0.0` requirement. The repository uses Vite 8 and PWA plugin 2.0.0; blindly applying the suggested downgrade is not an acceptable security fix without compatibility testing.
- Forcing `minimatch@11` into all transitive paths can break consumers that expect older minimatch APIs or behavior.
- The upstream Workbox issue explicitly records unresolved EJS/Jake/filelist/Rollup paths and the need for supported dependency-range updates. A partial override can make `npm audit` look cleaner while breaking Workbox manifest generation.
- No `--force` downgrade or broad transitive override has been applied.

## CI enforcement

The GitHub Actions audit step:

- reports severity counts and advisory metadata;
- fails on any high or critical finding;
- accepts only the two reviewed GHSA identifiers listed above;
- fails when a new, unreviewed advisory identifier appears;
- keeps the advisory visible in CI logs instead of suppressing the audit.

This allowlist is temporary and must be removed as soon as a compatible upstream PWA/Workbox release resolves both dependency paths.

## Closure criteria

Remove this accepted risk only after all of these pass:

1. A released, Vite 8-compatible PWA/Workbox dependency tree resolves `glob >=14.0.2` and every `minimatch >=11.0.1` copy, or removes the vulnerable dependencies.
2. `npm audit` reports zero advisories for the full lockfile.
3. `npm ci` passes from a clean cache.
4. PWA build passes on Linux and the generated precache manifest is inspected for required JS/CSS/HTML/font/assets.
5. Cloudflare and GitHub Pages builds pass.
6. Browser PWA offline/update regression passes.

**Current status:** DOCUMENTED / TEMPORARILY ACCEPTED BUILD-TIME RISK. Not a production runtime vulnerability claim; not marked fully remediated.

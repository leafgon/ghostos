# GhostOS Runtime Migration ADR — Data-Triggered Execution Rollout

- Date: 2026-12-13
- Status: Active (phased execution)
- Owner: GhostOS runtime maintainers
- Scope: `node:leafloopyspell` first, then `leafspell`, `leafscreenio`, and interactive `leafelement:*` adapters

## Context

GhostOS runtime is currently hybrid: policy-driver infrastructure exists, but several hot paths still rely on legacy control-driven execution. This migration moves eligible targets to data-triggered runtime policy incrementally while preserving explicit rollback and compatibility.

Key baseline references:

- Legacy driver entrypoint: `src/api/parser/leaf.js` (`driveDataflowByCtrlflow`)
- Policy driver entrypoint: `src/api/parser/runtime/policyExecution.js` (`driveNodeByRuntimePolicy` / `resolveRuntimeExecutionPolicy`)
- Runtime flag resolution: `src/api/parser/runtime/runtimeOptions.js`
- Loopy runtime under migration: `src/api/parser/nodelogic/abstraction/leafloopyspell.js`

## Decision

Adopt a gated migration sequence with explicit independent tech-lead approval at each phase gate.

### Phase plan

1. **PR1 (contract lock, no behavior change)**
   - Lock current `leafloopyspell` behavior via tests.
   - Capture baseline replay evidence.
2. **PR2 (flagged behavior)**
   - Add policy-gated behavior for `node:leafloopyspell` via `dataTriggeredTargets`.
   - Keep legacy fallback explicit and validated.
3. **PR3**
   - Migrate `leafspell` and `leafscreenio` hot paths.
4. **PR4**
   - Migrate interactive adapters: `leafelement:html`, `leafelement:editor`, `leafelement:prompt`, `leafelement:form`, `leafelement:media`.

## Gate policy

- Gate #1: PR1 tests/contracts only
- Gate #2: PR2 loopyspell policy path + parity evidence
- Gate #3: PR3 compatibility + rollout safety
- Gate #4: PR4 UI interaction stability and no replay regressions

No merge for a gate until explicit independent reviewer comment confirms approval.

## Acceptance criteria (per migrated target)

- Data events emit downstream in-order during loop/runtime operation.
- Control/config-only ticks do not replay stale dataplane output.
- `await`/`forever` timeout exits are deterministic and independent.
- Legacy fallback remains functional via runtime options.

## Validation command set

- `npx vitest run src/api/parser/nodelogic/abstraction/leafloopyspell.forever.browser.test.js src/api/parser/nodelogic/abstraction/leafloopyspell.browser.test.js`
- `npm run test:test3-loopy-ui-local`
- `npx prettier --check <touched-files>`
- `npx eslint <touched-files>`
- `npm run typecheck`

## Rollout and rollback

### Rollout

- Use runtime target keys (`node:*`, `leafelement:*`) for scoped adoption.
- Enable policy mode only for targeted nodes during each gate.
- Keep parity evidence attached to each PR.

### Rollback

- Remove target from `featureFlags.dataTriggeredTargets`, or
- set `featureFlags.defaultTriggerMode` to `"legacy"`.

## Risks

- Mixed-mode semantics during phased rollout can hide stale replay behavior.
- Mis-scoped flags can broaden behavior changes beyond intended target.

Mitigations:

- Target-scoped flags only
- parity tests + replay evidence
- independent gate reviews

## Links

- Gate checklist and matrix templates: `docs/runtime-migration/gate-review-templates.md`

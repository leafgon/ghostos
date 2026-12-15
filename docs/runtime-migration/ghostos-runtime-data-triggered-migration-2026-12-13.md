# GhostOS Runtime ADR — Full Data-Driven Runtime Conversion

- Date: 2026-12-13
- Last updated: 2026-12-15
- Status: Active (expanded from phased rollout to full conversion)
- Owner: GhostOS runtime maintainers
- Scope: runtime execution semantics across `node:*` and `leafelement:*` targets
- Related docs:
  - `docs/runtime-migration/leafspell-first-input-runtime-resolution-challenge-2026-12-14.md`
  - `docs/runtime-migration/gate-review-templates.md`
  - `docs/ghostos-rearchitecturing-note.md`

## Context

GhostOS has been running in hybrid mode:

- policy-driven execution exists (`resolveRuntimeExecutionPolicy`, target-scoped flags),
- legacy control-driven execution remains in core bridge paths,
- migration Gates #1–#4 moved approved targets to policy/data-triggered behavior with fallback.

That phased migration reduced replay regressions, but user reports and local replay harness evidence show a class of first-event race conditions still appears under refresh/cold-start timing unless bridge semantics are explicitly data-first.

Representative symptom class:

- first input can be dropped or deferred when control signal arrives before first dataplane value,
- downstream appears to require a second user input before first visible output.

Root cause class:

- mixed control/data triggering semantics in shared bridge logic (`driveDataflowByCtrlflow`) create ambiguous first-event ordering behavior across nodes.

## Decision

Adopt **full data-driven runtime execution semantics** as the architectural target, while preserving explicit compatibility toggles during migration.

### Runtime execution contract (target state)

1. Dataplane input is the only execution trigger for data-driven targets.
2. Control stream is lifecycle metadata only (trace, cancellation, coordination), not dataplane trigger.
3. Control-only/config-only ticks must not replay stale dataplane output for data-driven targets.
4. Timeout/retry behavior must be explicit and deterministic (timer-driven policy), independent of incidental control ticks.
5. Multi-input synchronization semantics (fan-in/fan-out, chronos) must be explicit policy behavior, not emergent replay behavior.

### Compatibility contract (during migration)

- Legacy behavior remains selectable with runtime options:
  - `featureFlags.defaultTriggerMode: "legacy"`
  - `featureFlags.dataTriggeredTargets: [...]`
- Rollout continues by runtime target keys (`node:*`, `leafelement:*`) to limit blast radius.
- Compatibility is preserved until full-conversion gates are approved and default switch is explicitly authorized.

## Current baseline (as of 2026-12-15)

- Gate #1–#4 migration work is in place for approved targets.
- The first-input-on-refresh issue class is now tracked as a shared bridge semantics issue, not only a per-node spell-resolution issue.
- Runtime bridge hardening introduced deterministic first-pair behavior for single-input control-before-data bootstrap while preserving legacy replay after bootstrap.

## Conversion plan (full data-driven)

### Slice A — Contract hardening and invariants

- Lock explicit runtime invariants in tests:
  - first input after refresh/cold-start resolves on first send,
  - control-only ticks do not produce dataplane replay for data-driven targets,
  - legacy replay remains available behind legacy mode.
- Add matrix rows for:
  - control-before-data,
  - data-before-control,
  - repeated control-only ticks,
  - first-event cross-app spell imports.

### Slice B — Shared bridge normalization

- Normalize shared bridge behavior in `src/api/parser/leaf.js` to:
  - stage first control until first data (bootstrap),
  - pair deterministically,
  - prevent first-event loss without forcing policy changes on legacy targets.
- Keep naming compatibility (`driveDataflowByCtrlflow`) while standardizing alias usage (`driveNodeExecution`) in forward-facing docs and new call sites.

### Slice C — Node family migration completion

- Migrate remaining hot paths and adapter internals to explicit data-triggered semantics:
  - `node:leafspell`
  - `node:leafscreenio`
  - `node:leafloopyspell`
  - interactive `leafelement:*` adapters (`html`, `editor`, `prompt`, `form`, `media`)
- Remove implicit control-trigger assumptions from per-node internals.

### Slice D — Complex synchronization coverage

- Add/expand deterministic coverage for:
  - fan-in/fan-out synchronization,
  - chronos-involved synchronization,
  - cross-app `leafgraph` imported spell resolution timing,
  - loopy `await`/`forever` timeout behavior including timeout reset on dataplane activity.

### Slice E — Default mode switch

- After all parity gates pass:
  - switch default runtime mode to policy/data-driven for eligible targets,
  - retain explicit opt-out path for legacy-critical targets during deprecation window.

### Slice F — Legacy reduction and deprecation

- Reduce legacy-only replay pathways once no approved workloads depend on them.
- Keep rollback switches until retirement criteria are explicitly approved.

## Approval gates for full conversion

- Gate #5: Shared bridge contract hardening (first-event and replay invariants).
- Gate #6: Node/adaptor family parity under target-scoped data-driven mode.
- Gate #7: Complex sync matrix parity (fan-in/fan-out/chronos/cross-app).
- Gate #8: Default mode switch readiness and rollback rehearsal evidence.

No gate closes without explicit independent reviewer approval comment.

## Acceptance criteria (full conversion DoD)

- First dataplane input resolves on first attempt after refresh/cold-start.
- Data events emit downstream in-order during runtime/loop operation.
- Control/config-only ticks do not replay stale dataplane output for data-driven targets.
- `await`/`forever` timeout exits are deterministic and independent.
- Loopy timeout reset behavior follows dataplane activity contract.
- Cross-app imported spell paths resolve first-event correctness.
- Legacy fallback remains functional via runtime options until deprecation approval.

## Validation matrix and commands

Targeted validation:

- `npx vitest run src/api/parser/nodelogic/abstraction/leafloopyspell.forever.browser.test.js src/api/parser/nodelogic/abstraction/leafloopyspell.browser.test.js`
- `npx vitest run src/api/parser/nodelogic/abstraction/leafspell.browser.test.js src/api/parser/leafgraph-runtime.browser.test.js`
- `npm run test:test3-loopy-ui-local`

Quality gates:

- `npx prettier --check <touched-files>`
- `npx eslint <touched-files>`
- `npm run typecheck`

Runtime evidence expectations:

- local replay harness evidence for first-event scenarios,
- joker-runtime/browser-refresh spot-check on representative spelldefs,
- gate-close checklist and explicit reviewer approval note.

## Rollout and rollback

### Rollout

- Roll out by target keys only.
- Keep diffs slice-scoped and reversible.
- Attach parity evidence per gate.

### Rollback

Immediate rollback options:

- remove target from `featureFlags.dataTriggeredTargets`, or
- set `featureFlags.defaultTriggerMode` to `"legacy"`.

## Risks and mitigations

- Risk: mixed-mode semantics during migration hide replay defects.
  - Mitigation: strict target scoping, parity tests, staged approvals.
- Risk: broad bridge changes break legacy workflows.
  - Mitigation: compatibility contract, legacy fallback tests, gated default switch.
- Risk: synchronization regressions in complex graph topologies.
  - Mitigation: explicit complex sync matrix (fan-in/fan-out/chronos/cross-app).

## Review artifacts required per gate

- PR summary and rollback note,
- test matrix with pass/fail evidence,
- runtime replay evidence for first-event scenarios,
- explicit independent reviewer approval comment:
  - `Approved Gate #<N>`

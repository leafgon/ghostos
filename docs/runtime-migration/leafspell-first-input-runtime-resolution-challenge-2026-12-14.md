# GhostOS Runtime ADR — `leafspell` First-Input Resolution Challenge

- Date: 2026-12-14
- Last updated: 2026-12-15
- Status: Active (containment fix shipped; tracked under full conversion ADR)
- Owner: GhostOS runtime maintainers
- Related scope: Gate #4 runtime migration stability (`node:leafspell`, generic runtime spell path)
- Related ADR: `docs/runtime-migration/ghostos-runtime-data-triggered-migration-2026-12-13.md`

## Context

During dataflow-driven runtime rollout, downstream users reported that the first dataplane input for runtime-dispatched spell execution sometimes produced no result until a second input arrived.

Observed user-facing symptom:

- `breezyforest/tests` and `breezyforest/test3` joker-style runs showed first input unresolved on generic runtime spell invocation in some sessions.

Primary code path:

- `src/api/parser/nodelogic/abstraction/leafspell.js`
  - generic spell route (`spellname === "{*}"`)
  - runtime resolution via `lookupLEAFNodeMethods(spell_nodeuuid)`

## Challenge

This bug is not a simple null-guard issue. It is a timing and lifecycle race across multiple async boundaries:

1. first data-trigger enters generic spell routing
2. runtime target spell definition is looked up dynamically
3. stream wiring for spell input/output/control is established

In certain first-trigger timings, runtime lookup can transiently resolve `undefined` before the same spell is available moments later. Immediate fallback to error on that first `undefined` causes first-input drop behavior.

## Why this is nontrivial

- Runtime path spans legacy-compatible relay behavior and policy-triggered execution semantics.
- Stream ordering and subscription timing are sensitive to first-event sequencing.
- Broad refactors in this area can regress replay semantics, downstream ordering, or legacy compatibility.
- A full state-machine refactor (`loading/ready/failed`) is safer long-term but higher-risk for current gate timeline.

## Decision (this PR)

Apply a scoped containment fix for generic runtime spell resolution:

- On first unresolved `lookupLEAFNodeMethods(...)`, retry once in the same trigger before emitting fallback.
- Preserve fallback behavior if still unresolved after retry.
- Preserve target-scoped rollout and existing rollback controls.

This limits blast radius while addressing the first-input drop symptom.

## Validation evidence

- Added regression test covering unresolved-first-lookup then resolved-on-retry for generic runtime spell path.
- Targeted suites pass:
  - `src/api/parser/nodelogic/abstraction/leafspell.browser.test.js`
  - `src/api/parser/drive-dataflow.browser.test.js`
  - `src/api/parser/leafgraph-runtime.browser.test.js`
- Local replay evidence passes against `breezyforest/test3` graph snapshot for both `await` and `forever` loop labels with in-order output (`click-a`, `click-b`, `click-c`).

## Consequences

### Positive

- First-trigger generic runtime spell invocation no longer fails fast on transient unresolved state.
- Existing fallback remains intact for true unresolved/error cases.
- Minimal code delta reduces risk during active migration gates.

### Tradeoffs

- Retry-before-fallback is a tactical containment, not final architecture.
- Underlying lifecycle ambiguity remains and should be explicitly modeled.

## Follow-up plan

Track and implement architectural hardening under the full conversion ADR:

1. Introduce explicit runtime spell lifecycle state (`loading`, `ready`, `failed`).
2. Queue bounded first input until resolution settles.
3. Consolidate control/data relay ordering to remove timer-sensitive patterns.
4. Extend complex sync/fan-in/fan-out/chronos matrix for first-event guarantees.

## Rollback

- Revert this PR commit in `leafspell.js`, or
- keep legacy trigger mode via runtime flags (`defaultTriggerMode: "legacy"`) for impacted targets until follow-up lands.

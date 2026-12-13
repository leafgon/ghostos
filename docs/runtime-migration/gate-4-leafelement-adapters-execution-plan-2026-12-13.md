# Gate #4 Execution Plan — Interactive `leafelement:*` Adapters

- Date: 2026-12-13
- Status: Draft (implementation kickoff)
- Gate: #4
- Linked issues: #169, #171
- Expected base branch: `pr3/leafspell-leafscreenio-policy-gate`

## Scope

Policy-gated migration targets:

- `leafelement:html`
- `leafelement:editor`
- `leafelement:prompt`
- `leafelement:form`
- `leafelement:media`

## Constraints

- Keep target scoping exact to adapter runtime keys.
- Preserve legacy fallback behavior when target is not opted into `dataTriggeredTargets`.
- Keep diffs small and adapter-scoped.
- Do not broaden runtime behavior outside Gate #4 adapter set.

## Execution slices

1. Add/lock tests first per adapter (policy-on + legacy-fallback).
2. Implement policy-gated path for adapter (data-triggered control gating).
3. Validate parity/replay matrix evidence.
4. Repeat for next adapter.

Recommended commit slicing:

- Slice A: `html` + tests
- Slice B: `editor` + tests
- Slice C: `prompt` + tests
- Slice D: `form` + tests
- Slice E: `media` + tests
- Slice F: docs/matrix updates + final parity report

## Adapter evidence matrix template

| Adapter              | Legacy baseline | Policy mode  | Result                          |
| -------------------- | --------------- | ------------ | ------------------------------- |
| `leafelement:html`   | `<observed>`    | `<observed>` | `<parity or deliberate change>` |
| `leafelement:editor` | `<observed>`    | `<observed>` | `<parity or deliberate change>` |
| `leafelement:prompt` | `<observed>`    | `<observed>` | `<parity or deliberate change>` |
| `leafelement:form`   | `<observed>`    | `<observed>` | `<parity or deliberate change>` |
| `leafelement:media`  | `<observed>`    | `<observed>` | `<parity or deliberate change>` |

## Minimum validation commands

- `npx vitest run src/api/parser/runtime/uiBridgeWorkflow.browser.test.js`
- `npx vitest run src/api/parser/nodelogic/abstraction/leafloopyspell.forever.browser.test.js src/api/parser/nodelogic/abstraction/leafloopyspell.browser.test.js`
- `npm run test:test3-loopy-ui-local`
- `npx prettier --check <touched-files>`
- `npx eslint <touched-files>`
- `npm run typecheck`

## Rollback

- Remove impacted `leafelement:*` targets from `featureFlags.dataTriggeredTargets`, or
- set `featureFlags.defaultTriggerMode` to `legacy`.

## Gate close criteria

- [ ] Policy-gated adapters implemented and target-scoped.
- [ ] Replay-regression evidence attached for each adapter.
- [ ] Validation command output attached.
- [ ] Rollback path documented in PR.
- [ ] Independent reviewer comment: **Approved Gate #4**.

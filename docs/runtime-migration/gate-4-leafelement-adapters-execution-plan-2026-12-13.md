# Gate #4 Execution Plan — Interactive `leafelement:*` Adapters

- Date: 2026-12-13
- Status: In review (implementation slices A+B+C+D+E complete; awaiting independent approval)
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

## Implementation status

- Slice A (`leafelement:html`): complete (`93a5bf6`)
- Slice B (`leafelement:editor`): complete (`d08639f`)
- Slice C (`leafelement:prompt`): complete (`baf70cf`)
- Slice D (`leafelement:form`): complete (`a02a91a`)
- Slice E (`leafelement:media`): complete (`d582afc`)

## Adapter evidence matrix (observed)

| Adapter              | Legacy baseline                     | Policy mode                               | Result                                       |
| -------------------- | ----------------------------------- | ----------------------------------------- | -------------------------------------------- |
| `leafelement:html`   | control ticks replay last dataplane | control/config-only ticks suppress replay | deliberate policy-mode change; fallback kept |
| `leafelement:editor` | control ticks replay last dataplane | control/config-only ticks suppress replay | deliberate policy-mode change; fallback kept |
| `leafelement:prompt` | control ticks replay last dataplane | control/config-only ticks suppress replay | deliberate policy-mode change; fallback kept |
| `leafelement:form`   | control ticks replay last dataplane | control/config-only ticks suppress replay | deliberate policy-mode change; fallback kept |
| `leafelement:media`  | control ticks replay last dataplane | control/config-only ticks suppress replay | deliberate policy-mode change; fallback kept |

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

- [x] Policy-gated adapters implemented and target-scoped.
- [x] Replay-regression evidence attached for each adapter.
- [x] Validation command output attached.
- [x] Rollback path documented in PR.
- [ ] Independent reviewer comment: **Approved Gate #4**.

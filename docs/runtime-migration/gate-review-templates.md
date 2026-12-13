# Runtime Migration Gate Templates

Use these templates for PR descriptions, issue updates, and independent review comments during the GhostOS runtime migration.

## Parity Evidence Matrix Template

| Scenario                            | Legacy flag OFF (baseline) | Policy flag ON (target) | Result                          |
| ----------------------------------- | -------------------------- | ----------------------- | ------------------------------- |
| bypass dataplane behavior           | `<observed>`               | `<observed>`            | `<parity or deliberate change>` |
| await timeout determinism           | `<observed>`               | `<observed>`            | `<parity or deliberate change>` |
| forever timeout determinism         | `<observed>`               | `<observed>`            | `<parity or deliberate change>` |
| control-only replay suppression     | `<observed>`               | `<observed>`            | `<parity or deliberate change>` |
| downstream elementio emission order | `<observed>`               | `<observed>`            | `<parity or deliberate change>` |

## Gate Reviewer Checklist Template

- [ ] Scope is limited to the declared gate.
- [ ] Target gating is correct (`node:*` / `leafelement:*` key is exact).
- [ ] Legacy fallback path is functional.
- [ ] Deterministic timeout semantics are preserved (`await` / `forever`).
- [ ] Control/config-only tick replay behavior matches gate expectation.
- [ ] Validation command results are attached and reproducible.
- [ ] Rollback path is explicit.

## Deliberate Change Justification Template

### Deliberate change

**What changes**

`<describe exact behavior delta>`

**Why this is intentional**

`<map to acceptance criteria and migration objective>`

**Safety and compatibility**

- Scope is target-gated to `<runtimeTargetKey>`.
- Legacy fallback remains available.

**Rollback**

- remove `<runtimeTargetKey>` from `dataTriggeredTargets`, or
- set `defaultTriggerMode: "legacy"`.

## Gate Approval Snippet

- [ ] **Approved Gate #<N>**
- [ ] Changes requested

Reviewer notes:

`<blocking findings or explicit approval rationale>`

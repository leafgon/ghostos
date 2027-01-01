# Loopyspell runtime

A `leafloopyspell` subscribes to its wired data inputs. With an unlabeled lambda dataflow graph, it emits that graph's data events as they arrive. Control ticks alone do not replay previous data. Without a `bypass` label, each inport data event executes `_default` synchronously and emits the `_default` output downstream. With `bypass`, each inport data event is emitted downstream immediately while `_default` runs asynchronously as fire-and-forget; `_default` output does not affect the main downstream dataflow. When no iteration labels are present (`iterate:*`, `forever:*`, `await:*`, or numeric loop labels), loopyspell does not normalize either inport or outport data into crate form.

An `await` or `forever` label keeps the upstream subscription open while the loop runs. Data handling remains the same as normal loopyspell mode (including bypass behavior), while termination differs: `forever` stops only when the incoming-data idle interval elapses; `await` stops when either the await condition returns true or the same idle interval elapses. The timeout window is reset by incoming data. A wired upstream source is also unsubscribed when no unlabeled lambda graph is present. When an await/forever loop terminates, loopyspell emits one final crate carrying a `termination` bottle (`mode: "await"` or `"forever"`, plus `reason` and `timeoutMs`) and the final data wrapped in crate form.

Self iteration is enabled only when a lambda-connected `iterate:<count>` label and an unlabeled lambda dataflow graph are both present. The count must be a positive integer of at most 10,000. The loopy node now consumes up to `count` upstream data events, one event per iteration. Each event is normalized to a crate before the `_default` lambda executes. If a single bottle arrives (not a crate), it is wrapped into a crate first. Any bottle missing `_label.tag` is tagged as `unknown-origin`.

After each iteration, the lambda result is bottled as `feedback` with `_label.tag` set to the loopy node UUID. On iterations after the first, that prior `feedback` bottle is injected into the next input crate before `_default` runs. Only the final (nth) iteration emits downstream. That final downstream emission is normalized into a crate form; non-crate outputs are wrapped into an `output` bottle tagged with the loopy node UUID. When the loop termination condition is reached, the emitted crate also includes a `termination` bottle describing how the loop ended (for iterate mode: `mode: "iterate"` and `reason: "iterate-count-reached"`). After that final emission, the loopy node unsubscribes from upstream data and ignores further inport events.

For live `breezyforest/tests` replay, run `npm run test:loopy-iterate-local`. The exact returned payload depends on the graph currently stored in `breezyforest/tests`, including iterate labels and crate wiring. The UI replay harness is `npm run test:test3-loopy-ui-local`; see its CLI options for `test-loopy-ui2` and the screenio callback path.

## etaTree `_default` lambda model (component-level)

The etaTree model treats `_default` lambda relationships as **node-to-component**
associations, not node-to-node associations.

- A lambda edge from a node (for example `leafloopyspell`) to any member node
  inside a connected dataflow lambda component selects that whole component as
  the `_default` lambda graph.
- The lambda-linked node itself is only a component membership entry point; it
  does not carry special execution meaning.
- Invocation reference-node selection is resolved from component topology
  (canonical component start members), not from the incidental lambda-linked
  node UUID.

This rule is not loopyspell-specific. The same etaTree component semantics apply
to `_default` lambda execution for `leafspelldef` and other nodes that invoke
unlabeled dataflow lambda graphs.

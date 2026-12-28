# Loopyspell runtime

A `leafloopyspell` subscribes to its wired data inputs. With an unlabeled lambda dataflow graph, it emits that graph's data events as they arrive. Control ticks alone do not replay previous data. Without a `bypass` label, each inport data event executes `_default` synchronously and emits the `_default` output downstream. With `bypass`, each inport data event is emitted downstream immediately while `_default` runs asynchronously as fire-and-forget; `_default` output does not affect the main downstream dataflow.

An `await` or `forever` label keeps the upstream subscription open while the loop runs. Each resulting event is emitted immediately. The subscription ends when the await graph returns true or the timeout expires. The timeout is reset by incoming data. A wired upstream source is also unsubscribed when no unlabeled lambda graph is present.

Self iteration is enabled only when a lambda-connected `iterate:<count>` label and an unlabeled lambda dataflow graph are both present. The count must be a positive integer of at most 10,000. The loopy node now consumes up to `count` upstream data events, one event per iteration. Each event is normalized to a crate before the `_default` lambda executes. If a single bottle arrives (not a crate), it is wrapped into a crate first. Any bottle missing `_label.tag` is tagged as `unknown-origin`.

After each iteration, the lambda result is bottled as `feedback` with `_label.tag` set to the loopy node UUID. On iterations after the first, that prior `feedback` bottle is injected into the next input crate before `_default` runs. Only the final (nth) iteration emits downstream, and that emitted payload is the `_default` lambda output as-is (crate or non-crate). After that final emission, the loopy node unsubscribes from upstream data and ignores further inport events.

For live `breezyforest/tests` replay, run `npm run test:loopy-iterate-local`. The exact returned payload depends on the graph currently stored in `breezyforest/tests`, including iterate labels and crate wiring. The UI replay harness is `npm run test:test3-loopy-ui-local`; see its CLI options for `test-loopy-ui2` and the screenio callback path.

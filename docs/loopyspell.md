# Loopyspell runtime

A `leafloopyspell` subscribes to its wired data inputs. With an unlabeled lambda dataflow graph, it emits that graph's data events as they arrive. Control ticks alone do not replay previous data. A `bypass` label retains its existing input relay behavior.

An `await` or `forever` label keeps the upstream subscription open while the loop runs. Each resulting event is emitted immediately. The subscription ends when the await graph returns true or the timeout expires. The timeout is reset by incoming data. A wired upstream source is also unsubscribed when no unlabeled lambda graph is present.

Self iteration is enabled only when a lambda-connected `iterate:<count>` label and an unlabeled lambda dataflow graph are both present. The count must be a positive integer of at most 10,000. For each upstream input, the graph runs serially exactly `count` times. After each run, the result is bottled as `feedback` with a zero-based `index` in `_label`; that bottle is the next run's input. The final graph result is emitted downstream. `await`, `forever`, and numeric labels do not create feedback bottles or self iterate.

For the live `breezyforest/tests` `test-loopy-iterate` graph, run `npm run test:loopy-iterate-local`. It reduces the current graph in the local GhostOS runtime and asserts `[0,0,0,0]`. The UI replay harness is `npm run test:test3-loopy-ui-local`; see its CLI options for `test-loopy-ui2` and the screenio callback path.

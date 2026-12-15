import { describe, expect, it } from "vitest";
import { Subject } from "rxjs";
import { delay } from "rxjs/operators";

import { driveDataflowByCtrlflow, driveNodeExecution } from "./leaf.js";

const waitForAsyncRelay = () => new Promise((resolve) => setTimeout(resolve, 5));

describe("driveDataflowByCtrlflow", () => {
  it("exports driveNodeExecution as a backward-compatible alias", () => {
    expect(driveNodeExecution).toBe(driveDataflowByCtrlflow);
  });

  it("waits for a new value from every direct input before each multi-input output", async () => {
    const ctrl$ = new Subject();
    const sourceA$ = new Subject();
    const sourceB$ = new Subject();
    const output = [];

    const output$obj = driveDataflowByCtrlflow(
      { _stream: ctrl$, _config: {} },
      [{ _stream: sourceA$ }, { _stream: sourceB$ }],
      undefined,
      { refnode: "test-node" },
    );

    const dataSubscription = output$obj._stream.subscribe((value) => output.push(value));
    const ctrlSubscription = output$obj._control._stream.subscribe();

    ctrl$.next({ seq: 1 });
    sourceA$.next("a1");
    await waitForAsyncRelay();
    expect(output).toEqual([]);

    sourceB$.next("b1");
    await waitForAsyncRelay();
    expect(output).toEqual([["a1", "b1"]]);

    ctrl$.next({ seq: 2 });
    sourceA$.next("a2");
    await waitForAsyncRelay();
    expect(output).toEqual([["a1", "b1"]]);

    sourceB$.next("b2");
    await waitForAsyncRelay();
    expect(output).toEqual([
      ["a1", "b1"],
      ["a2", "b2"],
    ]);

    dataSubscription.unsubscribe();
    ctrlSubscription.unsubscribe();
  });

  it("does not drop outputs when leaflogic control arrives before leaflogic data on each cycle", async () => {
    const ctrl$ = new Subject();
    const source$ = new Subject();
    const output = [];

    const output$obj = driveDataflowByCtrlflow(
      { _stream: ctrl$, _config: {} },
      [{ _stream: source$ }],
      undefined,
      { refnode: "test-node" },
      {
        leaflogic: ([inputObj], controlflowObj) => ({
          _stream: inputObj._stream.pipe(delay(10)),
          _control: {
            _stream: controlflowObj._stream,
          },
        }),
      },
    );

    const dataSubscription = output$obj._stream.subscribe((value) => output.push(value));
    const ctrlSubscription = output$obj._control._stream.subscribe();

    source$.next("d1");
    ctrl$.next({ seq: 1 });
    await waitForAsyncRelay();

    source$.next("d2");
    ctrl$.next({ seq: 2 });
    await waitForAsyncRelay();

    source$.next("d3");
    ctrl$.next({ seq: 3 });
    await new Promise((resolve) => setTimeout(resolve, 45));

    expect(output).toEqual(["d1", "d2", "d3"]);

    dataSubscription.unsubscribe();
    ctrlSubscription.unsubscribe();
  });

  it("keeps per-cycle output alignment during sustained settled control-before-data cycles", async () => {
    const ctrl$ = new Subject();
    const source$ = new Subject();
    const output = [];

    const output$obj = driveDataflowByCtrlflow(
      { _stream: ctrl$, _config: {} },
      [{ _stream: source$ }],
      undefined,
      { refnode: "test-node" },
      {
        leaflogic: ([inputObj], controlflowObj) => ({
          _stream: inputObj._stream.pipe(delay(10)),
          _control: {
            _stream: controlflowObj._stream,
          },
        }),
      },
    );

    const dataSubscription = output$obj._stream.subscribe((value) => output.push(value));
    const ctrlSubscription = output$obj._control._stream.subscribe();

    for (let index = 1; index <= 6; index += 1) {
      source$.next(`d${index}`);
      ctrl$.next({ seq: index });
      await new Promise((resolve) => setTimeout(resolve, 20));
    }

    await new Promise((resolve) => setTimeout(resolve, 50));

    expect(output).toEqual(["d1", "d2", "d3", "d4", "d5", "d6"]);

    dataSubscription.unsubscribe();
    ctrlSubscription.unsubscribe();
  });
});

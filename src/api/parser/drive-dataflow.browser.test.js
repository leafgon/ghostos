import { describe, expect, it } from "vitest";
import { Subject } from "rxjs";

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

  it("emits each single-input event when leaflogic control emits before leaflogic data", async () => {
    const ctrl$ = new Subject();
    const dataIn$ = new Subject();
    const output = [];

    const ctrlFirstLeaflogic = ([inputObj], controlObj) => {
      const spellDataOut$ = new Subject();
      const spellCtrlOut$ = new Subject();
      let latestInput;

      inputObj._stream.subscribe((value) => {
        latestInput = value;
      });

      controlObj._stream.subscribe((ctrlValue) => {
        spellCtrlOut$.next(ctrlValue);
        setTimeout(() => {
          spellDataOut$.next(latestInput);
        }, 0);
      });

      return {
        _stream: spellDataOut$,
        _control: {
          _stream: spellCtrlOut$,
          _config: controlObj?._config,
        },
      };
    };

    const output$obj = driveDataflowByCtrlflow(
      { _stream: ctrl$, _config: {} },
      [{ _stream: dataIn$ }],
      undefined,
      { refnode: "ctrl-first-node" },
      { leaflogic: ctrlFirstLeaflogic, datalogic: {} },
    );

    const dataSubscription = output$obj._stream.subscribe((value) => output.push(value));
    const ctrlSubscription = output$obj._control._stream.subscribe();

    dataIn$.next({ step: 1 });
    ctrl$.next({ tick: 1 });
    await waitForAsyncRelay();

    dataIn$.next({ step: 2 });
    ctrl$.next({ tick: 2 });
    await waitForAsyncRelay();

    expect(output).toEqual([{ step: 1 }, { step: 2 }]);

    dataSubscription.unsubscribe();
    ctrlSubscription.unsubscribe();
  });
});

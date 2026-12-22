import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Subject } from "rxjs";
import { map, withLatestFrom } from "rxjs/operators";

import { doBottle } from "../datautils/bottling.js";

vi.mock("../../eta.js", () => ({
  etaReduceLambdaGraphs: vi.fn(),
}));

import { etaReduceLambdaGraphs } from "../../eta.js";
import { _leafspell } from "./leafspell.js";

const createLambdaCtrl = () => {
  const getNodeAttributes = (nodeuuid) => {
    if (nodeuuid === "target-node") {
      return {
        leafnode: { data: { leaf: { logic: { type: "leafscreenio", args: {} } } } },
      };
    }

    return {
      leafnode: { data: { leaf: { logic: { type: "leafspell", args: {} } } } },
    };
  };

  const etaTree = {
    domain: "breezyforest",
    appid: "tests",
    leafgraph: {
      graph: {
        dataflow: {
          getNodeAttributes,
          nodes: () => ["target-node"],
        },
      },
    },
  };

  return {
    gos: {
      etaTree: {
        ...etaTree,
        hostEtaTree: etaTree,
      },
      standardSpellbook: {},
      curatedSpellbook: {},
      stdlambdalut: {},
      curatedlambdalut: {},
    },
    user: {
      spellbook: {},
      lambdalut: {},
    },
  };
};

const makeCastSpellEvent = (action) =>
  doBottle("cast-spell", {
    nodeuuid: "target-node",
    input: { action, topic: "hero" },
  });

const makeMenuTestWrapper = (payload) => ({
  touchevent: {
    _refnode: "target-node",
  },
  data: payload,
});

const createGenericRuntimeSpellLambdaCtrl = () => {
  const lambdactrl = createLambdaCtrl();
  const getNodeAttributes = (nodeuuid) => {
    if (nodeuuid === "target-node") {
      return {
        leafnode: {
          data: {
            leaf: {
              logic: {
                type: "leafspelldef",
                args: { spellname: "runtime-target" },
              },
            },
          },
        },
      };
    }

    return {
      leafnode: { data: { leaf: { logic: { type: "leafspell", args: {} } } } },
    };
  };

  lambdactrl.gos.etaTree.leafgraph.graph.dataflow.getNodeAttributes = getNodeAttributes;
  lambdactrl.gos.etaTree.hostEtaTree.leafgraph.graph.dataflow.getNodeAttributes = getNodeAttributes;
  return lambdactrl;
};

describe("leafspell runtime trigger policy", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    etaReduceLambdaGraphs.mockResolvedValue({});
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("emits in-order dataplane events for node:leafspell in policy mode", async () => {
    const dataflowlogic = await _leafspell.dataflow(createLambdaCtrl())({
      refnode: "spell-node",
      refnodedata: {
        leaf: {
          logic: {
            type: "leafspell",
            args: { spellname: "{*}" },
          },
        },
      },
      nodelambda: [],
      contextuallambda: [],
    });

    const dataIn$ = new Subject();
    const ctrlIn$ = new Subject();
    const output$obj = dataflowlogic([{ _stream: dataIn$ }], {
      _stream: ctrlIn$,
      _config: {
        featureFlags: {
          enableTriggerPolicy: true,
          defaultTriggerMode: "legacy",
          dataTriggeredTargets: ["node:leafspell"],
        },
      },
    });

    const downstream = [];
    output$obj._control._stream
      .pipe(
        withLatestFrom(output$obj._stream),
        map(([_ctrl, dataOut]) => dataOut),
      )
      .subscribe((value) => {
        downstream.push(value);
      });

    const eventA = makeCastSpellEvent("click-a");
    const eventB = makeCastSpellEvent("click-b");

    ctrlIn$.next({ tick: "seed" });
    vi.advanceTimersByTime(10);

    dataIn$.next(eventA);
    vi.advanceTimersByTime(10);

    ctrlIn$.next({ tick: "control-only" });
    vi.advanceTimersByTime(10);

    dataIn$.next(eventB);
    vi.advanceTimersByTime(10);

    ctrlIn$.next({ tick: "control-only-2" });
    vi.advanceTimersByTime(10);

    const emittedActions = downstream.map((value) => value?._content?.emittedInput?.action);
    expect(emittedActions).toEqual(["click-a", "click-b"]);
  });

  it("keeps dataplane emissions when data arrives before its paired control tick in policy mode", async () => {
    const dataflowlogic = await _leafspell.dataflow(createLambdaCtrl())({
      refnode: "spell-node",
      refnodedata: {
        leaf: {
          logic: {
            type: "leafspell",
            args: { spellname: "{*}" },
          },
        },
      },
      nodelambda: [],
      contextuallambda: [],
    });

    const dataIn$ = new Subject();
    const ctrlIn$ = new Subject();
    const output$obj = dataflowlogic([{ _stream: dataIn$ }], {
      _stream: ctrlIn$,
      _config: {
        featureFlags: {
          enableTriggerPolicy: true,
          defaultTriggerMode: "legacy",
          dataTriggeredTargets: ["node:leafspell"],
        },
      },
    });

    const downstream = [];
    output$obj._control._stream
      .pipe(
        withLatestFrom(output$obj._stream),
        map(([_ctrl, dataOut]) => dataOut),
      )
      .subscribe((value) => {
        downstream.push(value);
      });

    const eventA = makeCastSpellEvent("click-a");
    const eventB = makeCastSpellEvent("click-b");
    const eventC = makeCastSpellEvent("click-c");

    dataIn$.next(eventA);
    ctrlIn$.next({ tick: "tick-a" });
    vi.advanceTimersByTime(10);

    dataIn$.next(eventB);
    ctrlIn$.next({ tick: "tick-b" });
    vi.advanceTimersByTime(10);

    dataIn$.next(eventC);
    ctrlIn$.next({ tick: "tick-c" });
    vi.advanceTimersByTime(10);

    const emittedActions = downstream.map((value) => value?._content?.emittedInput?.action);
    expect(emittedActions).toEqual(["click-a", "click-b", "click-c"]);
  });

  it("defaults node:leafspell to policy mode and emits the first dataplane event", async () => {
    const dataflowlogic = await _leafspell.dataflow(createLambdaCtrl())({
      refnode: "spell-node",
      refnodedata: {
        leaf: {
          logic: {
            type: "leafspell",
            args: { spellname: "{*}" },
          },
        },
      },
      nodelambda: [],
      contextuallambda: [],
    });

    const dataIn$ = new Subject();
    const ctrlIn$ = new Subject();
    const output$obj = dataflowlogic([{ _stream: dataIn$ }], {
      _stream: ctrlIn$,
      _config: {},
    });

    const downstream = [];
    output$obj._control._stream
      .pipe(
        withLatestFrom(output$obj._stream),
        map(([_ctrl, dataOut]) => dataOut),
      )
      .subscribe((value) => {
        downstream.push(value);
      });

    const eventA = makeCastSpellEvent("click-a");
    const eventB = makeCastSpellEvent("click-b");

    dataIn$.next(eventA);
    vi.advanceTimersByTime(10);

    ctrlIn$.next({ tick: "late-control" });
    vi.advanceTimersByTime(10);

    dataIn$.next(eventB);
    vi.advanceTimersByTime(10);

    ctrlIn$.next({ tick: "control-only" });
    vi.advanceTimersByTime(10);

    const emittedActions = downstream.map((value) => value?._content?.emittedInput?.action);
    expect(emittedActions).toEqual(["click-a", "click-b"]);
  });

  it("waits for delayed spell definitions and still emits on the first dataplane event", async () => {
    const passThroughSpell = {
      _default: ([inputObj], controlflowObj) => ({
        _stream: inputObj._stream,
        _control: controlflowObj,
      }),
    };

    const lambdactrl = createLambdaCtrl();
    lambdactrl.user.spellbook = {
      "retry-spell": "target-node",
    };

    let lookupAttemptCount = 0;
    lambdactrl.gos.etaTree.etaReduceLEAFNode = vi.fn(async () => {
      lookupAttemptCount += 1;
      return lookupAttemptCount <= 3 ? undefined : passThroughSpell;
    });

    const dataflowlogic = await _leafspell.dataflow(lambdactrl)({
      refnode: "spell-node",
      refnodedata: {
        leaf: {
          logic: {
            type: "leafspell",
            args: { spellname: "retry-spell" },
          },
        },
      },
      nodelambda: [],
      contextuallambda: [],
    });

    const dataIn$ = new Subject();
    const ctrlIn$ = new Subject();
    const output$obj = dataflowlogic([{ _stream: dataIn$ }], {
      _stream: ctrlIn$,
      _config: {},
    });

    const downstream = [];
    output$obj._control._stream
      .pipe(
        withLatestFrom(output$obj._stream),
        map(([_ctrl, dataOut]) => dataOut),
      )
      .subscribe((value) => {
        downstream.push(value);
      });

    const firstInput = { action: "click-a", topic: "hero" };

    dataIn$.next(firstInput);
    await vi.runAllTimersAsync();

    expect(downstream).toEqual([firstInput]);
    expect(lambdactrl.gos.etaTree.etaReduceLEAFNode).toHaveBeenCalledTimes(4);
  });

  it("keeps menu-test payload unwrapped when unresolved cold-start fallback exhausts bounded wait", async () => {
    const lambdactrl = createLambdaCtrl();
    lambdactrl.user.spellbook = {
      "retry-spell": "target-node",
    };
    lambdactrl.gos.etaTree.etaReduceLEAFNode = vi.fn(async () => undefined);

    const dataflowlogic = await _leafspell.dataflow(lambdactrl)({
      refnode: "spell-node",
      refnodedata: {
        leaf: {
          logic: {
            type: "leafspell",
            args: { spellname: "retry-spell" },
          },
        },
      },
      nodelambda: [],
      contextuallambda: [],
    });

    const dataIn$ = new Subject();
    const ctrlIn$ = new Subject();
    const output$obj = dataflowlogic([{ _stream: dataIn$ }], {
      _stream: ctrlIn$,
      _config: {},
    });

    const downstream = [];
    output$obj._stream.subscribe((value) => {
      downstream.push(value);
    });
    output$obj._control._stream.subscribe(() => {});

    const firstInput = { action: "click-a", topic: "hero" };

    dataIn$.next(makeMenuTestWrapper(firstInput));
    await vi.advanceTimersByTimeAsync(42000);

    expect(downstream).toEqual([firstInput]);
  });

  it("unwraps menu-test invocation envelopes for non-generic leafspell calls", async () => {
    const passThroughSpell = {
      _default: ([inputObj], controlflowObj) => ({
        _stream: inputObj._stream,
        _control: controlflowObj,
      }),
    };

    const lambdactrl = createLambdaCtrl();
    lambdactrl.user.spellbook = {
      "test3-html-element": "target-node",
    };
    lambdactrl.gos.etaTree.etaReduceLEAFNode = vi.fn(async () => passThroughSpell);

    const dataflowlogic = await _leafspell.dataflow(lambdactrl)({
      refnode: "spell-node",
      refnodedata: {
        leaf: {
          logic: {
            type: "leafspell",
            args: { spellname: "test3-html-element" },
          },
        },
      },
      nodelambda: [],
      contextuallambda: [],
    });

    const dataIn$ = new Subject();
    const ctrlIn$ = new Subject();
    const output$obj = dataflowlogic([{ _stream: dataIn$ }], {
      _stream: ctrlIn$,
      _config: {},
    });

    const downstream = [];
    output$obj._stream.subscribe((value) => {
      downstream.push(value);
    });
    output$obj._control._stream.subscribe(() => {});

    const firstInput = { action: "click-a", topic: "hero" };
    dataIn$.next(makeMenuTestWrapper(firstInput));
    await vi.runAllTimersAsync();

    expect(downstream).toEqual([firstInput]);
  });

  it("unwraps cast-spell invocation envelopes for non-generic leafspell calls", async () => {
    const passThroughSpell = {
      _default: ([inputObj], controlflowObj) => ({
        _stream: inputObj._stream,
        _control: controlflowObj,
      }),
    };

    const lambdactrl = createLambdaCtrl();
    lambdactrl.user.spellbook = {
      "test3-html-element": "target-node",
    };
    lambdactrl.gos.etaTree.etaReduceLEAFNode = vi.fn(async () => passThroughSpell);

    const dataflowlogic = await _leafspell.dataflow(lambdactrl)({
      refnode: "spell-node",
      refnodedata: {
        leaf: {
          logic: {
            type: "leafspell",
            args: { spellname: "test3-html-element" },
          },
        },
      },
      nodelambda: [],
      contextuallambda: [],
    });

    const dataIn$ = new Subject();
    const ctrlIn$ = new Subject();
    const output$obj = dataflowlogic([{ _stream: dataIn$ }], {
      _stream: ctrlIn$,
      _config: {},
    });

    const downstream = [];
    output$obj._stream.subscribe((value) => {
      downstream.push(value);
    });
    output$obj._control._stream.subscribe(() => {});

    const firstInput = { action: "click-a", topic: "hero" };
    dataIn$.next(
      doBottle("cast-spell", {
        nodeuuid: "target-node",
        input: firstInput,
      }),
    );
    await vi.runAllTimersAsync();

    expect(downstream).toEqual([firstInput]);
  });

  it("refreshes imported lambda spell mappings when initial lookup is unresolved", async () => {
    const importedSpell = {
      _default: ([inputObj], controlflowObj) => ({
        _stream: inputObj._stream.pipe(
          map((value) => ({
            ...value,
            resolvedBy: "lambda-import",
          })),
        ),
        _control: controlflowObj,
      }),
    };

    const lambdactrl = createLambdaCtrl();
    etaReduceLambdaGraphs.mockReset();
    etaReduceLambdaGraphs
      .mockResolvedValueOnce({})
      .mockResolvedValueOnce({})
      .mockResolvedValueOnce({
        "test-html-element": importedSpell,
      });

    const dataflowlogic = await _leafspell.dataflow(lambdactrl)({
      refnode: "spell-node",
      refnodedata: {
        leaf: {
          logic: {
            type: "leafspell",
            args: { spellname: "test-html-element" },
          },
        },
      },
      nodelambda: ["imported-graph-node"],
      contextuallambda: [],
    });

    const dataIn$ = new Subject();
    const ctrlIn$ = new Subject();
    const output$obj = dataflowlogic([{ _stream: dataIn$ }], {
      _stream: ctrlIn$,
      _config: {},
    });

    const downstream = [];
    output$obj._stream.subscribe((value) => {
      downstream.push(value);
    });
    output$obj._control._stream.subscribe(() => {});

    dataIn$.next({ action: "click-a", topic: "hero" });
    await vi.runAllTimersAsync();

    expect(downstream).toEqual([
      {
        action: "click-a",
        topic: "hero",
        resolvedBy: "lambda-import",
      },
    ]);
    expect(etaReduceLambdaGraphs).toHaveBeenCalledTimes(3);
  });

  it("preserves first non-generic input across refresh-like delayed imported spell readiness", async () => {
    const importedSpell = {
      _default: ([inputObj], controlflowObj) => ({
        _stream: inputObj._stream.pipe(
          map((value) => ({
            ...value,
            resolvedBy: "lambda-import",
          })),
        ),
        _control: controlflowObj,
      }),
    };

    const lambdactrl = createLambdaCtrl();
    const readyAtMs = Date.now() + 4800;
    etaReduceLambdaGraphs.mockReset();
    etaReduceLambdaGraphs.mockImplementation(async () => {
      return Date.now() >= readyAtMs
        ? {
            "test-html-element": importedSpell,
          }
        : {};
    });

    const dataflowlogic = await _leafspell.dataflow(lambdactrl)({
      refnode: "spell-node",
      refnodedata: {
        leaf: {
          logic: {
            type: "leafspell",
            args: { spellname: "test-html-element" },
          },
        },
      },
      nodelambda: ["imported-graph-node"],
      contextuallambda: [],
    });

    const dataIn$ = new Subject();
    const ctrlIn$ = new Subject();
    const output$obj = dataflowlogic([{ _stream: dataIn$ }], {
      _stream: ctrlIn$,
      _config: {},
    });

    const downstream = [];
    output$obj._stream.subscribe((value) => {
      downstream.push(value);
    });
    output$obj._control._stream.subscribe(() => {});

    dataIn$.next({ action: "click-a", topic: "hero" });
    await vi.advanceTimersByTimeAsync(5200);

    expect(downstream).toEqual([
      {
        action: "click-a",
        topic: "hero",
        resolvedBy: "lambda-import",
      },
    ]);
    expect(etaReduceLambdaGraphs.mock.calls.length).toBeGreaterThan(3);
  });

  it("retries non-generic spell setup when initial resolution throws and preserves first input", async () => {
    const recoveredSpell = {
      _default: ([inputObj], controlflowObj) => ({
        _stream: inputObj._stream.pipe(
          map((value) => ({
            ...value,
            resolvedBy: "retry-after-error",
          })),
        ),
        _control: controlflowObj,
      }),
    };

    const lambdactrl = createLambdaCtrl();
    lambdactrl.user.spellbook = {
      "retry-spell": "target-node",
    };

    let lookupAttempts = 0;
    lambdactrl.gos.etaTree.etaReduceLEAFNode = vi.fn(async () => {
      lookupAttempts += 1;
      if (lookupAttempts === 2) {
        throw new Error("cold-start parse race");
      }
      if (lookupAttempts >= 3) {
        return recoveredSpell;
      }
      return undefined;
    });

    const dataflowlogic = await _leafspell.dataflow(lambdactrl)({
      refnode: "spell-node",
      refnodedata: {
        leaf: {
          logic: {
            type: "leafspell",
            args: { spellname: "retry-spell" },
          },
        },
      },
      nodelambda: [],
      contextuallambda: [],
    });

    const dataIn$ = new Subject();
    const ctrlIn$ = new Subject();
    const output$obj = dataflowlogic([{ _stream: dataIn$ }], {
      _stream: ctrlIn$,
      _config: {},
    });

    const downstream = [];
    output$obj._stream.subscribe((value) => {
      downstream.push(value);
    });
    output$obj._control._stream.subscribe(() => {});

    dataIn$.next({ action: "click-a", topic: "hero" });
    await vi.runAllTimersAsync();

    expect(downstream).toEqual([
      {
        action: "click-a",
        topic: "hero",
        resolvedBy: "retry-after-error",
      },
    ]);
    expect(lookupAttempts).toBeGreaterThanOrEqual(2);
  });

  it("waits for delayed generic runtime spell definitions and emits first input", async () => {
    const passThroughSpell = {
      _default: ([inputObj], controlflowObj) => ({
        _stream: inputObj._stream,
        _control: controlflowObj,
      }),
    };

    const lambdactrl = createGenericRuntimeSpellLambdaCtrl();
    let lookupAttemptCount = 0;
    lambdactrl.gos.etaTree.lookupLEAFNodeMethods = vi.fn(async () => {
      lookupAttemptCount += 1;
      return lookupAttemptCount <= 3 ? undefined : passThroughSpell;
    });

    const dataflowlogic = await _leafspell.dataflow(lambdactrl)({
      refnode: "spell-node",
      refnodedata: {
        leaf: {
          logic: {
            type: "leafspell",
            args: { spellname: "{*}" },
          },
        },
      },
      nodelambda: [],
      contextuallambda: [],
    });

    const dataIn$ = new Subject();
    const ctrlIn$ = new Subject();
    const output$obj = dataflowlogic([{ _stream: dataIn$ }], {
      _stream: ctrlIn$,
      _config: {},
    });

    const downstream = [];
    output$obj._stream.subscribe((value) => {
      downstream.push(value);
    });
    output$obj._control._stream.subscribe(() => {});

    const firstInput = makeCastSpellEvent("click-a")._content.input;

    dataIn$.next(makeCastSpellEvent("click-a"));
    await vi.runAllTimersAsync();

    expect(downstream).toEqual([firstInput]);
    expect(lambdactrl.gos.etaTree.lookupLEAFNodeMethods).toHaveBeenCalledTimes(4);
  });

  it("preserves first generic runtime input across refresh-like delayed spell resolution", async () => {
    const passThroughSpell = {
      _default: ([inputObj], controlflowObj) => ({
        _stream: inputObj._stream,
        _control: controlflowObj,
      }),
    };

    const lambdactrl = createGenericRuntimeSpellLambdaCtrl();
    const readyAtMs = Date.now() + 900;
    lambdactrl.gos.etaTree.lookupLEAFNodeMethods = vi.fn(async () => {
      return Date.now() >= readyAtMs ? passThroughSpell : undefined;
    });

    const dataflowlogic = await _leafspell.dataflow(lambdactrl)({
      refnode: "spell-node",
      refnodedata: {
        leaf: {
          logic: {
            type: "leafspell",
            args: { spellname: "{*}" },
          },
        },
      },
      nodelambda: [],
      contextuallambda: [],
    });

    const dataIn$ = new Subject();
    const ctrlIn$ = new Subject();
    const output$obj = dataflowlogic([{ _stream: dataIn$ }], {
      _stream: ctrlIn$,
      _config: {},
    });

    const downstream = [];
    output$obj._stream.subscribe((value) => {
      downstream.push(value);
    });
    output$obj._control._stream.subscribe(() => {});

    const firstInput = makeCastSpellEvent("click-a")._content.input;

    dataIn$.next(makeCastSpellEvent("click-a"));
    await vi.runAllTimersAsync();

    expect(downstream).toEqual([firstInput]);
    expect(lambdactrl.gos.etaTree.lookupLEAFNodeMethods.mock.calls.length).toBeGreaterThan(4);
  });

  it("preserves first generic runtime input when cold-start runtime spell resolution exceeds retry backoff window", async () => {
    const passThroughSpell = {
      _default: ([inputObj], controlflowObj) => ({
        _stream: inputObj._stream,
        _control: controlflowObj,
      }),
    };

    const lambdactrl = createGenericRuntimeSpellLambdaCtrl();
    const readyAtMs = Date.now() + 9000;
    lambdactrl.gos.etaTree.lookupLEAFNodeMethods = vi.fn(async () => {
      return Date.now() >= readyAtMs ? passThroughSpell : undefined;
    });

    const dataflowlogic = await _leafspell.dataflow(lambdactrl)({
      refnode: "spell-node",
      refnodedata: {
        leaf: {
          logic: {
            type: "leafspell",
            args: { spellname: "{*}" },
          },
        },
      },
      nodelambda: [],
      contextuallambda: [],
    });

    const dataIn$ = new Subject();
    const ctrlIn$ = new Subject();
    const output$obj = dataflowlogic([{ _stream: dataIn$ }], {
      _stream: ctrlIn$,
      _config: {},
    });

    const downstream = [];
    output$obj._stream.subscribe((value) => {
      downstream.push(value);
    });
    output$obj._control._stream.subscribe(() => {});

    const firstInput = makeCastSpellEvent("click-a")._content.input;

    dataIn$.next(makeCastSpellEvent("click-a"));
    await vi.runAllTimersAsync();

    expect(downstream).toEqual([firstInput]);
    expect(downstream.some((value) => value?._bname === "error")).toBe(false);
    expect(lambdactrl.gos.etaTree.lookupLEAFNodeMethods.mock.calls.length).toBeGreaterThan(8);
  });

  it("serializes delayed generic runtime setup and preserves pending input order", async () => {
    const delayedPassThroughSpell = {
      _default: vi.fn(([inputObj], controlflowObj) => ({
        _stream: inputObj._stream,
        _control: controlflowObj,
      })),
    };

    const lambdactrl = createGenericRuntimeSpellLambdaCtrl();
    lambdactrl.gos.etaTree.lookupLEAFNodeMethods = vi.fn(
      async () =>
        new Promise((resolve) => {
          setTimeout(() => {
            resolve(delayedPassThroughSpell);
          }, 25);
        }),
    );

    const dataflowlogic = await _leafspell.dataflow(lambdactrl)({
      refnode: "spell-node",
      refnodedata: {
        leaf: {
          logic: {
            type: "leafspell",
            args: { spellname: "{*}" },
          },
        },
      },
      nodelambda: [],
      contextuallambda: [],
    });

    const dataIn$ = new Subject();
    const ctrlIn$ = new Subject();
    const output$obj = dataflowlogic([{ _stream: dataIn$ }], {
      _stream: ctrlIn$,
      _config: {},
    });

    const downstream = [];
    output$obj._stream.subscribe((value) => {
      downstream.push(value);
    });
    output$obj._control._stream.subscribe(() => {});

    dataIn$.next(makeCastSpellEvent("click-a"));
    await vi.advanceTimersByTimeAsync(1);
    dataIn$.next(makeCastSpellEvent("click-b"));
    await vi.runAllTimersAsync();

    expect(downstream).toEqual([
      makeCastSpellEvent("click-a")._content.input,
      makeCastSpellEvent("click-b")._content.input,
    ]);
    expect(delayedPassThroughSpell._default).toHaveBeenCalledTimes(1);
    expect(lambdactrl.gos.etaTree.lookupLEAFNodeMethods).toHaveBeenCalledTimes(1);
  });

  it("fails open for unresolved generic runtime setup without dropping pending inputs", async () => {
    const lambdactrl = createGenericRuntimeSpellLambdaCtrl();
    lambdactrl.gos.etaTree.lookupLEAFNodeMethods = vi.fn(async () => undefined);

    const dataflowlogic = await _leafspell.dataflow(lambdactrl)({
      refnode: "spell-node",
      refnodedata: {
        leaf: {
          logic: {
            type: "leafspell",
            args: { spellname: "{*}" },
          },
        },
      },
      nodelambda: [],
      contextuallambda: [],
    });

    const dataIn$ = new Subject();
    const ctrlIn$ = new Subject();
    const output$obj = dataflowlogic([{ _stream: dataIn$ }], {
      _stream: ctrlIn$,
      _config: {},
    });

    const downstream = [];
    output$obj._control._stream
      .pipe(
        withLatestFrom(output$obj._stream),
        map(([_ctrl, dataOut]) => dataOut),
      )
      .subscribe((value) => {
        downstream.push(value);
      });

    dataIn$.next(makeCastSpellEvent("click-a"));
    await vi.advanceTimersByTimeAsync(1);
    dataIn$.next(makeCastSpellEvent("click-b"));
    await vi.runAllTimersAsync();

    const emittedActions = downstream.map((value) => value?._content?.emittedInput?.action);
    expect(emittedActions).toEqual(["click-a", "click-b"]);
    expect(lambdactrl.gos.etaTree.lookupLEAFNodeMethods.mock.calls.length).toBeGreaterThanOrEqual(
      5,
    );
  });

  it("fails open after retry exhaustion and still emits the first dataplane event", async () => {
    const lambdactrl = createLambdaCtrl();
    lambdactrl.user.spellbook = {
      "retry-spell": "target-node",
    };

    lambdactrl.gos.etaTree.etaReduceLEAFNode = vi.fn(async () => undefined);

    const dataflowlogic = await _leafspell.dataflow(lambdactrl)({
      refnode: "spell-node",
      refnodedata: {
        leaf: {
          logic: {
            type: "leafspell",
            args: { spellname: "retry-spell" },
          },
        },
      },
      nodelambda: [],
      contextuallambda: [],
    });

    const dataIn$ = new Subject();
    const ctrlIn$ = new Subject();
    const output$obj = dataflowlogic([{ _stream: dataIn$ }], {
      _stream: ctrlIn$,
      _config: {},
    });

    const downstream = [];
    output$obj._control._stream
      .pipe(
        withLatestFrom(output$obj._stream),
        map(([_ctrl, dataOut]) => dataOut),
      )
      .subscribe((value) => {
        downstream.push(value);
      });

    const firstInput = { action: "click-a", topic: "hero" };

    dataIn$.next(firstInput);
    await vi.advanceTimersByTimeAsync(42000);

    expect(downstream).toEqual([firstInput]);
    expect(lambdactrl.gos.etaTree.etaReduceLEAFNode.mock.calls.length).toBeGreaterThanOrEqual(5);
  });

  it("buffers follow-up unresolved inputs during retry backoff window and fails open in order", async () => {
    const lambdactrl = createLambdaCtrl();
    lambdactrl.user.spellbook = {
      "retry-spell": "target-node",
    };

    lambdactrl.gos.etaTree.etaReduceLEAFNode = vi.fn(async () => undefined);

    const dataflowlogic = await _leafspell.dataflow(lambdactrl)({
      refnode: "spell-node",
      refnodedata: {
        leaf: {
          logic: {
            type: "leafspell",
            args: { spellname: "retry-spell" },
          },
        },
      },
      nodelambda: [],
      contextuallambda: [],
    });

    const dataIn$ = new Subject();
    const ctrlIn$ = new Subject();
    const output$obj = dataflowlogic([{ _stream: dataIn$ }], {
      _stream: ctrlIn$,
      _config: {},
    });

    const downstream = [];
    output$obj._control._stream
      .pipe(
        withLatestFrom(output$obj._stream),
        map(([_ctrl, dataOut]) => dataOut),
      )
      .subscribe((value) => {
        downstream.push(value);
      });

    const firstInput = { action: "click-a", topic: "hero" };
    const secondInput = { action: "click-b", topic: "cards" };

    dataIn$.next(firstInput);
    await vi.advanceTimersByTimeAsync(5);

    dataIn$.next(secondInput);
    await vi.advanceTimersByTimeAsync(5);

    expect(downstream).toEqual([]);

    await vi.advanceTimersByTimeAsync(42000);

    expect(downstream).toEqual([firstInput, secondInput]);
    expect(lambdactrl.gos.etaTree.etaReduceLEAFNode.mock.calls.length).toBeGreaterThanOrEqual(5);
  });

  it("buffers unresolved generic follow-up inputs during retry backoff window", async () => {
    const lambdactrl = createGenericRuntimeSpellLambdaCtrl();
    lambdactrl.gos.etaTree.lookupLEAFNodeMethods = vi.fn(async () => undefined);

    const dataflowlogic = await _leafspell.dataflow(lambdactrl)({
      refnode: "spell-node",
      refnodedata: {
        leaf: {
          logic: {
            type: "leafspell",
            args: { spellname: "{*}" },
          },
        },
      },
      nodelambda: [],
      contextuallambda: [],
    });

    const dataIn$ = new Subject();
    const ctrlIn$ = new Subject();
    const output$obj = dataflowlogic([{ _stream: dataIn$ }], {
      _stream: ctrlIn$,
      _config: {},
    });

    const downstream = [];
    output$obj._control._stream
      .pipe(
        withLatestFrom(output$obj._stream),
        map(([_ctrl, dataOut]) => dataOut),
      )
      .subscribe((value) => {
        downstream.push(value);
      });

    dataIn$.next(makeCastSpellEvent("click-a"));
    await vi.runAllTimersAsync();

    let emittedActions = downstream.map((value) => value?._content?.emittedInput?.action);
    expect(emittedActions).toEqual(["click-a"]);
    const attemptsAfterFirstInput = lambdactrl.gos.etaTree.lookupLEAFNodeMethods.mock.calls.length;
    expect(attemptsAfterFirstInput).toBeGreaterThanOrEqual(5);

    dataIn$.next(makeCastSpellEvent("click-b"));
    await vi.advanceTimersByTimeAsync(5);

    emittedActions = downstream.map((value) => value?._content?.emittedInput?.action);
    expect(emittedActions).toEqual(["click-a"]);

    await vi.advanceTimersByTimeAsync(42000);

    emittedActions = downstream.map((value) => value?._content?.emittedInput?.action);
    expect(emittedActions).toEqual(["click-a", "click-b"]);
    expect(lambdactrl.gos.etaTree.lookupLEAFNodeMethods.mock.calls.length).toBeGreaterThan(
      attemptsAfterFirstInput,
    );
  });

  it("serializes setup while spell resolution is pending and preserves input order", async () => {
    const delayedPassThroughSpell = {
      _default: vi.fn(([inputObj], controlflowObj) => ({
        _stream: inputObj._stream,
        _control: controlflowObj,
      })),
    };

    const lambdactrl = createLambdaCtrl();
    lambdactrl.user.spellbook = {
      "retry-spell": "target-node",
    };
    lambdactrl.gos.etaTree.etaReduceLEAFNode = vi.fn(
      async () =>
        new Promise((resolve) => {
          setTimeout(() => {
            resolve(delayedPassThroughSpell);
          }, 25);
        }),
    );

    const dataflowlogic = await _leafspell.dataflow(lambdactrl)({
      refnode: "spell-node",
      refnodedata: {
        leaf: {
          logic: {
            type: "leafspell",
            args: { spellname: "retry-spell" },
          },
        },
      },
      nodelambda: [],
      contextuallambda: [],
    });

    const dataIn$ = new Subject();
    const ctrlIn$ = new Subject();
    const output$obj = dataflowlogic([{ _stream: dataIn$ }], {
      _stream: ctrlIn$,
      _config: {},
    });

    const downstream = [];
    output$obj._stream.subscribe((value) => {
      downstream.push(value);
    });
    output$obj._control._stream.subscribe(() => {});

    dataIn$.next({ action: "click-a", topic: "hero" });
    await vi.advanceTimersByTimeAsync(1);
    dataIn$.next({ action: "click-b", topic: "cards" });
    await vi.runAllTimersAsync();

    expect(downstream).toEqual([
      { action: "click-a", topic: "hero" },
      { action: "click-b", topic: "cards" },
    ]);
    expect(delayedPassThroughSpell._default).toHaveBeenCalledTimes(1);
    expect(lambdactrl.gos.etaTree.etaReduceLEAFNode).toHaveBeenCalledTimes(1);
  });

  it("does not lag one input behind when a spell emits control before data", async () => {
    const lambdactrl = createLambdaCtrl();
    lambdactrl.user.spellbook = {
      "ordered-spell": "target-node",
    };

    const laggySpell = {
      _default: ([inputObj], controlflowObj) => {
        const spellDataOut$ = new Subject();
        const spellCtrlOut$ = new Subject();
        let latestInput;

        inputObj._stream.subscribe((value) => {
          latestInput = value;
        });

        controlflowObj._stream.subscribe((ctrlValue) => {
          spellCtrlOut$.next(ctrlValue);
          setTimeout(() => {
            spellDataOut$.next(latestInput);
          }, 0);
        });

        return {
          _stream: spellDataOut$,
          _control: {
            _stream: spellCtrlOut$,
            _config: controlflowObj?._config,
          },
        };
      },
    };

    lambdactrl.gos.etaTree.etaReduceLEAFNode = vi.fn(async () => laggySpell);

    const dataflowlogic = await _leafspell.dataflow(lambdactrl)({
      refnode: "spell-node",
      refnodedata: {
        leaf: {
          logic: {
            type: "leafspell",
            args: { spellname: "ordered-spell" },
          },
        },
      },
      nodelambda: [],
      contextuallambda: [],
    });

    const dataIn$ = new Subject();
    const ctrlIn$ = new Subject();
    const output$obj = dataflowlogic([{ _stream: dataIn$ }], {
      _stream: ctrlIn$,
      _config: {},
    });

    const downstream = [];
    output$obj._stream.subscribe((value) => {
      downstream.push(value);
    });
    output$obj._control._stream.subscribe(() => {});

    dataIn$.next({ action: "click-a", topic: "hero" });
    await vi.runAllTimersAsync();

    dataIn$.next({ action: "click-b", topic: "cards" });
    await vi.runAllTimersAsync();

    expect(downstream).toEqual([
      { action: "click-a", topic: "hero" },
      { action: "click-b", topic: "cards" },
    ]);
  });

  it("keeps legacy replay behavior when node:leafspell is not opted into policy mode", async () => {
    const dataflowlogic = await _leafspell.dataflow(createLambdaCtrl())({
      refnode: "spell-node",
      refnodedata: {
        leaf: {
          logic: {
            type: "leafspell",
            args: { spellname: "{*}" },
          },
        },
      },
      nodelambda: [],
      contextuallambda: [],
    });

    const dataIn$ = new Subject();
    const ctrlIn$ = new Subject();
    const output$obj = dataflowlogic([{ _stream: dataIn$.pipe(map((value) => value)) }], {
      _stream: ctrlIn$,
      _config: {
        featureFlags: {
          enableTriggerPolicy: true,
          defaultTriggerMode: "legacy",
          dataTriggeredTargets: ["node:leafloopyspell"],
        },
      },
    });

    const downstream = [];
    output$obj._control._stream
      .pipe(
        withLatestFrom(output$obj._stream),
        map(([_ctrl, dataOut]) => dataOut),
      )
      .subscribe((value) => {
        downstream.push(value);
      });

    const eventA = makeCastSpellEvent("click-a");

    dataIn$.next(eventA);
    ctrlIn$.next({ tick: "tick-a" });
    vi.advanceTimersByTime(10);

    ctrlIn$.next({ tick: "tick-b" });
    vi.advanceTimersByTime(10);

    const emittedActions = downstream.map((value) => value?._content?.emittedInput?.action);
    expect(emittedActions.length).toBeGreaterThanOrEqual(2);
    expect(emittedActions.every((action) => action === "click-a")).toBe(true);
  });

  it("keeps node:leafspell data-triggered by default even when runtime defaultTriggerMode is legacy", async () => {
    const passThroughSpell = {
      _default: ([inputObj], controlflowObj) => ({
        _stream: inputObj._stream,
        _control: controlflowObj,
      }),
    };

    const lambdactrl = createGenericRuntimeSpellLambdaCtrl();
    lambdactrl.gos.etaTree.lookupLEAFNodeMethods = vi.fn(async () => passThroughSpell);

    const dataflowlogic = await _leafspell.dataflow(lambdactrl)({
      refnode: "spell-node",
      refnodedata: {
        leaf: {
          logic: {
            type: "leafspell",
            args: { spellname: "{*}" },
          },
        },
      },
      nodelambda: [],
      contextuallambda: [],
    });

    const dataIn$ = new Subject();
    const ctrlIn$ = new Subject();
    const output$obj = dataflowlogic([{ _stream: dataIn$ }], {
      _stream: ctrlIn$,
      _config: {
        featureFlags: {
          enableTriggerPolicy: true,
          defaultTriggerMode: "legacy",
        },
      },
    });

    const downstream = [];
    output$obj._stream.subscribe((value) => {
      downstream.push(value);
    });
    output$obj._control._stream.subscribe(() => {});

    ctrlIn$.next({ tick: "tick-a" });
    dataIn$.next(makeCastSpellEvent("click-a"));
    await vi.runAllTimersAsync();

    ctrlIn$.next({ tick: "tick-b" });
    dataIn$.next(makeCastSpellEvent("click-b"));
    await vi.runAllTimersAsync();

    const emittedActions = downstream.map((value) => value?.action);
    expect(emittedActions).toEqual(["click-a", "click-b"]);
  });

  it("emits first policy dataplane output even when only _stream is subscribed", async () => {
    const passThroughSpell = {
      _default: ([inputObj], controlflowObj) => ({
        _stream: inputObj._stream,
        _control: controlflowObj,
      }),
    };

    const lambdactrl = createGenericRuntimeSpellLambdaCtrl();
    lambdactrl.gos.etaTree.lookupLEAFNodeMethods = vi.fn(async () => passThroughSpell);

    const dataflowlogic = await _leafspell.dataflow(lambdactrl)({
      refnode: "spell-node",
      refnodedata: {
        leaf: {
          logic: {
            type: "leafspell",
            args: { spellname: "{*}" },
          },
        },
      },
      nodelambda: [],
      contextuallambda: [],
    });

    const dataIn$ = new Subject();
    const ctrlIn$ = new Subject();
    const output$obj = dataflowlogic([{ _stream: dataIn$ }], {
      _stream: ctrlIn$,
      _config: {
        featureFlags: {
          enableTriggerPolicy: true,
          defaultTriggerMode: "legacy",
        },
      },
    });

    const downstream = [];
    output$obj._stream.subscribe((value) => {
      downstream.push(value);
    });

    dataIn$.next(makeCastSpellEvent("click-a"));
    ctrlIn$.next({ tick: "tick-a" });
    await vi.runAllTimersAsync();

    const emittedActions = downstream.map((value) => value?.action);
    expect(emittedActions).toEqual(["click-a"]);
  });
});

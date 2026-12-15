import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Subject } from "rxjs";
import { map, withLatestFrom } from "rxjs/operators";

import { doBottle } from "../datautils/bottling.js";

vi.mock("../../eta.js", () => ({
  etaReduceLambdaGraphs: vi.fn(),
}));

import { etaReduceLambdaGraphs } from "../../eta.js";
import { _leafscreenio } from "./leafscreenio.js";

const createLambdaCtrl = (doWrite) => ({
  gos: {
    etaTree: {
      leafgraph: {
        graph: {
          dataflow: {
            getNodeAttributes: () => ({
              leafnode: { data: { leaf: { logic: { type: "leafscreenio" } } } },
            }),
          },
        },
      },
    },
    leafio: {
      getMasterSubsDir: () => ({
        appview: {
          main: {
            doWrite,
          },
        },
      }),
    },
  },
});

describe("leafscreenio runtime trigger policy", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    etaReduceLambdaGraphs.mockResolvedValue({});
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("suppresses control-only stale replay in policy mode for node:leafscreenio", async () => {
    const doWrite = vi.fn();
    const dataflowlogic = await _leafscreenio.dataflow(createLambdaCtrl(doWrite))({
      refnode: "screen-node",
      refnodedata: { leaf: { logic: { type: "leafscreenio", args: {} } } },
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
          dataTriggeredTargets: ["node:leafscreenio"],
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

    const eventA = doBottle("screenio", { action: "click-a", topic: "hero" });
    const eventB = doBottle("screenio", { action: "click-b", topic: "cards" });

    ctrlIn$.next({ tick: "seed" });
    vi.advanceTimersByTime(10);

    dataIn$.next(eventA);
    vi.advanceTimersByTime(10);

    ctrlIn$.next({ tick: "control-only" });
    vi.advanceTimersByTime(10);

    dataIn$.next(eventB);
    vi.advanceTimersByTime(10);

    expect(downstream.length).toBe(2);
    expect(doWrite).toHaveBeenCalledTimes(2);
    expect(doWrite.mock.calls.map((call) => call[0].data)).toEqual([
      [{ action: "click-a", topic: "hero" }],
      [{ action: "click-b", topic: "cards" }],
    ]);
  });

  it("defaults node:leafscreenio to policy mode and emits the first dataplane event", async () => {
    const doWrite = vi.fn();
    const dataflowlogic = await _leafscreenio.dataflow(createLambdaCtrl(doWrite))({
      refnode: "screen-node",
      refnodedata: { leaf: { logic: { type: "leafscreenio", args: {} } } },
      nodelambda: [],
      contextuallambda: [],
    });

    const dataIn$ = new Subject();
    const ctrlIn$ = new Subject();
    const output$obj = dataflowlogic([{ _stream: dataIn$.pipe(map((value) => value)) }], {
      _stream: ctrlIn$,
      _config: {},
    });

    output$obj._control._stream.subscribe(() => {});
    output$obj._stream.subscribe(() => {});

    const eventA = doBottle("screenio", { action: "click-a", topic: "hero" });
    const eventB = doBottle("screenio", { action: "click-b", topic: "cards" });

    dataIn$.next(eventA);
    vi.advanceTimersByTime(10);

    ctrlIn$.next({ tick: "late-control" });
    vi.advanceTimersByTime(10);

    dataIn$.next(eventB);
    vi.advanceTimersByTime(10);

    ctrlIn$.next({ tick: "control-only" });
    vi.advanceTimersByTime(10);

    expect(doWrite).toHaveBeenCalledTimes(2);
    expect(doWrite.mock.calls.map((call) => call[0].data)).toEqual([
      [{ action: "click-a", topic: "hero" }],
      [{ action: "click-b", topic: "cards" }],
    ]);
  });

  it("buffers first dataplane payload until screen writer becomes ready", async () => {
    const doWrite = vi.fn();
    let writerReady = false;

    const lambdactrl = {
      gos: {
        etaTree: {
          leafgraph: {
            graph: {
              dataflow: {
                getNodeAttributes: () => ({
                  leafnode: { data: { leaf: { logic: { type: "leafscreenio" } } } },
                }),
              },
            },
          },
        },
        leafio: {
          getMasterSubsDir: () =>
            writerReady
              ? {
                  appview: {
                    main: { doWrite },
                  },
                }
              : {},
        },
      },
    };

    const dataflowlogic = await _leafscreenio.dataflow(lambdactrl)({
      refnode: "screen-node",
      refnodedata: { leaf: { logic: { type: "leafscreenio", args: {} } } },
      nodelambda: [],
      contextuallambda: [],
    });

    const dataIn$ = new Subject();
    const ctrlIn$ = new Subject();
    const output$obj = dataflowlogic([{ _stream: dataIn$.pipe(map((value) => value)) }], {
      _stream: ctrlIn$,
      _config: {},
    });

    output$obj._control._stream.subscribe(() => {});
    output$obj._stream.subscribe(() => {});

    dataIn$.next(doBottle("screenio", { action: "click-a", topic: "hero" }));
    vi.advanceTimersByTime(10);
    expect(doWrite).not.toHaveBeenCalled();

    writerReady = true;
    vi.advanceTimersByTime(10);

    expect(doWrite).toHaveBeenCalledTimes(1);
    expect(doWrite.mock.calls[0][0].data).toEqual([{ action: "click-a", topic: "hero" }]);
  });

  it("keeps legacy replay behavior when node:leafscreenio is not opted into policy mode", async () => {
    const doWrite = vi.fn();
    const dataflowlogic = await _leafscreenio.dataflow(createLambdaCtrl(doWrite))({
      refnode: "screen-node",
      refnodedata: { leaf: { logic: { type: "leafscreenio", args: {} } } },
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

    output$obj._control._stream.subscribe(() => {});
    output$obj._stream.subscribe(() => {});

    const eventA = doBottle("screenio", { action: "click-a", topic: "hero" });

    dataIn$.next(eventA);
    ctrlIn$.next({ tick: "tick-a" });
    vi.advanceTimersByTime(10);

    ctrlIn$.next({ tick: "tick-b" });
    vi.advanceTimersByTime(10);

    expect(doWrite).toHaveBeenCalledTimes(2);
    expect(doWrite.mock.calls.map((call) => call[0].data)).toEqual([
      [{ action: "click-a", topic: "hero" }],
      [{ action: "click-a", topic: "hero" }],
    ]);
  });
});

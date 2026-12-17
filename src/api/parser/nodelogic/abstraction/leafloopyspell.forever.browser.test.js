import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ReplaySubject, Subject } from "rxjs";
import { map, withLatestFrom } from "rxjs/operators";
import { doBottle } from "../datautils/bottling.js";

vi.mock("../../eta.js", () => ({
  etaReduceLambdaGraphs: vi.fn(),
}));

import { etaReduceLambdaGraphs } from "../../eta.js";
import { _leafloopyspell } from "./leafloopyspell.js";

const createLambdaCtrl = () => ({
  gos: {
    etaTree: {
      leafgraph: {
        graph: {
          dataflow: {
            getNodeAttributes: () => ({
              leafnode: { data: { leaf: { logic: { type: "leafloopyspell" } } } },
            }),
          },
        },
      },
    },
  },
});

const makeIdentityLeafLogic = () => (input$objArr, controlflow$obj) => ({
  _stream: input$objArr[0]._stream,
  _control: {
    _stream: controlflow$obj._stream,
  },
});

const makeAwaitFalseLeafLogic = () => (input$objArr, controlflow$obj) => ({
  _stream: input$objArr[0]._stream.pipe(map(() => false)),
  _control: {
    _stream: controlflow$obj._stream,
  },
});

const makeAwaitTrueLeafLogic = () => (input$objArr, controlflow$obj) => ({
  _stream: input$objArr[0]._stream.pipe(map(() => true)),
  _control: {
    _stream: controlflow$obj._stream,
  },
});

const makeIncrementLeafLogic = () => (input$objArr, controlflow$obj) => ({
  _stream: input$objArr[0]._stream.pipe(
    map((value) => (typeof value === "number" ? value + 1 : value)),
  ),
  _control: {
    _stream: controlflow$obj._stream,
  },
});

const makeAwaitAtLeastLeafLogic = (threshold) => (input$objArr, controlflow$obj) => ({
  _stream: input$objArr[0]._stream.pipe(
    map((value) => typeof value === "number" && value >= threshold),
  ),
  _control: {
    _stream: controlflow$obj._stream,
  },
});

describe("leafloopyspell forever runtime", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-01-01T00:00:10.000Z"));
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("processes incoming events until forever timeout then stops", async () => {
    etaReduceLambdaGraphs.mockResolvedValue({
      _default: makeIdentityLeafLogic(),
      "forever:1s": {},
    });

    const dataflowlogic = await _leafloopyspell.dataflow(createLambdaCtrl())({
      refnode: "node-1",
      refnodedata: { leaf: { logic: { type: "leafloopyspell", args: {} } } },
      nodelambda: [],
      contextuallambda: [],
    });

    const dataIn$ = new ReplaySubject(1);
    const ctrlIn$ = new Subject();
    const output$obj = dataflowlogic([{ _stream: dataIn$.pipe(map((value) => value)) }], {
      _stream: ctrlIn$,
      _config: {},
    });

    const outputs = [];
    output$obj._stream.subscribe((value) => {
      outputs.push(value);
    });
    const controlSignals = [];
    output$obj._control._stream.subscribe((value) => {
      controlSignals.push(value);
    });

    const emit = (value, advanceMs = 0) => {
      if (advanceMs > 0) vi.advanceTimersByTime(advanceMs);
      dataIn$.next(value);
      ctrlIn$.next({ event: value });
      vi.advanceTimersByTime(10);
    };

    emit("one");
    emit("two", 250);

    expect(outputs).toEqual(["one", "two"]);
    expect(controlSignals.length).toBeGreaterThan(0);

    vi.advanceTimersByTime(1200);

    emit("three", 250);
    expect(outputs).toEqual(["one", "two"]);
  });

  it("resets forever timeout window when new data keeps arriving", async () => {
    etaReduceLambdaGraphs.mockResolvedValue({
      _default: makeIdentityLeafLogic(),
      "forever:1s": {},
    });

    const dataflowlogic = await _leafloopyspell.dataflow(createLambdaCtrl())({
      refnode: "node-1",
      refnodedata: { leaf: { logic: { type: "leafloopyspell", args: {} } } },
      nodelambda: [],
      contextuallambda: [],
    });

    const dataIn$ = new ReplaySubject(1);
    const ctrlIn$ = new Subject();
    const output$obj = dataflowlogic([{ _stream: dataIn$.pipe(map((value) => value)) }], {
      _stream: ctrlIn$,
      _config: {},
    });

    const outputs = [];
    output$obj._stream.subscribe((value) => {
      outputs.push(value);
    });

    const emit = (value, advanceMs = 0) => {
      if (advanceMs > 0) vi.advanceTimersByTime(advanceMs);
      dataIn$.next(value);
      ctrlIn$.next({ event: value });
      vi.advanceTimersByTime(10);
    };

    emit("one");
    emit("two", 700);
    emit("three", 700);
    emit("four", 700);

    expect(outputs).toEqual(["one", "two", "three", "four"]);

    vi.advanceTimersByTime(1200);
    emit("five");

    expect(outputs).toEqual(["one", "two", "three", "four"]);
  });

  it("keeps processing new data events after first control event in forever mode", async () => {
    etaReduceLambdaGraphs.mockResolvedValue({
      _default: makeIdentityLeafLogic(),
      "forever:1s": {},
    });

    const dataflowlogic = await _leafloopyspell.dataflow(createLambdaCtrl())({
      refnode: "node-1",
      refnodedata: { leaf: { logic: { type: "leafloopyspell", args: {} } } },
      nodelambda: [],
      contextuallambda: [],
    });

    const dataIn$ = new ReplaySubject(1);
    const ctrlIn$ = new Subject();
    const output$obj = dataflowlogic([{ _stream: dataIn$.pipe(map((value) => value)) }], {
      _stream: ctrlIn$,
      _config: {},
    });

    const outputs = [];
    output$obj._stream.subscribe((value) => {
      outputs.push(value);
    });
    const controlSignals = [];
    output$obj._control._stream.subscribe((value) => {
      controlSignals.push(value);
    });

    dataIn$.next("one");
    ctrlIn$.next({ event: "one" });
    vi.advanceTimersByTime(10);

    dataIn$.next("two");
    vi.advanceTimersByTime(10);

    dataIn$.next("three");
    vi.advanceTimersByTime(10);

    expect(outputs).toEqual(["one", "two", "three"]);
    expect(controlSignals.length).toBeGreaterThan(0);

    vi.advanceTimersByTime(1200);
    dataIn$.next("four");
    vi.advanceTimersByTime(10);

    expect(outputs).toEqual(["one", "two", "three"]);
  });

  it("processes live Subject data after arming forever mode", async () => {
    etaReduceLambdaGraphs.mockResolvedValue({
      _default: makeIdentityLeafLogic(),
      "forever:1s": {},
    });

    const dataflowlogic = await _leafloopyspell.dataflow(createLambdaCtrl())({
      refnode: "node-1",
      refnodedata: { leaf: { logic: { type: "leafloopyspell", args: {} } } },
      nodelambda: [],
      contextuallambda: [],
    });

    const dataIn$ = new Subject();
    const ctrlIn$ = new Subject();
    const output$obj = dataflowlogic([{ _stream: dataIn$.pipe(map((value) => value)) }], {
      _stream: ctrlIn$,
      _config: {},
    });

    const outputs = [];
    output$obj._stream.subscribe((value) => {
      outputs.push(value);
    });

    ctrlIn$.next({ event: "arm" });
    vi.advanceTimersByTime(10);

    dataIn$.next("one");
    vi.advanceTimersByTime(10);

    dataIn$.next("two");
    vi.advanceTimersByTime(10);

    expect(outputs).toEqual(["one", "two"]);
  });

  it("does not process control-only events after arming forever mode", async () => {
    etaReduceLambdaGraphs.mockResolvedValue({
      _default: makeIdentityLeafLogic(),
      "forever:1s": {},
    });

    const dataflowlogic = await _leafloopyspell.dataflow(createLambdaCtrl())({
      refnode: "node-1",
      refnodedata: { leaf: { logic: { type: "leafloopyspell", args: {} } } },
      nodelambda: [],
      contextuallambda: [],
    });

    const dataIn$ = new ReplaySubject(1);
    const ctrlIn$ = new Subject();
    const output$obj = dataflowlogic([{ _stream: dataIn$.pipe(map((value) => value)) }], {
      _stream: ctrlIn$,
      _config: {},
    });

    const outputs = [];
    output$obj._stream.subscribe((value) => {
      outputs.push(value);
    });
    const controlSignals = [];
    output$obj._control._stream.subscribe((value) => {
      controlSignals.push(value);
    });

    dataIn$.next("seed");
    ctrlIn$.next({ event: "arm" });
    vi.advanceTimersByTime(250);

    ctrlIn$.next({ event: "click-1" });
    vi.advanceTimersByTime(250);

    ctrlIn$.next({ event: "click-2" });
    vi.advanceTimersByTime(250);

    expect(outputs).toEqual(["seed"]);
    expect(controlSignals.length).toBeGreaterThan(0);

    vi.advanceTimersByTime(1200);
    ctrlIn$.next({ event: "click-after-timeout" });
    vi.advanceTimersByTime(10);

    expect(outputs).toEqual(["seed"]);
  });

  it("keeps elementio payload in dataflow while controlflow remains trigger-only", async () => {
    etaReduceLambdaGraphs.mockResolvedValue({
      _default: makeIdentityLeafLogic(),
      "forever:1s": {},
      bypass: {},
    });

    const dataflowlogic = await _leafloopyspell.dataflow(createLambdaCtrl())({
      refnode: "node-1",
      refnodedata: { leaf: { logic: { type: "leafloopyspell", args: {} } } },
      nodelambda: [],
      contextuallambda: [],
    });

    const dataIn$ = new ReplaySubject(1);
    const ctrlIn$ = new Subject();
    const output$obj = dataflowlogic([{ _stream: dataIn$.pipe(map((value) => value)) }], {
      _stream: ctrlIn$,
      _config: {},
    });

    const outputs = [];
    output$obj._stream.subscribe((value) => {
      outputs.push(value);
    });
    const controlSignals = [];
    output$obj._control._stream.subscribe((value) => {
      controlSignals.push(value);
    });

    const elementioBottle = doBottle("elementio", { action: "click", topic: "hero" });

    dataIn$.next(elementioBottle);
    ctrlIn$.next({ event: "arm" });
    vi.advanceTimersByTime(250);

    ctrlIn$.next({ event: "click-1" });
    vi.advanceTimersByTime(250);

    expect(outputs.length).toBeGreaterThan(0);
    expect(outputs.every((value) => value === elementioBottle)).toBe(true);
    expect(controlSignals.length).toBeGreaterThan(0);
    expect(
      controlSignals.every(
        (value) => value && typeof value === "object" && value._bname === undefined,
      ),
    ).toBe(true);
  });

  it("replays cached bypass dataplane output on downstream control-driven ticks (baseline)", async () => {
    etaReduceLambdaGraphs.mockResolvedValue({
      _default: makeIdentityLeafLogic(),
      "forever:1s": {},
      bypass: {},
    });

    const dataflowlogic = await _leafloopyspell.dataflow(createLambdaCtrl())({
      refnode: "node-1",
      refnodedata: { leaf: { logic: { type: "leafloopyspell", args: {} } } },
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

    const eventA = doBottle("elementio", { action: "click-a", topic: "hero" });
    const eventB = doBottle("elementio", { action: "click-b", topic: "cards" });
    const eventC = doBottle("elementio", { action: "click-c", topic: "footer" });

    dataIn$.next(eventA);
    ctrlIn$.next({ event: "tick-a" });
    vi.advanceTimersByTime(10);
    dataIn$.next(eventB);
    ctrlIn$.next({ event: "tick-b" });
    vi.advanceTimersByTime(10);
    dataIn$.next(eventC);
    ctrlIn$.next({ event: "tick-c" });
    vi.advanceTimersByTime(10);

    expect(downstream.length).toBeGreaterThanOrEqual(3);
    expect(downstream.every((value) => value === eventA)).toBe(true);
  });

  it("emits in-order dataplane events when node:leafloopyspell is opted into policy mode", async () => {
    etaReduceLambdaGraphs.mockResolvedValue({
      _default: makeIdentityLeafLogic(),
      "forever:1s": {},
      bypass: {},
    });

    const dataflowlogic = await _leafloopyspell.dataflow(createLambdaCtrl())({
      refnode: "node-1",
      refnodedata: { leaf: { logic: { type: "leafloopyspell", args: {} } } },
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

    const eventA = doBottle("elementio", { action: "click-a", topic: "hero" });
    const eventB = doBottle("elementio", { action: "click-b", topic: "cards" });
    const eventC = doBottle("elementio", { action: "click-c", topic: "footer" });

    dataIn$.next(eventA);
    ctrlIn$.next({ event: "tick-a" });
    vi.advanceTimersByTime(10);
    dataIn$.next(eventB);
    ctrlIn$.next({ event: "tick-b" });
    vi.advanceTimersByTime(10);
    dataIn$.next(eventC);
    ctrlIn$.next({ event: "tick-c" });
    vi.advanceTimersByTime(10);

    expect(downstream).toEqual([eventA, eventB, eventC]);
  });

  it("keeps legacy replay behavior when trigger policy is disabled", async () => {
    etaReduceLambdaGraphs.mockResolvedValue({
      _default: makeIdentityLeafLogic(),
      "forever:1s": {},
      bypass: {},
    });

    const dataflowlogic = await _leafloopyspell.dataflow(createLambdaCtrl())({
      refnode: "node-1",
      refnodedata: { leaf: { logic: { type: "leafloopyspell", args: {} } } },
      nodelambda: [],
      contextuallambda: [],
    });

    const dataIn$ = new Subject();
    const ctrlIn$ = new Subject();
    const output$obj = dataflowlogic([{ _stream: dataIn$ }], {
      _stream: ctrlIn$,
      _config: {
        featureFlags: {
          enableTriggerPolicy: false,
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

    const eventA = doBottle("elementio", { action: "click-a", topic: "hero" });
    const eventB = doBottle("elementio", { action: "click-b", topic: "cards" });
    const eventC = doBottle("elementio", { action: "click-c", topic: "footer" });

    dataIn$.next(eventA);
    ctrlIn$.next({ event: "tick-a" });
    vi.advanceTimersByTime(10);
    dataIn$.next(eventB);
    ctrlIn$.next({ event: "tick-b" });
    vi.advanceTimersByTime(10);
    dataIn$.next(eventC);
    ctrlIn$.next({ event: "tick-c" });
    vi.advanceTimersByTime(10);

    expect(downstream.length).toBeGreaterThanOrEqual(3);
    expect(downstream.every((value) => value === eventA)).toBe(true);
  });

  it("treats forever-only label as implicit await:false until timeout", async () => {
    etaReduceLambdaGraphs.mockResolvedValue({
      "forever:1s": {},
    });

    const dataflowlogic = await _leafloopyspell.dataflow(createLambdaCtrl())({
      refnode: "node-1",
      refnodedata: { leaf: { logic: { type: "leafloopyspell", args: {} } } },
      nodelambda: [],
      contextuallambda: [],
    });

    const dataIn$ = new ReplaySubject(1);
    const ctrlIn$ = new Subject();
    const output$obj = dataflowlogic([{ _stream: dataIn$.pipe(map((value) => value)) }], {
      _stream: ctrlIn$,
      _config: {},
    });

    const outputs = [];
    output$obj._stream.subscribe((value) => {
      outputs.push(value);
    });
    const controlSignals = [];
    output$obj._control._stream.subscribe((value) => {
      controlSignals.push(value);
    });

    dataIn$.next("one");
    ctrlIn$.next({ event: "one" });
    vi.advanceTimersByTime(20);

    dataIn$.next("two");
    ctrlIn$.next({ event: "two" });
    vi.advanceTimersByTime(20);

    expect(outputs).toEqual(["one", "two"]);

    vi.advanceTimersByTime(1200);

    expect(outputs).toEqual(["one", "two"]);
  });

  it("runs forever mode from data events without requiring control events", async () => {
    etaReduceLambdaGraphs.mockResolvedValue({
      _default: makeIdentityLeafLogic(),
      "forever:1s": {},
    });

    const dataflowlogic = await _leafloopyspell.dataflow(createLambdaCtrl())({
      refnode: "node-1",
      refnodedata: { leaf: { logic: { type: "leafloopyspell", args: {} } } },
      nodelambda: [],
      contextuallambda: [],
    });

    const dataIn$ = new Subject();
    const ctrlIn$ = new Subject();
    const output$obj = dataflowlogic([{ _stream: dataIn$.pipe(map((value) => value)) }], {
      _stream: ctrlIn$,
      _config: {},
    });

    const outputs = [];
    output$obj._stream.subscribe((value) => {
      outputs.push(value);
    });

    dataIn$.next("one");
    vi.advanceTimersByTime(10);
    dataIn$.next("two");
    vi.advanceTimersByTime(10);

    expect(outputs).toEqual(["one", "two"]);

    vi.advanceTimersByTime(1200);
    dataIn$.next("three");
    vi.advanceTimersByTime(10);

    expect(outputs).toEqual(["one", "two"]);
  });

  it("keeps forever mode reactive by default without self-iterating _default output", async () => {
    etaReduceLambdaGraphs.mockResolvedValue({
      _default: makeIncrementLeafLogic(),
      "forever:1s": {},
      "await:1s": {
        _default: makeAwaitAtLeastLeafLogic(3),
      },
    });

    const dataflowlogic = await _leafloopyspell.dataflow(createLambdaCtrl())({
      refnode: "node-1",
      refnodedata: { leaf: { logic: { type: "leafloopyspell", args: {} } } },
      nodelambda: [],
      contextuallambda: [],
    });

    const dataIn$ = new Subject();
    const ctrlIn$ = new Subject();
    const output$obj = dataflowlogic([{ _stream: dataIn$.pipe(map((value) => value)) }], {
      _stream: ctrlIn$,
      _config: {},
    });

    const outputs = [];
    output$obj._stream.subscribe((value) => {
      outputs.push(value);
    });

    ctrlIn$.next({ event: "arm" });
    vi.advanceTimersByTime(10);

    dataIn$.next(0);
    vi.advanceTimersByTime(80);

    expect(outputs).toEqual([1]);
  });

  it("optionally self-iterates forever mode when _default emits dataplane output", async () => {
    etaReduceLambdaGraphs.mockResolvedValue({
      _default: makeIncrementLeafLogic(),
      "forever:1s": {},
    });

    const dataflowlogic = await _leafloopyspell.dataflow(createLambdaCtrl())({
      refnode: "node-1",
      refnodedata: {
        leaf: {
          logic: {
            type: "leafloopyspell",
            args: {
              foreverSelfIterate: true,
              foreverSelfIterateDelayMs: 1,
            },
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
      _config: {},
    });

    const outputs = [];
    output$obj._stream.subscribe((value) => {
      outputs.push(value);
    });

    ctrlIn$.next({ event: "arm" });
    vi.advanceTimersByTime(10);

    dataIn$.next(0);
    vi.advanceTimersByTime(100);

    expect(outputs.length).toBeGreaterThan(1);
    expect(outputs[0]).toBe(1);
    expect(outputs[1]).toBe(2);
  });

  it("runs await branch with _default dataplane output when await label exists", async () => {
    etaReduceLambdaGraphs.mockResolvedValue({
      _default: makeIdentityLeafLogic(),
      await: {
        _default: makeAwaitFalseLeafLogic(),
      },
    });

    const dataflowlogic = await _leafloopyspell.dataflow(createLambdaCtrl())({
      refnode: "node-1",
      refnodedata: { leaf: { logic: { type: "leafloopyspell", args: {} } } },
      nodelambda: [],
      contextuallambda: [],
    });

    const dataIn$ = new ReplaySubject(1);
    const ctrlIn$ = new Subject();
    const output$obj = dataflowlogic([{ _stream: dataIn$.pipe(map((value) => value)) }], {
      _stream: ctrlIn$,
      _config: {},
    });

    const outputs = [];
    output$obj._stream.subscribe((value) => {
      outputs.push(value);
    });

    dataIn$.next("one");
    ctrlIn$.next({ event: "arm" });
    vi.advanceTimersByTime(10);

    dataIn$.next("two");
    vi.advanceTimersByTime(10);

    expect(outputs).toEqual(["one", "two"]);
  });

  it("runs await mode from data events without requiring control events", async () => {
    etaReduceLambdaGraphs.mockResolvedValue({
      _default: makeIdentityLeafLogic(),
      "await:1s": {
        _default: makeAwaitFalseLeafLogic(),
      },
    });

    const dataflowlogic = await _leafloopyspell.dataflow(createLambdaCtrl())({
      refnode: "node-1",
      refnodedata: { leaf: { logic: { type: "leafloopyspell", args: {} } } },
      nodelambda: [],
      contextuallambda: [],
    });

    const dataIn$ = new Subject();
    const ctrlIn$ = new Subject();
    const output$obj = dataflowlogic([{ _stream: dataIn$.pipe(map((value) => value)) }], {
      _stream: ctrlIn$,
      _config: {},
    });

    const outputs = [];
    output$obj._stream.subscribe((value) => {
      outputs.push(value);
    });

    dataIn$.next("one");
    vi.advanceTimersByTime(10);
    dataIn$.next("two");
    vi.advanceTimersByTime(10);

    expect(outputs).toEqual(["one", "two"]);

    vi.advanceTimersByTime(1200);
    dataIn$.next("three");
    vi.advanceTimersByTime(10);

    expect(outputs).toEqual(["one", "two"]);
  });

  it("emits control-aligned dataplane values in stream+forever mode for downstream pairing", async () => {
    etaReduceLambdaGraphs.mockResolvedValue({
      _default: makeIdentityLeafLogic(),
      stream: {},
      "forever:1s": {},
    });

    const dataflowlogic = await _leafloopyspell.dataflow(createLambdaCtrl())({
      refnode: "node-1",
      refnodedata: { leaf: { logic: { type: "leafloopyspell", args: {} } } },
      nodelambda: [],
      contextuallambda: [],
    });

    const dataIn$ = new Subject();
    const ctrlIn$ = new Subject();
    const output$obj = dataflowlogic([{ _stream: dataIn$.pipe(map((value) => value)) }], {
      _stream: ctrlIn$,
      _config: {},
    });

    const outputs = [];
    output$obj._stream.subscribe((value) => {
      outputs.push(value);
    });
    const downstreamPairs = [];
    output$obj._control._stream
      .pipe(
        withLatestFrom(output$obj._stream),
        map(([_ctrl, dataOut]) => dataOut),
      )
      .subscribe((value) => {
        downstreamPairs.push(value);
      });

    const emit = (value, advanceMs = 20) => {
      vi.advanceTimersByTime(advanceMs);
      dataIn$.next(value);
      ctrlIn$.next({ event: value });
      vi.advanceTimersByTime(20);
    };

    emit("one");
    emit("two");
    emit("three");

    expect(outputs).toEqual(["one", "two", "three"]);
    expect(downstreamPairs).toEqual(["one", "two", "three"]);
  });

  it("emits final dataplane value before await:true exit for downstream pairing", async () => {
    etaReduceLambdaGraphs.mockResolvedValue({
      _default: makeIdentityLeafLogic(),
      "await:1s": {
        _default: makeAwaitTrueLeafLogic(),
      },
    });

    const dataflowlogic = await _leafloopyspell.dataflow(createLambdaCtrl())({
      refnode: "node-1",
      refnodedata: { leaf: { logic: { type: "leafloopyspell", args: {} } } },
      nodelambda: [],
      contextuallambda: [],
    });

    const dataIn$ = new Subject();
    const ctrlIn$ = new Subject();
    const output$obj = dataflowlogic([{ _stream: dataIn$.pipe(map((value) => value)) }], {
      _stream: ctrlIn$,
      _config: {},
    });

    const outputs = [];
    output$obj._stream.subscribe((value) => {
      outputs.push(value);
    });
    const downstreamPairs = [];
    output$obj._control._stream
      .pipe(
        withLatestFrom(output$obj._stream),
        map(([_ctrl, dataOut]) => dataOut),
      )
      .subscribe((value) => {
        downstreamPairs.push(value);
      });

    dataIn$.next("one");
    ctrlIn$.next({ event: "one" });
    vi.advanceTimersByTime(20);

    dataIn$.next("two");
    ctrlIn$.next({ event: "two" });
    vi.advanceTimersByTime(20);

    expect(outputs.length).toBeGreaterThan(0);
    expect(outputs[0]).toBe("one");
    expect(downstreamPairs.length).toBeGreaterThan(0);
    expect(downstreamPairs[0]).toBe("one");
  });
});

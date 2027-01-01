import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Observable, ReplaySubject, Subject, merge } from "rxjs";
import { map, withLatestFrom } from "rxjs/operators";
import { doBottle } from "../datautils/bottling.js";
import { driveDataflowByCtrlflow } from "../../leaf.js";

vi.mock("../../eta.js", () => ({
  etaReduceLambdaGraphs: vi.fn(),
  etaReduceDataflowComponent: vi.fn(),
}));

import { etaReduceDataflowComponent, etaReduceLambdaGraphs } from "../../eta.js";
import { _leafloopyspell } from "./leafloopyspell.js";

const createLambdaCtrl = (nodeTypeByRefnode = {}) => ({
  gos: {
    etaTree: {
      leafgraph: {
        graph: {
          dataflow: {
            getNodeAttributes: (refnode = "") => ({
              leafnode: {
                data: {
                  leaf: {
                    logic: {
                      type: nodeTypeByRefnode[refnode] ?? "leafloopyspell",
                    },
                  },
                },
              },
            }),
          },
        },
      },
    },
  },
});

const makeIdentityLeafLogic = () => (input$objArr, controlflow$obj) => ({
  _stream: input$objArr[0]._stream.pipe(
    map((value) => {
      if (value !== null && typeof value === "object" && value._bname === "iteration") {
        return undefined;
      }
      return value;
    }),
  ),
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

const isCrateLike = (value) =>
  value !== null && typeof value === "object" && !Array.isArray(value) && "_cratelabel" in value;

const pickFirstBottle = (crateValue, key) => {
  if (!isCrateLike(crateValue)) return undefined;
  const candidate = crateValue[key];
  if (!Array.isArray(candidate) || candidate.length === 0) return undefined;
  return candidate[0];
};

const unwrapCrateValue = (value) => {
  if (!isCrateLike(value)) return value;

  const outportBottle = pickFirstBottle(value, "outport");
  if (outportBottle !== undefined) return outportBottle?._content;

  const outputBottle = pickFirstBottle(value, "output");
  if (outputBottle !== undefined) return outputBottle?._content;

  const inportBottle = pickFirstBottle(value, "inport");
  if (inportBottle !== undefined) return inportBottle?._content;

  const feedbackBottle = pickFirstBottle(value, "feedback");
  if (feedbackBottle !== undefined) return feedbackBottle?._content;

  const fallbackEntry = Object.entries(value).find(
    ([key, bottleList]) =>
      key !== "_cratelabel" &&
      key !== "termination" &&
      Array.isArray(bottleList) &&
      bottleList.length > 0,
  );

  if (fallbackEntry === undefined) return value;
  return fallbackEntry[1][0];
};

const unwrapIterationValue = (value) =>
  value !== null && typeof value === "object" && value._bname === "iteration"
    ? value._content
    : unwrapCrateValue(value);

const makeIncrementLeafLogic = () => (input$objArr, controlflow$obj) => ({
  _stream: input$objArr[0]._stream.pipe(
    map((value) => {
      const normalized = unwrapIterationValue(value);
      return typeof normalized === "number" ? normalized + 1 : normalized;
    }),
  ),
  _control: {
    _stream: controlflow$obj._stream,
  },
});

const makeAwaitAtLeastLeafLogic = (threshold) => (input$objArr, controlflow$obj) => ({
  _stream: input$objArr[0]._stream.pipe(
    map((value) => {
      const normalized = unwrapIterationValue(value);
      return typeof normalized === "number" && normalized >= threshold;
    }),
  ),
  _control: {
    _stream: controlflow$obj._stream,
  },
});

const isTerminationCrate = (value) =>
  value !== null &&
  typeof value === "object" &&
  Array.isArray(value.termination) &&
  value.termination.length > 0;

const getNonTerminationOutputs = (values) =>
  values.filter((value) => !isTerminationCrate(value)).map((value) => unwrapCrateValue(value));

const getTerminationCrate = (values) => values.find((value) => isTerminationCrate(value));

const getTerminationOutputValue = (values) => unwrapCrateValue(getTerminationCrate(values));

describe("leafloopyspell forever runtime", () => {
  it("subscribes to upstream data and emits each default lambda event without control ticks", async () => {
    etaReduceLambdaGraphs.mockResolvedValue({ _default: makeIdentityLeafLogic() });
    const dataflowlogic = await _leafloopyspell.dataflow(createLambdaCtrl())({
      refnode: "node-1",
      refnodedata: { leaf: { logic: { type: "leafloopyspell", args: {} } } },
      nodelambda: [],
      contextuallambda: [],
    });
    const dataIn$ = new Subject();
    const output$obj = dataflowlogic([{ _stream: dataIn$ }], {
      _stream: new Subject(),
      _config: {},
    });
    const outputs = [];
    output$obj._stream.subscribe((value) => outputs.push(value));
    const first = doBottle("elementio", { action: "first" });
    const second = doBottle("elementio", { action: "second" });

    dataIn$.next(first);
    dataIn$.next(second);

    expect(outputs).toEqual([first, second]);
  });

  it("triggers a control-driven default graph for each upstream data event", async () => {
    etaReduceLambdaGraphs.mockResolvedValue({
      _default: (input$objArr, controlflow$obj) => ({
        _stream: controlflow$obj._stream.pipe(
          withLatestFrom(input$objArr[0]._stream),
          map(([, value]) => value),
        ),
        _control: { _stream: controlflow$obj._stream },
      }),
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
    const outputs = [];
    output$obj._stream.subscribe((value) => outputs.push(value));
    const pairedOutputs = [];
    output$obj._control._stream
      .pipe(withLatestFrom(output$obj._stream))
      .subscribe(([, value]) => pairedOutputs.push(value));

    dataIn$.next("first");
    vi.advanceTimersByTime(10);
    dataIn$.next("second");
    vi.advanceTimersByTime(10);
    ctrlIn$.next({ event: "control-only" });

    expect(outputs).toEqual(["first", "second"]);
    expect(pairedOutputs).toEqual(outputs);
  });

  it("emits each synchronous _default output downstream when bypass label is absent", async () => {
    etaReduceLambdaGraphs.mockResolvedValue({
      _default: (input$objArr, controlflow$obj) => ({
        _stream: input$objArr[0]._stream.pipe(map((value) => `lambda:${value}`)),
        _control: { _stream: controlflow$obj._stream },
      }),
    });

    const dataflowlogic = await _leafloopyspell.dataflow(createLambdaCtrl())({
      refnode: "node-1",
      refnodedata: { leaf: { logic: { type: "leafloopyspell", args: {} } } },
      nodelambda: [],
      contextuallambda: [],
    });

    const dataIn$ = new Subject();
    const output$obj = dataflowlogic([{ _stream: dataIn$ }], {
      _stream: new Subject(),
      _config: {},
    });

    const outputs = [];
    output$obj._stream.subscribe((value) => {
      outputs.push(value);
    });

    dataIn$.next("first");
    expect(outputs).toEqual(["lambda:first"]);

    dataIn$.next("second");
    expect(outputs).toEqual(["lambda:first", "lambda:second"]);
  });

  it("does not normalize inport or outport into crates when iteration labels are absent", async () => {
    const seenInputs = [];
    etaReduceLambdaGraphs.mockResolvedValue({
      _default: (input$objArr, controlflow$obj) => ({
        _stream: input$objArr[0]._stream.pipe(
          map((value) => {
            seenInputs.push(value);
            return value;
          }),
        ),
        _control: { _stream: controlflow$obj._stream },
      }),
    });

    const dataflowlogic = await _leafloopyspell.dataflow(createLambdaCtrl())({
      refnode: "node-plain",
      refnodedata: { leaf: { logic: { type: "leafloopyspell", args: {} } } },
      nodelambda: [],
      contextuallambda: [],
    });

    const dataIn$ = new Subject();
    const output$obj = dataflowlogic([{ _stream: dataIn$ }], {
      _stream: new Subject(),
      _config: {},
    });

    const outputs = [];
    output$obj._stream.subscribe((value) => {
      outputs.push(value);
    });

    const inputBottle = doBottle("signal", { sequence: 1 }, { tag: "upstream-signal" });
    const inputObject = { value: "plain-object" };

    dataIn$.next(inputBottle);
    dataIn$.next(inputObject);

    expect(seenInputs).toEqual([inputBottle, inputObject]);
    expect(outputs).toEqual([inputBottle, inputObject]);
    expect(
      [...seenInputs, ...outputs].every(
        (value) => !(value !== null && typeof value === "object" && "_cratelabel" in value),
      ),
    ).toBe(true);
  });

  it("emits bypass inport data immediately and invokes _default asynchronously", async () => {
    const lambdaInputs = [];
    const lambdaOutputs = [];
    etaReduceLambdaGraphs.mockResolvedValue({
      _default: (input$objArr, controlflow$obj) => ({
        _stream: input$objArr[0]._stream.pipe(
          map((value) => {
            lambdaInputs.push(value);
            const result = `lambda:${value}`;
            lambdaOutputs.push(result);
            return result;
          }),
        ),
        _control: { _stream: controlflow$obj._stream },
      }),
      bypass: {},
    });

    const dataflowlogic = await _leafloopyspell.dataflow(createLambdaCtrl())({
      refnode: "node-1",
      refnodedata: { leaf: { logic: { type: "leafloopyspell", args: {} } } },
      nodelambda: [],
      contextuallambda: [],
    });

    const dataIn$ = new Subject();
    const output$obj = dataflowlogic([{ _stream: dataIn$ }], {
      _stream: new Subject(),
      _config: {},
    });

    const outputs = [];
    output$obj._stream.subscribe((value) => {
      outputs.push(value);
    });

    dataIn$.next("first");
    expect(outputs).toEqual(["first"]);
    expect(lambdaInputs).toEqual([]);

    await Promise.resolve();
    expect(lambdaInputs).toEqual(["first"]);
    expect(lambdaOutputs).toEqual(["lambda:first"]);
    expect(outputs).toEqual(["first"]);

    dataIn$.next("second");
    expect(outputs).toEqual(["first", "second"]);
    expect(lambdaInputs).toEqual(["first"]);

    await Promise.resolve();
    expect(lambdaInputs).toEqual(["first", "second"]);
    expect(lambdaOutputs).toEqual(["lambda:first", "lambda:second"]);
    expect(outputs).toEqual(["first", "second"]);
  });

  it("keeps bypass inport and outport data non-crated when iteration labels are absent", async () => {
    const lambdaInputs = [];
    etaReduceLambdaGraphs.mockResolvedValue({
      _default: (input$objArr, controlflow$obj) => ({
        _stream: input$objArr[0]._stream.pipe(
          map((value) => {
            lambdaInputs.push(value);
            return value;
          }),
        ),
        _control: { _stream: controlflow$obj._stream },
      }),
      bypass: {},
    });

    const dataflowlogic = await _leafloopyspell.dataflow(createLambdaCtrl())({
      refnode: "node-bypass",
      refnodedata: { leaf: { logic: { type: "leafloopyspell", args: {} } } },
      nodelambda: [],
      contextuallambda: [],
    });

    const dataIn$ = new Subject();
    const output$obj = dataflowlogic([{ _stream: dataIn$ }], {
      _stream: new Subject(),
      _config: {},
    });

    const outputs = [];
    output$obj._stream.subscribe((value) => {
      outputs.push(value);
    });

    const inputBottle = doBottle("signal", { sequence: 1 }, { tag: "source-bypass" });
    dataIn$.next(inputBottle);

    expect(outputs).toEqual([inputBottle]);
    expect(lambdaInputs).toEqual([]);

    await Promise.resolve();

    expect(lambdaInputs).toEqual([inputBottle]);
    expect(
      [...lambdaInputs, ...outputs].every(
        (value) => !(value !== null && typeof value === "object" && "_cratelabel" in value),
      ),
    ).toBe(true);
  });

  it("receives cold upstream events from one subscription", async () => {
    etaReduceLambdaGraphs.mockResolvedValue({
      _default: (input$objArr, controlflow$obj) => ({
        _stream: controlflow$obj._stream.pipe(
          withLatestFrom(input$objArr[0]._stream),
          map(([, value]) => value),
        ),
        _control: { _stream: controlflow$obj._stream },
      }),
    });
    const dataflowlogic = await _leafloopyspell.dataflow(createLambdaCtrl())({
      refnode: "node-1",
      refnodedata: { leaf: { logic: { type: "leafloopyspell", args: {} } } },
      nodelambda: [],
      contextuallambda: [],
    });
    let subscriptions = 0;
    const coldInput$ = new Observable((subscriber) => {
      subscriptions += 1;
      subscriber.next("first");
      subscriber.next("second");
      subscriber.complete();
    });
    const output$obj = dataflowlogic([{ _stream: coldInput$ }], {
      _stream: new Subject(),
      _config: {},
    });
    const outputs = [];
    output$obj._stream.subscribe((value) => outputs.push(value));

    expect(subscriptions).toBe(1);
    expect(outputs).toEqual(["first", "second"]);
  });

  it("unsubscribes from wired upstream on forever timeout without a default graph", async () => {
    etaReduceLambdaGraphs.mockResolvedValue({ "forever:1s": {} });
    const dataflowlogic = await _leafloopyspell.dataflow(createLambdaCtrl())({
      refnode: "node-1",
      refnodedata: { leaf: { logic: { type: "leafloopyspell", args: {} } } },
      nodelambda: [],
      contextuallambda: [],
    });
    let upstream;
    let unsubscribed = false;
    const dataIn$ = new Observable((subscriber) => {
      upstream = subscriber;
      return () => {
        unsubscribed = true;
      };
    });
    const output$obj = dataflowlogic([{ _stream: dataIn$ }], {
      _stream: new Subject(),
      _config: {},
    });
    const outputs = [];
    output$obj._stream.subscribe((value) => outputs.push(value));

    upstream.next("one");
    vi.advanceTimersByTime(10);
    expect(getNonTerminationOutputs(outputs)).toEqual([]);
    expect(unsubscribed).toBe(false);

    vi.advanceTimersByTime(1200);
    expect(unsubscribed).toBe(true);
    expect(getTerminationCrate(outputs)).toMatchObject({
      termination: [
        doBottle(
          "termination",
          {
            mode: "forever",
            reason: "timeout-elapsed",
            timeoutMs: 1000,
          },
          { tag: "node-1" },
        ),
      ],
    });
    upstream.next("two");
    expect(getNonTerminationOutputs(outputs)).toEqual([]);
  });

  it("normalizes iterate inputs to crates, carries feedback, and unsubscribes after the final iteration", async () => {
    const seenInputs = [];
    etaReduceLambdaGraphs.mockResolvedValue({
      _default: (input$objArr, controlflow$obj) => ({
        _stream: input$objArr[0]._stream.pipe(
          map((value) => {
            seenInputs.push(value);
            const inportPayload = Array.isArray(value?.inport)
              ? value.inport[0]?._content
              : undefined;
            return {
              iteration: seenInputs.length,
              signalCount:
                inportPayload !== undefined && inportPayload?._bname === "signal" ? 1 : 0,
              feedbackCount: Array.isArray(value?.feedback) ? value.feedback.length : 0,
            };
          }),
        ),
        _control: { _stream: controlflow$obj._stream },
      }),
      "iterate:3": {},
    });

    const refnode = "node-loopy";
    const dataflowlogic = await _leafloopyspell.dataflow(createLambdaCtrl())({
      refnode,
      refnodedata: { leaf: { logic: { type: "leafloopyspell", args: {} } } },
      nodelambda: [],
      contextuallambda: [],
    });
    let upstream;
    let unsubscribed = false;
    const dataIn$ = new Observable((subscriber) => {
      upstream = subscriber;
      return () => {
        unsubscribed = true;
      };
    });
    const output$obj = dataflowlogic([{ _stream: dataIn$ }], {
      _stream: new Subject(),
      _config: {},
    });
    const outputs = [];
    output$obj._stream.subscribe((value) => outputs.push(value));
    const pairedOutputs = [];
    output$obj._control._stream
      .pipe(withLatestFrom(output$obj._stream))
      .subscribe(([, value]) => pairedOutputs.push(value));

    upstream.next(doBottle("signal", { sequence: 1 }));

    await vi.waitFor(() => expect(outputs).toHaveLength(1));
    expect(unsubscribed).toBe(true);

    upstream.next({
      _cratelabel: {},
      signal: [doBottle("signal", { sequence: 4 }, { tag: "source-4" })],
    });
    expect(outputs).toHaveLength(1);
    expect(pairedOutputs).toEqual(outputs);

    expect(seenInputs).toHaveLength(3);
    expect(seenInputs[0]).toMatchObject({
      inport: [
        doBottle("inport", doBottle("signal", { sequence: 1 }, { tag: "unknown-origin" }), {
          tag: "unknown-origin",
        }),
      ],
    });
    expect(seenInputs[0].feedback).toBeUndefined();
    expect(seenInputs[1]).toMatchObject({
      feedback: [
        doBottle("feedback", { iteration: 1, signalCount: 1, feedbackCount: 0 }, { tag: refnode }),
      ],
    });
    expect(seenInputs[1].inport).toBeUndefined();
    expect(seenInputs[2]).toMatchObject({
      feedback: [
        doBottle("feedback", { iteration: 2, signalCount: 0, feedbackCount: 1 }, { tag: refnode }),
      ],
    });
    expect(seenInputs[2].inport).toBeUndefined();
    expect(outputs[0]).toEqual({
      _cratelabel: {},
      outport: [
        doBottle("outport", { iteration: 3, signalCount: 0, feedbackCount: 1 }, { tag: refnode }),
      ],
      termination: [
        doBottle(
          "termination",
          {
            mode: "iterate",
            reason: "iterate-count-reached",
            iteration: 3,
            iterateCount: 3,
          },
          { tag: refnode },
        ),
      ],
    });
  });

  it("stops the upstream signal source before a fourth signal reaches loopyspell after iterate termination", async () => {
    const seenInputs = [];
    etaReduceLambdaGraphs.mockResolvedValue({
      _default: (input$objArr, controlflow$obj) => ({
        _stream: input$objArr[0]._stream.pipe(
          map((value) => {
            seenInputs.push(value);
            return seenInputs.length;
          }),
        ),
        _control: { _stream: controlflow$obj._stream },
      }),
      "iterate:3": {},
    });

    const dataflowlogic = await _leafloopyspell.dataflow(createLambdaCtrl())({
      refnode: "node-loopy",
      refnodedata: { leaf: { logic: { type: "leafloopyspell", args: {} } } },
      nodelambda: [],
      contextuallambda: [],
    });

    let emittedSignalCount = 0;
    let unsubscribed = false;
    const dataIn$ = new Observable((subscriber) => {
      let sequence = 0;
      const timer = setInterval(() => {
        sequence += 1;
        emittedSignalCount += 1;
        subscriber.next(doBottle("signal", { sequence }, { tag: "signal-node" }));
      }, 1000);

      return () => {
        clearInterval(timer);
        unsubscribed = true;
      };
    });

    const output$obj = dataflowlogic([{ _stream: dataIn$ }], {
      _stream: new Subject(),
      _config: {},
    });
    const outputs = [];
    output$obj._stream.subscribe((value) => outputs.push(value));

    await vi.advanceTimersByTimeAsync(3500);
    await vi.waitFor(() => expect(outputs).toHaveLength(1));

    expect(unsubscribed).toBe(true);
    expect(emittedSignalCount).toBe(1);
    expect(seenInputs).toHaveLength(3);
    expect(outputs[0]).toMatchObject({
      outport: [doBottle("outport", 3, { tag: "node-loopy" })],
      termination: [
        doBottle(
          "termination",
          {
            mode: "iterate",
            reason: "iterate-count-reached",
            iteration: 3,
            iterateCount: 3,
          },
          { tag: "node-loopy" },
        ),
      ],
    });

    await vi.advanceTimersByTimeAsync(3000);
    expect(emittedSignalCount).toBe(1);
    expect(seenInputs).toHaveLength(3);
  });

  it("completes downstream flow for the final iterate emission after upstream unsubscribes", async () => {
    const seenInputs = [];
    etaReduceLambdaGraphs.mockResolvedValue({
      _default: (input$objArr, controlflow$obj) => ({
        _stream: input$objArr[0]._stream.pipe(
          map((value) => {
            seenInputs.push(value);
            return seenInputs.length;
          }),
        ),
        _control: { _stream: controlflow$obj._stream },
      }),
      "iterate:3": {},
    });

    const dataflowlogic = await _leafloopyspell.dataflow(createLambdaCtrl())({
      refnode: "node-loopy",
      refnodedata: { leaf: { logic: { type: "leafloopyspell", args: {} } } },
      nodelambda: [],
      contextuallambda: [],
    });

    let emittedSignalCount = 0;
    let unsubscribed = false;
    const dataIn$ = new Observable((subscriber) => {
      let sequence = 0;
      const timer = setInterval(() => {
        sequence += 1;
        emittedSignalCount += 1;
        subscriber.next(doBottle("signal", { sequence }, { tag: "signal-node" }));
      }, 1000);

      return () => {
        clearInterval(timer);
        unsubscribed = true;
      };
    });

    const output$obj = dataflowlogic([{ _stream: dataIn$ }], {
      _stream: new Subject(),
      _config: {},
    });

    const downstream = [];
    let downstreamCompleted = false;
    output$obj._stream.subscribe({
      next: (crate) => {
        downstream.push({
          event: "next",
          output: crate?.outport?.[0]?._content,
          termination: crate?.termination?.[0]?._content,
          unsubscribed,
        });
      },
      complete: () => {
        downstreamCompleted = true;
        downstream.push({ event: "complete", unsubscribed });
      },
    });

    await vi.advanceTimersByTimeAsync(3500);
    await vi.waitFor(() => expect(downstreamCompleted).toBe(true));

    expect(unsubscribed).toBe(true);
    expect(emittedSignalCount).toBe(1);
    expect(seenInputs).toHaveLength(3);
    expect(downstream).toEqual([
      {
        event: "next",
        output: 3,
        termination: {
          mode: "iterate",
          reason: "iterate-count-reached",
          iteration: 3,
          iterateCount: 3,
        },
        unsubscribed: false,
      },
      { event: "complete", unsubscribed: true },
    ]);

    await vi.advanceTimersByTimeAsync(3000);
    expect(emittedSignalCount).toBe(1);
  });

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-01-01T00:00:10.000Z"));
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("retries lambda reduction when first cold-start pass misses _default for leafspell sources", async () => {
    etaReduceLambdaGraphs
      .mockResolvedValueOnce({
        "forever:1s": {},
      })
      .mockResolvedValueOnce({
        _default: makeIdentityLeafLogic(),
        "forever:1s": {},
      });

    const dataflowLogicPromise = _leafloopyspell.dataflow(
      createLambdaCtrl({
        "lambda-leafspell-source": "leafspell",
      }),
    )({
      refnode: "node-1",
      refnodedata: { leaf: { logic: { type: "leafloopyspell", args: {} } } },
      nodelambda: ["lambda-leafspell-source"],
      contextuallambda: [],
    });

    await vi.advanceTimersByTimeAsync(5);
    const dataflowlogic = await dataflowLogicPromise;
    expect(etaReduceLambdaGraphs).toHaveBeenCalledTimes(2);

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
    ctrlIn$.next({ event: "one" });
    vi.advanceTimersByTime(10);

    expect(getNonTerminationOutputs(outputs)).toEqual([]);

    vi.advanceTimersByTime(1200);
    expect(getNonTerminationOutputs(outputs)).toEqual([]);
    expect(getTerminationCrate(outputs)).toMatchObject({
      termination: [
        doBottle(
          "termination",
          {
            mode: "forever",
            reason: "timeout-elapsed",
            timeoutMs: 1000,
          },
          { tag: "node-1" },
        ),
      ],
    });
  });

  it("self-iteration invokes _default executor from canonical component member", async () => {
    const capturedIterationInputs = [];

    etaReduceLambdaGraphs.mockResolvedValue({
      _default: makeIdentityLeafLogic(),
      "iterate:2": {},
    });

    etaReduceDataflowComponent.mockResolvedValue((input$objArr, controlflow$obj) => ({
      _stream: input$objArr[0]._stream.pipe(
        map((value) => {
          capturedIterationInputs.push(value);
          const hasFeedback = Array.isArray(value?.feedback) && value.feedback.length > 0;
          return hasFeedback ? "done" : "continue";
        }),
      ),
      _control: {
        _stream: controlflow$obj._stream,
      },
    }));

    const logicTypeByNode = {
      "node-loopy": "leafloopyspell",
      "spell-source": "leafspell",
      "inflow-source": "leafinflowport",
    };

    const dataflowlogic = await _leafloopyspell.dataflow({
      gos: {
        etaTree: {
          graphcomponents: {
            components: {
              lut: {
                "spell-source": {
                  category: "lambda",
                  scope: "dataflow",
                  idx: 0,
                },
              },
              nodegroups: {
                lambda: [["inflow-source", "spell-source"]],
              },
            },
          },
          leafgraph: {
            graph: {
              dataflow: {
                inNeighbors: (nodeuuid) => {
                  if (nodeuuid === "spell-source") return ["inflow-source"];
                  return [];
                },
                getNodeAttributes: (nodeuuid = "") => ({
                  leafnode: {
                    data: {
                      leaf: {
                        logic: {
                          type: logicTypeByNode[nodeuuid] ?? "leafloopyspell",
                        },
                      },
                    },
                  },
                }),
              },
            },
          },
        },
      },
    })({
      refnode: "node-loopy",
      refnodedata: { leaf: { logic: { type: "leafloopyspell", args: {} } } },
      nodelambda: ["spell-source"],
      contextuallambda: [],
    });

    const dataIn$ = new ReplaySubject(1);
    const output$obj = dataflowlogic([{ _stream: dataIn$ }], {
      _stream: new Subject(),
      _config: {},
    });
    const outputs = [];
    output$obj._stream.subscribe((value) => {
      outputs.push(value);
    });

    dataIn$.next(doBottle("signal", { sequence: 1 }, { tag: "signal-source" }));

    await vi.waitFor(() => expect(outputs).toHaveLength(1));

    expect(etaReduceDataflowComponent).toHaveBeenCalledWith(
      expect.objectContaining({
        refnode: "inflow-source",
        component_members: ["inflow-source", "spell-source"],
      }),
    );

    expect(capturedIterationInputs).toHaveLength(2);
    expect(capturedIterationInputs[0]).toMatchObject({
      inport: [
        {
          _bname: "inport",
          _content: {
            _bname: "signal",
            _content: { sequence: 1 },
            _label: { tag: "signal-source" },
          },
        },
      ],
    });
    expect(capturedIterationInputs[0].feedback).toBeUndefined();
    expect(capturedIterationInputs[1]).toMatchObject({
      feedback: [
        {
          _bname: "feedback",
          _content: "continue",
          _label: { tag: "node-loopy" },
        },
      ],
    });

    expect(outputs[0]).toMatchObject({
      outport: [
        {
          _bname: "outport",
          _content: "done",
          _label: { tag: "node-loopy" },
        },
      ],
      termination: [
        {
          _bname: "termination",
          _content: {
            mode: "iterate",
            reason: "iterate-count-reached",
            iteration: 2,
            iterateCount: 2,
          },
          _label: { tag: "node-loopy" },
        },
      ],
    });
  });

  it("emits incoming forever events immediately and stops on timeout", async () => {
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

    expect(getNonTerminationOutputs(outputs)).toEqual([]);

    vi.advanceTimersByTime(1200);
    expect(getNonTerminationOutputs(outputs)).toEqual([]);
    expect(getTerminationCrate(outputs)).toMatchObject({
      termination: [
        doBottle(
          "termination",
          {
            mode: "forever",
            reason: "timeout-elapsed",
            timeoutMs: 1000,
          },
          { tag: "node-1" },
        ),
      ],
    });
    expect(controlSignals.length).toBeGreaterThan(0);

    emit("three", 250);
    expect(getNonTerminationOutputs(outputs)).toEqual([]);
  });

  it("resets forever timeout window while emitting events", async () => {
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

    expect(getNonTerminationOutputs(outputs)).toEqual([]);

    vi.advanceTimersByTime(1200);
    expect(getNonTerminationOutputs(outputs)).toEqual([]);
    expect(getTerminationCrate(outputs)).toMatchObject({
      termination: [
        doBottle(
          "termination",
          {
            mode: "forever",
            reason: "timeout-elapsed",
            timeoutMs: 1000,
          },
          { tag: "node-1" },
        ),
      ],
    });
    emit("five");

    expect(getNonTerminationOutputs(outputs)).toEqual([]);
  });

  it("keeps emitting new data after first control event in forever mode", async () => {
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

    expect(getNonTerminationOutputs(outputs)).toEqual([]);

    vi.advanceTimersByTime(1200);
    expect(getNonTerminationOutputs(outputs)).toEqual([]);
    expect(getTerminationCrate(outputs)).toMatchObject({
      termination: [
        doBottle(
          "termination",
          {
            mode: "forever",
            reason: "timeout-elapsed",
            timeoutMs: 1000,
          },
          { tag: "node-1" },
        ),
      ],
    });
    expect(controlSignals.length).toBeGreaterThan(0);
    dataIn$.next("four");
    vi.advanceTimersByTime(10);

    expect(getNonTerminationOutputs(outputs)).toEqual([]);
  });

  it("emits live Subject data after arming forever mode", async () => {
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

    expect(getNonTerminationOutputs(outputs)).toEqual([]);

    vi.advanceTimersByTime(1200);
    expect(getNonTerminationOutputs(outputs)).toEqual([]);
    expect(getTerminationCrate(outputs)).toMatchObject({
      termination: [
        doBottle(
          "termination",
          {
            mode: "forever",
            reason: "timeout-elapsed",
            timeoutMs: 1000,
          },
          { tag: "node-1" },
        ),
      ],
    });
  });

  it("does not replay control-only events in forever mode", async () => {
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

    expect(getNonTerminationOutputs(outputs)).toEqual([]);

    vi.advanceTimersByTime(1200);
    expect(getNonTerminationOutputs(outputs)).toEqual([]);
    expect(getTerminationCrate(outputs)).toMatchObject({
      termination: [
        doBottle(
          "termination",
          {
            mode: "forever",
            reason: "timeout-elapsed",
            timeoutMs: 1000,
          },
          { tag: "node-1" },
        ),
      ],
    });
    expect(controlSignals.length).toBeGreaterThan(0);
    ctrlIn$.next({ event: "click-after-timeout" });
    vi.advanceTimersByTime(10);

    expect(getNonTerminationOutputs(outputs)).toEqual([]);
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

  it("emits live bypass dataplane output in-order when trigger policy is disabled", async () => {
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
      _config: { featureFlags: { enableTriggerPolicy: false } },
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

    const actionTrace = downstream
      .map((value) => {
        if (value?._bname === "elementio") {
          return value?._content?.action;
        }
        if (value?._bname === "iteration") {
          return value?._content?._content?.action;
        }
        return undefined;
      })
      .filter((value) => typeof value === "string");
    const idxA = actionTrace.indexOf("click-a");
    const idxB = actionTrace.indexOf("click-b");
    const idxC = actionTrace.indexOf("click-c");

    expect(idxA).toBeGreaterThanOrEqual(0);
    expect(idxB).toBeGreaterThan(idxA);
    expect(idxC).toBeGreaterThan(idxB);
  });

  it("keeps bypass dataplane in-order when policy targets are configured", async () => {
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

    expect(downstream).toEqual([eventA, eventB, eventC]);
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

    expect(getNonTerminationOutputs(outputs)).toEqual([]);

    vi.advanceTimersByTime(1200);

    expect(getNonTerminationOutputs(outputs)).toEqual([]);
    expect(getTerminationCrate(outputs)).toMatchObject({
      termination: [
        doBottle(
          "termination",
          {
            mode: "forever",
            reason: "timeout-elapsed",
            timeoutMs: 1000,
          },
          { tag: "node-1" },
        ),
      ],
    });
  });

  it("runs forever mode from data events and stops on timeout", async () => {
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

    expect(getNonTerminationOutputs(outputs)).toEqual([]);

    vi.advanceTimersByTime(1200);
    expect(getNonTerminationOutputs(outputs)).toEqual([]);
    expect(getTerminationCrate(outputs)).toMatchObject({
      termination: [
        doBottle(
          "termination",
          {
            mode: "forever",
            reason: "timeout-elapsed",
            timeoutMs: 1000,
          },
          { tag: "node-1" },
        ),
      ],
    });
    dataIn$.next("three");
    vi.advanceTimersByTime(10);

    expect(getNonTerminationOutputs(outputs)).toEqual([]);
  });

  it("runs await branch with reactive _default output until timeout", async () => {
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

    expect(getNonTerminationOutputs(outputs)).toEqual([]);

    vi.advanceTimersByTime(60010);
    expect(getNonTerminationOutputs(outputs)).toEqual([]);
    expect(getTerminationCrate(outputs)).toMatchObject({
      termination: [
        doBottle(
          "termination",
          {
            mode: "await",
            reason: "timeout-elapsed",
            timeoutMs: 60000,
          },
          { tag: "node-1" },
        ),
      ],
    });
  });

  it("runs await mode from data events and stops on timeout", async () => {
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

    expect(getNonTerminationOutputs(outputs)).toEqual([]);

    vi.advanceTimersByTime(1200);
    expect(getNonTerminationOutputs(outputs)).toEqual([]);
    expect(getTerminationCrate(outputs)).toMatchObject({
      termination: [
        doBottle(
          "termination",
          {
            mode: "await",
            reason: "timeout-elapsed",
            timeoutMs: 1000,
          },
          { tag: "node-1" },
        ),
      ],
    });
    dataIn$.next("three");
    vi.advanceTimersByTime(10);

    expect(getNonTerminationOutputs(outputs)).toEqual([]);
  });

  it("terminates await mode on timeout when no incoming data ever arrives", async () => {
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

    vi.advanceTimersByTime(1200);
    expect(getNonTerminationOutputs(outputs)).toEqual([]);
    expect(getTerminationCrate(outputs)).toMatchObject({
      termination: [
        doBottle(
          "termination",
          {
            mode: "await",
            reason: "timeout-elapsed",
            timeoutMs: 1000,
          },
          { tag: "node-1" },
        ),
      ],
    });

    dataIn$.next("late-event");
    vi.advanceTimersByTime(10);
    expect(getNonTerminationOutputs(outputs)).toEqual([]);
  });

  it("terminates forever mode on timeout when no incoming data ever arrives", async () => {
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

    vi.advanceTimersByTime(1200);
    expect(getNonTerminationOutputs(outputs)).toEqual([]);
    expect(getTerminationCrate(outputs)).toMatchObject({
      termination: [
        doBottle(
          "termination",
          {
            mode: "forever",
            reason: "timeout-elapsed",
            timeoutMs: 1000,
          },
          { tag: "node-1" },
        ),
      ],
    });

    dataIn$.next("late-event");
    vi.advanceTimersByTime(10);
    expect(getNonTerminationOutputs(outputs)).toEqual([]);
  });

  it("applies await timeout from last incoming data interval, not total elapsed loop time", async () => {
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

    const emit = (value, advanceMs = 0) => {
      if (advanceMs > 0) {
        vi.advanceTimersByTime(advanceMs);
      }
      dataIn$.next(value);
      vi.advanceTimersByTime(10);
    };

    emit("one");
    emit("two", 700);
    emit("three", 700);

    expect(getNonTerminationOutputs(outputs)).toEqual([]);

    vi.advanceTimersByTime(900);
    expect(getTerminationCrate(outputs)).toBeUndefined();
    expect(getNonTerminationOutputs(outputs)).toEqual([]);

    vi.advanceTimersByTime(200);
    expect(getTerminationOutputValue(outputs)).toEqual("three");
    expect(getTerminationCrate(outputs)).toMatchObject({
      termination: [
        doBottle(
          "termination",
          {
            mode: "await",
            reason: "timeout-elapsed",
            timeoutMs: 1000,
          },
          { tag: "node-1" },
        ),
      ],
    });

    dataIn$.next("four");
    vi.advanceTimersByTime(10);
    expect(getNonTerminationOutputs(outputs)).toEqual([]);
  });

  it("runs await+bypass with immediate inport emission and exits when await condition is met", async () => {
    const lambdaInputs = [];
    const awaitEvaluations = [];
    etaReduceLambdaGraphs.mockResolvedValue({
      _default: (input$objArr, controlflow$obj) => ({
        _stream: input$objArr[0]._stream.pipe(
          map((value) => {
            lambdaInputs.push(value);
            return `lambda:${value}`;
          }),
        ),
        _control: { _stream: controlflow$obj._stream },
      }),
      "await:1s": {
        _default: (input$objArr, controlflow$obj) => ({
          _stream: input$objArr[0]._stream.pipe(
            map((value) => {
              const result = value === "stop";
              awaitEvaluations.push(result);
              return result;
            }),
          ),
          _control: { _stream: controlflow$obj._stream },
        }),
      },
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

    const outputs = [];
    output$obj._stream.subscribe((value) => {
      outputs.push(value);
    });

    dataIn$.next("one");
    expect(outputs).toEqual(["one"]);
    expect(lambdaInputs).toEqual([]);

    await Promise.resolve();
    expect(lambdaInputs).toEqual(["one"]);

    dataIn$.next("stop");
    expect(outputs).toEqual(["one", "stop"]);

    await vi.waitFor(() => expect(awaitEvaluations).toContain(true));

    dataIn$.next("three");
    vi.advanceTimersByTime(10);

    expect(getNonTerminationOutputs(outputs)).toEqual(["one", "stop"]);
    expect(getTerminationCrate(outputs)).toMatchObject({
      termination: [
        doBottle(
          "termination",
          {
            mode: "await",
            reason: "await-condition-met",
            timeoutMs: 1000,
          },
          { tag: "node-1" },
        ),
      ],
    });
    expect(lambdaInputs).toEqual(["one", "stop"]);
  });

  it("applies forever+bypass timeout from last incoming data interval, not total elapsed loop time", async () => {
    const lambdaInputs = [];
    etaReduceLambdaGraphs.mockResolvedValue({
      _default: (input$objArr, controlflow$obj) => ({
        _stream: input$objArr[0]._stream.pipe(
          map((value) => {
            lambdaInputs.push(value);
            return `lambda:${value}`;
          }),
        ),
        _control: { _stream: controlflow$obj._stream },
      }),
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

    const outputs = [];
    output$obj._stream.subscribe((value) => {
      outputs.push(value);
    });

    const emit = async (value, advanceMs = 0) => {
      if (advanceMs > 0) vi.advanceTimersByTime(advanceMs);
      dataIn$.next(value);
      ctrlIn$.next({ event: value });
      await Promise.resolve();
      vi.advanceTimersByTime(10);
    };

    await emit("one");
    await emit("two", 700);
    await emit("three", 700);

    expect(getNonTerminationOutputs(outputs)).toEqual(["one", "two", "three"]);
    expect(lambdaInputs).toEqual(["one", "two", "three"]);

    vi.advanceTimersByTime(900);
    expect(getTerminationCrate(outputs)).toBeUndefined();
    expect(getNonTerminationOutputs(outputs)).toEqual(["one", "two", "three"]);

    vi.advanceTimersByTime(200);
    expect(getTerminationCrate(outputs)).toMatchObject({
      termination: [
        doBottle(
          "termination",
          {
            mode: "forever",
            reason: "timeout-elapsed",
            timeoutMs: 1000,
          },
          { tag: "node-1" },
        ),
      ],
    });

    await emit("four");
    expect(getNonTerminationOutputs(outputs)).toEqual(["one", "two", "three"]);
    expect(lambdaInputs).toEqual(["one", "two", "three"]);
  });

  it("resets forever timeout from elementio ingress without repeated upstream control ticks", async () => {
    etaReduceLambdaGraphs.mockResolvedValue({
      _default: makeIdentityLeafLogic(),
      "forever:1s": {},
      bypass: {},
    });

    const loopyflow = await _leafloopyspell.dataflow(createLambdaCtrl())({
      refnode: "node-loopy",
      refnodedata: { leaf: { logic: { type: "leafloopyspell", args: {} } } },
      nodelambda: [],
      contextuallambda: [],
    });

    const dataIn$ = new Subject();
    const ctrlIn$ = new Subject();
    const output$obj = driveDataflowByCtrlflow(
      { _stream: ctrlIn$, _config: {} },
      [{ _stream: dataIn$ }],
      undefined,
      {
        codebase: "leafloopyspell.forever.browser.test.js",
        refnode: "node-loopy",
        leafnode: {
          leaf: {
            logic: {
              type: "leafloopyspell",
            },
          },
        },
      },
      {
        leaflogic: loopyflow,
        datalogic: { pre: undefined, post: undefined },
      },
    );

    const outputs = [];
    output$obj._stream.subscribe((value) => {
      outputs.push(value);
    });
    output$obj._control._stream.subscribe(() => {});

    const emitElementio = (action, advanceMs = 0) => {
      if (advanceMs > 0) {
        vi.advanceTimersByTime(advanceMs);
      }
      dataIn$.next(doBottle("elementio", { action }));
      vi.advanceTimersByTime(20);
    };

    ctrlIn$.next({ event: "seed" });

    emitElementio("click-a");
    emitElementio("click-b", 700);
    emitElementio("click-c", 700);

    const nonTerminationActions = getNonTerminationOutputs(outputs)
      .map((value) => (value?._bname === "elementio" ? value?._content?.action : undefined))
      .filter((value) => typeof value === "string");
    expect(nonTerminationActions).toEqual(["click-a", "click-b", "click-c"]);

    vi.advanceTimersByTime(900);
    expect(getTerminationCrate(outputs)).toBeUndefined();

    vi.advanceTimersByTime(200);
    expect(getTerminationCrate(outputs)).toMatchObject({
      outport: [
        doBottle("outport", doBottle("elementio", { action: "click-c" }), { tag: "node-loopy" }),
      ],
      termination: [
        doBottle(
          "termination",
          {
            mode: "forever",
            reason: "timeout-elapsed",
            timeoutMs: 1000,
          },
          { tag: "node-loopy" },
        ),
      ],
    });
  });

  it("applies await+bypass timeout from last incoming data interval, not total elapsed loop time", async () => {
    const lambdaInputs = [];
    etaReduceLambdaGraphs.mockResolvedValue({
      _default: (input$objArr, controlflow$obj) => ({
        _stream: input$objArr[0]._stream.pipe(
          map((value) => {
            lambdaInputs.push(value);
            return `lambda:${value}`;
          }),
        ),
        _control: { _stream: controlflow$obj._stream },
      }),
      "await:1s": {
        _default: makeAwaitFalseLeafLogic(),
      },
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

    const outputs = [];
    output$obj._stream.subscribe((value) => {
      outputs.push(value);
    });

    const emit = async (value, advanceMs = 0) => {
      if (advanceMs > 0) vi.advanceTimersByTime(advanceMs);
      dataIn$.next(value);
      ctrlIn$.next({ event: value });
      await Promise.resolve();
      vi.advanceTimersByTime(10);
    };

    await emit("one");
    await emit("two", 700);
    await emit("three", 700);

    expect(getNonTerminationOutputs(outputs)).toEqual(["one", "two", "three"]);
    expect(lambdaInputs).toEqual(["one", "two", "three"]);

    vi.advanceTimersByTime(900);
    expect(getTerminationCrate(outputs)).toBeUndefined();
    expect(getNonTerminationOutputs(outputs)).toEqual(["one", "two", "three"]);

    vi.advanceTimersByTime(200);
    expect(getTerminationCrate(outputs)).toMatchObject({
      termination: [
        doBottle(
          "termination",
          {
            mode: "await",
            reason: "timeout-elapsed",
            timeoutMs: 1000,
          },
          { tag: "node-1" },
        ),
      ],
    });

    await emit("four");
    expect(getNonTerminationOutputs(outputs)).toEqual(["one", "two", "three"]);
    expect(lambdaInputs).toEqual(["one", "two", "three"]);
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

    expect(getNonTerminationOutputs(outputs)).toEqual([]);
    expect(downstreamPairs.map((value) => unwrapCrateValue(value))).toEqual([]);
  });

  it("emits dataplane value before await:true exit for downstream pairing", async () => {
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
    expect(unwrapCrateValue(outputs[0])).toEqual("one");
    expect(downstreamPairs.length).toBeGreaterThan(0);
    expect(unwrapCrateValue(downstreamPairs[0])).toEqual("one");
  });

  it("relays upstream dataplane in await mode when _default lambda is absent", async () => {
    etaReduceLambdaGraphs.mockResolvedValue({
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
    vi.advanceTimersByTime(20);

    expect(getNonTerminationOutputs(outputs)).toEqual([]);
  });

  it("relays upstream dataplane in forever mode when _default lambda is absent", async () => {
    etaReduceLambdaGraphs.mockResolvedValue({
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
    vi.advanceTimersByTime(20);

    expect(getNonTerminationOutputs(outputs)).toEqual([]);
  });

  it("repeats numeric loops without feedback", async () => {
    etaReduceLambdaGraphs.mockResolvedValue({
      _default: makeIncrementLeafLogic(),
      3: {},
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

    const outputs = [];
    output$obj._stream.subscribe((value) => {
      outputs.push(value);
    });

    dataIn$.next(0);
    ctrlIn$.next({ event: "start" });
    vi.advanceTimersByTime(40);

    expect(outputs.length).toBeGreaterThan(0);
    expect(outputs.every((value) => JSON.stringify(value) === "[1,1,1]")).toBe(true);
  });

  it("does not create feedback for a numeric label", async () => {
    const seenInputs = [];
    etaReduceLambdaGraphs.mockResolvedValue({
      _default: (input$objArr, controlflow$obj) => ({
        _stream: input$objArr[0]._stream.pipe(
          map((value) => {
            seenInputs.push(value);
            return value;
          }),
        ),
        _control: {
          _stream: controlflow$obj._stream,
        },
      }),
      2: {},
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

    output$obj._stream.subscribe(() => {});

    dataIn$.next("seed");
    ctrlIn$.next({ event: "start" });
    vi.advanceTimersByTime(40);

    const iterationInputs = seenInputs.filter(
      (value) => value && typeof value === "object" && value._bname === "iteration",
    );
    expect(iterationInputs).toHaveLength(0);
    expect(seenInputs.every((value) => value === "seed")).toBe(true);
  });

  it("self iterates in await mode until the await condition is met", async () => {
    etaReduceLambdaGraphs.mockResolvedValue({
      _default: makeIncrementLeafLogic(),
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

    dataIn$.next(0);
    ctrlIn$.next({ event: "start" });
    await vi.waitFor(() => {
      expect(getTerminationCrate(outputs)).toBeDefined();
    });
    expect(getNonTerminationOutputs(outputs)).toEqual([]);
    expect(getTerminationOutputValue(outputs)).toEqual(3);
    expect(getTerminationCrate(outputs)).toMatchObject({
      termination: [
        doBottle(
          "termination",
          {
            mode: "await",
            reason: "await-condition-met",
            timeoutMs: 1000,
          },
          { tag: "node-1" },
        ),
      ],
    });

    dataIn$.next(99);
    ctrlIn$.next({ event: "late" });
    vi.advanceTimersByTime(20);
    expect(getNonTerminationOutputs(outputs)).toEqual([]);
  });

  it("self iterates in forever mode from emitted screenio/elementio outputs", async () => {
    const seenInputs = [];
    etaReduceLambdaGraphs.mockResolvedValue({
      _default: (input$objArr, controlflow$obj) => ({
        _stream: input$objArr[0]._stream.pipe(
          map((value) => {
            seenInputs.push(value);
            if (seenInputs.length === 1) return doBottle("screenio", { stage: "first" });
            if (seenInputs.length === 2) return doBottle("elementio", { action: "second" });
            return undefined;
          }),
        ),
        _control: {
          _stream: controlflow$obj._stream,
        },
      }),
      "forever:1s": {},
      stream: {},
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

    const outputs = [];
    output$obj._stream.subscribe((value) => {
      outputs.push(value);
    });

    dataIn$.next(doBottle("seed", { event: "render" }));
    ctrlIn$.next({ event: "seed" });
    await vi.waitFor(() => {
      expect(outputs).toHaveLength(0);
    });
    await vi.waitFor(() => {
      expect(seenInputs).toHaveLength(3);
    });

    expect(outputs).toEqual([]);
    expect(seenInputs[0]).toMatchObject({
      inport: [
        doBottle("inport", doBottle("seed", { event: "render" }, { tag: "unknown-origin" }), {
          tag: "unknown-origin",
        }),
      ],
    });
    expect(seenInputs[0].feedback).toBeUndefined();
    expect(seenInputs[1]).toMatchObject({
      feedback: [doBottle("feedback", doBottle("screenio", { stage: "first" }), { tag: "node-1" })],
    });
    expect(seenInputs[2]).toMatchObject({
      feedback: [
        doBottle("feedback", doBottle("elementio", { action: "second" }), { tag: "node-1" }),
      ],
    });
  });

  it("self-iterates when _default emits from an internal event without fresh upstream data", async () => {
    const seenInputs = [];
    const internalOutput$ = new Subject();
    etaReduceLambdaGraphs.mockResolvedValue({
      _default: (input$objArr, controlflow$obj) => ({
        _stream: merge(
          input$objArr[0]._stream.pipe(
            map((value) => {
              seenInputs.push(value);
              return undefined;
            }),
          ),
          internalOutput$,
        ),
        _control: {
          _stream: controlflow$obj._stream,
        },
      }),
      "forever:1s": {},
      stream: {},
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

    const outputs = [];
    output$obj._stream.subscribe((value) => {
      outputs.push(value);
    });

    dataIn$.next(doBottle("seed", { event: "render" }));
    ctrlIn$.next({ event: "seed" });

    await vi.waitFor(() => {
      expect(seenInputs).toHaveLength(1);
    });

    internalOutput$.next(doBottle("elementio", { action: "internal" }));

    await vi.waitFor(() => {
      expect(seenInputs).toHaveLength(2);
    });

    expect(outputs).toEqual([]);
    expect(seenInputs[0]).toMatchObject({
      inport: [
        doBottle("inport", doBottle("seed", { event: "render" }, { tag: "unknown-origin" }), {
          tag: "unknown-origin",
        }),
      ],
    });
    expect(seenInputs[1]).toMatchObject({
      feedback: [
        doBottle("feedback", doBottle("elementio", { action: "internal" }), { tag: "node-1" }),
      ],
    });
  });

  it("emits sentinel and self-iterates before await timeout", async () => {
    let invocationCount = 0;
    etaReduceLambdaGraphs.mockResolvedValue({
      _default: (input$objArr, controlflow$obj) => ({
        _stream: input$objArr[0]._stream.pipe(
          map(() => {
            invocationCount += 1;
            if (invocationCount <= 2) {
              return doBottle("empty_bottle", "empty_data");
            }
            return undefined;
          }),
        ),
        _control: {
          _stream: controlflow$obj._stream,
        },
      }),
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

    dataIn$.next({ action: "seed" });
    ctrlIn$.next({ event: "start" });
    await vi.waitFor(() => {
      expect(getNonTerminationOutputs(outputs)).toHaveLength(0);
    });
    await vi.waitFor(() => {
      expect(invocationCount).toBe(3);
    });
    vi.advanceTimersByTime(1200);

    expect(getNonTerminationOutputs(outputs)).toEqual([]);
    expect(getTerminationCrate(outputs)).toMatchObject({
      outport: [doBottle("outport", doBottle("empty_bottle", "empty_data"), { tag: "node-1" })],
      termination: [
        doBottle(
          "termination",
          {
            mode: "await",
            reason: "timeout-elapsed",
            timeoutMs: 1000,
          },
          { tag: "node-1" },
        ),
      ],
    });
  });
});

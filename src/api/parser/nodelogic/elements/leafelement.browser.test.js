import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Subject } from "rxjs";
import { map, withLatestFrom } from "rxjs/operators";

const initStdElementPropsMock = vi.hoisted(() =>
  vi.fn(() => ({
    elementio$: new Subject(),
    leaflogic: (input$objArr, controlflow$obj) => ({
      _stream: input$objArr[0]._stream,
      _control: {
        _stream: controlflow$obj._stream,
      },
    }),
    datalogic: {
      pre: (_data) => _data,
      post: (_data) => _data,
    },
  })),
);

vi.mock("../../eta.js", () => ({
  etaReduceLambdaGraphs: vi.fn(),
}));

vi.mock("./library/index.js", () => {
  return {
    ElemCacheKeyLUT: {
      LAMBDA_OBJ: "_lambda_obj",
      REFNODE: "_refnode",
      RTCONTEXT: "_rtcontext",
      CTRLIN: "_ctrl_in",
      DOMAIN: "_domain",
      APPID: "_appid",
    },
    initStdElementProps: initStdElementPropsMock,
  };
});

import { etaReduceLambdaGraphs } from "../../eta.js";
import { _leafelement } from "./leafelement.js";

const createLambdaCtrl = () => ({
  gos: {
    etaTree: {
      domain: "breezyforest",
      appid: "tests",
      leafio: {
        elementioLUT: {},
      },
      leafgraph: {
        graph: {
          dataflow: {
            getNodeAttributes: () => ({
              leafnode: { data: { leaf: { logic: { type: "leafelement" } } } },
            }),
          },
        },
      },
    },
  },
});

describe("leafelement runtime trigger policy", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    etaReduceLambdaGraphs.mockResolvedValue({});
    initStdElementPropsMock.mockClear();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("creates fresh element adapter runtime per invocation", async () => {
    const lambdactrl = createLambdaCtrl();
    const dataflowlogic = await _leafelement.dataflow(lambdactrl)({
      refnode: "element-node",
      refnodedata: {
        leaf: {
          logic: {
            type: "leafelement",
            args: { elementname: "html" },
          },
        },
      },
      nodelambda: [],
      contextuallambda: [],
    });

    const mockCallCountBeforeInvocations = initStdElementPropsMock.mock.calls.length;

    dataflowlogic([{ _stream: new Subject() }], {
      _stream: new Subject(),
      _config: {},
    });

    const firstElementioHandle = lambdactrl.gos.etaTree.leafio.elementioLUT["element-node"];

    dataflowlogic([{ _stream: new Subject() }], {
      _stream: new Subject(),
      _config: {},
    });

    const secondElementioHandle = lambdactrl.gos.etaTree.leafio.elementioLUT["element-node"];

    expect(initStdElementPropsMock.mock.calls.length - mockCallCountBeforeInvocations).toBe(2);
    expect(firstElementioHandle).toBeDefined();
    expect(secondElementioHandle).toBeDefined();
    expect(secondElementioHandle).not.toBe(firstElementioHandle);
  });

  it("does not throw when std element adapter props resolve undefined", async () => {
    initStdElementPropsMock.mockReturnValueOnce(undefined);

    const lambdactrl = createLambdaCtrl();
    const dataflowlogic = await _leafelement.dataflow(lambdactrl)({
      refnode: "element-node",
      refnodedata: {
        leaf: {
          logic: {
            type: "leafelement",
            args: { elementname: "html" },
          },
        },
      },
      nodelambda: [],
      contextuallambda: [],
    });

    expect(() =>
      dataflowlogic([{ _stream: new Subject() }], {
        _stream: new Subject(),
        _config: {},
      }),
    ).not.toThrow();

    expect(lambdactrl.gos.etaTree.leafio.elementioLUT["element-node"]).toBeUndefined();
  });

  it("suppresses control-only stale replay when leafelement:html is opted into policy mode", async () => {
    const dataflowlogic = await _leafelement.dataflow(createLambdaCtrl())({
      refnode: "element-node",
      refnodedata: {
        leaf: {
          logic: {
            type: "leafelement",
            args: { elementname: "html" },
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
          dataTriggeredTargets: ["leafelement:html"],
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

    const eventA = { action: "click-a", topic: "hero" };
    const eventB = { action: "click-b", topic: "cards" };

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

    expect(downstream).toEqual([eventA, eventB]);
  });

  it("emits first dataplane event for leafelement:html policy mode without requiring a prior control tick", async () => {
    const dataflowlogic = await _leafelement.dataflow(createLambdaCtrl())({
      refnode: "element-node",
      refnodedata: {
        leaf: {
          logic: {
            type: "leafelement",
            args: { elementname: "html" },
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
          dataTriggeredTargets: ["leafelement:html"],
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

    const eventA = { action: "click-a", topic: "hero" };
    const eventB = { action: "click-b", topic: "cards" };

    dataIn$.next(eventA);
    vi.advanceTimersByTime(10);

    ctrlIn$.next({ tick: "late-control" });
    vi.advanceTimersByTime(10);

    dataIn$.next(eventB);
    vi.advanceTimersByTime(10);

    ctrlIn$.next({ tick: "control-only" });
    vi.advanceTimersByTime(10);

    expect(downstream).toEqual([eventA, eventB]);
  });

  it("defaults leafelement:html to policy mode and emits first input without stale replay", async () => {
    const dataflowlogic = await _leafelement.dataflow(createLambdaCtrl())({
      refnode: "element-node",
      refnodedata: {
        leaf: {
          logic: {
            type: "leafelement",
            args: { elementname: "html" },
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

    const eventA = { action: "click-a", topic: "hero" };
    const eventB = { action: "click-b", topic: "cards" };

    dataIn$.next(eventA);
    vi.advanceTimersByTime(10);

    ctrlIn$.next({ tick: "late-control" });
    vi.advanceTimersByTime(10);

    dataIn$.next(eventB);
    vi.advanceTimersByTime(10);

    ctrlIn$.next({ tick: "control-only" });
    vi.advanceTimersByTime(10);

    expect(downstream).toEqual([eventA, eventB]);
  });

  it("keeps legacy replay behavior when leafelement:html is not opted into policy mode", async () => {
    const dataflowlogic = await _leafelement.dataflow(createLambdaCtrl())({
      refnode: "element-node",
      refnodedata: {
        leaf: {
          logic: {
            type: "leafelement",
            args: { elementname: "html" },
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

    const eventA = { action: "click-a", topic: "hero" };

    dataIn$.next(eventA);
    ctrlIn$.next({ tick: "tick-a" });
    vi.advanceTimersByTime(10);

    ctrlIn$.next({ tick: "tick-b" });
    vi.advanceTimersByTime(10);

    expect(downstream.length).toBeGreaterThanOrEqual(2);
    expect(downstream.every((value) => value === eventA)).toBe(true);
  });

  it("suppresses control-only stale replay when leafelement:editor is opted into policy mode", async () => {
    const dataflowlogic = await _leafelement.dataflow(createLambdaCtrl())({
      refnode: "element-node",
      refnodedata: {
        leaf: {
          logic: {
            type: "leafelement",
            args: { elementname: "editor" },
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
          dataTriggeredTargets: ["leafelement:editor"],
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

    const eventA = { action: "edit-a", topic: "hero" };
    const eventB = { action: "edit-b", topic: "cards" };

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

    expect(downstream).toEqual([eventA, eventB]);
  });

  it("keeps legacy replay behavior when leafelement:editor is not opted into policy mode", async () => {
    const dataflowlogic = await _leafelement.dataflow(createLambdaCtrl())({
      refnode: "element-node",
      refnodedata: {
        leaf: {
          logic: {
            type: "leafelement",
            args: { elementname: "editor" },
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

    const eventA = { action: "edit-a", topic: "hero" };

    dataIn$.next(eventA);
    ctrlIn$.next({ tick: "tick-a" });
    vi.advanceTimersByTime(10);

    ctrlIn$.next({ tick: "tick-b" });
    vi.advanceTimersByTime(10);

    expect(downstream.length).toBeGreaterThanOrEqual(2);
    expect(downstream.every((value) => value === eventA)).toBe(true);
  });

  it("suppresses control-only stale replay when leafelement:prompt is opted into policy mode", async () => {
    const dataflowlogic = await _leafelement.dataflow(createLambdaCtrl())({
      refnode: "element-node",
      refnodedata: {
        leaf: {
          logic: {
            type: "leafelement",
            args: { elementname: "prompt" },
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
          dataTriggeredTargets: ["leafelement:prompt"],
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

    const eventA = { action: "prompt-a", topic: "hero" };
    const eventB = { action: "prompt-b", topic: "cards" };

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

    expect(downstream).toEqual([eventA, eventB]);
  });

  it("keeps legacy replay behavior when leafelement:prompt is not opted into policy mode", async () => {
    const dataflowlogic = await _leafelement.dataflow(createLambdaCtrl())({
      refnode: "element-node",
      refnodedata: {
        leaf: {
          logic: {
            type: "leafelement",
            args: { elementname: "prompt" },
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

    const eventA = { action: "prompt-a", topic: "hero" };

    dataIn$.next(eventA);
    ctrlIn$.next({ tick: "tick-a" });
    vi.advanceTimersByTime(10);

    ctrlIn$.next({ tick: "tick-b" });
    vi.advanceTimersByTime(10);

    expect(downstream.length).toBeGreaterThanOrEqual(2);
    expect(downstream.every((value) => value === eventA)).toBe(true);
  });

  it("suppresses control-only stale replay when leafelement:form is opted into policy mode", async () => {
    const dataflowlogic = await _leafelement.dataflow(createLambdaCtrl())({
      refnode: "element-node",
      refnodedata: {
        leaf: {
          logic: {
            type: "leafelement",
            args: { elementname: "form" },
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
          dataTriggeredTargets: ["leafelement:form"],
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

    const eventA = { action: "form-a", topic: "hero" };
    const eventB = { action: "form-b", topic: "cards" };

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

    expect(downstream).toEqual([eventA, eventB]);
  });

  it("keeps legacy replay behavior when leafelement:form is not opted into policy mode", async () => {
    const dataflowlogic = await _leafelement.dataflow(createLambdaCtrl())({
      refnode: "element-node",
      refnodedata: {
        leaf: {
          logic: {
            type: "leafelement",
            args: { elementname: "form" },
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

    const eventA = { action: "form-a", topic: "hero" };

    dataIn$.next(eventA);
    ctrlIn$.next({ tick: "tick-a" });
    vi.advanceTimersByTime(10);

    ctrlIn$.next({ tick: "tick-b" });
    vi.advanceTimersByTime(10);

    expect(downstream.length).toBeGreaterThanOrEqual(2);
    expect(downstream.every((value) => value === eventA)).toBe(true);
  });

  it("suppresses control-only stale replay when leafelement:media is opted into policy mode", async () => {
    const dataflowlogic = await _leafelement.dataflow(createLambdaCtrl())({
      refnode: "element-node",
      refnodedata: {
        leaf: {
          logic: {
            type: "leafelement",
            args: { elementname: "mediaplayer" },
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
          dataTriggeredTargets: ["leafelement:media"],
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

    const eventA = { action: "media-a", topic: "hero" };
    const eventB = { action: "media-b", topic: "cards" };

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

    expect(downstream).toEqual([eventA, eventB]);
  });

  it("keeps legacy replay behavior when leafelement:media is not opted into policy mode", async () => {
    const dataflowlogic = await _leafelement.dataflow(createLambdaCtrl())({
      refnode: "element-node",
      refnodedata: {
        leaf: {
          logic: {
            type: "leafelement",
            args: { elementname: "mediaplayer" },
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

    const eventA = { action: "media-a", topic: "hero" };

    dataIn$.next(eventA);
    ctrlIn$.next({ tick: "tick-a" });
    vi.advanceTimersByTime(10);

    ctrlIn$.next({ tick: "tick-b" });
    vi.advanceTimersByTime(10);

    expect(downstream.length).toBeGreaterThanOrEqual(2);
    expect(downstream.every((value) => value === eventA)).toBe(true);
  });
});

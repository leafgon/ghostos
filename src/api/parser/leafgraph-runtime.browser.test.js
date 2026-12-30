import { describe, expect, it } from "vitest";
import { readFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { Buffer } from "buffer";
import { Subject } from "rxjs";
import { map, withLatestFrom } from "rxjs/operators";

import { executeLEAFGraph, reducedLEAFGraph } from "../../index.core.js";
import { executeLEAFLogic } from "./leaf.js";
import { doBottle } from "./nodelogic/datautils/bottling.js";
import {
  LIST_SCHEMA_VERSION,
  STORE_SCHEMA_VERSION,
  createInMemoryBlobStorageAdapter,
  executeBlobStoreBottle,
} from "./nodelogic/elements/library/blob.js";

const loadTestbedGraph = async () => {
  const moduleDir = dirname(fileURLToPath(import.meta.url));
  const fixturePath = resolve(moduleDir, "../../../tests/breezyforest-testbed.json");

  return JSON.parse(await readFile(fixturePath, "utf-8"));
};

const toBase64Str = (value) => Buffer.from(JSON.stringify(value)).toString("base64");

const buildBlobListGraph = () => ({
  nodes: [
    {
      uuid: "node-in",
      out_edges: [
        {
          uuid: "edge-in-blob",
          source: { uuid: "node-in" },
          target: { uuid: "node-blob" },
          data: toBase64Str({
            leaf: { api: "breezyforest", logic: { type: "leafdataedge" } },
          }),
        },
      ],
      data: toBase64Str({
        leaf: {
          logic: { type: "leafinflowport", args: {} },
          api: "breezyforest",
          appdata: { position: { x: 0, y: 0 } },
        },
      }),
    },
    {
      uuid: "node-blob",
      out_edges: [
        {
          uuid: "edge-blob-out",
          source: { uuid: "node-blob" },
          target: { uuid: "node-out" },
          data: toBase64Str({
            leaf: { api: "breezyforest", logic: { type: "leafdataedge" } },
          }),
        },
      ],
      data: toBase64Str({
        leaf: {
          logic: { type: "leafelement", args: { elementname: "blob" } },
          api: "breezyforest",
          appdata: { position: { x: 50, y: 0 } },
        },
      }),
    },
    {
      uuid: "node-out",
      out_edges: [],
      data: toBase64Str({
        leaf: {
          logic: { type: "leafoutflowport", args: {} },
          api: "breezyforest",
          appdata: { position: { x: 100, y: 0 } },
        },
      }),
    },
  ],
});

const buildHtmlMainGraph = () => ({
  nodes: [
    {
      uuid: "node-in",
      out_edges: [
        {
          uuid: "edge-in-html",
          source: { uuid: "node-in" },
          target: { uuid: "node-html" },
          data: toBase64Str({
            leaf: { api: "breezyforest", logic: { type: "leafdataedge" } },
          }),
        },
      ],
      data: toBase64Str({
        leaf: {
          logic: { type: "leafinflowport", args: {} },
          api: "breezyforest",
          appdata: { position: { x: 0, y: 0 } },
        },
      }),
    },
    {
      uuid: "node-html",
      out_edges: [
        {
          uuid: "edge-html-out",
          source: { uuid: "node-html" },
          target: { uuid: "node-out" },
          data: toBase64Str({
            leaf: { api: "breezyforest", logic: { type: "leafdataedge" } },
          }),
        },
      ],
      data: toBase64Str({
        leaf: {
          logic: {
            type: "leafelement",
            args: { elementname: "html" },
          },
          api: "breezyforest",
          appdata: { position: { x: 50, y: 0 } },
        },
      }),
    },
    {
      uuid: "node-out",
      out_edges: [],
      data: toBase64Str({
        leaf: {
          logic: { type: "leafoutflowport", args: {} },
          api: "breezyforest",
          appdata: { position: { x: 100, y: 0 } },
        },
      }),
    },
  ],
});

const buildScreenioGraph = () => ({
  nodes: [
    {
      uuid: "node-in",
      out_edges: [
        {
          uuid: "edge-in-screen",
          source: { uuid: "node-in" },
          target: { uuid: "node-screen" },
          data: toBase64Str({
            leaf: { api: "breezyforest", logic: { type: "leafdataedge" } },
          }),
        },
      ],
      data: toBase64Str({
        leaf: {
          logic: { type: "leafinflowport", args: {} },
          api: "breezyforest",
          appdata: { position: { x: 0, y: 0 } },
        },
      }),
    },
    {
      uuid: "node-screen",
      out_edges: [
        {
          uuid: "edge-screen-out",
          source: { uuid: "node-screen" },
          target: { uuid: "node-out" },
          data: toBase64Str({
            leaf: { api: "breezyforest", logic: { type: "leafdataedge" } },
          }),
        },
      ],
      data: toBase64Str({
        leaf: {
          logic: { type: "leafscreenio", args: {} },
          api: "breezyforest",
          appdata: { position: { x: 50, y: 0 } },
        },
      }),
    },
    {
      uuid: "node-out",
      out_edges: [],
      data: toBase64Str({
        leaf: {
          logic: { type: "leafoutflowport", args: {} },
          api: "breezyforest",
          appdata: { position: { x: 100, y: 0 } },
        },
      }),
    },
  ],
});

describe("LEAF graph runtime wrappers", () => {
  it("reduces LEAF graph JSON to an executable LEAF logic function", async () => {
    const graph = await loadTestbedGraph();
    const leaflogic = await reducedLEAFGraph(graph, {
      domain: "breezyforest",
      appid: "testbed",
    });

    const output = await executeLEAFLogic(leaflogic, { hello: "world" });

    expect(output).toBe("world");
  }, 15000);

  it("executes LEAF graph JSON with input data", async () => {
    const graph = await loadTestbedGraph();
    const output = await executeLEAFGraph(
      graph,
      { hello: "world" },
      {
        domain: "breezyforest",
        appid: "testbed",
      },
    );

    expect(output).toBe("world");
  }, 15000);

  it("accepts a raw nodes array as graph JSON", async () => {
    const graph = await loadTestbedGraph();
    const output = await executeLEAFGraph(
      graph.data.graph.nodes,
      { hello: "world" },
      {
        domain: "breezyforest",
        appid: "testbed",
      },
    );

    expect(output).toBe("world");
  }, 15000);

  it("propagates runtimeconfig blob execution context through eta controlflow", async () => {
    const blobStorageAdapter = createInMemoryBlobStorageAdapter();
    const executionContext = {
      tenantId: "tenant-a",
      graphDomainId: "domain-a",
      graphAppId: "app-a",
      actorRef: "user:owner-a",
      correlationId: "corr-runtime-blob-list",
      blobStorageAdapter,
    };

    await executeBlobStoreBottle(
      {
        schemaVersion: STORE_SCHEMA_VERSION,
        operation: "create",
        blobElementId: "node-blob",
        requestedObjectId: "logo",
        contentType: "image/png",
        contentLength: 123,
        contentHash: `sha256:${"a".repeat(64)}`,
        payloadRef: { kind: "inline-bytes", ref: "inline-a" },
      },
      executionContext,
    );

    const output = await executeLEAFGraph(
      buildBlobListGraph(),
      doBottle("blob-list", { schemaVersion: LIST_SCHEMA_VERSION }),
      {
        domain: "domain-a",
        appid: "app-a",
        runtimeconfig: {
          blobExecutionContext: executionContext,
        },
      },
    );

    expect(output).toMatchObject({
      schemaVersion: "ghostos.blob_data_file_page.v1",
      items: [{ objectId: "logo", blobElementId: "node-blob" }],
    });
  }, 15000);

  it("executes first input call for main-graph leafelement:html in policy mode", async () => {
    const output = await executeLEAFGraph(
      buildHtmlMainGraph(),
      { action: "first", topic: "hero" },
      {
        domain: "breezyforest",
        appid: "main-graph-probe",
        leafio: {
          getCurLEAFIOState: () => ({}),
          getMasterSubsDir: () => ({}),
          setNewLEAFIOState: () => true,
          setLEAFIOCallback: () => {},
          elementioLUT: {},
        },
        runtimeconfig: {
          featureFlags: {
            enableTriggerPolicy: true,
            defaultTriggerMode: "legacy",
            dataTriggeredTargets: ["leafelement:html"],
          },
        },
      },
    );

    expect(output).toMatchObject({
      _bname: "screenio",
      _content: {
        element: {
          leafnodeuuid: "node-html",
          type: "html",
        },
      },
    });
    expect(typeof output?._content?.element?.nodeuuid).toBe("string");
    expect(output?._content?.element?.nodeuuid.length).toBeGreaterThan(0);
  }, 15000);

  it("provides default screen writer channels to avoid first-call screenio crashes", async () => {
    const output = await executeLEAFGraph(
      buildScreenioGraph(),
      doBottle("screenio", { action: "click-a", topic: "hero" }),
      {
        domain: "breezyforest",
        appid: "screen-probe",
      },
    );

    expect(output).toMatchObject({
      _bname: "screenio",
      _content: "written",
    });
  }, 15000);

  it("returns first and second inputs in order when control emits before data", async () => {
    const output$ = new Subject();
    const control$ = new Subject();
    let latestInput;

    const raceProbeLeaflogic = ([inputObj], controlObj) => {
      inputObj._stream.subscribe((value) => {
        latestInput = value;
      });

      controlObj._stream.subscribe(() => {
        control$.next({ phase: "before-data" });
        setTimeout(() => {
          output$.next({ echoed: latestInput });
        }, 0);
      });

      return {
        _stream: output$,
        _control: {
          _stream: control$,
          _config: {},
        },
      };
    };

    const withTimeout = (promise, label) =>
      Promise.race([
        promise,
        new Promise((_, reject) =>
          setTimeout(() => reject(new Error(`${label}: timed out waiting for output`)), 1500),
        ),
      ]);

    const first = await withTimeout(
      executeLEAFLogic(raceProbeLeaflogic, { hello: "first" }),
      "first",
    );
    const second = await withTimeout(
      executeLEAFLogic(raceProbeLeaflogic, { hello: "second" }),
      "second",
    );

    expect(first).toEqual({ echoed: { hello: "first" } });
    expect(second).toEqual({ echoed: { hello: "second" } });
  }, 5000);

  it("emits first and second outputs for leafelement:html when control arrives before data", async () => {
    const wait = (ms) =>
      new Promise((resolvePromise) => {
        setTimeout(resolvePromise, ms);
      });

    const leaflogic = await reducedLEAFGraph(buildHtmlMainGraph(), {
      domain: "breezyforest",
      appid: "main-graph-probe",
      leafio: {
        getCurLEAFIOState: () => ({}),
        getMasterSubsDir: () => ({}),
        setNewLEAFIOState: () => true,
        setLEAFIOCallback: () => {},
        elementioLUT: {},
      },
    });

    const dataIn$ = new Subject();
    const ctrlIn$ = new Subject();
    const output$obj = leaflogic([{ _stream: dataIn$ }], {
      _stream: ctrlIn$,
      _config: {},
    });

    const pairedOutputs = [];
    const rawOutputs = [];
    output$obj._control._stream
      .pipe(
        withLatestFrom(output$obj._stream),
        map(([_ctrl, dataOut]) => dataOut),
      )
      .subscribe((value) => {
        pairedOutputs.push(value);
      });
    output$obj._stream.subscribe((value) => {
      rawOutputs.push(value);
    });

    ctrlIn$.next({ _bname: "accio", _content: "ctrl_accio" });
    dataIn$.next({ action: "first", topic: "hero" });
    await wait(120);

    dataIn$.next({ action: "second", topic: "cards" });
    ctrlIn$.next({ _bname: "accio", _content: "ctrl_accio" });
    await wait(120);

    expect(rawOutputs).toHaveLength(2);
    expect(pairedOutputs).toHaveLength(2);
    expect(rawOutputs[0]).toMatchObject({ _bname: "screenio" });
    expect(rawOutputs[1]).toMatchObject({ _bname: "screenio" });
  }, 15000);

  it("replays cold-start html elementio once runtime subscriptions are ready", async () => {
    const wait = (ms) =>
      new Promise((resolvePromise) => {
        setTimeout(resolvePromise, ms);
      });

    const leafio = {
      getCurLEAFIOState: () => ({}),
      getMasterSubsDir: () => ({}),
      setNewLEAFIOState: () => true,
      setLEAFIOCallback: () => {},
      elementioLUT: {},
    };

    const leaflogic = await reducedLEAFGraph(buildHtmlMainGraph(), {
      domain: "breezyforest",
      appid: "main-graph-probe",
      leafio,
    });

    const dataIn$ = new Subject();
    const ctrlIn$ = new Subject();
    const output$obj = leaflogic([{ _stream: dataIn$ }], {
      _stream: ctrlIn$,
      _config: {
        featureFlags: {
          enableTriggerPolicy: true,
          defaultTriggerMode: "legacy",
          dataTriggeredTargets: ["leafelement:html"],
        },
      },
    });

    const rawOutputs = [];
    const pairedOutputs = [];
    output$obj._stream.subscribe((value) => {
      rawOutputs.push(value);
    });
    output$obj._control._stream
      .pipe(
        withLatestFrom(output$obj._stream),
        map(([_ctrl, dataOut]) => dataOut),
      )
      .subscribe((value) => {
        pairedOutputs.push(value);
      });

    leafio.elementioLUT["node-html"].next(doBottle("elementio", { action: "first-before-ready" }));

    ctrlIn$.next({ _bname: "accio", _content: "ctrl_accio" });
    dataIn$.next({ action: "render-first", topic: "hero" });
    await wait(120);

    ctrlIn$.next({ _bname: "accio", _content: "ctrl-only" });
    await wait(60);

    const coldStartElementioOutputs = rawOutputs.filter(
      (value) => value?._bname === "elementio" && value?._content?.action === "first-before-ready",
    );

    expect(rawOutputs.length).toBeGreaterThanOrEqual(2);
    expect(pairedOutputs.length).toBeGreaterThanOrEqual(2);
    expect(rawOutputs[0]).toMatchObject({ _bname: "screenio" });
    expect(coldStartElementioOutputs).toHaveLength(1);
    expect(coldStartElementioOutputs[0]).toMatchObject({
      _bname: "elementio",
      _content: { action: "first-before-ready" },
    });
  }, 15000);

  it("refreshes html elementio runtime handles across repeated invocations", async () => {
    const wait = (ms) =>
      new Promise((resolvePromise) => {
        setTimeout(resolvePromise, ms);
      });

    const leafio = {
      getCurLEAFIOState: () => ({}),
      getMasterSubsDir: () => ({}),
      setNewLEAFIOState: () => true,
      setLEAFIOCallback: () => {},
      elementioLUT: {},
    };

    const leaflogic = await reducedLEAFGraph(buildHtmlMainGraph(), {
      domain: "breezyforest",
      appid: "main-graph-probe",
      leafio,
    });

    const invokeOnce = async (topic) => {
      const dataIn$ = new Subject();
      const ctrlIn$ = new Subject();
      const output$obj = leaflogic([{ _stream: dataIn$ }], {
        _stream: ctrlIn$,
        _config: {},
      });

      const ctrlSub = output$obj._control._stream.subscribe(() => {});
      const dataSub = output$obj._stream.subscribe(() => {});

      ctrlIn$.next({ _bname: "accio", _content: "ctrl_accio" });
      dataIn$.next({ action: `render-${topic}`, topic });
      await wait(120);

      ctrlSub.unsubscribe();
      dataSub.unsubscribe();
    };

    await invokeOnce("hero");
    const firstHandle = leafio.elementioLUT["node-html"];
    expect(firstHandle).toBeDefined();

    await invokeOnce("cards");
    const secondHandle = leafio.elementioLUT["node-html"];
    expect(secondHandle).toBeDefined();

    expect(secondHandle).not.toBe(firstHandle);
  }, 15000);

  it("isolates concurrent html elementio streams by runtime nodeuuid", async () => {
    const wait = (ms) =>
      new Promise((resolvePromise) => {
        setTimeout(resolvePromise, ms);
      });

    const leafio = {
      getCurLEAFIOState: () => ({}),
      getMasterSubsDir: () => ({}),
      setNewLEAFIOState: () => true,
      setLEAFIOCallback: () => {},
      elementioLUT: {},
    };

    const leaflogic = await reducedLEAFGraph(buildHtmlMainGraph(), {
      domain: "breezyforest",
      appid: "main-graph-probe",
      leafio,
    });

    const runRuntime = () => {
      const dataIn$ = new Subject();
      const ctrlIn$ = new Subject();
      const output$obj = leaflogic([{ _stream: dataIn$ }], {
        _stream: ctrlIn$,
        _config: {
          featureFlags: {
            enableTriggerPolicy: true,
            defaultTriggerMode: "legacy",
            dataTriggeredTargets: ["leafelement:html"],
          },
        },
      });

      const rawOutputs = [];
      const pairedOutputs = [];

      output$obj._stream.subscribe((value) => {
        rawOutputs.push(value);
      });
      output$obj._control._stream
        .pipe(
          withLatestFrom(output$obj._stream),
          map(([_ctrl, dataOut]) => dataOut),
        )
        .subscribe((value) => {
          pairedOutputs.push(value);
        });

      return {
        dataIn$,
        ctrlIn$,
        rawOutputs,
        pairedOutputs,
      };
    };

    const runtimeA = runRuntime();
    const runtimeB = runRuntime();

    runtimeA.ctrlIn$.next({ _bname: "accio", _content: "ctrl_accio" });
    runtimeA.dataIn$.next({
      action: "render-a",
      topic: "hero",
      ":_html": { ":refpolicy": "change" },
    });
    await wait(120);

    runtimeB.ctrlIn$.next({ _bname: "accio", _content: "ctrl_accio" });
    runtimeB.dataIn$.next({
      action: "render-b",
      topic: "cards",
      ":_html": { ":refpolicy": "change" },
    });
    await wait(120);

    const runtimeANodeuuid = runtimeA.rawOutputs[0]?._content?.element?.nodeuuid;
    const runtimeBNodeuuid = runtimeB.rawOutputs[0]?._content?.element?.nodeuuid;
    const runtimeACallback = runtimeA.rawOutputs[0]?._content?.element?.componentdata?.callback;
    const runtimeBCallback = runtimeB.rawOutputs[0]?._content?.element?.componentdata?.callback;

    expect(typeof runtimeANodeuuid).toBe("string");
    expect(typeof runtimeBNodeuuid).toBe("string");
    expect(runtimeANodeuuid).not.toBe(runtimeBNodeuuid);
    expect(typeof runtimeACallback).toBe("function");
    expect(typeof runtimeBCallback).toBe("function");

    runtimeACallback({ action: "a-only" });
    await wait(80);
    runtimeBCallback({ action: "b-only" });
    await wait(80);

    const runtimeAActions = runtimeA.pairedOutputs
      .filter((value) => value?._bname === "elementio")
      .map((value) => value?._content?.action);
    const runtimeBActions = runtimeB.pairedOutputs
      .filter((value) => value?._bname === "elementio")
      .map((value) => value?._content?.action);

    expect(runtimeAActions).toEqual(["a-only"]);
    expect(runtimeBActions).toEqual(["b-only"]);
  }, 15000);
});

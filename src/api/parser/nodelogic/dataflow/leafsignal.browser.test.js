import { afterEach, describe, expect, it, vi } from "vitest";
import { Subject } from "rxjs";
import { reducedLEAFGraph } from "../../leafgraph-runtime.js";
import { doBottle } from "../datautils/bottling.js";
import { parseSignalInterval } from "./leafsignal.js";

const encode = (value) => Buffer.from(JSON.stringify(value)).toString("base64");
const node = (uuid, type, args = {}, out_edges = []) => ({
  uuid,
  out_edges,
  data: encode({
    leaf: { api: "breezyforest", logic: { type, args }, appdata: { position: { x: 0, y: 0 } } },
  }),
});
const edge = (uuid, source, target, type) => ({
  uuid,
  source: { uuid: source },
  target: { uuid: target },
  data: encode({ leaf: { api: "breezyforest", logic: { type } } }),
});
const signalGraph = (interval, suffix = "") => {
  const label = `label${suffix}`;
  const signal = `signal${suffix}`;
  const out = `out${suffix}`;
  return {
    nodes: [
      node(label, "leaflabel", { labelstr: interval }, [
        edge(`lambda${suffix}`, label, signal, "leaflambdaedge"),
      ]),
      node(signal, "leafsignal", {}, [edge(`data${suffix}`, signal, out, "leafdataedge")]),
      node(out, "leafoutflowport"),
    ],
  };
};
const twoSignalGraph = () => ({
  nodes: [
    node("label-a", "leaflabel", { labelstr: "1s" }, [
      edge("lambda-a", "label-a", "signal-a", "leaflambdaedge"),
    ]),
    node("label-b", "leaflabel", { labelstr: "2s" }, [
      edge("lambda-b", "label-b", "signal-b", "leaflambdaedge"),
    ]),
    node("signal-a", "leafsignal", {}, [edge("data-a", "signal-a", "mix", "leafdataedge")]),
    node("signal-b", "leafsignal", {}, [edge("data-b", "signal-b", "mix", "leafdataedge")]),
    node("mix", "leafmixflow", {}, [edge("data-out", "mix", "out-two", "leafdataedge")]),
    node("out-two", "leafoutflowport"),
  ],
});
const mixedSourceGraph = () => ({
  nodes: [
    node("mixed-label", "leaflabel", { labelstr: "1s" }, [
      edge("mixed-lambda", "mixed-label", "mixed-signal", "leaflambdaedge"),
    ]),
    node("mixed-signal", "leafsignal", {}, [
      edge("mixed-signal-edge", "mixed-signal", "mixed-mix", "leafdataedge"),
    ]),
    node("mixed-in", "leafinflowport", {}, [
      edge("mixed-input-edge", "mixed-in", "mixed-mix", "leafdataedge"),
    ]),
    node("mixed-mix", "leafmixflow", {}, [
      edge("mixed-output-edge", "mixed-mix", "mixed-out", "leafdataedge"),
    ]),
    node("mixed-out", "leafoutflowport"),
  ],
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("leafsignal runtime", () => {
  it("validates fixed and random intervals", () => {
    expect(parseSignalInterval("1s")()).toBe(1000);
    expect(parseSignalInterval("0.5s")()).toBe(500);
    vi.spyOn(Math, "random").mockReturnValueOnce(0).mockReturnValueOnce(1);
    const random = parseSignalInterval("rand:1:10");
    expect(random()).toBe(1000);
    expect(random()).toBe(10000);
    vi.restoreAllMocks();
    expect(parseSignalInterval("rand:0.5:0.5")()).toBe(500);
    for (const invalid of ["0s", "-1s", "1", "rand:10:1", "rand:0:1", "rand:1:x", "3000000s"]) {
      expect(() => parseSignalInterval(invalid)).toThrow();
    }
  });

  it.each(["1s", "rand:1:1"])("emits and stops on unsubscribe for %s", async (interval) => {
    const logic = await reducedLEAFGraph(signalGraph(interval, `-${interval}`), {
      domain: "breezyforest",
      appid: "leafsignal-test",
    });
    vi.useFakeTimers();
    const output = logic([{ _stream: new Subject() }], {
      _stream: new Subject(),
      _config: {},
    });
    const data = [];
    const controls = [];
    const dataSub = output._stream.subscribe((value) => data.push(value));
    const ctrlSub = output._control._stream.subscribe((value) => controls.push(value));
    await vi.advanceTimersByTimeAsync(3100);
    expect(controls).toHaveLength(3);
    expect(data).toHaveLength(3);
    expect(data[0]).toMatchObject({ _bname: "signal", _content: "signal" });
    ctrlSub.unsubscribe();
    dataSub.unsubscribe();
    await vi.advanceTimersByTimeAsync(3000);
    expect(data).toHaveLength(3);
  });

  it("samples a new random wait after each tick", async () => {
    const logic = await reducedLEAFGraph(signalGraph("rand:1:2", "-resample"), {
      domain: "breezyforest",
      appid: "leafsignal-resample-test",
    });
    vi.useFakeTimers();
    const started = Date.now();
    vi.spyOn(Math, "random").mockImplementation(() => {
      return Date.now() < started + 1000 ? 0 : 1;
    });
    const output = logic([], { _stream: new Subject(), _config: {} });
    const ticks = [];
    const dataSub = output._stream.subscribe(() => ticks.push(Date.now() - started));
    const ctrlSub = output._control._stream.subscribe(() => {});

    await vi.advanceTimersByTimeAsync(999);
    expect(ticks).toEqual([]);
    await vi.advanceTimersByTimeAsync(11);
    expect(ticks).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1989);
    expect(ticks).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(11);
    expect(ticks).toHaveLength(2);
    expect(ticks[1] - ticks[0]).toBe(2000);

    ctrlSub.unsubscribe();
    dataSub.unsubscribe();
  });

  it("runs two signal sources in one component without external input", async () => {
    const logic = await reducedLEAFGraph(twoSignalGraph(), {
      domain: "breezyforest",
      appid: "leafsignal-two-source-test",
    });
    vi.useFakeTimers();
    const output = logic([], { _stream: new Subject(), _config: {} });
    const data = [];
    const dataSub = output._stream.subscribe((value) => data.push(value));
    const ctrlSub = output._control._stream.subscribe(() => {});
    expect(vi.getTimerCount()).toBeGreaterThanOrEqual(2);
    await vi.advanceTimersByTimeAsync(2100);
    expect(data.length).toBeGreaterThanOrEqual(1);
    ctrlSub.unsubscribe();
    dataSub.unsubscribe();
  });

  it("starts a signal alongside an external input source", async () => {
    const logic = await reducedLEAFGraph(mixedSourceGraph(), {
      domain: "breezyforest",
      appid: "leafsignal-mixed-source-test",
    });
    vi.useFakeTimers();
    const input$ = new Subject();
    const control$ = new Subject();
    const output = logic([{ _stream: input$ }], { _stream: control$, _config: {} });
    const data = [];
    const dataSub = output._stream.subscribe((value) => data.push(value));
    const ctrlSub = output._control._stream.subscribe(() => {});
    expect(vi.getTimerCount()).toBeGreaterThanOrEqual(1);
    await vi.advanceTimersByTimeAsync(2100);
    input$.next(doBottle("input", "hello"));
    control$.next(doBottle("accio", "ctrl_accio"));
    await vi.advanceTimersByTimeAsync(1100);
    expect(data.length).toBeGreaterThanOrEqual(1);
    expect(data.some((value) => value?.input === "hello")).toBe(true);
    ctrlSub.unsubscribe();
    dataSub.unsubscribe();
  });

  it("rejects a missing or malformed lambda interval when the graph starts", async () => {
    for (const [index, interval] of ["", "rand:2:1"].entries()) {
      const logic = await reducedLEAFGraph(signalGraph(interval, `-${index}`), {
        domain: "breezyforest",
        appid: `leafsignal-invalid-test-${index}`,
      });
      expect(() => logic([], { _stream: new Subject(), _config: {} })).toThrow();
    }
  });
});

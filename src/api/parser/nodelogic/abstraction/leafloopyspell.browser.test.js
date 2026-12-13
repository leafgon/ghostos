import { describe, expect, it, vi } from "vitest";

import {
  hasForeverTimedOut,
  parseAwaitLoopTimeoutConfig,
  parseForeverLoopConfig,
  resolveLoopyPostOutput,
} from "./leafloopyspell.js";

describe("leafloopyspell helper logic", () => {
  it("parses forever labels and timeout units", () => {
    expect(parseForeverLoopConfig({})).toEqual({ enabled: false, timeoutMs: 60 * 1000 });
    expect(parseForeverLoopConfig({ forever: {} })).toEqual({
      enabled: true,
      timeoutMs: 60 * 1000,
    });
    expect(parseForeverLoopConfig({ "forever:60s": {} })).toEqual({
      enabled: true,
      timeoutMs: 60 * 1000,
    });
    expect(parseForeverLoopConfig({ "forever:1m": {} })).toEqual({
      enabled: true,
      timeoutMs: 60 * 1000,
    });
    expect(parseForeverLoopConfig({ "forever:2h": {} })).toEqual({
      enabled: true,
      timeoutMs: 2 * 60 * 60 * 1000,
    });
    expect(parseForeverLoopConfig({ "forever:bad": {} })).toEqual({
      enabled: true,
      timeoutMs: 60 * 1000,
    });
    expect(parseForeverLoopConfig({ forevermore: {} })).toEqual({
      enabled: false,
      timeoutMs: 60 * 1000,
    });

    expect(parseAwaitLoopTimeoutConfig({})).toEqual({
      enabled: true,
      timeoutMs: 60 * 1000,
    });
    expect(parseAwaitLoopTimeoutConfig({ "await:2h": {} })).toEqual({
      enabled: true,
      timeoutMs: 2 * 60 * 60 * 1000,
    });
    expect(parseAwaitLoopTimeoutConfig({ "forever:2h": {} })).toEqual({
      enabled: true,
      timeoutMs: 2 * 60 * 60 * 1000,
    });
  });

  it("detects forever timeout window", () => {
    const nowSpy = vi.spyOn(Date, "now");

    nowSpy.mockReturnValue(30 * 1000);
    expect(hasForeverTimedOut(0, { enabled: true, timeoutMs: 60 * 1000 })).toBe(false);

    nowSpy.mockReturnValue(61 * 1000);
    expect(hasForeverTimedOut(0, { enabled: true, timeoutMs: 60 * 1000 })).toBe(true);

    nowSpy.mockRestore();
  });

  it("routes post output through invoke result by default and through inport with bypass", () => {
    const nonBypassFirst = resolveLoopyPostOutput({
      isBypass: false,
      hasStreamLabel: false,
      invokeOutput: "invoke-a",
      loopydata_cache: [],
      idxcache: 1,
      loopcount: 2,
    });
    expect(nonBypassFirst).toEqual({
      outputData: undefined,
      loopydata_cache: ["invoke-a"],
      idxcache: 1,
    });

    const nonBypassFinal = resolveLoopyPostOutput({
      isBypass: false,
      hasStreamLabel: false,
      invokeOutput: "invoke-b",
      loopydata_cache: ["invoke-a"],
      idxcache: 2,
      loopcount: 2,
    });
    expect(nonBypassFinal).toEqual({
      outputData: ["invoke-a", "invoke-b"],
      loopydata_cache: [],
      idxcache: 0,
    });

    const nonBypassStream = resolveLoopyPostOutput({
      isBypass: false,
      hasStreamLabel: true,
      invokeOutput: "invoke-stream",
      loopydata_cache: [],
      idxcache: 1,
      loopcount: 3,
    });
    expect(nonBypassStream).toEqual({
      outputData: "invoke-stream",
      loopydata_cache: [],
      idxcache: 1,
    });

    const bypass = resolveLoopyPostOutput({
      isBypass: true,
      hasStreamLabel: false,
      invokeOutput: "invoke-ignored",
      loopydata_cache: ["input-a"],
      idxcache: 1,
      loopcount: 1,
    });
    expect(bypass).toEqual({
      outputData: "input-a",
      loopydata_cache: ["input-a"],
      idxcache: 1,
    });
  });

  it("keeps first bypass dataplane value when later invoke outputs differ", () => {
    const bypass = resolveLoopyPostOutput({
      isBypass: true,
      hasStreamLabel: false,
      invokeOutput: "invoke-new",
      loopydata_cache: ["input-a"],
      idxcache: 2,
      loopcount: 3,
    });

    expect(bypass).toEqual({
      outputData: "input-a",
      loopydata_cache: ["input-a"],
      idxcache: 2,
    });
  });
});

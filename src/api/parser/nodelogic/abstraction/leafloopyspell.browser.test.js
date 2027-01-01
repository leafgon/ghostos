import { describe, expect, it, vi } from "vitest";

import {
  hasForeverTimedOut,
  parseAwaitLoopTimeoutConfig,
  parseForeverLoopConfig,
  resolveLoopyDataflowInvocationRefnode,
  resolveLoopyDefaultLambdaComponent,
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

  it("resolves loopy default lambda component by etaTree component membership", () => {
    const logicTypeByNode = {
      labelNode: "leaflabel",
      spellNode: "leafspell",
      lispNode: "leaflisp",
    };
    const etaTree = {
      graphcomponents: {
        components: {
          lut: {
            labelNode: { category: "lambda", scope: "lambda", idx: 0 },
            spellNode: { category: "lambda", scope: "dataflow", idx: 1 },
            lispNode: { category: "lambda", scope: "dataflow", idx: 2 },
          },
          nodegroups: {
            lambda: [["labelNode"], ["spellNode", "lispNode"], ["lispNode"]],
          },
        },
      },
      leafgraph: {
        graph: {
          dataflow: {
            getNodeAttributes: (nodeuuid) => ({
              leafnode: {
                data: {
                  leaf: {
                    logic: {
                      type: logicTypeByNode[nodeuuid],
                    },
                  },
                },
              },
            }),
          },
        },
      },
    };

    expect(
      resolveLoopyDefaultLambdaComponent({
        nodelambda: ["labelNode", "lispNode", "spellNode"],
        etaTree,
      }),
    ).toEqual({
      componentKey: "lambda:1",
      componentMeta: { category: "lambda", scope: "dataflow", idx: 1 },
      componentMembers: ["spellNode", "lispNode"],
    });
  });

  it("falls back to first dataflow lambda component when no leafspell exists", () => {
    const logicTypeByNode = {
      labelNode: "leaflabel",
      lispNode: "leaflisp",
      graphNode: "leafgraph",
    };
    const etaTree = {
      graphcomponents: {
        components: {
          lut: {
            labelNode: { category: "lambda", scope: "lambda", idx: 0 },
            lispNode: { category: "lambda", scope: "dataflow", idx: 1 },
            graphNode: { category: "lambda", scope: "lambda", idx: 2 },
          },
          nodegroups: {
            lambda: [["labelNode"], ["lispNode", "graphNode"], ["graphNode"]],
          },
        },
      },
      leafgraph: {
        graph: {
          dataflow: {
            getNodeAttributes: (nodeuuid) => ({
              leafnode: {
                data: {
                  leaf: {
                    logic: {
                      type: logicTypeByNode[nodeuuid],
                    },
                  },
                },
              },
            }),
          },
        },
      },
    };

    expect(
      resolveLoopyDefaultLambdaComponent({
        nodelambda: ["labelNode", "graphNode", "lispNode"],
        etaTree,
      }),
    ).toEqual({
      componentKey: "lambda:1",
      componentMeta: { category: "lambda", scope: "dataflow", idx: 1 },
      componentMembers: ["lispNode", "graphNode"],
    });
  });

  it("uses canonical start member of resolved component for invocation", () => {
    const logicTypeByNode = {
      inflowNode: "leafinflowport",
      lispNode: "leaflisp",
      spellNode: "leafspell",
    };
    const inNeighborsByNode = {
      inflowNode: [],
      lispNode: ["inflowNode"],
      spellNode: ["lispNode"],
    };
    const etaTree = {
      graphcomponents: {
        components: {
          nodegroups: {
            lambda: [["lispNode", "spellNode", "inflowNode"]],
          },
        },
      },
      leafgraph: {
        graph: {
          dataflow: {
            inNeighbors: (nodeuuid) => inNeighborsByNode[nodeuuid] ?? [],
            getNodeAttributes: (nodeuuid) => ({
              leafnode: {
                data: {
                  leaf: {
                    logic: {
                      type: logicTypeByNode[nodeuuid],
                    },
                  },
                },
              },
            }),
          },
        },
      },
    };

    expect(
      resolveLoopyDataflowInvocationRefnode({
        loopyLambdaComponent: {
          componentMeta: { category: "lambda", scope: "dataflow", idx: 0 },
          componentMembers: ["spellNode", "lispNode", "inflowNode"],
        },
        etaTree,
      }),
    ).toBe("inflowNode");
  });

  it("selects deterministic invocation member when component has no upstream chain", () => {
    const etaTree = {
      graphcomponents: {
        components: {
          nodegroups: {
            lambda: [["spellNode"]],
          },
        },
      },
      leafgraph: {
        graph: {
          dataflow: {
            inNeighbors: () => [],
            getNodeAttributes: () => ({
              leafnode: {
                data: {
                  leaf: {
                    logic: {
                      type: "leafspell",
                    },
                  },
                },
              },
            }),
          },
        },
      },
    };

    expect(
      resolveLoopyDataflowInvocationRefnode({
        loopyLambdaComponent: {
          componentMeta: { category: "lambda", scope: "dataflow", idx: 0 },
          componentMembers: ["spellNode", "aNode"],
        },
        etaTree,
      }),
    ).toBe("aNode");
  });

  it("resolves same lambda component regardless of which member is lambda-linked", () => {
    const etaTree = {
      graphcomponents: {
        components: {
          lut: {
            nodeA: { category: "lambda", scope: "dataflow", idx: 4 },
            nodeB: { category: "lambda", scope: "dataflow", idx: 4 },
            nodeC: { category: "lambda", scope: "dataflow", idx: 4 },
          },
          nodegroups: {
            lambda: [[], [], [], [], ["nodeA", "nodeB", "nodeC"]],
          },
        },
      },
      leafgraph: {
        graph: {
          dataflow: {
            getNodeAttributes: () => ({
              leafnode: {
                data: {
                  leaf: {
                    logic: {
                      type: "leaflisp",
                    },
                  },
                },
              },
            }),
          },
        },
      },
    };

    const componentFromNodeA = resolveLoopyDefaultLambdaComponent({
      nodelambda: ["nodeA"],
      etaTree,
    });
    const componentFromNodeB = resolveLoopyDefaultLambdaComponent({
      nodelambda: ["nodeB"],
      etaTree,
    });
    const componentFromNodeC = resolveLoopyDefaultLambdaComponent({
      nodelambda: ["nodeC"],
      etaTree,
    });

    expect(componentFromNodeA).toEqual(componentFromNodeB);
    expect(componentFromNodeB).toEqual(componentFromNodeC);
  });
});

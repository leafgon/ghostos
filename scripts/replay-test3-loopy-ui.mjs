#!/usr/bin/env node

import { access, readFile, readdir } from "node:fs/promises";
import { constants as fsConstants } from "node:fs";
import { randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import { basename, dirname, resolve } from "node:path";
import { Buffer } from "node:buffer";
import { Subject } from "rxjs";
import { map, withLatestFrom } from "rxjs/operators";

import { analyzeLEAFGraph, reconstructLEAFGraph, reducedLEAFGraph } from "../src/index.core.js";

const DEFAULT_SPELLDEF_REFNODE = "cf30815d-8d57-4e2b-88de-4a68a58402fc";
const DEFAULT_LOOP_TIMEOUT_MS = 1000;
const DEFAULT_WAIT_GUARD_MS = 120;
const DEFAULT_ASSERT_MODE = "default";
const DEFAULT_ENTRY_MODE = "loopy-direct";
const DEFAULT_INTERACTION_MODE = "screenio-callback";
const DEFAULT_STRICT_WARMUP = false;
const SENTINEL_BNAMES = new Set(["empty_bottle", "empty"]);
const CTRL_ACCIO_BOTTLE = { _bname: "accio", _content: "ctrl_accio", _label: {} };

const SCRIPT_DIR = dirname(fileURLToPath(import.meta.url));

const DEFAULT_GRAPH_CANDIDATES = [
  resolve(process.cwd(), "../leafstack/tmp/live-breezyforest-test3/test3.live.graph.current.json"),
  resolve(SCRIPT_DIR, "../../leafstack/tmp/live-breezyforest-test3/test3.live.graph.current.json"),
  resolve(
    SCRIPT_DIR,
    "../../../../leafstack/tmp/live-breezyforest-test3/test3.live.graph.current.json",
  ),
];

const resolveDefaultGraphPath = async () => {
  for (const candidatePath of DEFAULT_GRAPH_CANDIDATES) {
    try {
      await access(candidatePath, fsConstants.R_OK);
      return candidatePath;
    } catch {
      // check next candidate
    }
  }
  return DEFAULT_GRAPH_CANDIDATES[0];
};

const usage = () => {
  console.error(
    "usage: replay-test3-loopy-ui.mjs [--graph <graph.json>] [--refnode <uuid>] [--timeout-ms <ms>] [--wait-guard-ms <ms>] [--mode <await|forever|both>] [--assert-mode <default|ui2-raw|ui2-nonempty>] [--entry-mode <loopy-direct|synthetic-caller>] [--interaction-mode <direct-input|screenio-callback|screenio-descriptor|screenio-auto>] [--strict-warmup <true|false>] [--verbose <true|false>]",
  );
};

const parsePositiveInteger = (raw, flagName) => {
  const parsed = Number.parseInt(String(raw), 10);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    throw new Error(`${flagName} must be a positive integer`);
  }
  return parsed;
};

const parseArgs = async (argv) => {
  const options = {};
  const valueFlags = new Set([
    "--graph",
    "--refnode",
    "--timeout-ms",
    "--wait-guard-ms",
    "--mode",
    "--assert-mode",
    "--entry-mode",
    "--interaction-mode",
    "--strict-warmup",
    "--verbose",
  ]);

  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index];

    if (!valueFlags.has(argument)) {
      throw new Error(`invalid argument: ${argument}`);
    }

    if (index + 1 >= argv.length) {
      throw new Error(`missing value for ${argument}`);
    }

    options[argument.slice(2)] = argv[index + 1];
    index += 1;
  }

  const mode = options.mode ?? "both";
  if (!new Set(["await", "forever", "both"]).has(mode)) {
    throw new Error("--mode must be one of: await, forever, both");
  }

  const assertMode = options["assert-mode"] ?? DEFAULT_ASSERT_MODE;
  if (!new Set(["default", "ui2-raw", "ui2-nonempty"]).has(assertMode)) {
    throw new Error("--assert-mode must be one of: default, ui2-raw, ui2-nonempty");
  }

  const entryMode = options["entry-mode"] ?? DEFAULT_ENTRY_MODE;
  if (!new Set(["loopy-direct", "synthetic-caller"]).has(entryMode)) {
    throw new Error("--entry-mode must be one of: loopy-direct, synthetic-caller");
  }

  const interactionMode = options["interaction-mode"] ?? DEFAULT_INTERACTION_MODE;
  if (
    !new Set(["direct-input", "screenio-callback", "screenio-descriptor", "screenio-auto"]).has(
      interactionMode,
    )
  ) {
    throw new Error(
      "--interaction-mode must be one of: direct-input, screenio-callback, screenio-descriptor, screenio-auto",
    );
  }

  const verboseRaw = options.verbose ?? "false";
  if (!new Set(["true", "false"]).has(String(verboseRaw))) {
    throw new Error("--verbose must be true or false");
  }

  const strictWarmupRaw = options["strict-warmup"] ?? `${DEFAULT_STRICT_WARMUP}`;
  if (!new Set(["true", "false"]).has(String(strictWarmupRaw))) {
    throw new Error("--strict-warmup must be true or false");
  }

  const resolvedDefaultGraphPath = await resolveDefaultGraphPath();

  return {
    graphPath: resolve(options.graph ?? resolvedDefaultGraphPath),
    refnode: options.refnode ?? DEFAULT_SPELLDEF_REFNODE,
    timeoutMs:
      typeof options["timeout-ms"] === "string"
        ? parsePositiveInteger(options["timeout-ms"], "--timeout-ms")
        : DEFAULT_LOOP_TIMEOUT_MS,
    waitGuardMs:
      typeof options["wait-guard-ms"] === "string"
        ? parsePositiveInteger(options["wait-guard-ms"], "--wait-guard-ms")
        : DEFAULT_WAIT_GUARD_MS,
    mode,
    assertMode,
    entryMode,
    interactionMode,
    strictWarmup: String(strictWarmupRaw) === "true",
    verbose: String(verboseRaw) === "true",
  };
};

const withSilencedConsole = async (isVerbose, callback) => {
  if (isVerbose) return callback();

  const originalLog = console.log;
  const originalInfo = console.info;
  const originalWarn = console.warn;
  const originalError = console.error;

  console.log = () => {};
  console.info = () => {};
  console.warn = () => {};
  console.error = () => {};

  try {
    return await callback();
  } finally {
    console.log = originalLog;
    console.info = originalInfo;
    console.warn = originalWarn;
    console.error = originalError;
  }
};

const wait = (ms) =>
  new Promise((resolvePromise) => {
    setTimeout(resolvePromise, ms);
  });

const extractGraph = (payload) => payload?.data?.graph ?? payload?.graph ?? payload;

const decodeNodeData = (node) => JSON.parse(Buffer.from(node.data, "base64").toString("utf8"));

const encodeNodeData = (decoded) => Buffer.from(JSON.stringify(decoded)).toString("base64");

const findLooperLabelNode = (graph, loopyRefnode) => {
  const nodeById = new Map(graph.nodes.map((node) => [node.uuid, node]));
  for (const node of graph.nodes) {
    const isLabel = node.leafnodetype === "leaflabel";
    if (!isLabel) continue;
    const pointsToLoopy = (node.out_edges ?? []).some((edge) => {
      const target = nodeById.get(edge.target?.uuid);
      if (!target) return false;
      if (target.uuid !== loopyRefnode) return false;
      const edgeData = JSON.parse(Buffer.from(edge.data, "base64").toString("utf8"));
      return edgeData?.leaf?.logic?.type === "leaflambdaedge";
    });
    if (pointsToLoopy) return node;
  }
  return undefined;
};

const decodeEdgeType = (edge) => {
  try {
    const edgeData = JSON.parse(Buffer.from(edge.data, "base64").toString("utf8"));
    return edgeData?.leaf?.logic?.type;
  } catch {
    return undefined;
  }
};

const findDataflowReachableLoopyNodes = (graph, startNodeIds) => {
  const nodeById = new Map(graph.nodes.map((node) => [node.uuid, node]));
  const visited = new Set();
  const queue = [];

  for (const nodeId of startNodeIds) {
    if (!nodeById.has(nodeId)) continue;
    visited.add(nodeId);
    queue.push(nodeId);
  }

  while (queue.length > 0) {
    const nodeId = queue.shift();
    const node = nodeById.get(nodeId);
    if (!node) continue;

    for (const edge of node.out_edges ?? []) {
      if (decodeEdgeType(edge) !== "leafdataedge") continue;
      const targetId = edge.target?.uuid;
      if (!nodeById.has(targetId) || visited.has(targetId)) continue;
      visited.add(targetId);
      queue.push(targetId);
    }
  }

  return graph.nodes
    .filter((node) => node.leafnodetype === "leafloopyspell" && visited.has(node.uuid))
    .map((node) => node.uuid);
};

const findComponentLoopyNodes = (graph, startNodeIds) => {
  const adjacency = new Map(graph.nodes.map((node) => [node.uuid, new Set()]));
  for (const node of graph.nodes) {
    for (const edge of node.out_edges ?? []) {
      const sourceId = node.uuid;
      const targetId = edge.target?.uuid;
      if (!adjacency.has(sourceId) || !adjacency.has(targetId)) continue;
      adjacency.get(sourceId).add(targetId);
      adjacency.get(targetId).add(sourceId);
    }
  }

  const visited = new Set();
  const queue = [];
  for (const nodeId of startNodeIds) {
    if (!adjacency.has(nodeId) || visited.has(nodeId)) continue;
    visited.add(nodeId);
    queue.push(nodeId);
  }

  while (queue.length > 0) {
    const nodeId = queue.shift();
    for (const nextId of adjacency.get(nodeId) ?? []) {
      if (visited.has(nextId)) continue;
      visited.add(nextId);
      queue.push(nextId);
    }
  }

  return graph.nodes
    .filter((node) => node.leafnodetype === "leafloopyspell" && visited.has(node.uuid))
    .map((node) => node.uuid);
};

const findPrimaryLoopyRefnode = (graph, { refnode } = {}) => {
  if (typeof refnode === "string" && refnode.length > 0) {
    const directMatch = graph.nodes.find((node) => node.uuid === refnode);
    if (directMatch?.leafnodetype === "leafloopyspell") {
      return directMatch.uuid;
    }
  }

  const loopyNodes = graph.nodes.filter((node) => node.leafnodetype === "leafloopyspell");
  if (loopyNodes.length === 0) {
    throw new Error("no leafloopyspell node found in graph");
  }

  if (typeof refnode === "string" && refnode.length > 0) {
    const linkedLoopyNodes = loopyNodes.filter((node) => {
      return (node.out_edges ?? []).some((edge) => {
        return edge.target?.uuid === refnode && decodeEdgeType(edge) === "leaflambdaedge";
      });
    });

    if (linkedLoopyNodes.length === 1) {
      return linkedLoopyNodes[0].uuid;
    }

    const spelldefCallerNodeIds = graph.nodes
      .filter((node) => node.leafnodetype === "leafspell")
      .filter((node) => {
        return (node.out_edges ?? []).some((edge) => {
          return edge.target?.uuid === refnode && decodeEdgeType(edge) === "leaflambdaedge";
        });
      })
      .map((node) => node.uuid);

    const candidateStartNodeIds = new Set([refnode, ...spelldefCallerNodeIds]);

    const reachableLoopyNodeIds = findDataflowReachableLoopyNodes(graph, candidateStartNodeIds);
    if (reachableLoopyNodeIds.length === 1) {
      return reachableLoopyNodeIds[0];
    }

    const componentLoopyNodeIds = findComponentLoopyNodes(graph, candidateStartNodeIds);
    if (componentLoopyNodeIds.length === 1) {
      return componentLoopyNodeIds[0];
    }
  }

  if (loopyNodes.length > 1) {
    throw new Error(
      "multiple leafloopyspell nodes found in graph; set this script for a single loopy node",
    );
  }
  return loopyNodes[0].uuid;
};

const cloneGraphWithLoopyLabel = (graph, nextLabel, targetRefnode) => {
  const cloned = JSON.parse(JSON.stringify(graph));
  const loopyRefnode = findPrimaryLoopyRefnode(cloned, { refnode: targetRefnode });
  const labelNode = findLooperLabelNode(cloned, loopyRefnode);

  if (!labelNode) {
    throw new Error("could not find leaflabel lambda-connected to leafloopyspell node");
  }

  const decoded = decodeNodeData(labelNode);
  decoded.leaf.logic.args.labelstr = nextLabel;
  labelNode.data = encodeNodeData(decoded);

  return cloned;
};

const encodeEdgeData = ({ api = "breezyforest", edgeType }) => {
  return Buffer.from(
    JSON.stringify({
      leaf: {
        api,
        logic: {
          type: edgeType,
        },
      },
    }),
  ).toString("base64");
};

const resolveSyntheticCallerTarget = (graph, refnode) => {
  const nodeById = new Map(graph.nodes.map((node) => [node.uuid, node]));
  const decodeSpellname = (node) => {
    try {
      return decodeNodeData(node)?.leaf?.logic?.args?.spellname;
    } catch {
      return undefined;
    }
  };

  const directRefnode = nodeById.get(refnode);
  if (directRefnode?.leafnodetype === "leafspelldef") {
    const spellname = decodeSpellname(directRefnode);
    if (typeof spellname === "string" && spellname.length > 0) {
      return {
        spellname,
        spelldefRefnode: directRefnode.uuid,
      };
    }
  }

  const spelldefNodes = graph.nodes.filter((node) => node.leafnodetype === "leafspelldef");
  if (spelldefNodes.length === 1) {
    const spellname = decodeSpellname(spelldefNodes[0]);
    if (typeof spellname === "string" && spellname.length > 0) {
      return {
        spellname,
        spelldefRefnode: spelldefNodes[0].uuid,
      };
    }
  }

  throw new Error(
    `could not resolve synthetic caller target (refnode=${refnode}); pass a leafspelldef refnode`,
  );
};

const injectSyntheticSpellCaller = (graph, { spellname, spelldefRefnode } = {}) => {
  if (typeof spellname !== "string" || spellname.length === 0) {
    throw new Error("synthetic caller requires a non-empty spellname");
  }
  if (typeof spelldefRefnode !== "string" || spelldefRefnode.length === 0) {
    throw new Error("synthetic caller requires a target leafspelldef refnode");
  }

  const cloned = deepClone(graph);
  const nodeById = new Map(cloned.nodes.map((node) => [node.uuid, node]));
  const targetSpelldefNode = nodeById.get(spelldefRefnode);
  if (targetSpelldefNode?.leafnodetype !== "leafspelldef") {
    throw new Error(
      `synthetic caller target refnode ${spelldefRefnode} is not a leafspelldef in the scenario graph`,
    );
  }

  const syntheticCallerRefnode = randomUUID();
  const syntheticOutflowRefnode = randomUUID();
  const syntheticDataEdgeRefnode = randomUUID();
  const syntheticLambdaEdgeRefnode = randomUUID();
  const api = String(cloned.domain ?? "breezyforest");

  const syntheticDataEdge = {
    uuid: syntheticDataEdgeRefnode,
    source: {
      uuid: syntheticCallerRefnode,
    },
    target: {
      uuid: syntheticOutflowRefnode,
    },
    data: encodeEdgeData({ api, edgeType: "leafdataedge" }),
  };

  const syntheticLambdaEdge = {
    uuid: syntheticLambdaEdgeRefnode,
    source: {
      uuid: syntheticCallerRefnode,
    },
    target: {
      uuid: spelldefRefnode,
    },
    data: encodeEdgeData({ api, edgeType: "leaflambdaedge" }),
  };

  const syntheticCallerNode = {
    uuid: syntheticCallerRefnode,
    leafnodetype: "leafspell",
    in_edges: [],
    out_edges: [syntheticDataEdge, syntheticLambdaEdge],
    data: encodeNodeData({
      leaf: {
        api,
        logic: {
          type: "leafspell",
          args: {
            spellname,
          },
        },
      },
    }),
  };

  const syntheticOutflowNode = {
    uuid: syntheticOutflowRefnode,
    leafnodetype: "leafoutflowport",
    in_edges: [syntheticDataEdge],
    out_edges: [],
    data: encodeNodeData({
      leaf: {
        api,
        logic: {
          type: "leafoutflowport",
          args: {},
        },
      },
    }),
  };

  cloned.nodes.push(syntheticCallerNode);
  cloned.nodes.push(syntheticOutflowNode);

  targetSpelldefNode.in_edges = [...(targetSpelldefNode.in_edges ?? []), syntheticLambdaEdge];

  return {
    graph: cloned,
    syntheticCallerRefnode,
    syntheticOutflowRefnode,
  };
};

const normalizeGraphKey = (domain, appid) => {
  const domainKey = String(domain ?? "").trim();
  const appidKey = String(appid ?? "").trim();
  return `${domainKey}/${appidKey}`;
};

const loadGraphFromJsonPath = async (graphPath) => {
  const payload = JSON.parse(await readFile(graphPath, "utf8"));
  const graph = extractGraph(payload);
  if (!graph || !Array.isArray(graph.nodes)) {
    throw new Error(`invalid graph payload at ${graphPath}; expected graph.nodes`);
  }
  return graph;
};

const deepClone = (value) => JSON.parse(JSON.stringify(value));

const createLocalLeafLakeIO = async ({ graphPath, rootGraph }) => {
  const graphDir = dirname(graphPath);
  const graphRegistry = new Map();

  const registerGraph = (graph, sourcePath) => {
    const graphKey = normalizeGraphKey(graph?.domain, graph?.appid);
    if (graphKey === "/") return;
    graphRegistry.set(graphKey, {
      graph,
      sourcePath,
    });
  };

  registerGraph(rootGraph, graphPath);

  const localSnapshotFiles = (await readdir(graphDir))
    .filter((entry) => entry.endsWith(".live.graph.current.json"))
    .map((entry) => resolve(graphDir, entry));

  for (const snapshotPath of localSnapshotFiles) {
    try {
      const snapshotGraph = await loadGraphFromJsonPath(snapshotPath);
      registerGraph(snapshotGraph, snapshotPath);
    } catch (error) {
      throw new Error(
        `failed to parse local graph snapshot ${basename(snapshotPath)}: ${error?.message ?? String(error)}`,
      );
    }
  }

  return {
    qm_methods: {
      queryGraph: async ({ _domain, _appid } = {}) => {
        const directKey = normalizeGraphKey(_domain, _appid);
        const appidWithoutQuery = String(_appid ?? "").split("?")[0];
        const normalizedKey = normalizeGraphKey(_domain, appidWithoutQuery);
        const hit = graphRegistry.get(directKey) ?? graphRegistry.get(normalizedKey);

        if (hit) {
          return {
            graph: deepClone(hit.graph),
          };
        }

        return {
          graph: {
            domain: _domain,
            appid: _appid,
            nodes: [],
          },
        };
      },
    },
  };
};

const collectElementCallbacksFromPayload = (payload, callbacks, visited) => {
  if (payload === null || payload === undefined) return;
  if (typeof payload === "function") return;
  if (typeof payload !== "object") return;
  if (visited.has(payload)) return;
  visited.add(payload);

  if (Array.isArray(payload)) {
    payload.forEach((entry) => collectElementCallbacksFromPayload(entry, callbacks, visited));
    return;
  }

  const element = payload?.element;
  if (element && typeof element === "object") {
    const callback = element?.componentdata?.callback;
    if (typeof callback === "function") {
      callbacks.push({
        callback,
        nodeuuid: element?.nodeuuid,
        type: element?.type,
      });
    }
    collectElementCallbacksFromPayload(element?.componentdata?.children, callbacks, visited);
  }

  Object.values(payload).forEach((entry) =>
    collectElementCallbacksFromPayload(entry, callbacks, visited),
  );
};

const collectElementInteractionSpecsFromPayload = (payload, interactionSpecs, visited) => {
  if (payload === null || payload === undefined) return;
  if (typeof payload === "function") return;
  if (typeof payload !== "object") return;
  if (visited.has(payload)) return;
  visited.add(payload);

  if (Array.isArray(payload)) {
    payload.forEach((entry) =>
      collectElementInteractionSpecsFromPayload(entry, interactionSpecs, visited),
    );
    return;
  }

  const element = payload?.element;
  if (element && typeof element === "object") {
    const interactionSpec = element?.componentdata?.interactionSpec;
    if (interactionSpec && typeof interactionSpec === "object") {
      interactionSpecs.push({
        interactionSpec,
        nodeuuid: element?.nodeuuid,
        leafnodeuuid: element?.leafnodeuuid,
        type: element?.type,
      });
    }
    collectElementInteractionSpecsFromPayload(
      element?.componentdata?.children,
      interactionSpecs,
      visited,
    );
  }

  Object.values(payload).forEach((entry) =>
    collectElementInteractionSpecsFromPayload(entry, interactionSpecs, visited),
  );
};

const createHarnessLeafIO = () => {
  const screenioWrites = [];
  const capturedElementCallbacks = [];
  const capturedElementInteractionSpecs = [];

  const harvestCallbacks = (writeEnvelope) => {
    const callbacks = [];
    collectElementCallbacksFromPayload(writeEnvelope?.data, callbacks, new Set());
    if (callbacks.length > 0) {
      capturedElementCallbacks.push(...callbacks);
    }

    const interactionSpecs = [];
    collectElementInteractionSpecsFromPayload(writeEnvelope?.data, interactionSpecs, new Set());
    if (interactionSpecs.length > 0) {
      capturedElementInteractionSpecs.push(...interactionSpecs);
    }
  };

  return {
    _subsDir: new Proxy(
      {},
      {
        get(target, key) {
          if (typeof key === "symbol") {
            return target[key];
          }
          if (!(key in target)) {
            target[key] = {
              main: {
                doWrite: (writeEnvelope) => {
                  const channel = String(key);
                  screenioWrites.push({
                    atMs: Date.now(),
                    channel,
                    envelope: writeEnvelope,
                  });
                  harvestCallbacks(writeEnvelope);
                },
              },
            };
          }
          return target[key];
        },
      },
    ),
    elementioLUT: {},
    getCurLEAFIOState: () => ({}),
    getMasterSubsDir() {
      return this._subsDir;
    },
    setNewLEAFIOState: () => true,
    setLEAFIOCallback: () => {},
    getCapturedScreenioWrites: () => [...screenioWrites],
    getCapturedElementCallbacks: () => [...capturedElementCallbacks],
    getCapturedElementInteractionSpecs: () => [...capturedElementInteractionSpecs],
    resolveLatestElementCallback: ({ preferredType } = {}) => {
      if (capturedElementCallbacks.length === 0) return undefined;
      if (!preferredType) return capturedElementCallbacks[capturedElementCallbacks.length - 1];
      for (let index = capturedElementCallbacks.length - 1; index >= 0; index -= 1) {
        const entry = capturedElementCallbacks[index];
        if (entry?.type === preferredType) {
          return entry;
        }
      }
      return capturedElementCallbacks[capturedElementCallbacks.length - 1];
    },
    resolveLatestElementInteractionSpec: ({ preferredType } = {}) => {
      if (capturedElementInteractionSpecs.length === 0) return undefined;
      if (!preferredType) {
        return capturedElementInteractionSpecs[capturedElementInteractionSpecs.length - 1];
      }
      for (let index = capturedElementInteractionSpecs.length - 1; index >= 0; index -= 1) {
        const entry = capturedElementInteractionSpecs[index];
        if (entry?.type === preferredType) {
          return entry;
        }
      }
      return capturedElementInteractionSpecs[capturedElementInteractionSpecs.length - 1];
    },
  };
};

const makeElementioBottle = ({ action, topic, source }) => ({
  _bname: "elementio",
  _content: {
    action,
    topic,
  },
  _label: {
    source,
  },
});

const assert = (condition, message) => {
  if (!condition) {
    throw new Error(message);
  }
};

const resolveComponentForRefnode = (graph, refnode) => {
  if (
    !graph ||
    !Array.isArray(graph.nodes) ||
    typeof refnode !== "string" ||
    refnode.length === 0
  ) {
    return undefined;
  }

  const leafgraph = reconstructLEAFGraph(graph.nodes);
  const leafcomponents = analyzeLEAFGraph(leafgraph);
  const nodegroupLut = leafcomponents?.components?.lut ?? {};
  const nodegroups = leafcomponents?.components?.nodegroups ?? {};
  const lutEntry = nodegroupLut[refnode];
  if (!lutEntry) return undefined;

  if (lutEntry.category === "runtime") {
    const runtimeComponent = nodegroups.runtime?.[lutEntry.idx];
    return Array.isArray(runtimeComponent) ? runtimeComponent : undefined;
  }

  if (lutEntry.category === "anchored") {
    const anchoredComponent = nodegroups.anchored?.[lutEntry.idx];
    return Array.isArray(anchoredComponent) ? anchoredComponent : undefined;
  }

  if (lutEntry.category === "lambda") {
    const lambdaComponent = nodegroups.lambda?.[lutEntry.idx];
    if (!Array.isArray(lambdaComponent)) return undefined;

    const componentNodeSet = new Set(lambdaComponent);
    const componentNodes = graph.nodes.filter((node) => componentNodeSet.has(node.uuid));
    const hasEgressNode = componentNodes.some((node) =>
      ["leafoutport", "leafoutflowport"].includes(node.leafnodetype),
    );

    if (hasEgressNode) return lambdaComponent;

    return undefined;
  }

  return undefined;
};

const extractEventAction = (event) => event?._content?.payload?.action ?? event?._content?.action;
const extractEventTopic = (event) => event?._content?.payload?.topic ?? event?._content?.topic;
const extractEventBname = (event) => event?._bname;

const toReplayShape = (event) => ({
  bname: event?._bname,
  action: extractEventAction(event),
  topic: extractEventTopic(event),
  payload: event?._content,
});

const isNonEmptyReplayEvent = (event) => {
  const bname = event?._bname;
  const content = event?._content;
  if (SENTINEL_BNAMES.has(String(bname))) return false;
  if (content === "empty_data") return false;
  if (content === undefined || content === null) return false;
  if (typeof content === "string" && content.trim().length === 0) return false;
  return true;
};

const isExitlessEmptyNudge = (event) => {
  if (!SENTINEL_BNAMES.has(String(event?._bname))) return false;
  if (event?._content !== "empty_data") return false;
  const context = event?._label?.context;
  return typeof context === "string" && context.includes("exitless end node");
};

const runScenario = async ({
  graph,
  refnode,
  label,
  timeoutMs,
  waitGuardMs,
  assertMode,
  interactionMode,
  strictWarmup,
  leaflakeio,
  leafio,
  useComponentReduction = true,
}) => {
  const leaflogic = await reducedLEAFGraph(graph, {
    domain: graph.domain,
    appid: graph.appid,
    refnode,
    leaflakeio,
    leafio,
    ...(assertMode === "default" || !useComponentReduction
      ? {}
      : (() => {
          const component = resolveComponentForRefnode(graph, refnode);
          return Array.isArray(component) ? { component } : {};
        })()),
  });

  const dataInput$ = new Subject();
  const ctrlInput$ = new Subject();
  const output$obj = leaflogic([{ _stream: dataInput$ }], {
    _stream: ctrlInput$,
    _config: {},
  });

  const dataEvents = [];
  const rawDataEvents = [];
  const controlEvents = [];
  const dataSub = output$obj._control._stream
    .pipe(
      withLatestFrom(output$obj._stream),
      map(([_ctrlIn, dataOut]) => dataOut),
    )
    .subscribe((value) => {
      dataEvents.push({
        atMs: Date.now(),
        value,
      });
    });
  const ctrlSub = output$obj._control._stream.subscribe((value) => {
    controlEvents.push({
      atMs: Date.now(),
      value,
    });
  });
  const rawDataSub = output$obj._stream.subscribe((value) => {
    rawDataEvents.push({
      atMs: Date.now(),
      value,
    });
  });

  try {
    const emitDirectInput = async ({ action, topic, sourceSuffix = "" } = {}) => {
      const event = makeElementioBottle({
        action,
        topic,
        source: `local-replay/${label}${sourceSuffix}`,
      });
      dataInput$.next(event);
      ctrlInput$.next(CTRL_ACCIO_BOTTLE);
      await wait(waitGuardMs);
    };

    const waitForElementCallback = async ({ preferredType = "html", timeoutWindowMs } = {}) => {
      const deadline = Date.now() + timeoutWindowMs;
      while (Date.now() <= deadline) {
        const callbackHit = leafio?.resolveLatestElementCallback?.({ preferredType });
        if (callbackHit && typeof callbackHit.callback === "function") {
          return callbackHit;
        }
        await wait(Math.min(20, Math.max(1, deadline - Date.now())));
      }
      return undefined;
    };

    const emitCallbackInput = async ({ action, topic }) => {
      const callbackHit = await waitForElementCallback({
        preferredType: "html",
        timeoutWindowMs: Math.max(waitGuardMs * 4, 120),
      });

      if (callbackHit && typeof callbackHit.callback === "function") {
        callbackHit.callback({ action, topic });
        await wait(waitGuardMs);
        return true;
      }

      return false;
    };

    const waitForElementInteractionSpec = async ({
      preferredType = "html",
      timeoutWindowMs,
    } = {}) => {
      const deadline = Date.now() + timeoutWindowMs;
      while (Date.now() <= deadline) {
        const interactionHit = leafio?.resolveLatestElementInteractionSpec?.({ preferredType });
        if (interactionHit?.interactionSpec && typeof interactionHit.interactionSpec === "object") {
          return interactionHit;
        }
        await wait(Math.min(20, Math.max(1, deadline - Date.now())));
      }
      return undefined;
    };

    const emitDescriptorInput = async ({ action, topic }) => {
      const interactionHit = await waitForElementInteractionSpec({
        preferredType: "html",
        timeoutWindowMs: Math.max(waitGuardMs * 4, 120),
      });

      if (!interactionHit?.interactionSpec || typeof interactionHit.interactionSpec !== "object") {
        return false;
      }

      const route =
        interactionHit.interactionSpec?.route &&
        typeof interactionHit.interactionSpec.route === "object"
          ? interactionHit.interactionSpec.route
          : {};
      const envelope =
        interactionHit.interactionSpec?.envelope &&
        typeof interactionHit.interactionSpec.envelope === "object"
          ? interactionHit.interactionSpec.envelope
          : {};

      const routeTargetRefnode =
        typeof route.targetRefnode === "string" && route.targetRefnode.length > 0
          ? route.targetRefnode
          : typeof route.routeKey === "string" && route.routeKey.length > 0
            ? route.routeKey
            : typeof interactionHit?.leafnodeuuid === "string" &&
                interactionHit.leafnodeuuid.length > 0
              ? interactionHit.leafnodeuuid
              : undefined;

      if (!routeTargetRefnode) {
        return false;
      }

      const elementioIngress = leafio?.elementioLUT?.[routeTargetRefnode];
      if (!elementioIngress || typeof elementioIngress.next !== "function") {
        return false;
      }

      const baseLabel = envelope?.label && typeof envelope.label === "object" ? envelope.label : {};
      const replayLabel = {
        ...baseLabel,
        source: `local-replay/${label}/descriptor`,
      };
      const replayBottle = {
        _bname:
          typeof envelope?.bname === "string" && envelope.bname.length > 0
            ? envelope.bname
            : "elementio",
        _content: {
          action,
          topic,
        },
        _label: replayLabel,
      };

      elementioIngress.next(replayBottle);
      ctrlInput$.next(CTRL_ACCIO_BOTTLE);
      await wait(waitGuardMs);
      return true;
    };

    if (assertMode !== "default" && strictWarmup) {
      await emitDirectInput({
        action: "warmup",
        topic: "warmup",
        sourceSuffix: "/warmup",
      });
      dataEvents.length = 0;
      rawDataEvents.length = 0;
      controlEvents.length = 0;
    }

    if (interactionMode === "screenio-callback") {
      await emitDirectInput({
        action: "invoke",
        topic: "bootstrap",
        sourceSuffix: "/bootstrap",
      });

      const callbackReady = await waitForElementCallback({
        preferredType: "html",
        timeoutWindowMs: Math.max(waitGuardMs * 4, 120),
      });
      if (!callbackReady || typeof callbackReady.callback !== "function") {
        await emitDirectInput({ action: "click-a", topic: "hero" });
      } else {
        dataEvents.length = 0;
        rawDataEvents.length = 0;
        controlEvents.length = 0;
        callbackReady.callback({ action: "click-a", topic: "hero" });
        await wait(waitGuardMs);
      }

      const secondViaCallback = await emitCallbackInput({ action: "click-b", topic: "cards" });
      if (!secondViaCallback) {
        await emitDirectInput({ action: "click-b", topic: "cards" });
      }

      const thirdViaCallback = await emitCallbackInput({ action: "click-c", topic: "footer" });
      if (!thirdViaCallback) {
        await emitDirectInput({ action: "click-c", topic: "footer" });
      }
    } else if (interactionMode === "screenio-descriptor") {
      await emitDirectInput({
        action: "invoke",
        topic: "bootstrap",
        sourceSuffix: "/bootstrap",
      });

      const descriptorReady = await waitForElementInteractionSpec({
        preferredType: "html",
        timeoutWindowMs: Math.max(waitGuardMs * 4, 120),
      });
      if (descriptorReady?.interactionSpec) {
        dataEvents.length = 0;
        rawDataEvents.length = 0;
        controlEvents.length = 0;
      }

      const firstViaDescriptor = await emitDescriptorInput({ action: "click-a", topic: "hero" });
      if (!firstViaDescriptor) {
        await emitDirectInput({ action: "click-a", topic: "hero" });
      }

      const secondViaDescriptor = await emitDescriptorInput({ action: "click-b", topic: "cards" });
      if (!secondViaDescriptor) {
        await emitDirectInput({ action: "click-b", topic: "cards" });
      }

      const thirdViaDescriptor = await emitDescriptorInput({ action: "click-c", topic: "footer" });
      if (!thirdViaDescriptor) {
        await emitDirectInput({ action: "click-c", topic: "footer" });
      }
    } else if (interactionMode === "screenio-auto") {
      await emitDirectInput({
        action: "invoke",
        topic: "bootstrap",
        sourceSuffix: "/bootstrap",
      });

      dataEvents.length = 0;
      rawDataEvents.length = 0;
      controlEvents.length = 0;

      const emitAutoInput = async ({ action, topic }) => {
        const emittedViaCallback = await emitCallbackInput({ action, topic });
        if (emittedViaCallback) return;
        const emittedViaDescriptor = await emitDescriptorInput({ action, topic });
        if (emittedViaDescriptor) return;
        await emitDirectInput({ action, topic });
      };

      await emitAutoInput({ action: "click-a", topic: "hero" });
      await emitAutoInput({ action: "click-b", topic: "cards" });
      await emitAutoInput({ action: "click-c", topic: "footer" });
    } else {
      await emitDirectInput({ action: "click-a", topic: "hero" });
      await emitDirectInput({ action: "click-b", topic: "cards" });
      await emitDirectInput({ action: "click-c", topic: "footer" });
    }

    if (assertMode !== "default") {
      const assertDeadlineMs = Date.now() + timeoutMs;
      while (Date.now() < assertDeadlineMs) {
        if (dataEvents.length >= 3 || rawDataEvents.length >= 3) break;
        await wait(Math.min(20, assertDeadlineMs - Date.now()));
      }
    }

    const firstThree = dataEvents.slice(0, 3).map((entry) => entry.value);
    const firstThreeRawStream = rawDataEvents.slice(0, 3).map((entry) => entry.value);
    const replayEvents = (dataEvents.length >= 3 ? dataEvents : rawDataEvents)
      .slice(0, 3)
      .map((entry) => entry.value);
    const replayEventsSansSentinelEmpty = replayEvents.filter(
      (event) => !(SENTINEL_BNAMES.has(String(event?._bname)) && event?._content === "empty_data"),
    );
    const effectiveReplayEvents =
      assertMode === "default" && interactionMode !== "direct-input"
        ? replayEventsSansSentinelEmpty.length > 0
          ? replayEventsSansSentinelEmpty
          : replayEvents
        : replayEvents;

    if (assertMode !== "default" && replayEvents.length < 3) {
      const ui2DebugEvidence = {
        assertMode,
        pairedCount: dataEvents.length,
        rawCount: rawDataEvents.length,
        pairedFirstThree: firstThree.map((event) => toReplayShape(event)),
        rawStreamFirstThree: firstThreeRawStream.map((event) => toReplayShape(event)),
      };
      throw new Error(
        `[${label}] expected three replay outputs; paired=${dataEvents.length}; raw stream=${rawDataEvents.length}; evidence=${JSON.stringify(ui2DebugEvidence)}`,
      );
    }

    const firstThreeActions = effectiveReplayEvents.map((event) => extractEventAction(event));
    const firstThreeTopics = effectiveReplayEvents.map((event) => extractEventTopic(event));
    if (assertMode === "default") {
      const hasActionTopicSignals =
        effectiveReplayEvents.length >= 3 &&
        firstThreeActions.every((action) => action !== undefined) &&
        firstThreeTopics.every((topic) => topic !== undefined);

      if (hasActionTopicSignals) {
        assert(
          firstThreeActions[0] === "click-a" && firstThreeTopics[0] === "hero",
          `[${label}] first output mismatch; expected click-a/hero, got ${firstThreeActions[0]}/${firstThreeTopics[0]}`,
        );
        assert(
          firstThreeActions[1] === "click-b" && firstThreeTopics[1] === "cards",
          `[${label}] second output mismatch; expected click-b/cards, got ${firstThreeActions[1]}/${firstThreeTopics[1]}`,
        );
        assert(
          firstThreeActions[2] === "click-c" && firstThreeTopics[2] === "footer",
          `[${label}] third output mismatch; expected click-c/footer, got ${firstThreeActions[2]}/${firstThreeTopics[2]}`,
        );
      } else {
        assert(
          effectiveReplayEvents.length >= 2,
          `[${label}] expected at least two stable replay outputs in default mode; paired=${dataEvents.length}; raw stream=${rawDataEvents.length}`,
        );
        const hasStableHandledContract = effectiveReplayEvents
          .map((event) => extractEventBname(event))
          .every((bname) =>
            ["test3-screenio-handled", "test3-elementio-handled"].includes(String(bname)),
          );
        const hasStableExitlessEmptyContract = effectiveReplayEvents.every((event) =>
          isExitlessEmptyNudge(event),
        );
        assert(
          hasStableHandledContract || hasStableExitlessEmptyContract,
          `[${label}] expected stable downstream replay handled contract (test3-screenio-handled|test3-elementio-handled) or exitless empty nudge; got ${JSON.stringify(effectiveReplayEvents.map((event) => toReplayShape(event)))}`,
        );
      }
    } else if (assertMode === "ui2-nonempty") {
      const firstThreeValidity = replayEvents.map((event) => isNonEmptyReplayEvent(event));
      assert(
        firstThreeValidity.every(Boolean),
        `[${label}] expected first three outputs to be non-empty payload events; validity=${JSON.stringify(firstThreeValidity)} evidence=${JSON.stringify(replayEvents.map((event) => toReplayShape(event)))}`,
      );
    }

    return {
      pass: true,
      label,
      executionRefnode: refnode,
      assertMode,
      outputCount: dataEvents.length,
      replayed: effectiveReplayEvents.map((event) => toReplayShape(event)),
      rawStreamFirstThree: firstThreeRawStream.map((event) => toReplayShape(event)),
      timeoutWindowMs: timeoutMs,
      waitGuardMs,
      controlEventCount: controlEvents.length,
      rawOutputCount: rawDataEvents.length,
    };
  } finally {
    dataSub.unsubscribe();
    ctrlSub.unsubscribe();
    rawDataSub.unsubscribe();
    dataInput$.complete();
    ctrlInput$.complete();
  }
};

let options;
try {
  options = await parseArgs(process.argv.slice(2));
} catch (error) {
  usage();
  console.error(`error: ${error.message}`);
  process.exit(2);
}

try {
  const graph = await loadGraphFromJsonPath(options.graphPath);
  if (!graph || !Array.isArray(graph.nodes)) {
    throw new Error("graph payload must resolve to an object with a nodes array");
  }

  const loopyExecutionRefnode = findPrimaryLoopyRefnode(graph, { refnode: options.refnode });
  const syntheticTarget =
    options.entryMode === "synthetic-caller"
      ? resolveSyntheticCallerTarget(graph, options.refnode)
      : undefined;

  const labels =
    options.mode === "await"
      ? ["await:1s"]
      : options.mode === "forever"
        ? ["forever:1s"]
        : ["await:1s", "forever:1s"];

  const results = [];
  for (const label of labels) {
    let scenarioGraph = cloneGraphWithLoopyLabel(graph, label, options.refnode);
    let executionRefnode = loopyExecutionRefnode;
    let syntheticCallerRefnode = undefined;
    let syntheticOutflowRefnode = undefined;

    if (options.entryMode === "synthetic-caller") {
      const syntheticGraph = injectSyntheticSpellCaller(scenarioGraph, {
        spellname: syntheticTarget.spellname,
        spelldefRefnode: syntheticTarget.spelldefRefnode,
      });
      scenarioGraph = syntheticGraph.graph;
      syntheticCallerRefnode = syntheticGraph.syntheticCallerRefnode;
      syntheticOutflowRefnode = syntheticGraph.syntheticOutflowRefnode;
      executionRefnode = syntheticCallerRefnode;
    }

    const leaflakeio = await createLocalLeafLakeIO({
      graphPath: options.graphPath,
      rootGraph: scenarioGraph,
    });
    const leafio = createHarnessLeafIO();
    const result = await withSilencedConsole(options.verbose, async () =>
      runScenario({
        graph: scenarioGraph,
        refnode: executionRefnode,
        label,
        timeoutMs: options.timeoutMs,
        waitGuardMs: options.waitGuardMs,
        assertMode: options.assertMode,
        interactionMode: options.interactionMode,
        strictWarmup: options.strictWarmup,
        leaflakeio,
        leafio,
        useComponentReduction: options.entryMode !== "synthetic-caller",
      }),
    );
    results.push({
      ...result,
      loopyRefnode: loopyExecutionRefnode,
      entryMode: options.entryMode,
      syntheticCallerRefnode,
      syntheticOutflowRefnode,
      syntheticSpellname: syntheticTarget?.spellname,
      syntheticSpelldefRefnode: syntheticTarget?.spelldefRefnode,
    });
  }

  console.log(
    JSON.stringify(
      {
        mode: "test3-loopy-ui-local-replay",
        pass: results.every((result) => result.pass),
        graphPath: options.graphPath,
        refnode: options.refnode,
        loopyRefnode: loopyExecutionRefnode,
        timeoutMs: options.timeoutMs,
        waitGuardMs: options.waitGuardMs,
        assertMode: options.assertMode,
        entryMode: options.entryMode,
        interactionMode: options.interactionMode,
        strictWarmup: options.strictWarmup,
        syntheticSpellname: syntheticTarget?.spellname,
        syntheticSpelldefRefnode: syntheticTarget?.spelldefRefnode,
        results,
      },
      null,
      2,
    ),
  );
} catch (error) {
  console.error(
    JSON.stringify(
      {
        mode: "test3-loopy-ui-local-replay",
        pass: false,
        graphPath: options.graphPath,
        refnode: options.refnode,
        timeoutMs: options.timeoutMs,
        waitGuardMs: options.waitGuardMs,
        assertMode: options.assertMode,
        entryMode: options.entryMode,
        interactionMode: options.interactionMode,
        strictWarmup: options.strictWarmup,
        message: error?.message ?? String(error),
      },
      null,
      2,
    ),
  );
  process.exit(1);
}

#!/usr/bin/env node

import { Buffer } from "node:buffer";
import fs from "node:fs";
import { analyzeLEAFGraph, executeLEAFGraph, reconstructLEAFGraph } from "../src/index.core.js";

const domain = "breezyforest";
const appid = "tests";
const spellname = process.env.LEAFGON_TEST_SPELLNAME ?? "test-self-iteration";
const timeoutMs = Number.parseInt(process.env.LEAFGON_TEST_TIMEOUT_MS ?? "10000", 10);
const graphSource = process.env.LEAFGON_GRAPH_SOURCE ?? "local";
const endpoint = process.env.LEAFGON_ENDPOINT_QM ?? "https://www.leafgon.com/qmgraphql";
const query = `query { graph: getGraph(domain: "${domain}", appid: "${appid}", filter: {}) { domain appid nodes { uuid leafnodetype data out_edges { uuid source { uuid } target { uuid } data } } } }`;
const localGraphPath = "tests/breezyforest-tests.json";

const decode = (value) => JSON.parse(Buffer.from(value, "base64").toString("utf8"));
const isObjectRecord = (value) =>
  value !== null && typeof value === "object" && !Array.isArray(value);
const isBottle = (value) =>
  isObjectRecord(value) &&
  typeof value._bname === "string" &&
  "_content" in value &&
  isObjectRecord(value._label);
const isCrate = (value) => isObjectRecord(value) && "_cratelabel" in value;
const decodeEdgeType = (edge) => decode(edge.data)?.leaf?.logic?.type;

const loadGraph = async () => {
  if (graphSource !== "remote") {
    const localPayload = JSON.parse(fs.readFileSync(localGraphPath, "utf8"));
    const localGraph = localPayload?.data?.graph ?? localPayload?.graph;
    if (Array.isArray(localGraph?.nodes) && localGraph.nodes.length > 0) {
      return localGraph;
    }
    throw new Error(`Local graph snapshot is missing nodes at ${localGraphPath}.`);
  }

  const response = await fetch(endpoint, {
    method: "POST",
    headers: { "content-type": "application/json", accept: "application/json" },
    body: JSON.stringify({ query }),
  });
  const payload = await response.json();
  if (!response.ok || payload.errors || !payload.data?.graph?.nodes) {
    throw new Error(`Could not read ${domain}/${appid} (HTTP ${response.status}).`);
  }
  return payload.data.graph;
};

const graph = await loadGraph();
const spelldef = graph.nodes.find(
  (node) => decode(node.data)?.leaf?.logic?.args?.spellname === spellname,
);
const loopy = graph.nodes.find((node) =>
  node.out_edges?.some(
    (edge) =>
      edge.target?.uuid === spelldef?.uuid &&
      decode(edge.data)?.leaf?.logic?.type === "leaflambdaedge",
  ),
);
if (!spelldef || loopy?.leafnodetype !== "leafloopyspell") {
  throw new Error(`${spellname} is missing its loopyspell caller.`);
}

const byUuid = new Map(graph.nodes.map((node) => [node.uuid, node]));
const reachableFromLoopy = (() => {
  const seen = new Set();
  const queue = [loopy.uuid];

  while (queue.length > 0) {
    const current = queue.shift();
    if (!current || seen.has(current)) continue;
    seen.add(current);
    const node = byUuid.get(current);
    if (!node) continue;
    for (const edge of node.out_edges ?? []) {
      const edgeType = decodeEdgeType(edge);
      if (edgeType !== "leafdataedge") continue;
      if (!seen.has(edge.target?.uuid)) {
        queue.push(edge.target?.uuid);
      }
    }
  }

  return [...seen]
    .map((uuid) => byUuid.get(uuid))
    .filter(Boolean)
    .map((node) => {
      const decoded = decode(node.data);
      return {
        uuid: node.uuid,
        type: decoded?.leaf?.logic?.type,
        args: decoded?.leaf?.logic?.args ?? {},
      };
    });
})();

const terminationFilteringLisps = reachableFromLoopy.filter((node) => {
  if (node.type !== "leaflisp") return false;
  const expr = `${node.args?.lispexpression ?? ""}`;
  return expr.includes("termination") && /\bnil\b/.test(expr);
});

const components = analyzeLEAFGraph(reconstructLEAFGraph(graph.nodes)).components;
const entry = components.lut[loopy.uuid];
const component = components.nodegroups[entry?.category]?.[entry?.idx];
if (!component) throw new Error(`${spellname} has no reducible graph component.`);

const capturedLogs = [];
const originalLog = console.log;
console.log = (...args) => {
  capturedLogs.push(args);
};
let timeoutId;
let result;
let timedOut = false;
let runError;
try {
  result = await Promise.race([
    executeLEAFGraph(
      graph,
      { _bname: "accio", _content: "data_accio", _label: {} },
      { domain, appid, refnode: loopy.uuid, component },
    ),
    new Promise((_, reject) => {
      timeoutId = setTimeout(() => {
        timedOut = true;
        reject(new Error(`${spellname} timed out after ${timeoutMs}ms.`));
      }, timeoutMs);
    }),
  ]);
} catch (error) {
  runError = error;
} finally {
  clearTimeout(timeoutId);
  console.log = originalLog;
}

const flattenedLogs = capturedLogs.flat();
const observedDefaultInvocations = flattenedLogs
  .filter((value) => isBottle(value) && value._bname === "outport" && isCrate(value._content))
  .map((value, index) => {
    const crate = value._content;
    return {
      seq: index + 1,
      keys: Object.keys(crate),
      hasInport: Array.isArray(crate.inport) && crate.inport.length > 0,
      hasFeedback: Array.isArray(crate.feedback) && crate.feedback.length > 0,
      hasOutport: Array.isArray(crate.outport) && crate.outport.length > 0,
      hasTermination: Array.isArray(crate.termination) && crate.termination.length > 0,
    };
  });

const sawNonTerminatingCrateEmission = observedDefaultInvocations.some(
  (entry) => !entry.hasTermination && (entry.hasInport || entry.hasFeedback || entry.hasOutport),
);

if (timedOut) {
  const diagnostics = {
    spellname,
    loopy: loopy.uuid,
    labels: graph.nodes
      .map((node) => ({ node, decoded: decode(node.data) }))
      .filter(
        ({ decoded, node }) =>
          decoded?.leaf?.logic?.type === "leaflabel" &&
          (node.out_edges ?? []).some(
            (edge) => edge.target?.uuid === loopy.uuid && decodeEdgeType(edge) === "leaflambdaedge",
          ),
      )
      .map(({ decoded }) => decoded?.leaf?.logic?.args?.labelstr)
      .filter(Boolean),
    observedDefaultInvocations,
    sawNonTerminatingCrateEmission,
    reachableDataflowNodes: reachableFromLoopy,
    potentialTerminationFilters: terminationFilteringLisps,
    rootCauseHypothesis:
      "Loopy iterate mode self-iterates on feedback crates but only emits when output crate has outport/termination. Here non-terminating outputs are feedback-only, so downstream dataflow never receives a non-terminating emission.",
    contractGap:
      terminationFilteringLisps.length > 0
        ? "Downstream leaflisp likely consumes termination crates intentionally; expected non-terminating downstream emission never arrives before timeout."
        : "Timed out before downstream outflow emission; inspect reachable nodes and probe traces.",
  };

  throw new Error(`${spellname} replay failed:\n${JSON.stringify(diagnostics, null, 2)}`);
}

if (runError) {
  throw runError;
}

const resultItems = Array.isArray(result) ? result : [result];
if (resultItems.length === 0) {
  throw new Error(`${spellname} returned no result.`);
}

if (!resultItems.every((item) => isCrate(item))) {
  throw new Error(`${spellname} returned non-crate output: ${JSON.stringify(result)}.`);
}

const terminationCrate = resultItems.find(
  (item) => Array.isArray(item?.termination) && item.termination.length > 0,
);
if (!terminationCrate) {
  throw new Error(`${spellname} did not emit a terminating crate: ${JSON.stringify(result)}.`);
}

if (!Array.isArray(terminationCrate.outport) || terminationCrate.outport.length === 0) {
  throw new Error(
    `${spellname} terminating crate is missing outport bottle: ${JSON.stringify(result)}.`,
  );
}

const terminationInfo = terminationCrate.termination[0]?._content;
if (
  terminationInfo?.mode !== "iterate" ||
  terminationInfo?.reason !== "iterate-count-reached" ||
  !Number.isInteger(terminationInfo?.iterateCount) ||
  terminationInfo.iterateCount <= 0 ||
  !Number.isInteger(terminationInfo?.iteration) ||
  terminationInfo.iteration !== terminationInfo.iterateCount
) {
  throw new Error(
    `${spellname} emitted invalid termination info ${JSON.stringify(terminationInfo)}.`,
  );
}

console.log(
  JSON.stringify({
    spellname,
    pass: true,
    observedDefaultInvocations,
    result,
  }),
);

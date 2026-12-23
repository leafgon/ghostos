#!/usr/bin/env node

import { Buffer } from "node:buffer";
import { analyzeLEAFGraph, executeLEAFGraph, reconstructLEAFGraph } from "../src/index.core.js";

const domain = "breezyforest";
const appid = "tests";
const spellname = "test-loopy-iterate";
const endpoint = process.env.LEAFGON_ENDPOINT_QM ?? "https://www.leafgon.com/qmgraphql";
const query = `query { graph: getGraph(domain: "${domain}", appid: "${appid}", filter: {}) { domain appid nodes { uuid leafnodetype data out_edges { uuid source { uuid } target { uuid } data } } } }`;

const response = await fetch(endpoint, {
  method: "POST",
  headers: { "content-type": "application/json", accept: "application/json" },
  body: JSON.stringify({ query }),
});
const payload = await response.json();
if (!response.ok || payload.errors || !payload.data?.graph?.nodes) {
  throw new Error(`Could not read ${domain}/${appid} (HTTP ${response.status}).`);
}

const graph = payload.data.graph;
const decode = (value) => JSON.parse(Buffer.from(value, "base64").toString("utf8"));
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

const components = analyzeLEAFGraph(reconstructLEAFGraph(graph.nodes)).components;
const entry = components.lut[loopy.uuid];
const component = components.nodegroups[entry?.category]?.[entry?.idx];
if (!component) throw new Error(`${spellname} has no reducible graph component.`);

const originalLog = console.log;
console.log = () => {};
let timeoutId;
let result;
try {
  result = await Promise.race([
    executeLEAFGraph(
      graph,
      { _bname: "accio", _content: "data_accio", _label: {} },
      { domain, appid, refnode: loopy.uuid, component },
    ),
    new Promise((_, reject) => {
      timeoutId = setTimeout(() => reject(new Error(`${spellname} timed out.`)), 5000);
    }),
  ]);
} finally {
  clearTimeout(timeoutId);
  console.log = originalLog;
}

if (JSON.stringify(result) !== JSON.stringify([0, 0, 0, 0])) {
  throw new Error(`${spellname} returned ${JSON.stringify(result)} instead of [0,0,0,0].`);
}
console.log(JSON.stringify({ spellname, pass: true, result }));

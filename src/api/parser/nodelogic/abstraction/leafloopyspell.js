import { etaReduceDataflowComponent, etaReduceLambdaGraphs } from "../../eta.js";
import {
  map,
  withLatestFrom,
  filter,
  concatMap,
  take,
  takeUntil,
  switchMap,
  share,
  finalize,
} from "rxjs/operators";
import { mergeDataflows } from "../../../utils/leafdataflow.js";
import { from, timer, merge, BehaviorSubject, ReplaySubject, Subject, Observable } from "rxjs";
//import { red } from '@mui/material/colors';
import { isBottle, isPositiveWholeNumberStr } from "../../predicates.js";
import { driveDataflowByCtrlflow, executeLEAFLogic } from "../../leaf.js";
import { doBottle } from "../datautils/bottling.js";
import { resolveRuntimeExecutionPolicy } from "../../runtime/policyExecution.js";

const raceConditionError = doBottle(
  "error",
  {
    type: "critical",
    message: "LEAF core error: race condition detected in leafloopyspell.js",
    codebase: "/src/ghostos/api/parser/nodelogic/abstraction/leafloopyspell.js",
  },
  {},
);
const createThrottleGate = () => {
  let lastCall = 0;
  return (intervalMs) => {
    const now = Date.now();
    if (now - lastCall >= intervalMs) {
      lastCall = now;
      return true;
    }
    return false;
  };
};
const getLargestCount = (dict) => {
  if (!dict) return 1; // defaults to 1 iteration
  const ampersand = Object.keys(dict).filter((x) => x === "&");
  if (ampersand.length > 0) return undefined; // infinite loop if ampersand entry exists in dict
  const numberslist = Object.keys(dict)
    .filter((x) => isPositiveWholeNumberStr(x))
    .map((x) => parseInt(x))
    .sort();
  if (numberslist.length > 0)
    return numberslist[numberslist.length - 1]; // get the largest number available
  else return 1;
};

const DEFAULT_FOREVER_TIMEOUT_MS = 60 * 1000;
const LOOPY_LAMBDA_RESOLUTION_RETRY_DELAYS_MS = Object.freeze([5, 20, 60, 120, 240]);
const FOREVER_LABEL_REGEX = /^forever(?::([0-9]*\.?[0-9]+)([smh]))?$/i;
const FOREVER_LABEL_PREFIX_REGEX = /^forever(?:[:].*)?$/i;
const AWAIT_LABEL_REGEX = /^await(?::([0-9]*\.?[0-9]+)([smh]))?$/i;
const AWAIT_LABEL_PREFIX_REGEX = /^await(?:[:].*)?$/i;
const ITERATE_LABEL_REGEX = /^iterate:([1-9][0-9]*)$/;
const MAX_ITERATION_COUNT = 10000;
const UNKNOWN_ORIGIN_TAG = "unknown-origin";

const isObjectRecord = (value) =>
  value !== null && typeof value === "object" && !Array.isArray(value);

const isBottleArray = (value) => Array.isArray(value) && value.every((entry) => isBottle(entry));

const isLeafCrate = (value) => {
  if (!isObjectRecord(value)) return false;
  if (!("_cratelabel" in value)) return false;
  return Object.entries(value)
    .filter(([key]) => key !== "_cratelabel")
    .every(([, crateEntry]) => isBottle(crateEntry) || isBottleArray(crateEntry));
};

const withBottleTag = (candidateBottle, fallbackTag = UNKNOWN_ORIGIN_TAG) => {
  if (!isBottle(candidateBottle)) return candidateBottle;
  const label = isObjectRecord(candidateBottle._label) ? candidateBottle._label : {};
  const tag =
    typeof label.tag === "string" && label.tag.trim().length > 0 ? label.tag : `${fallbackTag}`;
  return {
    ...candidateBottle,
    _label: {
      ...label,
      tag,
    },
  };
};

const appendBottleToCrate = (crate, candidateBottle, fallbackTag = UNKNOWN_ORIGIN_TAG) => {
  const taggedBottle = withBottleTag(candidateBottle, fallbackTag);
  if (!isBottle(taggedBottle)) return crate;
  const nextCrate = crate;
  const key = taggedBottle._bname;
  const existing = nextCrate[key];
  if (Array.isArray(existing)) {
    nextCrate[key] = [...existing, taggedBottle];
  } else if (existing !== undefined) {
    nextCrate[key] = [existing, taggedBottle].filter((entry) => isBottle(entry));
  } else {
    nextCrate[key] = [taggedBottle];
  }
  return nextCrate;
};

const setBottleInCrate = (crate, candidateBottle, fallbackTag = UNKNOWN_ORIGIN_TAG) => {
  const taggedBottle = withBottleTag(candidateBottle, fallbackTag);
  if (!isBottle(taggedBottle)) return crate;
  crate[taggedBottle._bname] = [taggedBottle];
  return crate;
};

const cloneLeafCrate = (crate) => {
  if (!isObjectRecord(crate)) return { _cratelabel: {} };
  const cloned = {
    _cratelabel: isObjectRecord(crate._cratelabel) ? { ...crate._cratelabel } : {},
  };
  Object.entries(crate)
    .filter(([key]) => key !== "_cratelabel")
    .forEach(([key, value]) => {
      cloned[key] = Array.isArray(value) ? [...value] : value;
    });
  return cloned;
};

const normalizeInputToCrate = (input, fallbackTag = UNKNOWN_ORIGIN_TAG) => {
  const normalizedCrate = { _cratelabel: {} };
  const collectIntoCrate = (candidate) => {
    if (candidate === undefined || candidate === null) return;

    if (Array.isArray(candidate)) {
      candidate.forEach((entry) => collectIntoCrate(entry));
      return;
    }

    if (isLeafCrate(candidate)) {
      const crateLabel = candidate._cratelabel;
      if (isObjectRecord(crateLabel)) {
        normalizedCrate._cratelabel = {
          ...normalizedCrate._cratelabel,
          ...crateLabel,
        };
      }
      Object.entries(candidate)
        .filter(([key]) => key !== "_cratelabel")
        .forEach(([, crateEntry]) => {
          if (Array.isArray(crateEntry)) {
            crateEntry.forEach((entry) => appendBottleToCrate(normalizedCrate, entry, fallbackTag));
          } else {
            appendBottleToCrate(normalizedCrate, crateEntry, fallbackTag);
          }
        });
      return;
    }

    if (isBottle(candidate)) {
      appendBottleToCrate(normalizedCrate, candidate, fallbackTag);
      return;
    }

    appendBottleToCrate(
      normalizedCrate,
      doBottle("inport", candidate, { tag: fallbackTag }),
      fallbackTag,
    );
  };

  collectIntoCrate(input);
  return normalizedCrate;
};

const normalizeUpstreamIterationInput = (input, fallbackTag = UNKNOWN_ORIGIN_TAG) => {
  const upstreamCrate = { _cratelabel: {} };
  const taggedInput = isBottle(input) ? withBottleTag(input, fallbackTag) : input;
  setBottleInCrate(
    upstreamCrate,
    doBottle("inport", taggedInput, { tag: fallbackTag }),
    fallbackTag,
  );
  return upstreamCrate;
};

const normalizeOutputToCrate = (
  output,
  fallbackTag = UNKNOWN_ORIGIN_TAG,
  fallbackBottleName = "outport",
) => {
  const normalizedCrate = { _cratelabel: {} };
  const collectIntoCrate = (candidate) => {
    if (candidate === undefined || candidate === null) return;

    if (Array.isArray(candidate)) {
      candidate.forEach((entry) => collectIntoCrate(entry));
      return;
    }

    if (isLeafCrate(candidate)) {
      const crateLabel = candidate._cratelabel;
      if (isObjectRecord(crateLabel)) {
        normalizedCrate._cratelabel = {
          ...normalizedCrate._cratelabel,
          ...crateLabel,
        };
      }
      Object.entries(candidate)
        .filter(([key]) => key !== "_cratelabel")
        .forEach(([, crateEntry]) => {
          if (Array.isArray(crateEntry)) {
            crateEntry.forEach((entry) => appendBottleToCrate(normalizedCrate, entry, fallbackTag));
          } else {
            appendBottleToCrate(normalizedCrate, crateEntry, fallbackTag);
          }
        });
      return;
    }

    if (isBottle(candidate)) {
      appendBottleToCrate(normalizedCrate, candidate, fallbackTag);
      return;
    }

    appendBottleToCrate(
      normalizedCrate,
      doBottle(fallbackBottleName, candidate, { tag: fallbackTag }),
      fallbackTag,
    );
  };

  collectIntoCrate(output);
  return normalizedCrate;
};

const crateHasBottle = (crate, bname) =>
  isLeafCrate(crate) && Array.isArray(crate[bname]) && crate[bname].length > 0;

const normalizeLoopInvocationOutput = ({ invokeOutput, refnode, isTerminating } = {}) => {
  if (isLeafCrate(invokeOutput)) {
    return normalizeOutputToCrate(invokeOutput, refnode);
  }

  const normalizedCrate = { _cratelabel: {} };
  if (invokeOutput === undefined || invokeOutput === null) {
    return normalizedCrate;
  }

  const targetBottleName = isTerminating ? "outport" : "feedback";
  setBottleInCrate(
    normalizedCrate,
    doBottle(targetBottleName, invokeOutput, { tag: refnode }),
    refnode,
  );
  return normalizedCrate;
};

const resolveLoopOutputDecision = (outputCrate) => {
  const hasTerminationBottle = crateHasBottle(outputCrate, "termination");
  const hasOutportBottle = crateHasBottle(outputCrate, "outport");
  const hasFeedbackBottle = crateHasBottle(outputCrate, "feedback");

  return {
    emit: hasTerminationBottle || (hasOutportBottle && !hasTerminationBottle),
    selfIterate: hasFeedbackBottle && !hasTerminationBottle,
    terminate: hasTerminationBottle,
  };
};

const withTerminationBottle = ({ outputCrate, terminationInfo, refnode } = {}) => {
  const normalizedCrate = isLeafCrate(outputCrate)
    ? cloneLeafCrate(outputCrate)
    : normalizeOutputToCrate(outputCrate, refnode);
  if (!terminationInfo) return normalizedCrate;
  if (crateHasBottle(normalizedCrate, "termination")) {
    return normalizedCrate;
  }

  const terminationBottle = doBottle("termination", terminationInfo, { tag: refnode });
  setBottleInCrate(normalizedCrate, terminationBottle, refnode);
  return normalizedCrate;
};

const resolveLoopMode = ({ hasAwaitLabel, isForeverMode } = {}) => {
  if (hasAwaitLabel) return "await";
  if (isForeverMode) return "forever";
  return "iterate";
};

const parseTimeoutLabel = (dict, prefixRegex, labelRegex, defaultConfig) => {
  if (!dict || typeof dict !== "object") return defaultConfig;

  const labelKey = Object.keys(dict).find((key) =>
    typeof key === "string" ? prefixRegex.test(key.trim()) : false,
  );

  if (!labelKey) return defaultConfig;

  const match = labelKey.trim().match(labelRegex);
  if (!match) {
    return {
      enabled: true,
      timeoutMs: DEFAULT_FOREVER_TIMEOUT_MS,
    };
  }

  if (!match[1] || !match[2]) {
    return {
      enabled: true,
      timeoutMs: DEFAULT_FOREVER_TIMEOUT_MS,
    };
  }

  const amount = Number(match[1]);
  if (!Number.isFinite(amount) || amount <= 0) {
    return {
      enabled: true,
      timeoutMs: DEFAULT_FOREVER_TIMEOUT_MS,
    };
  }

  const unit = match[2].toLowerCase();
  const unitScale = unit === "h" ? 60 * 60 * 1000 : unit === "m" ? 60 * 1000 : 1000;

  return {
    enabled: true,
    timeoutMs: Math.max(1, Math.round(amount * unitScale)),
  };
};

const parseForeverLoopConfig = (dict) => {
  return parseTimeoutLabel(dict, FOREVER_LABEL_PREFIX_REGEX, FOREVER_LABEL_REGEX, {
    enabled: false,
    timeoutMs: DEFAULT_FOREVER_TIMEOUT_MS,
  });
};

const parseAwaitLoopTimeoutConfig = (dict) => {
  const foreverLoopConfig = parseForeverLoopConfig(dict);
  if (foreverLoopConfig.enabled) return foreverLoopConfig;

  const awaitLoopConfig = parseTimeoutLabel(dict, AWAIT_LABEL_PREFIX_REGEX, AWAIT_LABEL_REGEX, {
    enabled: false,
    timeoutMs: DEFAULT_FOREVER_TIMEOUT_MS,
  });
  if (awaitLoopConfig.enabled) return awaitLoopConfig;

  return {
    enabled: true,
    timeoutMs: DEFAULT_FOREVER_TIMEOUT_MS,
  };
};

const hasForeverTimedOut = (loopStartedAtMs, foreverLoopConfig) => {
  if (!foreverLoopConfig?.enabled) return false;
  if (loopStartedAtMs === undefined) return false;
  return Date.now() - loopStartedAtMs >= foreverLoopConfig.timeoutMs;
};

const waitForMs = (delayMs) =>
  new Promise((resolvePromise) => {
    setTimeout(resolvePromise, delayMs);
  });

const hasLeafspellLambdaSource = ({ nodelambda, etaTree } = {}) => {
  if (!Array.isArray(nodelambda) || nodelambda.length === 0) return false;

  return nodelambda.some((lambdaNodeRefnode) => {
    try {
      const lambdaNodeLogic =
        etaTree?.leafgraph?.graph?.dataflow?.getNodeAttributes(lambdaNodeRefnode)?.leafnode?.data
          ?.leaf?.logic;
      return lambdaNodeLogic?.type === "leafspell";
    } catch {
      return false;
    }
  });
};

const resolveLoopyLambdaWithRetries = async ({
  refnode,
  nodelambda,
  contextuallambda,
  etaTree,
  reducedLambdaObj,
} = {}) => {
  if (reducedLambdaObj && "_default" in reducedLambdaObj) return reducedLambdaObj;
  if (!hasLeafspellLambdaSource({ nodelambda, etaTree })) {
    return reducedLambdaObj ?? {};
  }

  let latestReducedLambda = reducedLambdaObj ?? {};

  for (const retryDelayMs of LOOPY_LAMBDA_RESOLUTION_RETRY_DELAYS_MS) {
    await waitForMs(retryDelayMs);
    try {
      const retriedReducedLambda = await etaReduceLambdaGraphs({
        refnode,
        nodelambda,
        contextuallambda,
        etaTree,
      });
      if (retriedReducedLambda !== undefined) {
        latestReducedLambda = retriedReducedLambda;
      }
      if (retriedReducedLambda && "_default" in retriedReducedLambda) {
        return retriedReducedLambda;
      }
    } catch {
      // swallow retry errors and keep the last known lambda object for compatibility fallback
    }
  }

  return latestReducedLambda;
};

const resolveNodeLogicType = ({ etaTree, nodeuuid } = {}) => {
  try {
    return etaTree?.leafgraph?.graph?.dataflow?.getNodeAttributes(nodeuuid)?.leafnode?.data?.leaf
      ?.logic?.type;
  } catch {
    return undefined;
  }
};

const resolveLoopyDefaultLambdaSourceNode = ({ nodelambda, etaTree } = {}) => {
  if (!Array.isArray(nodelambda) || nodelambda.length === 0) return undefined;

  const candidates = nodelambda
    .map((nodeuuid) => {
      const componentMeta = etaTree?.graphcomponents?.components?.lut?.[nodeuuid];
      if (!componentMeta || componentMeta.category !== "lambda") return undefined;

      const nodeType = resolveNodeLogicType({ etaTree, nodeuuid });
      if (nodeType === undefined || nodeType === "leaflabel") return undefined;

      return {
        nodeuuid,
        componentMeta,
        nodeType,
      };
    })
    .filter((candidate) => candidate !== undefined);

  if (candidates.length === 0) return undefined;

  const preferred = candidates.find(
    (candidate) =>
      candidate.nodeType === "leafspell" && candidate.componentMeta.scope === "dataflow",
  );
  if (preferred) return preferred;

  const dataflowScoped = candidates.find(
    (candidate) => candidate.componentMeta.scope === "dataflow",
  );
  if (dataflowScoped) return dataflowScoped;

  return candidates[0];
};

const resolveLoopyDataflowInvocationRefnode = ({ sourceNodeCandidate, etaTree } = {}) => {
  if (!sourceNodeCandidate) return undefined;

  const { nodeuuid: sourceNodeuuid, componentMeta } = sourceNodeCandidate;
  if (typeof sourceNodeuuid !== "string" || sourceNodeuuid.length === 0) return undefined;
  if (componentMeta?.scope !== "dataflow") return sourceNodeuuid;

  const componentMembers =
    etaTree?.graphcomponents?.components?.nodegroups?.[componentMeta.category]?.[componentMeta.idx];
  if (!Array.isArray(componentMembers) || componentMembers.length === 0) return sourceNodeuuid;

  const componentMemberSet = new Set(componentMembers);
  if (!componentMemberSet.has(sourceNodeuuid)) return sourceNodeuuid;

  const dataflowGraph = etaTree?.leafgraph?.graph?.dataflow;
  if (!dataflowGraph || typeof dataflowGraph.inNeighbors !== "function") return sourceNodeuuid;

  const getInComponentInNeighbors = (nodeuuid) => {
    try {
      const inNeighbors = dataflowGraph.inNeighbors(nodeuuid);
      if (!Array.isArray(inNeighbors)) return [];
      return inNeighbors.filter((neighborNodeuuid) => componentMemberSet.has(neighborNodeuuid));
    } catch {
      return [];
    }
  };

  const upstreamTraversalSet = new Set([sourceNodeuuid]);
  const traversalQueue = [sourceNodeuuid];
  while (traversalQueue.length > 0) {
    const currentNodeuuid = traversalQueue.shift();
    getInComponentInNeighbors(currentNodeuuid).forEach((upstreamNodeuuid) => {
      if (upstreamTraversalSet.has(upstreamNodeuuid)) return;
      upstreamTraversalSet.add(upstreamNodeuuid);
      traversalQueue.push(upstreamNodeuuid);
    });
  }

  const upstreamStartNodes = [...upstreamTraversalSet].filter(
    (nodeuuid) =>
      getInComponentInNeighbors(nodeuuid).filter((upstreamNodeuuid) =>
        upstreamTraversalSet.has(upstreamNodeuuid),
      ).length === 0,
  );
  if (upstreamStartNodes.length === 0) return sourceNodeuuid;

  const preferredInflowStartNode = upstreamStartNodes.find(
    (nodeuuid) => resolveNodeLogicType({ etaTree, nodeuuid }) === "leafinflowport",
  );
  if (preferredInflowStartNode) return preferredInflowStartNode;

  if (upstreamStartNodes.includes(sourceNodeuuid)) return sourceNodeuuid;

  const firstComponentOrderedStartNode = componentMembers.find((nodeuuid) =>
    upstreamStartNodes.includes(nodeuuid),
  );
  return firstComponentOrderedStartNode ?? upstreamStartNodes[0];
};

const resolveLoopyDefaultExecutor = async ({
  refnode,
  nodelambda,
  contextuallambda,
  etaTree,
  reducedLambdaObj,
} = {}) => {
  const defaultExecutor = reducedLambdaObj?._default;
  if (typeof defaultExecutor !== "function") return defaultExecutor;

  const sourceNodeCandidate = resolveLoopyDefaultLambdaSourceNode({ nodelambda, etaTree });
  if (!sourceNodeCandidate) return defaultExecutor;

  const { nodeuuid: sourceNodeuuid, componentMeta } = sourceNodeCandidate;
  if (componentMeta.scope !== "dataflow") return defaultExecutor;

  const componentMembers =
    etaTree?.graphcomponents?.components?.nodegroups?.[componentMeta.category]?.[componentMeta.idx];
  if (!Array.isArray(componentMembers) || componentMembers.length === 0) return defaultExecutor;

  const componentInvocationRefnode =
    resolveLoopyDataflowInvocationRefnode({ sourceNodeCandidate, etaTree }) ?? sourceNodeuuid;

  try {
    const componentExecutor = await etaReduceDataflowComponent({
      refnode: componentInvocationRefnode,
      component_members: componentMembers,
      contextuallambda,
      etaTree,
    });
    return typeof componentExecutor === "function" ? componentExecutor : defaultExecutor;
  } catch {
    return defaultExecutor;
  }
};

const hasNumericLoopLabel = (dict) =>
  Boolean(dict) && Object.keys(dict).some((key) => isPositiveWholeNumberStr(key));

const LEAFLOOPYSPELL_RUNTIME_TARGET_KEY = "node:leafloopyspell";
const LEAFLOOPYSPELL_POLICY_BUILD_DEFAULTS = Object.freeze({
  featureFlags: Object.freeze({
    defaultTriggerMode: "policy",
    dataTriggeredTargets: Object.freeze([LEAFLOOPYSPELL_RUNTIME_TARGET_KEY]),
  }),
});

const resolveLeafLoopyspellRuntimeExecution = ({ controlflowObj } = {}) => {
  return resolveRuntimeExecutionPolicy({
    runtimeTargetKey: LEAFLOOPYSPELL_RUNTIME_TARGET_KEY,
    runtimeConfig: controlflowObj?._config,
    buildDefaults: LEAFLOOPYSPELL_POLICY_BUILD_DEFAULTS,
    targetPolicy: {
      trigger: "data",
    },
    legacyPolicy: {
      trigger: "any-input",
    },
  });
};

const autoDriveOutputByControl = (output$obj) => {
  return {
    _stream: new Observable((subscriber) => {
      const ctrlSub = output$obj._control._stream.subscribe({
        error: (_error) => {
          subscriber.error(_error);
        },
      });
      const dataSub = output$obj._stream.subscribe(subscriber);
      return () => {
        dataSub.unsubscribe();
        ctrlSub.unsubscribe();
      };
    }).pipe(share()),
    _control: output$obj._control,
  };
};

const resolveLoopyPostOutput = ({
  isBypass,
  hasStreamLabel,
  invokeOutput,
  loopydata_cache,
  idxcache,
  loopcount,
}) => {
  if (isBypass) {
    return {
      outputData: loopydata_cache[0],
      loopydata_cache,
      idxcache,
    };
  }

  if (hasStreamLabel) {
    return {
      outputData: invokeOutput,
      loopydata_cache,
      idxcache,
    };
  }

  const nextCache = [...loopydata_cache, invokeOutput];

  if (idxcache === loopcount) {
    return {
      outputData: loopcount === 1 ? nextCache[0] : nextCache,
      loopydata_cache: [],
      idxcache: 0,
    };
  }

  return {
    outputData: undefined,
    loopydata_cache: nextCache,
    idxcache,
  };
};

/*
 * _leafloopyspell() is a function in the leaf abstraction library to deal with
 * the concept of executing the logic of a set of lambda components (or lambda subgraphs) against
 * the data in the dataflow plane. It also takes care of the plurality [as well as
 * the splicing of dataflow data, like the reactive operators 'zip' and 'map' do in series.]
 * (update: splicing is now taken care of by leafmixflow)
 * [spark_dev_note: an example here to enhance understanding of data plurality and splicing]
 * Unlike spellbook-defined spells (i.e. the _leafspelldef defined spells), improv spells
 * do not provide any mechanism for referencing the spells elsewhere in leaf constructs.
 *
 */
const _leafloopyspell = {
  dataflow:
    (lambdactrl) =>
    async ({ refnode, refnodedata, nodelambda, contextuallambda } = {}) => {
      // space for node type specific init prior to use
      // check for parsing error conditions
      if (!contextuallambda) {
        throw (
          `LEAF error: the logical construct built using the ${refnodedata.leaf.logic.type} node ` +
          `(${refnode}) called with args (${JSON.stringify(refnodedata.leaf.logic.args)}).`
        );
      }
      if (["7b1f"].includes(refnode.slice(0, 4))) console.log("start debugging");
      let reduced_lambda_obj = await etaReduceLambdaGraphs({
        refnode,
        nodelambda,
        contextuallambda,
        etaTree: lambdactrl.gos.etaTree,
      });
      reduced_lambda_obj = await resolveLoopyLambdaWithRetries({
        refnode,
        nodelambda,
        contextuallambda,
        etaTree: lambdactrl.gos.etaTree,
        reducedLambdaObj: reduced_lambda_obj,
      });
      const resolvedDefaultExecutor = await resolveLoopyDefaultExecutor({
        refnode,
        nodelambda,
        contextuallambda,
        etaTree: lambdactrl.gos.etaTree,
        reducedLambdaObj: reduced_lambda_obj,
      });
      if (["7b1f"].includes(refnode.slice(0, 4))) console.log("start debugging");

      const is_bypass = "bypass" in reduced_lambda_obj ? true : false;
      // spark_dev_note: I think _leafdataUnbottle currently only supports a single key, in the future it would be whole lot more useful
      // if it supported an array of keys to be unbottled in one go.

      //const filterDataOfInterest = _leafdataUnbottle({bottlekey:'_leafdeck'});
      //const bottleUp = _leafbottle.dataflow(lambdactrl)({refnodedata: {leaf: {logic: {args: {bottlekey:'_leafloopyspell'}}}}, nodelambda: [], contextuallambda});
      const node_context = {
        codebase: "leafloopyspell.js",
        refnode,
        leafnode:
          lambdactrl.gos.etaTree.leafgraph.graph.dataflow.getNodeAttributes(refnode).leafnode.data,
      };

      const loopcount = getLargestCount(reduced_lambda_obj);
      const foreverLoopConfig = parseForeverLoopConfig(reduced_lambda_obj);
      const awaitLoopTimeoutConfig = parseAwaitLoopTimeoutConfig(reduced_lambda_obj);
      const is_forever = foreverLoopConfig.enabled;
      const effectiveLoopcount = is_forever ? 1 : loopcount;
      const ctrlflowThrottleGate = createThrottleGate();
      const loopThrottleGate = createThrottleGate();

      const hasDefaultLabel = reduced_lambda_obj && "_default" in reduced_lambda_obj;
      const hasDefaultExecutor = typeof resolvedDefaultExecutor === "function";
      const awaitLabelKey = Object.keys(reduced_lambda_obj || {}).find((key) =>
        typeof key === "string" ? AWAIT_LABEL_PREFIX_REGEX.test(key.trim()) : false,
      );
      const awaitLabelEntry =
        awaitLabelKey && reduced_lambda_obj ? reduced_lambda_obj[awaitLabelKey] : undefined;
      const hasAwaitLabel = awaitLabelKey !== undefined;
      const shouldUseAwaitMode = hasAwaitLabel || is_forever;
      const hasNumericLabel = hasNumericLoopLabel(reduced_lambda_obj);
      const iterateLabel = Object.keys(reduced_lambda_obj || {}).find((key) =>
        ITERATE_LABEL_REGEX.test(key),
      );
      const iterateCount = iterateLabel
        ? Number(iterateLabel.match(ITERATE_LABEL_REGEX)[1])
        : undefined;
      if (
        iterateCount !== undefined &&
        (!Number.isSafeInteger(iterateCount) || iterateCount > MAX_ITERATION_COUNT)
      ) {
        throw new Error(
          `LEAF error: leafloopyspell iterate count must be at most ${MAX_ITERATION_COUNT}.`,
        );
      }

      if (iterateCount !== undefined && hasDefaultExecutor) {
        return (input$objArr, controlflow$obj) => {
          const input$obj = mergeDataflows(input$objArr);
          const outputCtrl$ = new Subject();
          const output$obj = {
            _stream: new Observable((subscriber) => {
              let currentIteration = 0;
              let isLoopStopped = false;
              let isQueueProcessing = false;
              let upstreamCompleted = false;
              let inputSub;
              let controlSub;
              let iterationPortSub;
              const upstreamIterationPort$ = new Subject();
              const selfIterationPort$ = new Subject();
              const pendingIterationCrates = [];

              const stopIterateLoop = () => {
                if (isLoopStopped) return;
                isLoopStopped = true;
                inputSub?.unsubscribe();
                controlSub?.unsubscribe();
                iterationPortSub?.unsubscribe();
                upstreamIterationPort$.complete();
                selfIterationPort$.complete();
                subscriber.complete();
              };

              const completeIfIdleAfterUpstreamCompletion = () => {
                if (!upstreamCompleted || isLoopStopped) return;
                if (isQueueProcessing) return;
                if (pendingIterationCrates.length > 0) return;
                stopIterateLoop();
              };

              const enqueueIterationCrate = (iterationInputCrate) => {
                if (isLoopStopped) return;
                pendingIterationCrates.push(iterationInputCrate);
                processIterationQueue();
              };

              const emitOutputCrate = (outputCrate) => {
                subscriber.next(outputCrate);
                outputCtrl$.next({ _label: { source: "leafloopyspell.iterate", refnode } });
              };

              iterationPortSub = merge(upstreamIterationPort$, selfIterationPort$).subscribe({
                next: (iterationInputCrate) => {
                  enqueueIterationCrate(iterationInputCrate);
                },
                error: (error) => subscriber.error(error),
              });

              const processIterationQueue = async () => {
                if (isLoopStopped || isQueueProcessing) return;
                isQueueProcessing = true;

                try {
                  while (!isLoopStopped && pendingIterationCrates.length > 0) {
                    const iterationInputCrate = pendingIterationCrates.shift();
                    currentIteration += 1;

                    const result = await executeLEAFLogic(
                      resolvedDefaultExecutor,
                      iterationInputCrate,
                      controlflow$obj?._config,
                      refnode,
                    );
                    const isTerminatingIteration = currentIteration >= iterateCount;
                    let outputCrate = normalizeLoopInvocationOutput({
                      invokeOutput: result,
                      refnode,
                      isTerminating: isTerminatingIteration,
                    });

                    if (isTerminatingIteration) {
                      outputCrate = withTerminationBottle({
                        outputCrate,
                        terminationInfo: {
                          mode: "iterate",
                          reason: "iterate-count-reached",
                          iteration: currentIteration,
                          iterateCount,
                        },
                        refnode,
                      });
                    }

                    const outputDecision = resolveLoopOutputDecision(outputCrate);

                    if (outputDecision.emit) {
                      emitOutputCrate(outputCrate);
                    }

                    if (outputDecision.terminate) {
                      stopIterateLoop();
                      break;
                    }

                    if (outputDecision.selfIterate) {
                      selfIterationPort$.next(cloneLeafCrate(outputCrate));
                    }
                  }
                } catch (error) {
                  subscriber.error(error);
                } finally {
                  isQueueProcessing = false;
                  completeIfIdleAfterUpstreamCompletion();
                }
              };

              controlSub = controlflow$obj._stream.subscribe({
                error: (error) => subscriber.error(error),
              });
              inputSub = input$obj._stream.subscribe({
                next: (input) => {
                  const iterationInputCrate = normalizeUpstreamIterationInput(
                    input,
                    UNKNOWN_ORIGIN_TAG,
                  );
                  upstreamIterationPort$.next(iterationInputCrate);
                },
                error: (error) => subscriber.error(error),
                complete: () => {
                  upstreamCompleted = true;
                  completeIfIdleAfterUpstreamCompletion();
                },
              });

              return () => {
                isLoopStopped = true;
                inputSub?.unsubscribe();
                controlSub?.unsubscribe();
                iterationPortSub?.unsubscribe();
                upstreamIterationPort$.complete();
                selfIterationPort$.complete();
              };
            }).pipe(share()),
            _control: { _stream: outputCtrl$ },
          };
          return autoDriveOutputByControl(output$obj);
        };
      }

      if (hasDefaultExecutor && !shouldUseAwaitMode && is_bypass) {
        return (input$objArr, controlflow$obj) => {
          const inputBridge$ = new Subject();
          const controlBridge$ = new Subject();
          const outputControl$ = new Subject();
          const lambdaOutput$obj = resolvedDefaultExecutor([{ _stream: inputBridge$ }], {
            ...controlflow$obj,
            _stream: controlBridge$,
          });
          const output$obj = {
            _stream: new Observable((subscriber) => {
              let isDisposed = false;
              const queueBypassLambdaInvocation = (value) => {
                Promise.resolve().then(() => {
                  if (isDisposed) return;
                  inputBridge$.next(value);
                  controlBridge$.next({ _label: { source: "leafloopyspell.bypass", refnode } });
                });
              };
              const lambdaControlSub = lambdaOutput$obj._control._stream.subscribe({
                error: (error) => subscriber.error(error),
              });
              const lambdaDataSub = lambdaOutput$obj._stream.subscribe({
                error: (error) => subscriber.error(error),
              });
              const inputSub = mergeDataflows(input$objArr)._stream.subscribe({
                next: (value) => {
                  subscriber.next(value);
                  outputControl$.next({ _label: { source: "leafloopyspell.data", refnode } });
                  queueBypassLambdaInvocation(value);
                },
                error: (error) => subscriber.error(error),
                complete: () => subscriber.complete(),
              });
              const controlSub = controlflow$obj._stream.subscribe({
                error: (error) => subscriber.error(error),
              });
              return () => {
                isDisposed = true;
                controlSub.unsubscribe();
                inputSub.unsubscribe();
                lambdaDataSub.unsubscribe();
                lambdaControlSub.unsubscribe();
              };
            }).pipe(share()),
            _control: { _stream: outputControl$ },
          };
          return autoDriveOutputByControl(output$obj);
        };
      }

      if (hasDefaultExecutor && !shouldUseAwaitMode && !hasNumericLabel && !is_bypass) {
        return (input$objArr, controlflow$obj) => {
          const inputBridge$ = new Subject();
          const controlBridge$ = new Subject();
          const outputControl$ = new Subject();
          const lambdaOutput$obj = resolvedDefaultExecutor([{ _stream: inputBridge$ }], {
            ...controlflow$obj,
            _stream: controlBridge$,
          });
          const output$obj = {
            _stream: new Observable((subscriber) => {
              const lambdaControlSub = lambdaOutput$obj._control._stream.subscribe({
                error: (error) => subscriber.error(error),
              });
              const lambdaDataSub = lambdaOutput$obj._stream.subscribe({
                next: (value) => {
                  subscriber.next(value);
                  outputControl$.next({ _label: { source: "leafloopyspell.output", refnode } });
                },
                error: (error) => subscriber.error(error),
                complete: () => subscriber.complete(),
              });
              const inputSub = mergeDataflows(input$objArr)._stream.subscribe({
                next: (value) => {
                  inputBridge$.next(value);
                  controlBridge$.next({ _label: { source: "leafloopyspell.data", refnode } });
                },
                error: (error) => subscriber.error(error),
              });
              const controlSub = controlflow$obj._stream.subscribe({
                error: (error) => subscriber.error(error),
              });
              return () => {
                controlSub.unsubscribe();
                inputSub.unsubscribe();
                lambdaDataSub.unsubscribe();
                lambdaControlSub.unsubscribe();
              };
            }).pipe(share()),
            _control: { _stream: outputControl$ },
          };
          return autoDriveOutputByControl(output$obj);
        };
      }

      if (hasDefaultLabel && !shouldUseAwaitMode) {
        //const mainloop$ = loopcount > 0 ? interval(loopinterval).pipe(take(loopcount)) : interval(loopinterval);
        //const loopysubject$ = (new BehaviorSubject()).pipe(skip(1));
        //const loopysubject$ = (new ReplaySubject(loopcount)); // will replay latest result upon subscription;
        //const nodeiosubject_in$ = new ReplaySubject(1);
        //const nodeiosubject_out$ = new ReplaySubject(1);
        //let loopyresultcache = [];

        //if (is_bypass) {
        //    lambdaresult$obj._stream.pipe(take(1)).subscribe({
        //        next: (x) => x,
        //        complete: () => {
        //            console.log("subs completed");
        //        }
        //    });
        //}
        //lambdaresult$obj._stream.forEach(_ => {
        //    if (is_bypass) {
        //        lambda_result.push(inputdata);
        //    }
        //    else {
        //        //lambda_result.push(_.flat()); // aggregate the result of the logic
        //        lambda_result.push(_); // aggregate the result of the logic
        //    }
        //});
        //// now time to combine the three flows
        //const combined_metadata$ = combineDataflows(refnode, [maindata$obj, spellinput$obj], false);
        //return combined_metadata$._stream
        //return is_bypass ? maindata$obj._stream : lambdaresult$obj._stream.pipe(map(_ => _.flat()));

        //const inputsubject$ = (new ReplaySubject(loopcount)); // will replay latest result upon subscription;
        //const inputsubject$ = (new BehaviorSubject()).pipe(skip(1),take(loopcount));
        //const inputsubject$ = (new BehaviorSubject()).pipe(skip(1));
        return (input$objArr, controlflow$obj) => {
          const runtimeExecution = resolveLeafLoopyspellRuntimeExecution({
            controlflowObj: controlflow$obj,
          });
          const isPolicyDataTriggeredMode = runtimeExecution.mode === "policy";

          //const mergedinput$obj = mergeDataflows(flowinput$Arr);
          //const mergedinput$obj = combineDataflows(refnode, flowinput$Arr);
          if (["7b1f"].includes(refnode?.slice(0, 4))) console.log("start debugging");
          //const mergedinput$obj = combineDataflows(refnode, flowinput$Arr, false, false, false, {provenance: "leafloopyspell.js", refnode, etaTree: lambdactrl.gos.etaTree});// default to merging multiple streams
          const throttled_ctrlflow$obj = {
            _stream: controlflow$obj._stream.pipe(
              map((_ctrl_data) => {
                if (ctrlflowThrottleGate(200)) {
                  console.log("spell executed");
                  return _ctrl_data;
                } else {
                  console.log("spell throttled");
                  return undefined;
                }
              }),
              filter((_data) => _data !== undefined),
              concatMap((_ctrl_in) => {
                return from([...Array(effectiveLoopcount).keys()]).pipe(
                  map((_idx) => {
                    return { ..._ctrl_in, _label: { ..._ctrl_in._label, loopyidx: _idx } };
                  }),
                );
              }),
            ),
          };

          //throttled_ctrlflow$obj._stream.pipe(
          //    concatMap(_ctrl_in => {
          //        let relayflowctrl$ = new ReplaySubject(1);
          //        relay_ctrl_in$ = of(_ctrl_in).pipe(
          //            map(_ctrl_data=> {
          //            })
          //        );

          //        return relay_ctrl_in$
          //    })
          //)

          //const consolidated_input$objArr = [combineDataflows(refnode, input$objArr)];
          //const consolidated_input$objArr = [{_stream: chronosDataflow(controlflow$obj._stream, input$objArr.map(_$obj=>_$obj._stream), false, CHRONOSTYPE_SYNC, {time: 10000}, TIMEOUTBEHAVIOR_BESTEFFORT, {codebase: 'leafloopyspell'})}];
          if (!hasDefaultExecutor) {
            console.error(
              `LEAF Error: _leafloopyspell() called without a default dataflow component graph definition.`,
            );

            const defaultout$obj = driveDataflowByCtrlflow(
              throttled_ctrlflow$obj,
              input$objArr,
              undefined,
              { ...node_context, metastep: "relaying input data as is due to error condition" },
            );
            return defaultout$obj;
          }

          //const preprocessed_inflow_data$objArr =  [...Array(loopcount).keys()].map(
          //    loopidx => {
          //
          //    }
          //);

          //input$objArr.map(_inflow$obj=>{
          //    return _inflow$obj._stream.pipe(map(_inflow_data=>{
          //        return transformation.datalogic.pre(_inflow_data); // do preprocess
          //    }))
          //});

          let idxcache = 0;
          let loopydata_cache = [];
          let loop_started_at_ms = undefined;
          let forever_timeout_subs = undefined;

          const clearForeverTimeout = () => {
            if (forever_timeout_subs !== undefined && !forever_timeout_subs.closed) {
              forever_timeout_subs.unsubscribe();
            }
            forever_timeout_subs = undefined;
          };

          const stopForeverLoop = () => {
            clearForeverTimeout();
            loopystopper$.next();
          };

          const startForeverTimeout = () => {
            if (!is_forever || loop_started_at_ms === undefined) return;
            if (forever_timeout_subs !== undefined && !forever_timeout_subs.closed) return;
            forever_timeout_subs = timer(foreverLoopConfig.timeoutMs)
              .pipe(takeUntil(loopystopper$))
              .subscribe(() => {
                console.log("leafloopyspell forever timeout reached, stopping loopy spell...");
                stopForeverLoop();
              });
          };

          const preprocessfunc = (_data_in) => {
            //const _data_out = exitDataBus({_bus: _data_in});
            // spark_dev_note: 18/Jun/2023, TBD: to unbottle or not to unbottle
            // #databus
            // The leaf version working in the dev branch of designweek
            // expects a "_databus" bottle created using enterDataBus(), for system-level data exchange.
            // The final release version of LEAF shall abandon the use of this "_databus" bottle convention
            // in system-level data exchange, as it is prone to confusing LEAF users in their
            // LEAF code debugging and reasoning processes.
            // From now on, any system-level data exchange in LEAF is explicitly done through bottles using
            // user-friendly names that would help make user-level LEAF constructs easier to debug and to reason about.
            // This new convention will be helpful when some user-level LEAF construct has, in its dataflow space,
            // user-level data bottles muddled up with bottles carrying system-level data exchange.
            // For now, the exitDataBus call here is commented out, and as an interim solution, nothing is done on
            // the _data_in, and it is simply passed to _data_out as is.
            // Now, the onus is on the LEAF construct designers (or users) to only go after the bottles that concern
            // their use cases, via using leafgate prior to passing data into leafloopyspell.
            const _data_out = _data_in;
            if (is_bypass) {
              if (isPolicyDataTriggeredMode) loopydata_cache = [_data_in];
              else if (loopydata_cache.length === 0) loopydata_cache.push(_data_in);
            }
            return _data_out;
          };

          let loopymetactrl$ = new BehaviorSubject(raceConditionError);
          let loopystopper$ = new ReplaySubject(1);
          let ctrl_in_cache = undefined;
          const mergedinput$obj = mergeDataflows(input$objArr);
          const forever_data_in$ = new ReplaySubject(1);
          const driveninput$objArr =
            is_forever && input$objArr.length === 1
              ? [{ _stream: forever_data_in$ }]
              : input$objArr;

          const foreverCtrl$ = throttled_ctrlflow$obj._stream.pipe(
            take(1),
            switchMap((_ctrl_in) => {
              ctrl_in_cache = _ctrl_in;
              idxcache = 0;
              loopydata_cache = [];
              loop_started_at_ms = Date.now();
              clearForeverTimeout();
              startForeverTimeout();

              return mergedinput$obj._stream.pipe(
                map((_data_in) => {
                  if (driveninput$objArr[0]?._stream === forever_data_in$) {
                    forever_data_in$.next(_data_in);
                  }
                  return ctrl_in_cache;
                }),
                takeUntil(loopystopper$),
              );
            }),
            takeUntil(loopystopper$),
          );

          const loopCtrl$ = throttled_ctrlflow$obj._stream.pipe(
            switchMap((_ctrl_in) => {
              //loopymetactrl$ = new ReplaySubject(1);
              //loopystopper$ = new ReplaySubject(1);

              ctrl_in_cache = _ctrl_in;
              idxcache = 0;
              loopydata_cache = [];
              loop_started_at_ms = undefined;
              clearForeverTimeout();
              loopymetactrl$.next(_ctrl_in); // pass thru the incoming ctrl signal, also acting as the first index call
              return loopymetactrl$;
            }),
            takeUntil(loopystopper$),
          );

          const loopyctrl$ = is_forever ? foreverCtrl$ : loopCtrl$;

          const output$obj = driveDataflowByCtrlflow(
            { _stream: loopyctrl$ },
            driveninput$objArr,
            undefined,
            { ...node_context, metastep: "executing a loopy spell with idx " + idxcache },
            {
              leaflogic: resolvedDefaultExecutor,
              datalogic: {
                pre: preprocessfunc,
                post: (_data) => {
                  idxcache += 1; // increment idx
                  const loop_timed_out = hasForeverTimedOut(loop_started_at_ms, foreverLoopConfig);
                  if (loop_timed_out) {
                    stopForeverLoop();
                  }
                  if (!loop_timed_out && !is_forever && idxcache < effectiveLoopcount) {
                    loopymetactrl$.next(ctrl_in_cache); // next idx call
                  }

                  const resolvedOutput = resolveLoopyPostOutput({
                    isBypass: is_bypass,
                    hasStreamLabel: "stream" in reduced_lambda_obj,
                    invokeOutput: _data,
                    loopydata_cache,
                    idxcache,
                    loopcount: effectiveLoopcount,
                  });
                  loopydata_cache = resolvedOutput.loopydata_cache;
                  idxcache = resolvedOutput.idxcache;
                  return resolvedOutput.outputData;
                },
              },
            },
          );

          return autoDriveOutputByControl(output$obj);

          //const lambdaresult$objArr = [...Array(loopcount).keys()].map(_loopidx=> {
          //    const _lambdaresult$obj = reduced_lambda_obj._default([mergedinput$obj], throttled_ctrlflow$obj);
          //    if (is_bypass) {
          //        return {
          //            _stream: _lambdaresult$obj._stream.pipe(mergeMap(_inputdata=> {
          //                return mergedinput$obj._stream;
          //            })),
          //            _control: _lambdaresult$obj._control
          //        };
          //    }
          //    else {
          //        return _lambdaresult$obj;
          //    }

          //});

          //const [synced_upstream_controlflow$obj, synced_upstream_dataflow$obj] =
          //('stream' in reduced_lambda_obj) ?  // results of iteration not buffered
          //  (
          //    [
          //        {
          //            _stream: mergeDataflows(lambdaresult$objArr.map(_obj=>_obj._control._stream)),
          //        },
          //        {
          //            _stream: mergeDataflows(lambdaresult$objArr.map(_obj=>_obj._stream))
          //        }
          //    ]
          //  )
          //: (()=>{
          //    // initialize incoming flow for the current node
          //    // initialization of outgoing flow can be done after executing the current node's eta function
          //    initializeFlowInterface(refnode,
          //        lambdaresult$objArr.map(_=>{ return {_stream: _._control._stream} }),
          //        lambdaresult$objArr.map(_=>{ return {_stream: _._stream }})
          //    );
          //    // initialize flow interface

          //    return _synchronizeFlow(refnode, lambdaresult$objArr, true);
          //})();

          //return {...synced_upstream_dataflow$obj, _control: synced_upstream_controlflow$obj};
        };
      } else if (shouldUseAwaitMode) {
        // condition to interpret loopyspell as a rx.js subscription awaiting until an exit condition is met
        return (input$objArr, controlflow$obj) => {
          const runtimeExecution = resolveLeafLoopyspellRuntimeExecution({
            controlflowObj: controlflow$obj,
          });
          const isPolicyDataTriggeredMode = runtimeExecution.mode === "policy";

          const throttled_ctrlflow$obj = {
            _stream: controlflow$obj._stream.pipe(
              map((_ctrl_data) => {
                if (loopThrottleGate(10)) {
                  console.log("spell executed");
                  return _ctrl_data;
                } else {
                  console.log("spell throttled");
                  return undefined;
                }
              }),
              filter((_data) => _data !== undefined),
              share(),
            ),
          };

          if (hasAwaitLabel && !(awaitLabelEntry && "_default" in awaitLabelEntry)) {
            console.error(
              `LEAF Error: _leafloopyspell() in await mode called without a default dataflow component graph definition.`,
            );

            const defaultout$obj = driveDataflowByCtrlflow(
              throttled_ctrlflow$obj,
              input$objArr,
              undefined,
              { ...node_context, metastep: "relaying input data as is due to error condition" },
            );
            return defaultout$obj;
          }

          if (hasDefaultExecutor && is_bypass) {
            const mergedinput$obj = mergeDataflows(input$objArr);
            const inputBridge$ = new Subject();
            const controlBridge$ = new Subject();
            const outputControl$ = new Subject();
            const lambdaOutput$obj = resolvedDefaultExecutor([{ _stream: inputBridge$ }], {
              ...controlflow$obj,
              _stream: controlBridge$,
            });

            const await_data_input$ = new Subject();
            const await_ctrl_input$ = new Subject();
            const await_output$obj = hasAwaitLabel
              ? awaitLabelEntry._default([{ _stream: await_data_input$ }], {
                  _stream: await_ctrl_input$,
                })
              : {
                  _stream: await_data_input$.pipe(
                    map(() => false),
                    share(),
                  ),
                  _control: {
                    _stream: await_ctrl_input$.pipe(share()),
                  },
                };

            const synthetic_ctrl_signal = {
              _label: {
                source: "leafloopyspell.await.synthetic-control",
                refnode,
              },
            };

            const output$obj = {
              _stream: new Observable((subscriber) => {
                let ctrl_in_cache = undefined;
                let is_loop_stopped = false;
                let forever_timeout_subs = undefined;
                let timeout_reset_seq = 0;
                let last_timeout_reset_at_ms = Date.now();
                let latestDataOutput = undefined;
                const loopMode = resolveLoopMode({
                  hasAwaitLabel,
                  isForeverMode: is_forever,
                });

                const getCurrentCtrlSignal = () =>
                  ctrl_in_cache === undefined ? synthetic_ctrl_signal : ctrl_in_cache;

                const clearForeverTimeout = () => {
                  if (forever_timeout_subs !== undefined && !forever_timeout_subs.closed) {
                    forever_timeout_subs.unsubscribe();
                  }
                  forever_timeout_subs = undefined;
                };

                const markTimeoutReset = () => {
                  last_timeout_reset_at_ms = Date.now();
                  timeout_reset_seq += 1;
                  return timeout_reset_seq;
                };

                const stopAwaitBypassLoop = ({
                  terminationReason,
                  terminationOutput,
                  terminationCtrlSignal,
                } = {}) => {
                  if (is_loop_stopped) return;
                  is_loop_stopped = true;
                  clearForeverTimeout();
                  data_input_subs?.unsubscribe();
                  ctrl_input_subs?.unsubscribe();
                  lambdaDataSub?.unsubscribe();
                  lambdaControlSub?.unsubscribe();

                  if (terminationReason) {
                    const terminationSeedOutput =
                      terminationOutput === undefined ? latestDataOutput : terminationOutput;
                    const terminationCrate = withTerminationBottle({
                      outputCrate: normalizeLoopInvocationOutput({
                        invokeOutput: terminationSeedOutput,
                        refnode,
                        isTerminating: true,
                      }),
                      terminationInfo: {
                        mode: loopMode,
                        reason: terminationReason,
                        timeoutMs: awaitLoopTimeoutConfig.timeoutMs,
                      },
                      refnode,
                    });

                    subscriber.next(terminationCrate);
                    outputControl$.next(
                      terminationCtrlSignal === undefined
                        ? getCurrentCtrlSignal()
                        : terminationCtrlSignal,
                    );
                    subscriber.complete();
                  }
                };

                const restartForeverTimeout = () => {
                  if (is_loop_stopped) return;
                  clearForeverTimeout();
                  const active_reset_seq = timeout_reset_seq;
                  forever_timeout_subs = timer(awaitLoopTimeoutConfig.timeoutMs).subscribe(() => {
                    if (is_loop_stopped) return;
                    if (active_reset_seq !== timeout_reset_seq) return;
                    if (!hasForeverTimedOut(last_timeout_reset_at_ms, awaitLoopTimeoutConfig)) {
                      return;
                    }
                    console.log(
                      "leafloopyspell await/forever timeout reached, stopping bypass loop...",
                    );
                    stopAwaitBypassLoop({ terminationReason: "timeout-elapsed" });
                  });
                };

                const runAwaitExitCheck = (dataOut, ctrlSignal) => {
                  if (!hasAwaitLabel) return;
                  Promise.resolve()
                    .then(
                      () =>
                        new Promise((resolve, reject) => {
                          await_output$obj._stream.pipe(take(1)).subscribe({
                            next: (_exit_cond) => resolve(Boolean(_exit_cond)),
                            error: (_error) => reject(_error),
                          });
                          await_data_input$.next(dataOut);
                          await_ctrl_input$.next(ctrlSignal);
                        }),
                    )
                    .then((should_exit) => {
                      if (should_exit) {
                        stopAwaitBypassLoop({
                          terminationReason: "await-condition-met",
                          terminationOutput: dataOut,
                          terminationCtrlSignal: ctrlSignal,
                        });
                      }
                    })
                    .catch((error) => {
                      subscriber.error(error);
                    });
                };

                const queueBypassLambdaInvocation = (value) => {
                  Promise.resolve()
                    .then(() => {
                      if (is_loop_stopped) return;
                      inputBridge$.next(value);
                      controlBridge$.next({
                        _label: { source: "leafloopyspell.bypass", refnode },
                      });
                    })
                    .catch((error) => {
                      subscriber.error(error);
                    });
                };

                let data_input_subs;
                let ctrl_input_subs;
                let lambdaDataSub;
                let lambdaControlSub;

                lambdaControlSub = lambdaOutput$obj._control._stream.subscribe({
                  error: (error) => subscriber.error(error),
                });
                lambdaDataSub = lambdaOutput$obj._stream.subscribe({
                  error: (error) => subscriber.error(error),
                });
                ctrl_input_subs = throttled_ctrlflow$obj._stream.subscribe({
                  next: (_ctrl_in) => {
                    ctrl_in_cache = _ctrl_in;
                  },
                  error: (error) => subscriber.error(error),
                });

                data_input_subs = mergedinput$obj._stream.subscribe({
                  next: (_data_in) => {
                    if (is_loop_stopped) return;
                    const ctrlSignal = getCurrentCtrlSignal();
                    markTimeoutReset();
                    restartForeverTimeout();

                    latestDataOutput = _data_in;
                    subscriber.next(_data_in);
                    outputControl$.next(ctrlSignal);

                    queueBypassLambdaInvocation(_data_in);
                    runAwaitExitCheck(_data_in, ctrlSignal);
                  },
                  error: (error) => subscriber.error(error),
                  complete: () => {
                    stopAwaitBypassLoop();
                    subscriber.complete();
                  },
                });

                markTimeoutReset();
                restartForeverTimeout();

                return () => {
                  stopAwaitBypassLoop();
                };
              }).pipe(share()),
              _control: { _stream: outputControl$ },
            };

            return autoDriveOutputByControl(output$obj);
          }

          let idxcache = 0;
          let loopydata_cache = [];
          let forever_timeout_subs = undefined;
          let timeout_reset_seq = 0;
          let last_timeout_reset_at_ms = Date.now();
          let is_loop_stopped = false;
          let is_loop_terminated = false;
          let ctrl_input_subs = undefined;
          let ctrl_in_cache = undefined;
          let latestDataOutput = undefined;
          const loopMode = resolveLoopMode({
            hasAwaitLabel,
            isForeverMode: is_forever,
          });
          const hasStreamLabel = "stream" in reduced_lambda_obj;

          const synthetic_ctrl_signal = {
            _label: {
              source: "leafloopyspell.await.synthetic-control",
              refnode,
            },
          };

          const getCurrentCtrlSignal = () =>
            ctrl_in_cache === undefined ? synthetic_ctrl_signal : ctrl_in_cache;

          const clearForeverTimeout = () => {
            if (forever_timeout_subs !== undefined && !forever_timeout_subs.closed) {
              forever_timeout_subs.unsubscribe();
            }
            forever_timeout_subs = undefined;
          };

          const markTimeoutReset = () => {
            last_timeout_reset_at_ms = Date.now();
            timeout_reset_seq += 1;
            return timeout_reset_seq;
          };

          const stopDataInputStream = () => {
            if (data_input_subs !== undefined && !data_input_subs.closed) {
              data_input_subs.unsubscribe();
            }
            data_input_subs = undefined;
          };

          const stopControlInputStream = () => {
            if (ctrl_input_subs !== undefined && !ctrl_input_subs.closed) {
              ctrl_input_subs.unsubscribe();
            }
            ctrl_input_subs = undefined;
          };

          const stopOutputControlDrive = () => {
            if (op_ctrl_drive_subs !== undefined && !op_ctrl_drive_subs.closed) {
              op_ctrl_drive_subs.unsubscribe();
            }
            op_ctrl_drive_subs = undefined;
          };

          const stopIterationPorts = () => {
            if (iteration_port_subs !== undefined && !iteration_port_subs.closed) {
              iteration_port_subs.unsubscribe();
            }
            iteration_port_subs = undefined;
          };

          const stopLoopOutputStream = () => {
            if (op_subs !== undefined && !op_subs.closed) {
              op_subs.unsubscribe();
            }
            op_subs = undefined;
          };

          const stopAwaitLoop = ({
            terminationReason,
            terminationOutput,
            terminationCtrlSignal,
            terminationCrate,
          } = {}) => {
            if (is_loop_stopped) return;
            is_loop_stopped = true;
            is_loop_terminated = true;
            console.log("leafloopyspell exit condition met, stopping loopy spell subscription...");

            const shouldEmitTermination = terminationCrate !== undefined || terminationReason;
            if (shouldEmitTermination) {
              const resolvedTerminationCrate =
                terminationCrate ??
                withTerminationBottle({
                  outputCrate: normalizeLoopInvocationOutput({
                    invokeOutput:
                      terminationOutput === undefined ? latestDataOutput : terminationOutput,
                    refnode,
                    isTerminating: true,
                  }),
                  terminationInfo: {
                    mode: loopMode,
                    reason: terminationReason,
                    timeoutMs: awaitLoopTimeoutConfig.timeoutMs,
                  },
                  refnode,
                });
              termination_data_out$.next(resolvedTerminationCrate);
              termination_ctrl_out$.next(
                terminationCtrlSignal === undefined
                  ? getCurrentCtrlSignal()
                  : terminationCtrlSignal,
              );
            }

            stopDataInputStream();
            stopControlInputStream();
            stopLoopOutputStream();
            stopOutputControlDrive();
            stopIterationPorts();
            clearForeverTimeout();
            loopystopper$.next();

            relay_data_out$.complete();
            relay_ctrl_out$.complete();
            termination_data_out$.complete();
            termination_ctrl_out$.complete();
            await_data_input$.complete();
            await_ctrl_input$.complete();
            upstreamIterationPort$.complete();
            selfIterationPort$.complete();
            loopymetadata$.complete();
            loopymetactrl$.complete();
            loopystopper$.complete();
          };

          const restartForeverTimeout = () => {
            clearForeverTimeout();
            const active_reset_seq = timeout_reset_seq;
            forever_timeout_subs = timer(awaitLoopTimeoutConfig.timeoutMs)
              .pipe(takeUntil(loopystopper$))
              .subscribe(() => {
                if (active_reset_seq !== timeout_reset_seq) return;
                if (!hasForeverTimedOut(last_timeout_reset_at_ms, awaitLoopTimeoutConfig)) {
                  return;
                }
                console.log("leafloopyspell forever timeout reached, stopping loopy spell...");
                stopAwaitLoop({ terminationReason: "timeout-elapsed" });
              });
          };

          const preprocessfunc = (_data_in) => {
            //const _data_out = exitDataBus({_bus: _data_in});
            // spark_dev_note: 18/Jun/2023, TBD: to unbottle or not to unbottle
            // #databus
            // The leaf version working in the dev branch of designweek
            // expects a "_databus" bottle created using enterDataBus(), for system-level data exchange.
            // The final release version of LEAF shall abandon the use of this "_databus" bottle convention
            // in system-level data exchange, as it is prone to confusing LEAF users in their
            // LEAF code debugging and reasoning processes.
            // From now on, any system-level data exchange in LEAF is explicitly done through bottles using
            // user-friendly names that would help make user-level LEAF constructs easier to debug and to reason about.
            // This new convention will be helpful when some user-level LEAF construct has, in its dataflow space,
            // user-level data bottles muddled up with bottles carrying system-level data exchange.
            // For now, the exitDataBus call here is commented out, and as an interim solution, nothing is done on
            // the _data_in, and it is simply passed to _data_out as is.
            // Now, the onus is on the LEAF construct designers (or users) to only go after the bottles that concern
            // their use cases, via using leafgate prior to passing data into leafloopyspell.
            const _data_out = _data_in;
            if (is_bypass) {
              if (isPolicyDataTriggeredMode) loopydata_cache = [_data_in];
              else if (loopydata_cache.length === 0) loopydata_cache.push(_data_in);
            }
            return _data_out;
          };

          let loopymetactrl$ = new Subject();
          let loopymetadata$ = new Subject();
          let loopystopper$ = new Subject();
          const upstreamIterationPort$ = new Subject();
          const selfIterationPort$ = new Subject();
          const relay_data_out$ = new Subject();
          const relay_ctrl_out$ = new Subject();
          const termination_data_out$ = new Subject();
          const termination_ctrl_out$ = new Subject();

          let op_subs = undefined;
          let op_ctrl_drive_subs = undefined;
          let iteration_port_subs = undefined;
          const mergedinput$obj = mergeDataflows(input$objArr);
          let data_input_subs = undefined;

          // construct await function stream
          const await_data_input$ = new Subject();
          const await_ctrl_input$ = new Subject();
          const await_output$obj = hasAwaitLabel
            ? awaitLabelEntry._default([{ _stream: await_data_input$ }], {
                _stream: await_ctrl_input$,
              })
            : {
                _stream: await_data_input$.pipe(
                  map(() => false),
                  share(),
                ),
                _control: {
                  _stream: await_ctrl_input$.pipe(share()),
                },
              };

          const output$obj = driveDataflowByCtrlflow(
            { _stream: loopymetactrl$ },
            [{ _stream: loopymetadata$ }],
            undefined,
            { ...node_context, metastep: "executing a loopy spell with idx " + idxcache },
            {
              leaflogic: hasDefaultExecutor ? resolvedDefaultExecutor : undefined,
              datalogic: {
                pre: preprocessfunc,
                post: (_data) => {
                  idxcache += 1; // increment idx
                  const resolvedOutput = resolveLoopyPostOutput({
                    isBypass: is_bypass,
                    hasStreamLabel,
                    invokeOutput: _data,
                    loopydata_cache,
                    idxcache,
                    loopcount,
                  });
                  loopydata_cache = resolvedOutput.loopydata_cache;
                  idxcache = resolvedOutput.idxcache;
                  return resolvedOutput.outputData;
                },
              },
            },
          );

          op_ctrl_drive_subs = output$obj._control._stream
            .pipe(takeUntil(loopystopper$))
            .subscribe({
              error: (_error) => {
                console.error("leafloopyspell in await mode had a control stream error: ", _error);
                stopAwaitLoop();
              },
            });

          iteration_port_subs = merge(upstreamIterationPort$, selfIterationPort$)
            .pipe(takeUntil(loopystopper$))
            .subscribe({
              next: ({ iterationInputCrate, ctrlSignal, resetTimeout = true } = {}) => {
                if (is_loop_stopped || is_loop_terminated) return;
                if (iterationInputCrate === undefined) return;

                if (resetTimeout) {
                  markTimeoutReset();
                  restartForeverTimeout();
                }

                loopymetadata$.next(iterationInputCrate);
                loopymetactrl$.next(ctrlSignal ?? getCurrentCtrlSignal());
              },
              error: (_error) => {
                console.error("leafloopyspell in await mode had an iteration port error: ", _error);
                stopAwaitLoop();
              },
            });

          op_subs = output$obj._stream
            .pipe(
              switchMap((_data_out) => {
                const ctrlSignal = getCurrentCtrlSignal();
                if (_data_out !== undefined) {
                  latestDataOutput = _data_out;
                }

                return new Observable((subscriber) => {
                  if (!hasAwaitLabel) {
                    subscriber.next({
                      exitCond: false,
                      dataOut: _data_out,
                      ctrlSignal,
                    });
                    subscriber.complete();
                    return undefined;
                  }

                  const awaitSub = await_output$obj._stream.pipe(take(1)).subscribe({
                    next: (_exit_cond) => {
                      subscriber.next({
                        exitCond: Boolean(_exit_cond),
                        dataOut: _data_out,
                        ctrlSignal,
                      });
                      subscriber.complete();
                    },
                    error: (_error) => {
                      subscriber.error(_error);
                    },
                  });

                  await_data_input$.next(_data_out);
                  await_ctrl_input$.next(ctrlSignal);

                  return () => {
                    awaitSub.unsubscribe();
                  };
                });
              }),
              map(({ exitCond, dataOut, ctrlSignal }) => {
                const isTerminatingFromAwait = Boolean(exitCond);
                let outputCrate = normalizeLoopInvocationOutput({
                  invokeOutput: dataOut,
                  refnode,
                  isTerminating: isTerminatingFromAwait,
                });

                if (isTerminatingFromAwait) {
                  outputCrate = withTerminationBottle({
                    outputCrate,
                    terminationInfo: {
                      mode: loopMode,
                      reason: "await-condition-met",
                      timeoutMs: awaitLoopTimeoutConfig.timeoutMs,
                    },
                    refnode,
                  });
                }

                const outputDecision = resolveLoopOutputDecision(outputCrate);

                if (outputDecision.emit) {
                  relay_data_out$.next(outputCrate);
                  relay_ctrl_out$.next(ctrlSignal);
                }

                if (outputDecision.terminate) {
                  stopAwaitLoop({
                    terminationCrate: outputCrate,
                    terminationCtrlSignal: ctrlSignal,
                  });
                  return true;
                }

                if (outputDecision.selfIterate && !is_loop_stopped && !is_loop_terminated) {
                  Promise.resolve().then(() => {
                    if (is_loop_stopped || is_loop_terminated) return;
                    selfIterationPort$.next({
                      iterationInputCrate: cloneLeafCrate(outputCrate),
                      ctrlSignal,
                      resetTimeout: true,
                    });
                  });
                }

                return false;
              }),
              takeUntil(loopystopper$),
            )
            .subscribe({
              next: (_combined_in) => {
                console.log(
                  "leafloopyspell in await mode had a leaf mesg _combined_in arrive: ",
                  _combined_in,
                );
              },
              error: (_err) => {
                console.error("leafloopyspell in await mode had an error: ", _err);
              },
              complete: () => {
                console.log("leafloopyspell in await mode had completed");
              },
            });

          ctrl_input_subs = throttled_ctrlflow$obj._stream
            .pipe(takeUntil(loopystopper$))
            .subscribe({
              next: (_ctrl_in) => {
                ctrl_in_cache = _ctrl_in;
              },
              error: (_error) => {
                console.error("leafloopyspell in await mode had a control input error: ", _error);
                stopAwaitLoop();
              },
            });

          data_input_subs = mergedinput$obj._stream.pipe(takeUntil(loopystopper$)).subscribe({
            next: (_data_in) => {
              if (is_loop_stopped || is_loop_terminated) return;

              const ctrlSignal = getCurrentCtrlSignal();
              const normalizedUpstreamInput = normalizeUpstreamIterationInput(
                _data_in,
                UNKNOWN_ORIGIN_TAG,
              );
              upstreamIterationPort$.next({
                iterationInputCrate: normalizedUpstreamInput,
                ctrlSignal,
                resetTimeout: true,
              });
            },
            error: (_error) => {
              console.error("leafloopyspell in await mode had a data input error: ", _error);
              stopAwaitLoop();
            },
          });

          markTimeoutReset();
          restartForeverTimeout();

          const awaitOutput$obj = {
            _stream: merge(
              !(reduced_lambda_obj.final && "_default" in reduced_lambda_obj.final)
                ? relay_data_out$.pipe(
                    filter(
                      (_outflow_data) =>
                        JSON.stringify({ ..._outflow_data, _label: {} }) !==
                        JSON.stringify(raceConditionError),
                    ),
                    map((_data_out) => _data_out),
                    share(),
                  )
                : relay_data_out$.pipe(
                    filter(
                      (_outflow_data) =>
                        JSON.stringify({ ..._outflow_data, _label: {} }) !==
                        JSON.stringify(raceConditionError),
                    ),
                    switchMap((_data_out) => {
                      return executeLEAFLogic(reduced_lambda_obj.final._default, _data_out);
                    }),
                    map((_data_out) => _data_out),
                    share(),
                  ),
              termination_data_out$,
            ).pipe(share()),
            _control: {
              _stream: merge(
                relay_ctrl_out$.pipe(
                  map((_ctrl_out) => _ctrl_out),
                  share(),
                ),
                termination_ctrl_out$.pipe(share()),
              ).pipe(share()),
            },
          };

          return autoDriveOutputByControl(awaitOutput$obj);
        };
      } else {
        console.error(
          `LEAF Error: _leafloopyspell() called (${refnode}) is missing a default dataflow component graph definition.`,
        );
        return (input$Arr, controlflow$obj) => {
          const input$obj = mergeDataflows(input$Arr);
          return { ...input$obj, _control: controlflow$obj };
        }; // identity function
      }
    },
  lambda:
    (lambdactrl) =>
    async ({ refnode, refnodedata, nodelambda, contextuallambda } = {}) => {
      // space for node type specific init prior to use
      // note the cross over in the roles of nodelambda and contextuallambda
      const reduced_lambda_obj = await etaReduceLambdaGraphs({
        refnode,
        nodelambda: contextuallambda,
        contextuallambda: nodelambda,
        etaTree: lambdactrl.gos.etaTree,
      });
      const lambda_lut = {};
      Object.entries(reduced_lambda_obj).map(([key, etafunc]) => {
        lambda_lut[key] = (input$Arr, controlflow$obj) => {
          // a dataflow-scoped func per key
          const input$obj = mergeDataflows(input$Arr);
          const output$obj = etafunc([input$obj], controlflow$obj);
          return { ...output$obj, _control: controlflow$obj };
        };
      });
      return lambda_lut;
    },
};

export {
  _leafloopyspell,
  parseForeverLoopConfig,
  parseAwaitLoopTimeoutConfig,
  hasForeverTimedOut,
  resolveLoopyPostOutput,
  resolveLoopyDefaultLambdaSourceNode,
  resolveLoopyDataflowInvocationRefnode,
};

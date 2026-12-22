import { etaReduceLambdaGraphs } from "../../eta.js";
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
import { from, timer, BehaviorSubject, ReplaySubject, Subject, Observable } from "rxjs";
//import { red } from '@mui/material/colors';
import { isPositiveWholeNumberStr } from "../../predicates.js";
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

const ITERATION_BOTTLE_NAME = "iteration";
const ITERATION_PROVENANCE_LABEL_KEY = "provenance";
const EMPTY_SENTINEL_BNAMES = new Set(["empty", "empty_bottle"]);
const SELF_ITERATE_NON_TRIGGER_BNAMES = new Set(["screenio"]);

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

const parseNonNegativeIntegerEnv = (rawValue, fallbackValue) => {
  if (rawValue === undefined || rawValue === null) return fallbackValue;
  const parsed = Number.parseInt(String(rawValue), 10);
  if (!Number.isFinite(parsed) || parsed < 0) return fallbackValue;
  return parsed;
};

const selfIterateScheduleDelayMs = parseNonNegativeIntegerEnv(
  typeof process !== "undefined" ? process?.env?.GHOSTOS_LOOPY_SELF_ITERATE_DELAY_MS : undefined,
  1,
);

const hasNumericLoopLabel = (dict) =>
  Boolean(dict) && Object.keys(dict).some((key) => isPositiveWholeNumberStr(key));

const asSelfIterateBottle = ({ payload, refnode } = {}) => {
  return doBottle(ITERATION_BOTTLE_NAME, payload, {
    [ITERATION_PROVENANCE_LABEL_KEY]: refnode,
  });
};

const resolveSelfIterateInput = ({ dataIn, refnode } = {}) => {
  const isIterationBottle =
    dataIn !== null && typeof dataIn === "object" && dataIn._bname === ITERATION_BOTTLE_NAME;
  if (!isIterationBottle) {
    return {
      isIterationBottle: false,
      isOwnIterationBottle: false,
      dataOut: dataIn,
    };
  }

  const isOwnIterationBottle = dataIn?._label?.[ITERATION_PROVENANCE_LABEL_KEY] === refnode;
  return {
    isIterationBottle: true,
    isOwnIterationBottle,
    dataOut: dataIn,
  };
};

const normalizeSelfIteratePayload = ({ invokeOutput, refnode } = {}) => {
  const resolvedOutput = resolveSelfIterateInput({
    dataIn: invokeOutput,
    refnode,
  });
  if (resolvedOutput.isOwnIterationBottle) {
    return invokeOutput?._content;
  }
  return invokeOutput;
};

const isSentinelEmptyBottle = (value) => {
  if (value === null || typeof value !== "object") return false;
  if (!EMPTY_SENTINEL_BNAMES.has(value._bname)) return false;
  return value._content === "empty_data" || value._content === undefined || value._content === null;
};

const canScheduleSelfIteration = (value) => {
  if (value === undefined) return false;
  const values = Array.isArray(value) ? value : [value];
  return values.some((entry) => {
    if (isSentinelEmptyBottle(entry)) return false;
    if (
      entry !== null &&
      typeof entry === "object" &&
      SELF_ITERATE_NON_TRIGGER_BNAMES.has(String(entry._bname ?? "").toLowerCase())
    ) {
      return false;
    }
    return entry !== undefined;
  });
};

const LEAFLOOPYSPELL_RUNTIME_TARGET_KEY = "node:leafloopyspell";
const LEAFLOOPYSPELL_POLICY_BUILD_DEFAULTS = Object.freeze({
  featureFlags: Object.freeze({
    defaultTriggerMode: "legacy",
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
      const awaitLabelKey = Object.keys(reduced_lambda_obj || {}).find((key) =>
        typeof key === "string" ? AWAIT_LABEL_PREFIX_REGEX.test(key.trim()) : false,
      );
      const awaitLabelEntry =
        awaitLabelKey && reduced_lambda_obj ? reduced_lambda_obj[awaitLabelKey] : undefined;
      const hasAwaitLabel = awaitLabelKey !== undefined;
      const shouldUseAwaitMode = hasAwaitLabel || is_forever;
      const hasNumericLabel = hasNumericLoopLabel(reduced_lambda_obj);
      const selfIterateModeEnabled =
        hasDefaultLabel && (hasNumericLabel || hasAwaitLabel || is_forever);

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
          const numericSelfIterateModeEnabled = selfIterateModeEnabled && hasNumericLabel;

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
                const ctrlExpandCount = numericSelfIterateModeEnabled ? 1 : effectiveLoopcount;
                return from([...Array(ctrlExpandCount).keys()]).pipe(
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
          if (!(reduced_lambda_obj && "_default" in reduced_lambda_obj)) {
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
          let self_iteration_idx = 0;
          const self_iteration_input$ = new Subject();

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
            const resolvedInput = resolveSelfIterateInput({
              dataIn: _data_in,
              refnode,
            });
            if (resolvedInput.isOwnIterationBottle) {
              self_iteration_idx += 1;
            }
            const _data_out = resolvedInput.dataOut;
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
          const mergedinputWithSelfIterate$obj = numericSelfIterateModeEnabled
            ? mergeDataflows([mergedinput$obj, { _stream: self_iteration_input$ }])
            : mergedinput$obj;
          const forever_data_in$ = new ReplaySubject(1);
          const driveninput$objArr =
            is_forever && input$objArr.length === 1
              ? [{ _stream: forever_data_in$ }]
              : numericSelfIterateModeEnabled
                ? [{ _stream: mergedinputWithSelfIterate$obj._stream }]
                : input$objArr;

          const scheduleNumericSelfIteration = (_invoke_output) => {
            if (!numericSelfIterateModeEnabled) return;
            const scheduledIterationIdx = self_iteration_idx + 1;
            if (scheduledIterationIdx <= 0) return;
            const normalizedPayload = normalizeSelfIteratePayload({
              invokeOutput: _invoke_output,
              refnode,
            });
            if (!canScheduleSelfIteration(normalizedPayload)) return;
            timer(selfIterateScheduleDelayMs)
              .pipe(take(1), takeUntil(loopystopper$))
              .subscribe(() => {
                self_iteration_input$.next(
                  asSelfIterateBottle({
                    payload: normalizedPayload,
                    refnode,
                  }),
                );
                loopymetactrl$.next(ctrl_in_cache);
              });
          };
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
              self_iteration_idx = 0;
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
              leaflogic: reduced_lambda_obj._default,
              datalogic: {
                pre: preprocessfunc,
                post: (_data) => {
                  idxcache += 1; // increment idx
                  const loop_timed_out = hasForeverTimedOut(loop_started_at_ms, foreverLoopConfig);
                  if (loop_timed_out) {
                    stopForeverLoop();
                  }
                  if (
                    !loop_timed_out &&
                    !is_forever &&
                    idxcache < effectiveLoopcount &&
                    !numericSelfIterateModeEnabled
                  ) {
                    loopymetactrl$.next(ctrl_in_cache); // next idx call
                  }

                  if (
                    !loop_timed_out &&
                    !is_forever &&
                    idxcache < effectiveLoopcount &&
                    numericSelfIterateModeEnabled
                  ) {
                    scheduleNumericSelfIteration(_data);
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
          if (!hasDefaultLabel) {
            const passthroughInput$obj = mergeDataflows(input$objArr);
            return { ...passthroughInput$obj, _control: controlflow$obj };
          }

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

          let idxcache = 0;
          let loopydata_cache = [];
          let loop_started_at_ms = undefined;
          let forever_timeout_subs = undefined;
          let latest_data_cache = undefined;
          let is_loop_stopped = false;
          let is_loop_terminated = false;
          let ctrl_input_subs = undefined;
          let ctrl_in_cache = undefined;
          let self_iteration_idx = 0;
          let buffered_await_outputs = [];
          const hasStreamLabel = "stream" in reduced_lambda_obj;

          const selfIterateInAwaitModeEnabled =
            selfIterateModeEnabled && (hasAwaitLabel || is_forever);
          const shouldBufferUntilAwaitExit =
            selfIterateInAwaitModeEnabled && !hasStreamLabel && !is_bypass;
          const self_iteration_input$ = new Subject();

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

          const stopLoopOutputStream = () => {
            if (op_subs !== undefined && !op_subs.closed) {
              op_subs.unsubscribe();
            }
            op_subs = undefined;
          };

          const emitBufferedAwaitOutputs = (_ctrl_out) => {
            if (!shouldBufferUntilAwaitExit) return;
            if (buffered_await_outputs.length === 0) return;
            relay_data_out$.next([...buffered_await_outputs]);
            relay_ctrl_out$.next(_ctrl_out);
            buffered_await_outputs = [];
          };

          const stopAwaitLoop = ({ emitBufferedOutput = false, ctrlSignal = undefined } = {}) => {
            if (is_loop_stopped) return;
            is_loop_stopped = true;
            is_loop_terminated = true;
            console.log("leafloopyspell exit condition met, stopping loopy spell subscription...");
            if (latest_data_cache !== undefined) {
              ctrl_in_cache = latest_data_cache[0];
            }
            if (emitBufferedOutput) {
              const flushCtrlSignal =
                ctrlSignal !== undefined
                  ? ctrlSignal
                  : latest_data_cache !== undefined
                    ? latest_data_cache[0]
                    : getCurrentCtrlSignal();
              emitBufferedAwaitOutputs(flushCtrlSignal);
            }
            stopDataInputStream();
            stopControlInputStream();
            stopLoopOutputStream();
            stopOutputControlDrive();
            clearForeverTimeout();
            loopystopper$.next();
          };

          const restartForeverTimeout = () => {
            if (loop_started_at_ms === undefined) return;
            clearForeverTimeout();
            forever_timeout_subs = timer(awaitLoopTimeoutConfig.timeoutMs)
              .pipe(takeUntil(loopystopper$))
              .subscribe(() => {
                console.log("leafloopyspell forever timeout reached, stopping loopy spell...");
                stopAwaitLoop({ emitBufferedOutput: true });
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
            const resolvedInput = resolveSelfIterateInput({
              dataIn: _data_in,
              refnode,
            });
            if (resolvedInput.isOwnIterationBottle) {
              self_iteration_idx += 1;
            }
            const _data_out = resolvedInput.dataOut;
            if (is_bypass) {
              if (isPolicyDataTriggeredMode) loopydata_cache = [_data_in];
              else if (loopydata_cache.length === 0) loopydata_cache.push(_data_in);
            }
            return _data_out;
          };

          let loopymetactrl$ = new Subject();
          let loopymetadata$ = new Subject();
          let loopystopper$ = new Subject();
          const relay_data_out$ = new Subject();
          const relay_ctrl_out$ = new Subject();

          let op_subs = undefined;
          let op_ctrl_drive_subs = undefined;
          const mergedinput$obj = mergeDataflows(input$objArr);
          const mergedinputWithSelfIterate$obj = selfIterateInAwaitModeEnabled
            ? mergeDataflows([mergedinput$obj, { _stream: self_iteration_input$ }])
            : mergedinput$obj;
          let data_input_subs = undefined;

          const scheduleAwaitSelfIteration = (_invoke_output) => {
            if (!selfIterateInAwaitModeEnabled) return;
            const scheduledIterationIdx = self_iteration_idx + 1;
            if (scheduledIterationIdx <= 0) return;
            const normalizedPayload = normalizeSelfIteratePayload({
              invokeOutput: _invoke_output,
              refnode,
            });
            if (!canScheduleSelfIteration(normalizedPayload)) return;
            timer(selfIterateScheduleDelayMs)
              .pipe(take(1), takeUntil(loopystopper$))
              .subscribe(() => {
                self_iteration_input$.next(
                  asSelfIterateBottle({
                    payload: normalizedPayload,
                    refnode,
                  }),
                );
              });
          };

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
              leaflogic: hasDefaultLabel ? reduced_lambda_obj._default : undefined,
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

          op_subs = output$obj._stream
            .pipe(
              switchMap((_data_out) => {
                const ctrlSignal = getCurrentCtrlSignal();
                latest_data_cache = [ctrlSignal, _data_out];
                if (shouldBufferUntilAwaitExit) {
                  if (_data_out !== undefined) {
                    buffered_await_outputs.push(_data_out);
                  }
                } else {
                  relay_data_out$.next(_data_out);
                  relay_ctrl_out$.next(ctrlSignal);
                }

                return new Observable((subscriber) => {
                  const awaitSub = await_output$obj._stream.pipe(take(1)).subscribe({
                    next: (_exit_cond) => {
                      subscriber.next({ _exit_cond, _data_out, ctrlSignal });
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
              map(({ _exit_cond, _data_out, ctrlSignal }) => {
                const loop_timed_out = hasForeverTimedOut(
                  loop_started_at_ms,
                  awaitLoopTimeoutConfig,
                );
                const should_exit = Boolean(_exit_cond) || loop_timed_out;
                if (should_exit) {
                  stopAwaitLoop({ emitBufferedOutput: true, ctrlSignal });
                } else {
                  scheduleAwaitSelfIteration(_data_out);
                }
                return should_exit;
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

          data_input_subs = mergedinputWithSelfIterate$obj._stream
            .pipe(takeUntil(loopystopper$))
            .subscribe({
              next: (_data_in) => {
                if (is_loop_stopped || is_loop_terminated) return;

                if (loop_started_at_ms === undefined) {
                  idxcache = 0;
                  loopydata_cache = [];
                  latest_data_cache = undefined;
                  self_iteration_idx = 0;
                  buffered_await_outputs = [];
                }

                loop_started_at_ms = Date.now();

                restartForeverTimeout();

                const ctrlSignal = getCurrentCtrlSignal();
                loopymetadata$.next(_data_in);
                loopymetactrl$.next(ctrlSignal);
              },
              error: (_error) => {
                console.error("leafloopyspell in await mode had a data input error: ", _error);
                stopAwaitLoop();
              },
            });

          const awaitOutput$obj = {
            _stream: !(reduced_lambda_obj.final && "_default" in reduced_lambda_obj.final)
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
            _control: {
              _stream: relay_ctrl_out$.pipe(
                map((_ctrl_out) => _ctrl_out),
                share(),
              ),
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
};

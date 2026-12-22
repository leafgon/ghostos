import { etaReduceLambdaGraphs } from "../../eta.js";
//import { TIMEOUTBEHAVIOR_BESTEFFORT, combineDataflows, exitDataBus, mergeDataflows, chronosDataflow, CHRONOSTYPE_SYNC } from '../../../utils/leafdataflow';
import {
  map,
  share,
  switchMap,
  withLatestFrom,
  finalize,
  observeOn,
  startWith,
} from "rxjs/operators";
import { Subject, merge, zip, of, asyncScheduler, Observable } from "rxjs";
import { driveDataflowByCtrlflow, timeoutPromise } from "../../leaf.js";
import { isBottle } from "../../predicates.js";
import { doBottle } from "../datautils/bottling.js";
import { resolveRuntimeExecutionPolicy } from "../../runtime/policyExecution.js";

const getEtaContext = (_lambda_obj) => {
  const keywordlist = Object.keys(_lambda_obj)
    .map((_key) => {
      if (Object.keys(_lambda_obj[_key]).length === 0) return _key;
      else return undefined;
    })
    .filter((_) => _);

  return keywordlist.sort();
};

const _lookupSpellBook =
  (spell_lambda_obj) =>
  async ({ refnode, spellbook, spellname, lambdalut, contextuallambda, etaTree } = {}) => {
    // TBD
    if (refnode === "530acdcf-067d-4868-ba0c-b7a83e6edfdf") console.log("start debugging");
    if (spellname in spellbook) {
      const spelldefnode = spellbook[spellname];

      if (spellname === "accio" && refnode.slice(0, 4) === "39c9")
        console.log("debug time", spelldefnode, spellbook);
      //const spell_lambda_obj = await etaReduceLambdaGraphs({refnode: spelldefnode, nodelambda, contextuallambda, etaTree});
      //const _keywordlist = getEtaContext(spell_lambda_obj);
      //const _spelldef = await etaTree.etaReduceLEAFNode({nodeuuid: spelldefnode, contextuallambda: _keywordlist});
      const _spelldef = await etaTree.etaReduceLEAFNode({
        nodeuuid: spelldefnode,
        contextuallambda,
      });

      if (refnode === "530acdcf-067d-4868-ba0c-b7a83e6edfdf") console.log("start debugging");
      if (spellname === "accio" && refnode.slice(0, 4) === "39c9") console.log("debug time");

      return _spelldef;
    } else {
      console.log("lookupSpellBook couldn't find the spellname", spellname);
      return undefined;
    }
  };

const GENERIC_SPELL_BNAME = "cast-spell";
const GENERIC_SPELLNAME = "{*}";
const LEAFSPELL_RUNTIME_TARGET_KEY = "node:leafspell";
const SPELL_RESOLUTION_RETRY_DELAYS_MS = Object.freeze([5, 20, 60, 120, 240, 480, 960, 1920]);
const SPELL_RESOLUTION_TIMEOUT_MS = 30000;
const SPELL_RESOLUTION_RETRY_BACKOFF_MS = 250;
const LEAFSPELL_POLICY_BUILD_DEFAULTS = Object.freeze({
  featureFlags: Object.freeze({
    defaultTriggerMode: "policy",
    dataTriggeredTargets: Object.freeze([LEAFSPELL_RUNTIME_TARGET_KEY]),
  }),
});

const waitForMs = (delayMs) =>
  new Promise((resolvePromise) => {
    setTimeout(resolvePromise, delayMs);
  });

const resolveLeafSpellRuntimeExecution = ({ controlflowObj } = {}) => {
  return resolveRuntimeExecutionPolicy({
    runtimeTargetKey: LEAFSPELL_RUNTIME_TARGET_KEY,
    runtimeConfig: controlflowObj?._config,
    buildDefaults: LEAFSPELL_POLICY_BUILD_DEFAULTS,
    targetPolicy: {
      trigger: "data",
    },
    legacyPolicy: {
      trigger: "any-input",
    },
  });
};

const createDataTriggeredControlStream = ({ inputObjs = [], controlflowObj } = {}) => {
  const inputStreams = inputObjs
    .map((_obj) => _obj?._stream)
    .filter((_) => typeof _?.pipe === "function");
  if (inputStreams.length === 0) return controlflowObj?._stream;

  const inflowData$ = inputStreams.length > 1 ? zip(...inputStreams) : inputStreams[0];
  const seededControl$ = controlflowObj?._stream
    ? controlflowObj._stream.pipe(
        startWith({
          _label: {
            source: "leafspell.data-trigger.seed",
          },
        }),
      )
    : of({
        _label: {
          source: "leafspell.data-trigger.seed",
        },
      });

  return inflowData$.pipe(
    withLatestFrom(seededControl$),
    map(([_dataIn, ctrlIn]) =>
      ctrlIn !== null && typeof ctrlIn === "object" ? { ...ctrlIn } : ctrlIn,
    ),
    observeOn(asyncScheduler),
    share(),
  );
};

const autoDriveDataByControl = ({ data$, control$ } = {}) => {
  return new Observable((subscriber) => {
    const controlSub = control$.subscribe({
      error: (_error) => {
        subscriber.error(_error);
      },
    });
    const dataSub = data$.subscribe(subscriber);

    return () => {
      dataSub.unsubscribe();
      controlSub.unsubscribe();
    };
  }).pipe(share());
};

const extractMenuTestPayload = (inputValue) => {
  if (
    inputValue !== null &&
    typeof inputValue === "object" &&
    !Array.isArray(inputValue) &&
    Object.prototype.hasOwnProperty.call(inputValue, "data") &&
    typeof inputValue?.touchevent?._refnode === "string"
  ) {
    return inputValue.data;
  }

  return inputValue;
};

const extractCastSpellPayload = (inputValue) => {
  if (
    isBottle(inputValue) &&
    inputValue._bname === GENERIC_SPELL_BNAME &&
    inputValue?._content !== null &&
    typeof inputValue?._content === "object" &&
    Object.prototype.hasOwnProperty.call(inputValue._content, "input")
  ) {
    return inputValue._content.input;
  }

  return inputValue;
};

const normalizeLeafspellInvocationInput = (inputValue) => {
  const menuPayload = extractMenuTestPayload(inputValue);
  return extractCastSpellPayload(menuPayload);
};

const normalizeText = (value) => (typeof value === "string" ? value.trim() : "");

const normalizeLeafgraphNamespace = ({ hostDomain, graphaddrstr, domain, appid } = {}) => {
  const host_domain = normalizeText(hostDomain).toLowerCase();
  const graph_addr = normalizeText(graphaddrstr);
  const graph_domain = normalizeText(domain).toLowerCase();
  const graph_appid = normalizeText(appid);

  if (graph_addr) {
    if (graph_addr.startsWith("/")) {
      const local_appid = graph_addr.slice(1).trim();
      if (host_domain && local_appid) return `${host_domain}/${local_appid}`;
    } else {
      const slash_index = graph_addr.indexOf("/");
      if (slash_index > 0 && slash_index < graph_addr.length - 1) {
        const addr_domain = graph_addr.slice(0, slash_index).trim().toLowerCase();
        const addr_appid = graph_addr.slice(slash_index + 1).trim();
        if (addr_domain && addr_appid) return `${addr_domain}/${addr_appid}`;
      }
    }
  }

  if (graph_domain && graph_appid) return `${graph_domain}/${graph_appid}`;
  if (host_domain && graph_appid) return `${host_domain}/${graph_appid}`;
  return undefined;
};

const getGenericSpellFallbackLabelMetadata = ({ etaTree, nodelambda } = {}) => {
  if (!Array.isArray(nodelambda) || nodelambda.length === 0) return {};

  const hostDomain = etaTree?.domain;
  const lambdaLeafgraphSources = nodelambda
    .map((lambdaNodeuuid) => {
      const leafnode_data =
        etaTree?.leafgraph?.graph?.dataflow?.getNodeAttributes(lambdaNodeuuid)?.leafnode?.data;
      const leaf_logic = leafnode_data?.leaf?.logic;
      if (leaf_logic?.type !== "leafgraph") return undefined;

      const leafgraph_args = leaf_logic?.args || {};
      const graphaddrstr = normalizeText(leafgraph_args.graphaddrstr) || undefined;
      const namespace = normalizeLeafgraphNamespace({
        hostDomain,
        graphaddrstr,
        domain: leafgraph_args.domain,
        appid: leafgraph_args.appid,
      });

      return {
        nodeuuid: lambdaNodeuuid,
        namespace,
        graphaddrstr,
      };
    })
    .filter((_) => _);

  if (lambdaLeafgraphSources.length === 0) return {};

  const lambdaLeafgraphNamespaces = [
    ...new Set(lambdaLeafgraphSources.map((_) => _.namespace)),
  ].filter((_namespace) => typeof _namespace === "string" && _namespace.length > 0);

  return {
    lambdaLeafgraphSources,
    lambdaLeafgraphNamespaces,
  };
};

const toGenericSpellFallbackError = ({
  spellname,
  refnode,
  reason,
  error,
  triggerInput,
  emittedInput,
  runtimeSpellname,
  runtimeRefnode,
  metadata,
}) => {
  const normalizedError =
    error === undefined
      ? undefined
      : {
          name: error?.name,
          message: error?.message ? `${error.message}` : `${error}`,
        };

  const labelMetadata = {
    code: "generic_spell_fallback",
    spellname,
    refnode,
    reason,
    runtimeSpellname,
    runtimeRefnode,
    ...(metadata || {}),
  };

  return doBottle(
    "error",
    {
      code: "generic_spell_fallback",
      message: "generic spell fallback emitted an error bottle",
      spellname,
      refnode,
      reason,
      runtimeSpellname,
      runtimeRefnode,
      triggerInput,
      emittedInput,
      error: normalizedError,
    },
    {
      metadata: labelMetadata,
    },
  );
};

const toGenericSpellFallbackTuple = ({
  combinedIn,
  spellname,
  refnode,
  reason,
  error,
  triggerInput,
  emittedInput,
  runtimeSpellname,
  runtimeRefnode,
  metadata,
}) => {
  return [
    combinedIn[0],
    toGenericSpellFallbackError({
      spellname,
      refnode,
      reason,
      error,
      triggerInput,
      emittedInput,
      runtimeSpellname,
      runtimeRefnode,
      metadata,
    }),
  ];
};

const _leafspell = {
  dataflow:
    (lambdactrl) =>
    async ({ refnode, refnodedata, nodelambda, contextuallambda } = {}) => {
      // space for node type specific init prior to use
      // do initialize the leafnode logic as per the currently connected leaf graph lambda context
      //const _lambdacontextlut = nodelambda;
      //const node_setup = lambdajsArgs.default({default: lambdalambdafunc});
      //
      //const leafnode_attributes = runtimeEtaTree.leafgraph.graph.dataflow.getNodeAttributes(refnode); // retreive the leaf node attributes
      //const leafnode_logic = leafnode_attributes.leafnode.data.leaf.logic;

      if (["0b62c9db-f889-4bf8-9773-c7b93ba9bd3f"].includes(refnode))
        console.log("start debugging");
      // look up the spell from spellbooks in the order of precedence
      const spellname = refnodedata.leaf.logic.args.spellname;
      const is_generic_spell = spellname === GENERIC_SPELLNAME;
      const genericSpellFallbackMetadata = getGenericSpellFallbackLabelMetadata({
        etaTree: lambdactrl.gos.etaTree,
        nodelambda,
      });
      if (spellname === "menudata") console.log("start debugging");
      let _contextuallambda = contextuallambda;
      let spell_lambda_obj = {};

      const refreshSpellLambdaContext = async () => {
        const reduced_lambda_obj = await etaReduceLambdaGraphs({
          refnode,
          nodelambda,
          contextuallambda: _contextuallambda,
          etaTree: lambdactrl.gos.etaTree,
        });
        const keywordlist = getEtaContext(reduced_lambda_obj);
        if (keywordlist.length > 0) {
          _contextuallambda = [...new Set(_contextuallambda.concat(keywordlist))];
          spell_lambda_obj = await etaReduceLambdaGraphs({
            refnode,
            nodelambda,
            contextuallambda: _contextuallambda,
            etaTree: lambdactrl.gos.etaTree,
          });
        } else {
          spell_lambda_obj = reduced_lambda_obj;
        }
        return spell_lambda_obj;
      };

      await refreshSpellLambdaContext();

      if (
        [
          "b490aada-daab-4322-9001-14aea8bcb3d3",
          "97fa68cf-bcc5-44cf-8311-ffa6a1422ac3",
          "abb18b4d-b8af-4349-949d-fae21bc142ef",
          "e9536f42-df6d-4086-a643-5f3c0b02aac9",
          "b5a20ce3-3e67-42cd-9f60-3f70c6acd269",
          "59fe3646-b338-4ab0-a8a6-d6ad401be4fa",
        ].includes(refnode)
      )
        console.log("start debugging");
      let spelldef = undefined;

      const lookupSpellBook = _lookupSpellBook(spell_lambda_obj);

      const parseSpellBook = async () => {
        console.log(
          "parseSpellBook:",
          spellname,
          refnode,
          lambdactrl.gos.etaTree.domain + "/" + lambdactrl.gos.etaTree.appid,
          " parsing...",
        );
        if (!spellname) {
          console.error(
            `LEAF Error: spellname undefined, refnode: ${refnode} at ${lambdactrl.gos.etaTree.domain}/${lambdactrl.gos.etaTree.appid}`,
          );
          return undefined;
        }
        if (globalThis?.DEBUG) {
          const tracecoord =
            lambdactrl.gos.etaTree.domain +
            "/" +
            lambdactrl.gos.etaTree.appid +
            "/" +
            spellname +
            "/" +
            refnode;
          if (globalThis.trace[tracecoord]) {
            globalThis.trace[tracecoord].push("parsing");
          } else {
            globalThis.trace[tracecoord] = ["parsing"];
          }
        }

        if (["2293da4a-b517-4b0b-b396-cb030dc05900"].includes(refnode))
          console.log("start debugging");
        if (["e9536f42-df6d-4086-a643-5f3c0b02aac9"].includes(refnode))
          console.log("start debugging");
        if (refnode.slice(0, 4) === "7435") console.log("debug time");
        if (refnode.slice(0, 4) === "c96a") console.log("start debugging");
        let _spelldef = undefined;

        if (spellname === GENERIC_SPELLNAME) {
          // a {generic} spell can be used to invoke any spell defined in the current eta tree id'ed by the nodeuuid of the spelldef node
          // a {generic} spell awaits a bottle named "castspell" whose content contains the nodeuuid of the relevant spelldef node
          //const refnodedata = lambdactrl.gos.etaTree.leafgraph.graph.dataflow.getNodeAttributes(nodeuuid).leafnode.data;
          //_spelldef = lambdactrl.gos.etaTree.lookupLEAFNodeMethods()
        }
        if (!_spelldef) {
          //const spell_lambda_obj = await etaReduceLambdaGraphs({refnode, nodelambda, contextuallambda, etaTree: lambdactrl.gos.etaTree});
          if (spell_lambda_obj && spellname in spell_lambda_obj) {
            _spelldef = spell_lambda_obj[spellname];
          }
          if (!_spelldef) {
            await refreshSpellLambdaContext();
            if (spell_lambda_obj && spellname in spell_lambda_obj) {
              _spelldef = spell_lambda_obj[spellname];
            }
          }
          // test
          //_spelldef = {_default: input$ => [337]};
          // end of test
        }
        if (!_spelldef) {
          const userspellbook = lambdactrl.user.spellbook;
          const userlambdalut = lambdactrl.user.lambdalut;
          _spelldef = await lookupSpellBook({
            refnode,
            spellbook: userspellbook,
            spellname,
            lambdalut: userlambdalut,
            contextuallambda: _contextuallambda,
            etaTree: lambdactrl.gos.etaTree,
          }); // TBD: look up the eta-reduced matching spell def by name
        }
        if (!_spelldef) {
          const stdlambdalut = lambdactrl.gos.stdlambdalut;
          const stdspellbook = lambdactrl.gos.standardSpellbook;
          _spelldef = await lookupSpellBook({
            refnode,
            spellbook: stdspellbook,
            spellname,
            lambdalut: stdlambdalut,
            contextuallambda: _contextuallambda,
            etaTree: lambdactrl.gos.etaTree,
          });
        }
        if (!_spelldef) {
          // if lookup failed so far, curatedspellbook is last in the order or precedence
          const curatedlambdalut = lambdactrl.gos.curatedlambdalut;
          const curatedspellbook = lambdactrl.gos.curatedSpellbook;
          _spelldef = await lookupSpellBook({
            refnode,
            spellbook: curatedspellbook,
            spellname,
            lambdalut: curatedlambdalut,
            contextuallambda: _contextuallambda,
            etaTree: lambdactrl.gos.etaTree,
          });
        }
        //if (refnode.slice(0,4) === '4947' || refnode.slice(0,4) === '39c9') {
        //    console.log('debug time')
        //    executeLEAFLogicInSync(_spelldef._default, [], {})._stream.subscribe(
        //        x => {
        //            console.log(x);
        //        }
        //    );
        //}
        if (["e9536f42-df6d-4086-a643-5f3c0b02aac9"].includes(refnode))
          console.log("start debugging");
        console.log(
          "parseSpellBook:",
          spellname,
          refnode,
          lambdactrl.gos.etaTree.domain + "/" + lambdactrl.gos.etaTree.appid,
          " parsed",
          _spelldef,
        );
        if (globalThis?.DEBUG) {
          const tracecoord =
            lambdactrl.gos.etaTree.domain +
            "/" +
            lambdactrl.gos.etaTree.appid +
            "/" +
            spellname +
            "/" +
            refnode;
          if (globalThis.trace[tracecoord]) {
            globalThis.trace[tracecoord].push("parsed");
          } else {
            globalThis.trace[tracecoord] = ["parsed"];
          }
        }
        if (spellname === "initialize") console.log("start debugging");

        spelldef = _spelldef;
        if (!(spelldef && "_default" in spelldef)) {
          console.error(
            `LEAF Error: _leafspell() called with spellname ${spellname} is missing a default dataflow component graph definition.`,
          );
          // spark_dev_note: 12/July/2023
          // #errorhandling #leaf #debugging #testing
          // from LEAF users' perspective, it is wise to report this error to the users' display,
          // as the cause of the error is likely to do with logical errors in user LEAF codes.
          // One example causing this error includes, but is not limited to,
          // a case where a spell is imported by using a leafgraph node and a spelldef node and
          // there's a typo in the spellbook name.
          return undefined;
          //return (_input$objArr, _controlflow$obj) => { // return merged dataflow as a default _default
          //    //const _cache = {...reduced_lambda_obj};
          //    console.log("start debugging");
          //    return {...mergeDataflows(_input$objArr), _control: _controlflow$obj};
          //};
        }

        //return _spelldef._default; //{inputdata, spelldef: reduced_spelldef};
        return _spelldef; //{inputdata, spelldef: reduced_spelldef};
      };

      const node_context = {
        codebase: "leafspell.js",
        refnode,
        leafnode:
          lambdactrl.gos.etaTree?.leafgraph?.graph.dataflow.getNodeAttributes(refnode).leafnode
            .data,
      };

      const resolveSpellDefinition = () =>
        timeoutPromise(
          parseSpellBook(),
          SPELL_RESOLUTION_TIMEOUT_MS,
          "leafspell.js",
          "LEAF Error: resolving transformation.leaflogic timed out",
          node_context,
        );

      let spellprom = is_generic_spell ? undefined : resolveSpellDefinition();

      //const _leaflogic2 = await spellprom;
      // spark_dev_note: 3/Nov/2023
      // temporarily disabled time out for testing purposes. enable it back for production use.
      //const _leaflogic = await timeoutPromise(spelldefProm, 100000, "leafspell.js", "LEAF Error: resolving transformation.leaflogic timed out", node_context);
      //const _leaflogic = await spelldefProm;
      //parseSpellBook();

      //if (typeof _leaflogic !== 'function')
      //    console.log("start debugging");

      return (input$objArr, controlflow$obj) => {
        // return a dataflow-scoped func
        const runtimeExecution = resolveLeafSpellRuntimeExecution({
          controlflowObj: controlflow$obj,
        });
        const isPolicyDataTriggeredMode = runtimeExecution.mode === "policy";
        const runtimeControlflow$obj = isPolicyDataTriggeredMode
          ? {
              ...controlflow$obj,
              _stream: createDataTriggeredControlStream({
                inputObjs: input$objArr,
                controlflowObj: controlflow$obj,
              }),
            }
          : controlflow$obj;

        //if (!(spelldef && '_default' in spelldef)) {
        //    console.error(`LEAF Error: _leafspell() called with spellname ${spellname} is missing a default dataflow component graph definition.`);

        //    const defaultout$obj = driveDataflowByCtrlflow(
        //        controlflow$obj, input$objArr, undefined,
        //        {...node_context, metastep: "relaying input data as is due to error condition"}
        //    );
        //    return defaultout$obj;
        //}
        const preprocessfunc = (_data_in) => {
          //const _data_out = exitDataBus({_bus: _data_in});
          if (refnode === "b5a20ce3-3e67-42cd-9f60-3f70c6acd269") console.log("start debugging");
          const _data_out = is_generic_spell
            ? _data_in
            : normalizeLeafspellInvocationInput(_data_in);
          return _data_out;
        };

        const postprocessfunc = (_data_in) => {
          if (refnode === "b5a20ce3-3e67-42cd-9f60-3f70c6acd269") console.log("start debugging");
          const _data_out = _data_in;
          return _data_out;
        };

        const _executeSpell = async (_spellprom, _ctrl$, _data$, _retrySpellResolver) => {
          let _leaflogic = undefined;
          let resolveError = undefined;

          try {
            _leaflogic = await _spellprom;
          } catch (error) {
            resolveError = error;
          }

          if (_leaflogic === undefined && typeof _retrySpellResolver === "function") {
            for (const retryDelayMs of SPELL_RESOLUTION_RETRY_DELAYS_MS) {
              await waitForMs(retryDelayMs);
              let refreshedSpellDef = undefined;
              try {
                refreshedSpellDef = await _retrySpellResolver();
              } catch (error) {
                resolveError = error;
              }
              if (refreshedSpellDef !== undefined) {
                _leaflogic = refreshedSpellDef;
                resolveError = undefined;
                break;
              }
            }
          }

          if (_leaflogic === undefined) {
            if (resolveError !== undefined) {
              console.error("LEAF Error: spell resolution failed", resolveError);
            }
            console.error("LEAF Error: dataflow triggered for an undefined spell");
            return undefined;
          }

          if (_leaflogic !== undefined && typeof _leaflogic?._default !== "function") {
            console.error("spell def could not be resolved: ", _leaflogic);
            return undefined;
          }

          const spellOutput$obj = _leaflogic._default(
            [{ _stream: _data$.pipe(map((_data_in) => preprocessfunc(_data_in))) }],
            {
              ...controlflow$obj,
              _stream: _ctrl$.pipe(
                map((_ctrl_in) => {
                  if (_ctrl_in.sid === undefined) {
                    _ctrl_in.sid = [refnode];
                  } else if (!_ctrl_in.sid.includes(refnode)) {
                    // avoid duplicates, which happens with multiple input streams
                    _ctrl_in.sid.push(refnode);
                  }
                  return _ctrl_in;
                }),
              ),
            },
          );

          if (
            typeof spellOutput$obj?._control?._stream?.pipe !== "function" ||
            typeof spellOutput$obj?._stream?.pipe !== "function"
          ) {
            console.error("LEAF Error: spell execution did not return stream outputs");
            return undefined;
          }

          return zip(spellOutput$obj._control._stream, spellOutput$obj._stream).pipe(
            map(([_ctrl_out, _data_out]) => {
              _ctrl_out?.sid?.pop();
              const _postprocessed_data = postprocessfunc(_data_out);
              return [_ctrl_out, _postprocessed_data];
            }),
            finalize(() => {
              console.log("spell stream _executeSpell: finalizing stream 4 spell, ", spellname);
              //if (spell_subscription !== undefined) {
              //    console.log("spell stream _executeSpell: unsubscribing spell, ", spellname);
              //    spell_subscription.unsubscribe();
              //    spell_subscription = undefined;
              //}
              //if (op_subs !== undefined) {
              //    op_subs.unsubscribe();
              //    op_subs = undefined;
              //}
            }),
          );
        };

        const _nodeflowfunc = (_input$objArr, _controlflow$obj) => {
          console.log("start debugging");
          const _outflow_data$ = new Subject();
          const relay_ctrl$ = new Subject(); //_combined_in[0]);
          const relay_data$ = new Subject(); //_combined_in[1]);
          const spell_output_relay$ = new Subject();
          const outer_relay_ctrl$ = new Subject(); //BehaviorSubject(_combined_in[1][0]);
          let spell_subscription = undefined;
          let spell_subscription_setup_prom = undefined;
          let spell_subscription_retry_timer = undefined;
          const pending_combined_inputs = [];
          let spell_resolution_retry_backoff_until_ms = 0;
          let pending_combined_inputs_first_seen_at_ms = 0;
          const shouldBufferUnresolvedPendingInputs =
            Array.isArray(nodelambda) && nodelambda.length > 0;

          const normalizeCombinedInputForFallback = (_combined_in) => {
            try {
              return [_combined_in[0], preprocessfunc(_combined_in[1])];
            } catch (error) {
              console.error("leafspell fallback normalization failed:", error);
              return _combined_in;
            }
          };

          const queueCombinedInput = (_combined_in) => {
            if (pending_combined_inputs.length === 0) {
              pending_combined_inputs_first_seen_at_ms = Date.now();
            }
            pending_combined_inputs.push(_combined_in);
          };

          const clearPendingCombinedInputTracking = () => {
            if (pending_combined_inputs.length === 0) {
              pending_combined_inputs_first_seen_at_ms = 0;
            }
          };

          const flushPendingCombinedInputs = () => {
            while (pending_combined_inputs.length > 0) {
              const _next_combined_in = pending_combined_inputs.shift();
              relay_data$.next(_next_combined_in[1]);
              relay_ctrl$.next(_next_combined_in[0]);
            }
            clearPendingCombinedInputTracking();
          };

          const failOpenPendingCombinedInputs = () => {
            while (pending_combined_inputs.length > 0) {
              const nextCombinedInput = pending_combined_inputs.shift();
              spell_output_relay$.next(normalizeCombinedInputForFallback(nextCombinedInput));
            }
            clearPendingCombinedInputTracking();
          };

          const clearSpellSetupRetryTimer = () => {
            if (spell_subscription_retry_timer !== undefined) {
              clearTimeout(spell_subscription_retry_timer);
              spell_subscription_retry_timer = undefined;
            }
          };

          const hasPendingResolutionTimedOut = () => {
            if (pending_combined_inputs_first_seen_at_ms === 0) return false;
            return (
              Date.now() - pending_combined_inputs_first_seen_at_ms >= SPELL_RESOLUTION_TIMEOUT_MS
            );
          };

          const scheduleSpellSubscriptionSetupRetry = (setupSpellSubscription) => {
            if (
              spell_subscription !== undefined ||
              spellprom === undefined ||
              pending_combined_inputs.length === 0
            ) {
              return;
            }

            if (hasPendingResolutionTimedOut()) {
              failOpenPendingCombinedInputs();
              return;
            }

            if (spell_subscription_retry_timer !== undefined) {
              return;
            }

            const retryDelayMs = Math.max(1, spell_resolution_retry_backoff_until_ms - Date.now());
            spell_subscription_retry_timer = setTimeout(() => {
              spell_subscription_retry_timer = undefined;
              if (
                spell_subscription === undefined &&
                spell_subscription_setup_prom === undefined &&
                pending_combined_inputs.length > 0
              ) {
                setupSpellSubscription();
              }
            }, retryDelayMs);
          };

          const setupSpellSubscription = () => {
            if (
              spell_subscription !== undefined ||
              spell_subscription_setup_prom !== undefined ||
              spellprom === undefined
            ) {
              return;
            }

            clearSpellSetupRetryTimer();
            console.log("spell stream: subscribing spell, ", spellname);
            const retrySpellResolver = async () => {
              const refreshedSpellDef = await resolveSpellDefinition();
              if (refreshedSpellDef !== undefined) {
                spellprom = Promise.resolve(refreshedSpellDef);
              }
              return refreshedSpellDef;
            };
            if (!spellname) console.error("undefined spellname: ", JSON.stringify(node_context));
            spell_subscription_setup_prom = _executeSpell(
              spellprom,
              relay_ctrl$,
              relay_data$,
              retrySpellResolver,
            )
              .then((spell_output$) => {
                if (spell_output$ === undefined) {
                  spell_resolution_retry_backoff_until_ms =
                    Date.now() + SPELL_RESOLUTION_RETRY_BACKOFF_MS;
                  if (!shouldBufferUnresolvedPendingInputs || hasPendingResolutionTimedOut()) {
                    // fail-open passthrough: keep downstream graph execution alive when
                    // runtime spell resolution does not settle within bounded wait.
                    failOpenPendingCombinedInputs();
                  } else {
                    scheduleSpellSubscriptionSetupRetry(setupSpellSubscription);
                  }
                } else {
                  spell_resolution_retry_backoff_until_ms = 0;
                  spell_subscription = spell_output$.subscribe({
                    next: (_next_out) => {
                      console.log(`leafspell ${spellname} output: ${_next_out}`);
                      spell_output_relay$.next(_next_out);
                    },
                    error: (emsg) => {
                      console.error(
                        `leafspell ${spellname} had an error in the subscription stream: ${emsg}`,
                      );
                      spell_subscription = undefined;
                      if (!shouldBufferUnresolvedPendingInputs || hasPendingResolutionTimedOut()) {
                        failOpenPendingCombinedInputs();
                      } else {
                        scheduleSpellSubscriptionSetupRetry(setupSpellSubscription);
                      }
                    },
                    complete: () => {
                      console.log(`leafspell ${spellname} subscription completed.`);
                      spell_subscription = undefined;
                    },
                  });
                  setTimeout(() => {
                    flushPendingCombinedInputs();
                  }, 1);
                }
              })
              .catch((error) => {
                console.error(`leafspell ${spellname} execution failed:`, error);
                spell_resolution_retry_backoff_until_ms =
                  Date.now() + SPELL_RESOLUTION_RETRY_BACKOFF_MS;
                spell_subscription = undefined;
                if (!shouldBufferUnresolvedPendingInputs || hasPendingResolutionTimedOut()) {
                  failOpenPendingCombinedInputs();
                } else {
                  scheduleSpellSubscriptionSetupRetry(setupSpellSubscription);
                }
              })
              .finally(() => {
                spell_subscription_setup_prom = undefined;
                if (spell_subscription === undefined && pending_combined_inputs.length > 0) {
                  scheduleSpellSubscriptionSetupRetry(setupSpellSubscription);
                }
              });
          };

          const _outflow_ctrl$ = _controlflow$obj._stream.pipe(
            //switchMap(_ctrl_in=> {
            //    //flowinterface.ctrl_in.next(_ctrl_in);
            //    return combineLatest([of(_ctrl_in), ..._input$objArr.map(_=>_._stream)]);
            //}),
            withLatestFrom(..._input$objArr.map((_) => _._stream)),
            switchMap((_combined_in) => {
              //return combineLatest(spelldefProm, relay_ctrl$, relay_data$);
              //const spellop = firstValueFrom(spell_output$).then(_spell_output => {
              //    //spell_output_relay$.next(_spell_output);
              //    console.log("spell returned", _spell_output);
              //    return _spell_output;
              //});

              if (spell_subscription === undefined && spellprom) {
                if (
                  !shouldBufferUnresolvedPendingInputs &&
                  Date.now() < spell_resolution_retry_backoff_until_ms
                ) {
                  setTimeout(() => {
                    spell_output_relay$.next(normalizeCombinedInputForFallback(_combined_in));
                  }, 1);
                  return spell_output_relay$;
                }

                queueCombinedInput(_combined_in);

                if (Date.now() < spell_resolution_retry_backoff_until_ms) {
                  scheduleSpellSubscriptionSetupRetry(setupSpellSubscription);
                  return spell_output_relay$;
                }

                setupSpellSubscription();
              } else {
                setTimeout(() => {
                  relay_data$.next(_combined_in[1]);
                  relay_ctrl$.next(_combined_in[0]);
                }, 1);
              }
              //const spell_output = await spellop;
              //return _combined_in;
              //return new BehaviorSubject(spell_output);
              //return spell_output;
              return spell_output_relay$;
            }),
            map((_spell_output) => {
              _outflow_data$.next(_spell_output[1]);

              outer_relay_ctrl$.next(_spell_output[0]);
              return _spell_output; // pass thru the data in the flow;
            }),
            withLatestFrom(outer_relay_ctrl$),
            map((_out_sig) => {
              return _out_sig[1];
            }),
            finalize(() => {
              console.log("spell stream: finalizing spell, ", spellname);
              clearSpellSetupRetryTimer();
              if (spell_subscription !== undefined) {
                console.log("spell stream: unsubscribing spell, ", spellname);
                spell_subscription.unsubscribe();
                spell_subscription = undefined;
              }
              //if (op_subs !== undefined) {
              //    op_subs.unsubscribe();
              //    op_subs = undefined;
              //}
            }),
            share(),
          );
          return {
            _stream: autoDriveDataByControl({
              data$: _outflow_data$,
              control$: _outflow_ctrl$,
            }),
            _control: { ..._controlflow$obj, _stream: _outflow_ctrl$ },
          };
        };

        // test using /editor/spark/genericspell
        const _genericspell_flowfunc = (_input$objArr, _controlflow$obj) => {
          const _outflow_data$ = new Subject();
          const relay_ctrl$ = new Subject(); //_combined_in[0]);
          const relay_data$ = new Subject(); //_combined_in[1]);
          const spell_output_relay$ = new Subject();
          const outer_relay_ctrl$ = new Subject(); //BehaviorSubject(_combined_in[1][0]);
          let spell_subscription = undefined;
          let spell_subscription_setup_prom = undefined;
          let spell_subscription_retry_timer = undefined;
          const pending_runtime_inputs = [];
          let runtime_spell_resolution_retry_backoff_until_ms = 0;
          let pending_runtime_inputs_first_seen_at_ms = 0;

          const queuePendingRuntimeInput = (pendingRuntimeInput) => {
            if (pending_runtime_inputs.length === 0) {
              pending_runtime_inputs_first_seen_at_ms = Date.now();
            }
            pending_runtime_inputs.push(pendingRuntimeInput);
          };

          const clearPendingRuntimeInputTracking = () => {
            if (pending_runtime_inputs.length === 0) {
              pending_runtime_inputs_first_seen_at_ms = 0;
            }
          };

          const flushPendingRuntimeInputs = () => {
            while (pending_runtime_inputs.length > 0) {
              const nextPendingRuntimeInput = pending_runtime_inputs.shift();
              relay_data$.next(nextPendingRuntimeInput.emittedInput);
              relay_ctrl$.next(nextPendingRuntimeInput.combinedIn[0]);
            }
            clearPendingRuntimeInputTracking();
          };

          const failOpenPendingRuntimeInputs = ({ reason, error } = {}) => {
            while (pending_runtime_inputs.length > 0) {
              const nextPendingRuntimeInput = pending_runtime_inputs.shift();
              spell_output_relay$.next(
                toGenericSpellFallbackTuple({
                  combinedIn: nextPendingRuntimeInput.combinedIn,
                  spellname,
                  refnode,
                  reason,
                  error,
                  triggerInput: nextPendingRuntimeInput.triggerInput,
                  emittedInput: nextPendingRuntimeInput.emittedInput,
                  runtimeSpellname: nextPendingRuntimeInput.runtimeSpellname,
                  runtimeRefnode: nextPendingRuntimeInput.runtimeRefnode,
                  metadata: genericSpellFallbackMetadata,
                }),
              );
            }
            clearPendingRuntimeInputTracking();
          };

          const hasPendingRuntimeResolutionTimedOut = () => {
            if (pending_runtime_inputs_first_seen_at_ms === 0) return false;
            return (
              Date.now() - pending_runtime_inputs_first_seen_at_ms >= SPELL_RESOLUTION_TIMEOUT_MS
            );
          };

          const clearSpellSetupRetryTimer = () => {
            if (spell_subscription_retry_timer !== undefined) {
              clearTimeout(spell_subscription_retry_timer);
              spell_subscription_retry_timer = undefined;
            }
          };

          const scheduleSpellSubscriptionSetupRetry = (setupRuntimeSpellSubscription) => {
            if (
              spell_subscription !== undefined ||
              spell_subscription_setup_prom !== undefined ||
              pending_runtime_inputs.length === 0
            ) {
              return;
            }

            if (hasPendingRuntimeResolutionTimedOut()) {
              failOpenPendingRuntimeInputs({ reason: "runtime_spell_unresolved" });
              return;
            }

            if (spell_subscription_retry_timer !== undefined) {
              return;
            }

            const retryDelayMs = Math.max(
              1,
              runtime_spell_resolution_retry_backoff_until_ms - Date.now(),
            );
            spell_subscription_retry_timer = setTimeout(() => {
              spell_subscription_retry_timer = undefined;
              if (
                spell_subscription === undefined &&
                spell_subscription_setup_prom === undefined &&
                pending_runtime_inputs.length > 0
              ) {
                setupRuntimeSpellSubscription();
              }
            }, retryDelayMs);
          };

          const inflow_data$ =
            _input$objArr.length > 1
              ? merge(..._input$objArr.map((_in$obj) => _in$obj._stream))
              : _input$objArr[0]._stream;

          const _outflow_ctrl$ = _controlflow$obj._stream.pipe(
            withLatestFrom(inflow_data$),
            switchMap((_combined_in) => {
              const _data_in = _combined_in[1];

              if (isBottle(_data_in) && _data_in._bname === GENERIC_SPELL_BNAME) {
                const spell_nodeuuid = _data_in._content.nodeuuid;
                const spell_input = _data_in._content.input;
                //const _node_attributes = lambdactrl.gos.etaTree.leafgraph.graph.dataflow.getNodeAttributes(spell_nodeuuid);
                const spell_etaTree = lambdactrl.gos.etaTree.leafgraph.graph.dataflow
                  .nodes()
                  .includes(spell_nodeuuid)
                  ? lambdactrl.gos.etaTree
                  : lambdactrl.gos.etaTree.hostEtaTree;
                const refnodedata =
                  spell_etaTree?.leafgraph.graph.dataflow.getNodeAttributes(spell_nodeuuid).leafnode
                    .data;

                console.log("spellleaf generic: ", refnodedata);

                // spark_dev_note: 12/Mar/2024
                // implement sanity check here to see if the spell being cast is defined by a spelldef node.
                // this can be done by checking if refnodedata indicates that the node of interest is of type spelldef.
                // lookupLEAFNodeMethods() relies on the methods of a spelldef node, hence the need for sanity check as
                // this generic spell casting workflow would NOT work for any other node types.
                //
                // memoize the following spell parsing step for performance
                if (
                  ["leafspelldef", "leaflabel"].includes(refnodedata?.leaf?.logic?.type)
                ) // sanity check
                {
                  const runtime_spellname = refnodedata.leaf.logic.args.spellname;
                  const pendingRuntimeInput = {
                    combinedIn: _combined_in,
                    triggerInput: _data_in,
                    emittedInput: spell_input,
                    runtimeSpellname: runtime_spellname,
                    runtimeRefnode: spell_nodeuuid,
                  };
                  const runtime_node_context = {
                    ...node_context,
                    runtimeSpellname: runtime_spellname,
                    runtimeRefnode: spell_nodeuuid,
                  };
                  const resolveRuntimeSpellDefinition = async () => {
                    const resolvedSpell = await timeoutPromise(
                      lambdactrl.gos.etaTree.lookupLEAFNodeMethods(spell_nodeuuid),
                      SPELL_RESOLUTION_TIMEOUT_MS,
                      "leafspell.js",
                      "LEAF Error: resolving runtime generic spell logic timed out",
                      runtime_node_context,
                    );
                    if (resolvedSpell !== undefined) {
                      spellprom = Promise.resolve(resolvedSpell);
                    }
                    return resolvedSpell;
                  };

                  const setupRuntimeSpellSubscription = () => {
                    if (
                      spell_subscription !== undefined ||
                      spell_subscription_setup_prom !== undefined
                    ) {
                      return;
                    }

                    clearSpellSetupRetryTimer();
                    spellprom = resolveRuntimeSpellDefinition();
                    console.log("spell stream: subscribing runtime spell, ", runtime_spellname);

                    spell_subscription_setup_prom = _executeSpell(
                      spellprom,
                      relay_ctrl$,
                      relay_data$,
                      resolveRuntimeSpellDefinition,
                    )
                      .then((spell_output$) => {
                        if (spell_output$ === undefined) {
                          runtime_spell_resolution_retry_backoff_until_ms =
                            Date.now() + SPELL_RESOLUTION_RETRY_BACKOFF_MS;
                          if (hasPendingRuntimeResolutionTimedOut()) {
                            failOpenPendingRuntimeInputs({ reason: "runtime_spell_unresolved" });
                          } else {
                            scheduleSpellSubscriptionSetupRetry(setupRuntimeSpellSubscription);
                          }
                        } else {
                          runtime_spell_resolution_retry_backoff_until_ms = 0;
                          spell_subscription = spell_output$.subscribe({
                            next: (_next_out) => {
                              console.log(`leafspell ${spellname} output: ${_next_out}`);
                              spell_output_relay$.next(_next_out);
                            },
                            error: (emsg) => {
                              console.error(
                                `leafspell ${spellname} had an error in the subscription stream: ${emsg}`,
                              );
                              spell_subscription = undefined;
                              if (hasPendingRuntimeResolutionTimedOut()) {
                                failOpenPendingRuntimeInputs({
                                  reason: "runtime_spell_stream_error",
                                  error: emsg,
                                });
                              } else {
                                runtime_spell_resolution_retry_backoff_until_ms =
                                  Date.now() + SPELL_RESOLUTION_RETRY_BACKOFF_MS;
                                scheduleSpellSubscriptionSetupRetry(setupRuntimeSpellSubscription);
                              }
                            },
                            complete: () => {
                              console.log(`leafspell ${spellname} subscription completed.`);
                              spell_subscription = undefined;
                            },
                          });
                          setTimeout(() => {
                            flushPendingRuntimeInputs();
                          }, 1);
                        }
                      })
                      .catch((error) => {
                        console.error(`leafspell ${spellname} execution failed:`, error);
                        runtime_spell_resolution_retry_backoff_until_ms =
                          Date.now() + SPELL_RESOLUTION_RETRY_BACKOFF_MS;
                        spell_subscription = undefined;
                        if (hasPendingRuntimeResolutionTimedOut()) {
                          failOpenPendingRuntimeInputs({
                            reason: "runtime_spell_execution_error",
                            error,
                          });
                        } else {
                          scheduleSpellSubscriptionSetupRetry(setupRuntimeSpellSubscription);
                        }
                      })
                      .finally(() => {
                        spell_subscription_setup_prom = undefined;
                        if (spell_subscription === undefined && pending_runtime_inputs.length > 0) {
                          scheduleSpellSubscriptionSetupRetry(setupRuntimeSpellSubscription);
                        }
                      });
                  };

                  if (spell_subscription === undefined) {
                    queuePendingRuntimeInput(pendingRuntimeInput);

                    if (Date.now() < runtime_spell_resolution_retry_backoff_until_ms) {
                      scheduleSpellSubscriptionSetupRetry(setupRuntimeSpellSubscription);
                    } else {
                      setupRuntimeSpellSubscription();
                    }
                  } else {
                    setTimeout(() => {
                      relay_data$.next(spell_input);
                      relay_ctrl$.next(_combined_in[0]);
                    }, 1);
                  }
                } else {
                  const runtime_target_node_type = refnodedata?.leaf?.logic?.type;
                  setTimeout(() => {
                    spell_output_relay$.next(
                      toGenericSpellFallbackTuple({
                        combinedIn: _combined_in,
                        spellname,
                        refnode,
                        reason: "runtime_spell_target_invalid",
                        triggerInput: _data_in,
                        emittedInput: spell_input,
                        runtimeSpellname: refnodedata?.leaf?.logic?.args?.spellname,
                        runtimeRefnode: spell_nodeuuid,
                        metadata: {
                          ...genericSpellFallbackMetadata,
                          runtimeTargetNodeType: runtime_target_node_type,
                        },
                      }),
                    );
                  }, 1);
                }
              } else {
                relay_data$.next(_combined_in[1]);
                relay_ctrl$.next(_combined_in[0]);
              }

              return spell_output_relay$;
            }),
            map((_spell_output) => {
              _outflow_data$.next(_spell_output[1]);

              outer_relay_ctrl$.next(_spell_output[0]);
              return _spell_output; // pass thru the data in the flow;
            }),
            withLatestFrom(outer_relay_ctrl$),
            map((_out_sig) => {
              return _out_sig[1];
            }),
            finalize(() => {
              console.log("spell stream: finalizing spell, ", spellname);
              clearSpellSetupRetryTimer();
              if (spell_subscription !== undefined) {
                console.log("spell stream: unsubscribing spell, ", spellname);
                spell_subscription.unsubscribe();
                spell_subscription = undefined;
              }
              //if (op_subs !== undefined) {
              //    op_subs.unsubscribe();
              //    op_subs = undefined;
              //}
            }),
            share(),
          );
          return {
            _stream: autoDriveDataByControl({
              data$: _outflow_data$,
              control$: _outflow_ctrl$,
            }),
            _control: { ..._controlflow$obj, _stream: _outflow_ctrl$ },
          };
        };

        //const consolidated_input$objArr = [combineDataflows(refnode, input$objArr)];
        //const consolidated_input$objArr = [{_stream: chronosDataflow(controlflow$obj._stream, input$objArr.map(_$obj=>_$obj._stream), false, CHRONOSTYPE_SYNC, {time: 20000}, TIMEOUTBEHAVIOR_BESTEFFORT, {...node_context})}];
        const output$obj = driveDataflowByCtrlflow(
          runtimeControlflow$obj,
          input$objArr,
          undefined,
          { ...node_context, metastep: "executing spell " + spellname },
          {
            leaflogic: is_generic_spell ? _genericspell_flowfunc : _nodeflowfunc, //spelldefProm, //spelldef._default,
            datalogic: {
              pre: preprocessfunc,
              post: postprocessfunc,
            },
          },
        );

        //return output$obj;

        return {
          _stream: autoDriveDataByControl({
            data$: output$obj._stream.pipe(
              //filter(_outflow_data => _outflow_data !== raceConditionError),
              map((_data_out) => {
                return _data_out;
              }),
              share(),
            ),
            control$: output$obj._control._stream,
          }),
          _control: {
            _stream: output$obj._control._stream.pipe(
              //filter(_outflow_data => _outflow_data !== raceConditionError),
              map((_ctrl_out) => {
                return _ctrl_out;
              }),
              share(),
            ),
          },
        };

        //const reduced_spelldef$ = of(1).pipe(
        //    concatMap(_ => {
        //        return Promise.resolve(parseSpellBook())
        //    }),
        //    timeout(60000),
        //    catchError(error=>{
        //        const errormsg = `parseSpellBook() for spell ${spellname} (refnode: ${refnode}) timed out: ${error}`;
        //        console.error(errormsg);
        //        return of(errormsg);
        //    })
        //)
        //const combined_input$obj = combineDataflows(refnode, [{_stream: preprocessedinput$}, {_stream: reduced_spelldef$}]);
        //console.log(`parsed spellbook for spell ${spellname} (refnode: ${refnode}): `);

        //const _out$ = reduced_spelldef$.pipe(
        //    concatMap( (spelldef) => {
        //        if (spelldef && '_default' in spelldef) {
        //            const _nodeleafinst$obj = executeLEAFLogicInSync(spelldef._default, preprocessedinput$, undefined, {...controlflow$obj._config});
        //            // spark_dev_note: started debugging rxjs and found the inter-conversion between
        //            // data and stream$ quite tricky as multiple streams are weaved as per (weaveDataflows) eta.js and leaf.js
        //            // also tricky is to maintain subscriptions that are spawned upon invoking executeLEAFLogic()
        //            // whose function relies on firstValueFrom to convert stream$ into a Promise but limits the
        //            // execution of any LEAF logic into passing thru a single LEAF message.
        //            // A behavior subject instance (nodeiosubject_in$) can be passed to any execution instance
        //            // requiring extended message subscription listening indefinitely for
        //            // event-driven messages,
        //            // to have inputdata messaged across via calling nodeiosubject_in$.next(<some message>).

        //            //return executeLEAFLogicInSync(spelldef._default, of(inputdata), {...controlflow$obj._config})._stream;
        //            return _nodeleafinst$obj._stream;
        //        }
        //        else {
        //            console.error(`LEAF Error: _leafspell() called with spellname ${spellname} is missing a default dataflow component graph definition.`);
        //            return mergedinput$obj._stream;
        //        }
        //    }),
        //    map(_ => {
        //        console.log(_);
        //        return Array.isArray(_) ? _.flat() : _;
        //    })
        //);

        //return {_stream: _out$, _control: controlflow$obj};
        //if (spelldef && '_default' in spelldef) {
        //    const _nodeleafinst$obj = executeLEAFLogicInSync(spelldef._default, preprocessedinput$obj._stream, undefined, controlflow$obj._stream.pipe(map(_ctrldata=>{
        //        return _ctrldata;
        //    })), {...controlflow$obj._config});
        //    //._stream.pipe(
        //    //    map( _outputdata => {
        //    //        console.log(_outputdata);
        //    //        return _outputdata;
        //    //    })
        //    //);
        //    // spark_dev_note: started debugging rxjs and found the inter-conversion between
        //    // data and stream$ quite tricky as multiple streams are weaved as per (weaveDataflows) eta.js and leaf.js
        //    // also tricky is to maintain subscriptions that are spawned upon invoking executeLEAFLogic()
        //    // whose function relies on firstValueFrom to convert stream$ into a Promise but limits the
        //    // execution of any LEAF logic into passing thru a single LEAF message.
        //    // A behavior subject instance (nodeiosubject_in$) can be passed to any execution instance
        //    // requiring extended message subscription listening indefinitely for
        //    // event-driven messages,
        //    // to have inputdata messaged across via calling nodeiosubject_in$.next(<some message>).

        //    //return executeLEAFLogicInSync(spelldef._default, of(inputdata), {...controlflow$obj._config})._stream;
        //    //return _nodeleafinst$obj;
        //    return {_stream: _nodeleafinst$obj._stream, _control: _nodeleafinst$obj._control};
        //}
        //else {
        //    console.error(`LEAF Error: _leafspell() called with spellname ${spellname} is missing a default dataflow component graph definition.`);
        //    return preprocessedinput$obj;
        //}

        //const reduced_spelldef$ = of(1).pipe(
        //    concatMap(_ => {
        //        return Promise.resolve(parseSpellBook())
        //    }),
        //    timeout(60000),
        //    catchError(error=>{
        //        const errormsg = `parseSpellBook() for spell ${spellname} (refnode: ${refnode}) timed out: ${error}`;
        //        console.error(errormsg);
        //        return of(errormsg);
        //    })
        //).subscribe();

        //if (!nodeiosubject_in$.observed) {
        //    reduced_spelldef$.pipe(
        //        concatMap( (spelldef) => {
        //            if (spelldef && '_default' in spelldef) {
        //                const _nodeleafinst$ = executeLEAFLogicInSync(spelldef._default, nodeiosubject_in$, undefined, {...controlflow$obj._config})._stream;
        //                // spark_dev_note: started debugging rxjs and found the inter-conversion between
        //                // data and stream$ quite tricky as multiple streams are weaved as per (weaveDataflows) eta.js and leaf.js
        //                // also tricky is to maintain subscriptions that are spawned upon invoking executeLEAFLogic()
        //                // whose function relies on firstValueFrom to convert stream$ into a Promise but limits the
        //                // execution of any LEAF logic into passing thru a single LEAF message.
        //                // A behavior subject instance (nodeiosubject_in$) can be passed to any execution instance
        //                // requiring extended message subscription listening indefinitely for
        //                // event-driven messages,
        //                // to have inputdata messaged across via calling nodeiosubject_in$.next(<some message>).
        //
        //                //return executeLEAFLogicInSync(spelldef._default, of(inputdata), {...controlflow$obj._config})._stream;
        //                return _nodeleafinst$;
        //            }
        //            else {
        //                console.error(`LEAF Error: _leafspell() called with spellname ${spellname} is missing a default dataflow component graph definition.`);
        //                return mergedinput$obj._stream;
        //            }
        //        }),
        //        map(_ => {
        //            console.log(_);
        //            return Array.isArray(_) ? _.flat() : _;
        //        })
        //    ).subscribe({
        //        next: x => {
        //            nodeiosubject_out$.next(x);
        //            if (["18c0", "3a9a"].includes(refnode.slice(0,4)))
        //                console.log("start debugging");
        //        },
        //        complete: () => {
        //            if (["18c0", "3a9a"].includes(refnode.slice(0,4)))
        //                console.log("start debugging");
        //        }
        //    });
        //}

        //combined_input$obj._stream.pipe(
        //    //take(1),
        //    concatMap( (_metadata) => {
        //        const [inputdata, spelldef] = _metadata.length === 2 ? _metadata : [_metadata.slice(0,-1), _metadata.slice(-1)[0]];
        //        if (["18c0", "3a9a"].includes(refnode.slice(0,4)))
        //            console.log("start debugging");
        //        if (spelldef && '_default' in spelldef) {
        //            nodeiosubject_in$.next(inputdata);
        //            return combined_input$obj._stream;
        //        }
        //        else {
        //            console.error(`LEAF Error: _leafspell() called with spellname ${spellname} is missing a default dataflow component graph definition.`);
        //            return mergedinput$obj._stream;
        //        }
        //    })
        //).subscribe({
        //    next: x => {
        //        //nodeiosubject_out$.next(x);
        //        if (["18c0", "3a9a"].includes(refnode.slice(0,4)))
        //            console.log("start debugging");
        //    },
        //    complete: () => {
        //        if (["18c0", "3a9a"].includes(refnode.slice(0,4)))
        //            console.log("start debugging");
        //    }
        //});

        //return {_stream: nodeiosubject_out$, _control: controlflow$obj};
      };
    },
  lambda:
    (lambdactrl) =>
    async ({ refnode, refnodedata, nodelambda, contextuallambda } = {}) => {
      // space for node type specific init prior to use
      // look up the spell from spellbooks in the order of precedence
      const spellname = refnodedata.leaf.logic.args.spellname;
      //if (refnode.slice(0,4) === 'dec1')
      //    console.log("start debugging");
      let reduced_spelldef = undefined;

      let spell_lambda_obj = {};
      let _contextuallambda = contextuallambda;
      if (!reduced_spelldef) {
        spell_lambda_obj = await etaReduceLambdaGraphs({
          refnode,
          nodelambda,
          contextuallambda,
          etaTree: lambdactrl.gos.etaTree,
        });
        const _keywordlist = getEtaContext(spell_lambda_obj);

        if (_keywordlist.length > 0) {
          // if contextuallambda labels do exists on the spell node
          // re-evaluate the node's lambda graphs
          _contextuallambda = _contextuallambda.concat(_keywordlist);
          spell_lambda_obj = await etaReduceLambdaGraphs({
            refnode,
            nodelambda,
            contextuallambda: _contextuallambda,
            etaTree: lambdactrl.gos.etaTree,
          });
        }
        if (spell_lambda_obj && spellname in spell_lambda_obj) {
          reduced_spelldef = spell_lambda_obj[spellname];
        }

        // test
        //reduced_spelldef = {_default: input$ => [337]};
        // end of test
      }

      const lookupSpellBook = _lookupSpellBook(spell_lambda_obj);

      if (!reduced_spelldef) {
        const userspellbook = lambdactrl.user.spellbook;
        const userlambdalut = lambdactrl.user.lambdalut;
        reduced_spelldef = await lookupSpellBook({
          refnode,
          spellbook: userspellbook,
          spellname,
          lambdalut: userlambdalut,
          contextuallambda: _contextuallambda,
          etaTree: lambdactrl.gos.etaTree,
        }); // TBD: look up the eta-reduced matching spell def by name
      }
      if (!reduced_spelldef) {
        const stdlambdalut = lambdactrl.gos.stdlambdalut;
        const stdspellbook = lambdactrl.gos.standardSpellbook;
        reduced_spelldef = await lookupSpellBook({
          refnode,
          spellbook: stdspellbook,
          spellname,
          lambdalut: stdlambdalut,
          contextuallambda: _contextuallambda,
          etaTree: lambdactrl.gos.etaTree,
        });
      }
      if (!reduced_spelldef) {
        // if lookup failed so far, curatedspellbook is last in the order of precedence
        const curatedlambdalut = lambdactrl.gos.curatedlambdalut;
        const curatedspellbook = lambdactrl.gos.curatedSpellbook;
        reduced_spelldef = await lookupSpellBook({
          refnode,
          spellbook: curatedspellbook,
          spellname,
          lambdalut: curatedlambdalut,
          contextuallambda: _contextuallambda,
          etaTree: lambdactrl.gos.etaTree,
        });
      }
      //const lambda_lut = {};
      //console.error(`LEAF Error: the leafspell construct (${refnode}) is invalid because it is defined outside the dataflow plane scope.`);
      //lambda_lut._default = (input$) => { // leaf dataflow identity function that does nothing
      //    return input$; // do nothing
      //};
      //if (refnode.slice(0,4) === 'dec1') {
      //    console.log("start debugging");
      //    executeLEAFLogicInSync(reduced_spelldef.accio._default, [], {})._stream.subscribe(
      //        x => {
      //            console.log(x);
      //        }
      //    );
      //}
      return reduced_spelldef;
    },
};

export { _leafspell };

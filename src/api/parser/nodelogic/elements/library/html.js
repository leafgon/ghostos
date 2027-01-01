import {
  Subject,
  BehaviorSubject,
  combineLatest,
  firstValueFrom,
  of,
  merge,
  Observable,
} from "rxjs";
import { switchMap, map, withLatestFrom, filter, take } from "rxjs/operators";
import Handlebars from "handlebars";
import { Buffer } from "buffer";

import { ElemCacheKeyLUT, formatElementFlowdata } from "./index.js";
//import { exitDataBus } from "../../../../utils/leafdataflow.js";
import { isBottle } from "../../../predicates.js";
import { driveDataflowByCtrlflow } from "../../../leaf.js";
import { doBottle, doUnbottle } from "../../datautils/bottling.js";

const cachekeys = {
  TEMPLATE: "_html_template",
  RUNTIME_ELEMENT_REF: "_html_runtime_element_ref",
  RUNTIME_INTERACTION_TOKENS: "_html_runtime_interaction_tokens",
};

const HTML_ELEMENTIO_DESCRIPTOR_SCHEMA = "leaf-screenio-elementio-v1";
const DEFAULT_ELEMENTIO_PAYLOAD_MAX_BYTES = 64 * 1024;

const HtmlRuntimeElementRefPolicy = Object.freeze({
  STABLE: "stable",
  RANDOM_PER_RENDER: "random-per-render",
});

const makeRuntimeElementRef = () => {
  return typeof globalThis?.crypto?.randomUUID === "function"
    ? globalThis.crypto.randomUUID()
    : `${Date.now().toString(16)}-${Math.random().toString(16).slice(2)}`;
};

const normalizeRuntimeElementRefPolicy = (policy) => {
  if (typeof policy !== "string") {
    return undefined;
  }
  const normalized = policy.trim().toLowerCase().replace(/^:/, "");
  if (["stable", "cache-stable", "stable-cache"].includes(normalized)) {
    return HtmlRuntimeElementRefPolicy.STABLE;
  }
  if (["change", "random", "random-per-render", "per-render-random"].includes(normalized)) {
    return HtmlRuntimeElementRefPolicy.RANDOM_PER_RENDER;
  }
  return undefined;
};

const resolveRuntimeElementRefPolicyFromPayload = (payload) => {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return undefined;
  }

  const htmlOptions = [
    payload._html,
    payload[":_html"],
    payload.html,
    payload[":html"],
    payload.htmlOptions,
    payload._htmlOptions,
  ].find((candidate) => candidate && typeof candidate === "object" && !Array.isArray(candidate));

  const candidatePolicies = [
    payload.refpolicy,
    payload[":refpolicy"],
    payload.runtimeElementRefPolicy,
    payload.runtimeElementIdPolicy,
    htmlOptions?.refpolicy,
    htmlOptions?.[":refpolicy"],
    htmlOptions?.runtimeElementRefPolicy,
    htmlOptions?.runtimeElementIdPolicy,
  ];

  for (const candidatePolicy of candidatePolicies) {
    const normalizedPolicy = normalizeRuntimeElementRefPolicy(candidatePolicy);
    if (normalizedPolicy) {
      return normalizedPolicy;
    }
  }

  return undefined;
};
/*
 * spark_dev_note: 25/Apr/2023
 * all leaflogic and datalogic functions must be designed to conform to the following spec,
 * in order to make sure of the inter-operability of newly developed leaf elements
 * in breezyforest.
 *
 * leaflogic lives in the rx flow domain, hence is an ideal function to deal with
 * any data i/o existing in that domain. Data in the reactive stream domain is accessable via
 * invoking leaf lambda functions, normally bearing the function argument signature of ([input$Arr, ctrlflow$obj]),
 * or via calling any functions or rx inline pipe-map that would provide the logic for statically
 * manipulating data flown through any locally accessable rx streams of interest.
 * Please note the convention of variable names post-scripted with the dollar sign ($), denoting the handles for
 * respective data streams.
 *
 * datalogic lives in the static data domain. How data i/o happens in this domain is not directly compatible with the stream domain.
 * the two optional datalogic functions, pre and post, are used to "statically" work on data, in terms of taking data input,
 * performing data transformation/read/write operations, and returning data output, at two temporal data points, respectively
 * coinciding with the time before (pre) and after (post) the incidence of data flowing through the leaflogic stream domain.
 *
 */
const initElementInterface = (_stream_cache) => {
  const _outflow_data$ = new Subject();
  const elementioInput$ = new Subject();
  const elementioIngress$ = new Subject();
  const template_parse_sync$ = new Subject();
  const pendingElementioInputs = [];
  let isElementioRuntimeReady = false;

  const getStableRuntimeElementRef = () => {
    const cachedRuntimeElementRef = _stream_cache?.[cachekeys.RUNTIME_ELEMENT_REF];
    if (typeof cachedRuntimeElementRef === "string" && cachedRuntimeElementRef.length > 0) {
      return cachedRuntimeElementRef;
    }

    const runtimeElementRef = makeRuntimeElementRef();
    if (_stream_cache) {
      _stream_cache[cachekeys.RUNTIME_ELEMENT_REF] = runtimeElementRef;
    }
    return runtimeElementRef;
  };

  const resolveRuntimeElementRefPolicy = (dataIn) => {
    const inputList = [dataIn].flat();
    for (let idx = inputList.length - 1; idx >= 0; idx -= 1) {
      const inputData = inputList[idx];
      const inputPayload = isBottle(inputData) ? inputData?._content : inputData;
      const runtimeElementRefPolicy = resolveRuntimeElementRefPolicyFromPayload(inputPayload);
      if (runtimeElementRefPolicy) {
        return runtimeElementRefPolicy;
      }
    }

    return HtmlRuntimeElementRefPolicy.STABLE;
  };

  const resolveRuntimeElementRef = (dataIn) => {
    const runtimeElementRefPolicy = resolveRuntimeElementRefPolicy(dataIn);
    if (runtimeElementRefPolicy === HtmlRuntimeElementRefPolicy.RANDOM_PER_RENDER) {
      return makeRuntimeElementRef();
    }
    return getStableRuntimeElementRef();
  };

  const getRuntimeInteractionToken = (runtimeElementRef) => {
    if (!runtimeElementRef || typeof runtimeElementRef !== "string") {
      return makeRuntimeElementRef();
    }

    if (!_stream_cache || typeof _stream_cache !== "object") {
      return makeRuntimeElementRef();
    }

    const runtimeInteractionTokens =
      _stream_cache[cachekeys.RUNTIME_INTERACTION_TOKENS] ||
      (_stream_cache[cachekeys.RUNTIME_INTERACTION_TOKENS] = {});
    const cachedToken = runtimeInteractionTokens[runtimeElementRef];
    if (typeof cachedToken === "string" && cachedToken.length > 0) {
      return cachedToken;
    }

    const runtimeInteractionToken = makeRuntimeElementRef();
    runtimeInteractionTokens[runtimeElementRef] = runtimeInteractionToken;
    return runtimeInteractionToken;
  };

  const buildElementioInteractionSpec = (runtimeElementRef) => {
    const targetRefnode = String(_stream_cache?.[ElemCacheKeyLUT.REFNODE] ?? "");
    const routeKey = targetRefnode || String(runtimeElementRef ?? "");
    const runtimeInteractionToken = getRuntimeInteractionToken(runtimeElementRef);
    const baseLabel = {
      source: "ghostos:leafelement/html",
      refnode: targetRefnode,
      routeKey,
      nodeuuid: runtimeElementRef,
      tag: runtimeElementRef,
    };

    return {
      schemaVersion: HTML_ELEMENTIO_DESCRIPTOR_SCHEMA,
      mode: "descriptor",
      route: {
        routeKey,
        targetRefnode,
        sourceNodeuuid: runtimeElementRef,
      },
      transport: {
        kind: "iframe-postmessage",
        eventType: "elementio",
        iframeId: `iframe-${runtimeElementRef}`,
      },
      security: {
        sessionToken: runtimeInteractionToken,
        capabilityToken: runtimeInteractionToken,
        maxPayloadBytes: DEFAULT_ELEMENTIO_PAYLOAD_MAX_BYTES,
      },
      envelope: {
        bname: "elementio",
        label: baseLabel,
      },
    };
  };

  const resolveElementioMessagePayload = (iframeMsg) => {
    if (isBottle(iframeMsg) && iframeMsg?._bname === "elementio") {
      return iframeMsg._content;
    }

    if (!iframeMsg || typeof iframeMsg !== "object") {
      return iframeMsg;
    }

    if (iframeMsg?.kind === "leaf-elementio" && "payload" in iframeMsg) {
      return iframeMsg.payload;
    }

    const envelopeBname = iframeMsg?.envelope?.bname ?? iframeMsg?.envelope?._bname;
    if (envelopeBname === "elementio" && "payload" in iframeMsg) {
      return iframeMsg.payload;
    }

    return iframeMsg;
  };

  const resolveElementioMessageLabel = (iframeMsg, interactionSpec) => {
    const descriptorLabel =
      interactionSpec && typeof interactionSpec === "object"
        ? interactionSpec?.envelope?.label
        : undefined;
    const incomingLabel =
      iframeMsg && typeof iframeMsg === "object" && iframeMsg._label ? iframeMsg._label : undefined;

    if (
      (!descriptorLabel || typeof descriptorLabel !== "object") &&
      (!incomingLabel || typeof incomingLabel !== "object")
    ) {
      return {};
    }

    const normalizedDescriptorLabel =
      descriptorLabel && typeof descriptorLabel === "object" ? descriptorLabel : {};
    const normalizedIncomingLabel =
      incomingLabel && typeof incomingLabel === "object" ? incomingLabel : {};
    const mergedLabel = {
      ...normalizedDescriptorLabel,
      ...normalizedIncomingLabel,
    };
    const lockedLabelKeys = ["source", "refnode", "routeKey", "nodeuuid", "tag"];
    lockedLabelKeys.forEach((labelKey) => {
      if (labelKey in normalizedDescriptorLabel) {
        mergedLabel[labelKey] = normalizedDescriptorLabel[labelKey];
      }
    });

    return mergedLabel;
  };

  const stableRuntimeElementRef = getStableRuntimeElementRef();

  const queueOrEmitElementio = (payload) => {
    if (payload === undefined) return;
    if (isElementioRuntimeReady) {
      elementioInput$.next(payload);
      return;
    }
    pendingElementioInputs.push(payload);
  };

  const flushPendingElementioInputs = () => {
    if (!isElementioRuntimeReady || pendingElementioInputs.length === 0) return;
    while (pendingElementioInputs.length > 0) {
      elementioInput$.next(pendingElementioInputs.shift());
    }
  };

  elementioIngress$.subscribe((payload) => {
    queueOrEmitElementio(payload);
  });

  const reduced_lambda_obj = _stream_cache[ElemCacheKeyLUT.LAMBDA_OBJ];
  //const uidefsgen = (('uidefs' in reduced_lambda_obj) && ('_default' in reduced_lambda_obj.uidefs)) ? reduced_lambda_obj.uidefs._default : undefined;
  //const margingen = (('margin' in reduced_lambda_obj) && ('_default' in reduced_lambda_obj.margin)) ? reduced_lambda_obj.margin._default : undefined;
  //const fieldwidthgen = (('fieldwidth' in reduced_lambda_obj) && ('_default' in reduced_lambda_obj.fieldwidth)) ? reduced_lambda_obj.fieldwidth._default : undefined;
  //const templategen = (('template' in reduced_lambda_obj) && ('_default' in reduced_lambda_obj.template)) ? reduced_lambda_obj.template._default : undefined;
  const templategen = "_default" in reduced_lambda_obj ? reduced_lambda_obj._default : undefined;

  const node_context = {
    codebase: "ghostos/api/parser/nodelogic/elements/library/html.js",
    ..._stream_cache,
  };

  // handlebars template source stream
  const ctrl_accio_bottle = doBottle("accio", "ctrl_accio");
  const data_accio_bottle = doBottle("accio", "data_accio");
  const template$obj = templategen
    ? driveDataflowByCtrlflow(
        { _stream: of(ctrl_accio_bottle) },
        [{ _stream: of(data_accio_bottle) }],
        undefined,
        node_context,
        {
          leaflogic: templategen,
          datalogic: {
            post: (_data) => {
              //_stream_cache[ElemCacheKeyLUT.prompt.UIDEFS] = _data;
              return _data;
            },
          },
        },
      )
    : { _stream: of(""), _control: { _stream: of(ctrl_accio_bottle) } };
  // compile handlebars template
  _stream_cache[ElemCacheKeyLUT.html.TEMPLATE] = undefined;
  firstValueFrom(template$obj._control._stream.pipe(withLatestFrom(template$obj._stream))).then(
    (_combined_in) => {
      const data_type = typeof _combined_in[1];
      if (data_type === "string")
        _stream_cache[ElemCacheKeyLUT.html.TEMPLATE] = {
          _default: Handlebars.compile(_combined_in[1]),
        };
      else if (data_type === "object") {
        const template_obj = {};
        Object.entries(_combined_in[1]).map(([_key, _val]) => {
          const compiled_str = [_val]
            .flat()
            .map((_curval) => {
              if (typeof _curval === "string") return _curval; //Handlebars.compile(_curval)
              return undefined;
            })
            .filter((_) => _ !== undefined)
            .join("\n");
          if (compiled_str !== "") template_obj[_key] = Handlebars.compile(compiled_str);
        });

        if (Object.keys(template_obj).length > 0)
          _stream_cache[ElemCacheKeyLUT.html.TEMPLATE] = template_obj;
      }
      Handlebars.registerHelper("markdown", function (text) {
        //text = Handlebars.Utils.escapeExpression(text);
        //text = text.replace(/(\r\n|\n|\r)/gm, '<br>');
        text = text.replace(/&gt;/gm, ">");
        text = text.replace(/&lt;/gm, "<");
        text = text.replace(/&amp;/gm, "&");
        text = text.replace(/(\r\n|\n|\r)/gm, "\n");
        text = text.replace(/\\&quot;/gm, '\\"');
        text = text.replace(/&quot;/gm, '"');
        //return new Handlebars.SafeString(text);
        //return text;

        const text_b64 = Buffer.from(text).toString("base64");

        //return `JSON.parse(Buffer.from('${context_str_b64}', 'base64').toString())`;
        return `atob('${text_b64}')`;
      });
      Handlebars.registerHelper("json", function (context) {
        function jsonnum_replace(key, value) {
          const value_type = typeof value;

          //console.log("jsonnum_repl: ", key, value, value_type);

          if (value_type === "string") {
            // Extract a real number from a string
            const numberRegexG =
              /^\{((?:-(?:[1-9](?:\d{0,2}(?:,\d{3})+|\d*))|(?:0|(?:[1-9](?:\d{0,2}(?:,\d{3})+|\d*))))(?:.\d+|))\}$/;

            const re_match = value.match(numberRegexG); // returns ['3.14']

            if (re_match !== null) {
              const change = Number(re_match[1]);
              return change;
            }
            return value;
          } else if (value_type === "object") {
            if (Array.isArray(value)) {
              return value.map((_val, _idx) => {
                return jsonnum_replace(_idx, _val);
              });
            } else {
              const newobj = Object.assign(
                {},
                ...Object.entries(value).map(([_key, _val]) => {
                  //console.log("partial newobj:", _key, _val);
                  return { [_key]: jsonnum_replace(_key, _val) };
                }),
              );
              //console.log("newobj:", JSON.stringify(newobj));
              return newobj;
            }
          }

          return value;
        }

        // as per https://stackoverflow.com/questions/38134200/base64-encode-a-javascript-object
        const context_str_b64 = Buffer.from(JSON.stringify(context, jsonnum_replace)).toString(
          "base64",
        );

        //return `JSON.parse(Buffer.from('${context_str_b64}', 'base64').toString())`;
        return `JSON.parse(atob('${context_str_b64}'))`;
      });
      Handlebars.registerHelper("tostring", function (value) {
        // as per https://stackoverflow.com/questions/38134200/base64-encode-a-javascript-object
        //return `JSON.parse(Buffer.from('${context_str_b64}', 'base64').toString())`;
        return String(value);
      });
      template_parse_sync$.next();
    },
  );

  // put any static data preprocessing logic applied to all incident data,
  // flown on each incoming edge stream.
  // data preprocessed and returned from this function will continue to flow in the data domain
  // of the current element node.
  const _datalogic_pre = (data_in) => {
    return data_in;
  };

  const _do_datalogic = (data_in, _template_fn) => {
    //const data_out = data_in;
    if (_template_fn !== undefined) {
      const template_keys = Object.keys(_template_fn);

      const _data_out =
        template_keys.length === 1 && template_keys.includes("_default")
          ? [
              _template_fn["_default"](
                Object.assign(
                  {},
                  ...[data_in].flat().map((_datum_in) => doUnbottle("*", _datum_in)),
                ),
              ),
            ] // merge all input dictionaries after unbottling them first, then apply into the template
          : [data_in]
              .flat()
              .sort((a, b) => {
                const labela = a._label?.tag?.toLowerCase();
                const labelb = b._label?.tag?.toLowerCase();
                if (labela > labelb) return 1;
                else if (labela < labelb) return -1;
                return 0;
              })
              .map((_datum_in) => {
                if (isBottle(_datum_in)) {
                  const valid_data_in = doUnbottle("*", _datum_in);
                  const valid_data_bname = _datum_in._bname;
                  const concat_data_out = [valid_data_in]
                    .flat()
                    .map((_valid_data_in) => {
                      if (_valid_data_in && valid_data_bname in _template_fn)
                        return _template_fn[valid_data_bname](_valid_data_in);
                      else if (_valid_data_in && "_default" in _template_fn)
                        return _template_fn["_default"](_valid_data_in);
                      else if (typeof _valid_data_in === "string") return _valid_data_in;
                      return undefined;
                    })
                    .filter((_) => _ !== undefined)
                    .join("\n");

                  return concat_data_out;
                }
                return undefined;
              })
              .filter((_) => _ !== undefined);

      const processed_data = _data_out.join("\n").replace(/(\r\n|\n|\r)/gm, "");

      return processed_data; // of type "string"
    }

    return data_in; // unprocessed
  };

  const _leaflogic = (input$objArr, controlflow$obj) => {
    const _ctrl_out$ = controlflow$obj._stream.pipe(
      //withLatestFrom(template$obj._stream),
      withLatestFrom(...input$objArr.map((_input$obj) => _input$obj._stream)),
      switchMap((_combined_in) => {
        const relay_ctrl$ = new BehaviorSubject(_combined_in[0]);
        const relay_data$ = new BehaviorSubject(_combined_in[1]);
        const relay_input$ = merge(relay_data$, elementioInput$);
        const template_ready$ = _stream_cache[ElemCacheKeyLUT.html.TEMPLATE]
          ? of(true)
          : template_parse_sync$.pipe(
              take(1),
              map(() => true),
            );

        return template_ready$.pipe(
          switchMap(
            () =>
              new Observable((subscriber) => {
                const combinedSub = combineLatest(relay_ctrl$, relay_input$).subscribe(subscriber);
                if (!isElementioRuntimeReady) {
                  isElementioRuntimeReady = true;
                }
                setTimeout(() => {
                  flushPendingElementioInputs();
                }, 0);
                return () => {
                  combinedSub.unsubscribe();
                };
              }),
          ),
        );
      }),
      map((_combined_in) => {
        const _template_fn = _stream_cache[ElemCacheKeyLUT.html.TEMPLATE];
        const _data_in = _combined_in[1];
        console.log("testing element _leaflogic: ", _data_in);
        // perform any output data (write) operations specific to the element here
        // like sending messages to rx subjects, etc

        if (isBottle(_data_in) && _data_in._bname === "elementio") {
          // should _data_in reach here, they must originate from the iframe via the callback function defined below bottled in "screenio"
          _outflow_data$.next(_data_in); // send them onto the output stream of the html element node.
          return _combined_in[0]; // relay ctrl signal
        } else if (_template_fn !== undefined) {
          const processed_html = _do_datalogic(_data_in, _template_fn);
          const runtimeElementRef = resolveRuntimeElementRef(_data_in);
          const interactionSpec = buildElementioInteractionSpec(runtimeElementRef);

          const node_output = formatElementFlowdata(
            {
              element: {
                nodeuuid: runtimeElementRef,
                leafnodeuuid: _stream_cache[ElemCacheKeyLUT.REFNODE],
                type: "html",
                componentdata: {
                  //etaTree: lambdactrl.gos.etaTree,
                  innerhtml: processed_html, //Array.isArray(data_in) ? data_in : [data_in],
                  callback: (iframe_msg) => {
                    const elementioPayload = resolveElementioMessagePayload(iframe_msg);
                    const elementioLabel = resolveElementioMessageLabel(
                      iframe_msg,
                      interactionSpec,
                    );
                    elementioIngress$.next(doBottle("elementio", elementioPayload, elementioLabel));
                  },
                  interactionSpec,
                  //margin: marginval ? marginval[0] : 1,
                  //fieldwidth: fieldwidthval ? fieldwidthval[0] : '25ch',
                  ..._stream_cache[ElemCacheKeyLUT.RTCONTEXT],
                },
              },
            },
            "screenio",
          );
          _outflow_data$.next(node_output);

          return _combined_in[0]; // relay ctrl signal
        }

        return undefined;
      }),
      filter((_) => _ !== undefined),
    );

    return { _stream: _outflow_data$, _control: { _stream: _ctrl_out$ } };
  };

  // put any static data postprocessing logic applied to all incident data,
  // to be flown on the outgoing edge stream.
  // data postprocessed and returned from this function will continue to flow in the data domain
  // of the current element node.
  const _datalogic_post = (data_in) => {
    //const recognizedLambdaConstants = ['lambda', 'onsave', 'gspot']; // lambda as in "lambda plane"
    //const curLambdaKeys = Object.keys(reduced_lambda_obj);
    //const validLambdaKeyList = recognizedLambdaConstants.filter(_ => curLambdaKeys.includes(_));

    //const textsource = 'lambda' in reduced_lambda_obj ? 'lambda' : 'dataflow'; // dataflow as in "dataflow plane"

    //const marginval = reduced_lambda_obj.margin ? Object.keys(reduced_lambda_obj.margin) : undefined;
    //const fieldwidthval = reduced_lambda_obj.fieldwidth ? Object.keys(reduced_lambda_obj.fieldwidth) : undefined;

    return data_in;
  };

  return {
    elementio$: elementioIngress$,
    elementioRefnodes: [_stream_cache[ElemCacheKeyLUT.REFNODE], stableRuntimeElementRef],
    leaflogic: _leaflogic,
    datalogic: {
      pre: _datalogic_pre,
      post: _datalogic_post,
    },
  };
};

const props = initElementInterface;

export { props, cachekeys };

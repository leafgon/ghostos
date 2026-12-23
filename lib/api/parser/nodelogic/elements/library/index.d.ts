export const LEAFELEMENT_ADAPTER_REGISTRY: Readonly<{
    mediaplayer: (_stream_cache: any) => {
        leaflogic: (input$objArr: any, controlflow$obj: any) => {
            _stream: import("rxjs").BehaviorSubject<{
                _bname: any;
                _content: any;
                _label: {};
            }>;
            _control: {
                _stream: import("rxjs").Observable<any>;
            };
        };
        datalogic: {
            pre: (data_in: any) => any;
            post: (data_in: any) => any;
        };
    };
    http: (_stream_cache: any) => {
        leaflogic: (input$objArr: any, controlflow$obj: any) => {
            _stream: import("rxjs").Observable<any>;
            _control: {
                _stream: import("rxjs").Observable<any>;
            };
        };
        datalogic: {
            pre: (data_in: any) => any;
            post: (data_in: any) => any;
        };
    };
    gnav: (_stream_cache: any) => {
        leaflogic: (input$objArr: any, controlflow$obj: any) => {
            _stream: import("rxjs").Subject<any>;
            _control: {
                _stream: any;
            };
        };
        datalogic: {
            pre: (_data_in: any) => any;
            post: (data_in: any) => any;
        };
    };
    popup: (_stream_cache: any) => {
        elementio$: import("rxjs").Subject<any>;
        leaflogic: (input$objArr: any, controlflow$obj: any) => {
            _stream: import("rxjs").Observable<any>;
            _control: {
                _stream: any;
            };
        };
        datalogic: {
            pre: (data_in: any) => any;
            post: (data_in: any) => any;
        };
    };
    image: (_stream_cache: any) => {
        leaflogic: (input$objArr: any, controlflow$obj: any) => {
            _stream: import("rxjs").Subject<any>;
            _control: {
                _stream: any;
            };
        };
        datalogic: {
            pre: (data_in: any) => any;
            post: (data_in: any) => any;
        };
    };
    editor: (_stream_cache: any) => {
        leaflogic: (input$objArr: any, controlflow$obj: any) => {
            _stream: import("rxjs").BehaviorSubject<{
                _bname: any;
                _content: any;
                _label: {};
            }>;
            _control: {
                _stream: any;
            };
        };
        datalogic: {
            pre: (data_in: any) => any;
            post: (data_in: any) => any;
        };
    };
    text: (_stream_cache: any) => {
        leaflogic: (input$objArr: any, controlflow$obj: any) => {
            _stream: import("rxjs").Subject<any>;
            _control: {
                _stream: any;
            };
        };
        datalogic: {
            pre: (data_in: any) => any;
            post: (data_in: any) => any;
        };
    };
    prompt: (_stream_cache: any) => {
        elementio$: import("rxjs").Subject<any>;
        leaflogic: (input$objArr: any, controlflow$obj: any) => {
            _stream: import("rxjs").Observable<any>;
            _control: {
                _stream: any;
            };
        };
        datalogic: {
            pre: (data_in: any) => any;
            post: (data_in: any) => any;
        };
    };
    mediainput: (_stream_cache: any) => {
        elementio$: import("rxjs").Subject<any>;
        leaflogic: (input$objArr: any, controlflow$obj: any) => {
            _stream: import("rxjs").Observable<any>;
            _control: {
                _stream: any;
            };
        };
        datalogic: {
            pre: (data_in: any) => any;
            post: (data_in: any) => any;
        };
    };
    midi: (_stream_cache: any) => {
        leaflogic: (input$objArr: any, controlflow$obj: any) => {
            _stream: import("rxjs").Subject<any>;
            _control: {
                _stream: any;
            };
        };
        datalogic: {
            pre: (data_in: any) => {
                _bname: any;
                _content: any;
                _label: {};
            };
            post: (data_in: any) => any;
        };
    };
    sound: (_stream_cache: any) => {
        leaflogic: (input$objArr: any, controlflow$obj: any) => {
            _stream: import("rxjs").Observable<undefined>;
            _control: {
                _stream: any;
            };
        };
        datalogic: {
            pre: (data_in: any) => any;
            post: (data_in: any) => any;
        };
    };
    html: (_stream_cache: any) => {
        elementio$: import("rxjs").Subject<any>;
        elementioRefnodes: any[];
        leaflogic: (input$objArr: any, controlflow$obj: any) => {
            _stream: import("rxjs").Subject<any>;
            _control: {
                _stream: any;
            };
        };
        datalogic: {
            pre: (data_in: any) => any;
            post: (data_in: any) => any;
        };
    };
    href: (_stream_cache: any) => {
        leaflogic: (input$objArr: any, controlflow$obj: any) => {
            _stream: import("rxjs").Observable<any>;
            _control: {
                _stream: any;
            };
        };
        datalogic: {
            pre: (data_in: any) => any;
        };
    };
    form: (_stream_cache: any) => {
        elementio$: import("rxjs").Subject<any>;
        leaflogic: (input$objArr: any, controlflow$obj: any) => {
            _stream: import("rxjs").Subject<any>;
            _control: {
                _stream: any;
            };
        };
        datalogic: {
            pre: (data_in: any) => any;
            post: (data_in: any) => any;
        };
    };
    directus: (_stream_cache: any) => {
        leaflogic: (input$objArr: any, controlflow$obj: any) => {
            _stream: import("rxjs").Observable<any>;
            _control: {
                _stream: import("rxjs").Observable<any>;
            };
        };
        datalogic: {
            pre: (data_in: any) => any;
            post: (data_in: any) => any;
        };
    };
    hermes: (_stream_cache: any) => {
        leaflogic: (input$objArr: any, controlflow$obj: any) => {
            _stream: import("rxjs").Observable<any>;
            _control: {
                _stream: import("rxjs").Observable<any>;
            };
        };
        datalogic: {
            pre: (data_in: any) => any;
            post: (data_in: any) => any;
        };
    };
    cortex: (_stream_cache: any) => {
        leaflogic: (input$objArr: any, controlflow$obj: any) => {
            _stream: import("rxjs").Observable<any>;
            _control: {
                _stream: import("rxjs").Observable<any>;
            };
        };
        datalogic: {
            pre: (data_in: any) => any;
            post: (data_in: any) => any;
        };
    };
    hippocampus: (streamCache: any) => {
        leaflogic: (input$objArr: any, controlflow$obj: any) => {
            _stream: import("rxjs").Observable<any>;
            _control: {
                _stream: any;
            };
        };
        datalogic: {
            pre: (dataIn: any) => any;
            post: (dataIn: any) => any;
        };
    };
    blob: (streamCache: any) => {
        leaflogic: (input$objArr: any, controlflow$obj: any) => {
            _stream: import("rxjs").Observable<any>;
            _control: {
                _stream: any;
            };
        };
        datalogic: {
            pre: (dataIn: any) => any;
            post: (dataIn: any) => any;
        };
    };
}>;
export function initStdElementProps(_cache: any, elementname: any): any;
export function formatElementFlowdata(data: any, datakey?: string, iselementio?: boolean): any;
export namespace ElemCacheKeyLUT {
    export let LAMBDA_OBJ: string;
    export let REFNODE: string;
    export let RTCONTEXT: string;
    export let CTRLIN: string;
    export let DATAIN: string;
    export let DOMAIN: string;
    export let APPID: string;
    export { _http_cachekeys as http };
    export { _href_cachekeys as href };
    export { _gnav_cachekeys as gnav };
    export { _prompt_cachekeys as prompt };
    export { _mediaplayer_cachekeys as mediaplayer };
    export { _sound_cachekeys as sound };
    export { _html_cachekeys as html };
    export { _hermes_cachekeys as hermes };
    export { _cortex_cachekeys as cortex };
}
export function listWiredLeafElementNames(): string[];
import { cachekeys as _http_cachekeys } from "./http.js";
import { cachekeys as _href_cachekeys } from "./href.js";
import { cachekeys as _gnav_cachekeys } from "./gnav.js";
import { cachekeys as _prompt_cachekeys } from "./prompt.js";
import { cachekeys as _mediaplayer_cachekeys } from "./mediaplayer.js";
import { cachekeys as _sound_cachekeys } from "./sound.js";
import { cachekeys as _html_cachekeys } from "./html.js";
import { cachekeys as _hermes_cachekeys } from "./hermes.js";
import { cachekeys as _cortex_cachekeys } from "./cortex.js";

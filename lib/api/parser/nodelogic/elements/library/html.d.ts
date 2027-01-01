export function props(_stream_cache: any): {
    elementio$: Subject<any>;
    elementioRefnodes: any[];
    leaflogic: (input$objArr: any, controlflow$obj: any) => {
        _stream: Subject<any>;
        _control: {
            _stream: any;
        };
    };
    datalogic: {
        pre: (data_in: any) => any;
        post: (data_in: any) => any;
    };
};
export namespace cachekeys {
    let TEMPLATE: string;
    let RUNTIME_ELEMENT_REF: string;
    let RUNTIME_INTERACTION_TOKENS: string;
}
import { Subject } from "rxjs";

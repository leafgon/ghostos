export namespace _leafsignal {
    function dataflow(lambdactrl: any): ({ refnode, nodelambda, contextuallambda }?: {}) => Promise<(_inputs: any, controlflow: any) => {
        _stream: Subject<any>;
        _control: any;
    }>;
}
export function parseSignalInterval(text: any): () => number;
import { Subject } from "rxjs";

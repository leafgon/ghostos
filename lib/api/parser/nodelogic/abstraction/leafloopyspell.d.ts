export namespace _leafloopyspell {
    function dataflow(lambdactrl: any): ({ refnode, refnodedata, nodelambda, contextuallambda }?: {}) => Promise<(input$Arr: any, controlflow$obj: any) => any>;
    function lambda(lambdactrl: any): ({ refnode, refnodedata, nodelambda, contextuallambda }?: {}) => Promise<{}>;
}
export function parseForeverLoopConfig(dict: any): any;
export function parseAwaitLoopTimeoutConfig(dict: any): any;
export function hasForeverTimedOut(loopStartedAtMs: any, foreverLoopConfig: any): boolean;
export function resolveLoopyPostOutput({ isBypass, hasStreamLabel, invokeOutput, loopydata_cache, idxcache, loopcount, }: {
    isBypass: any;
    hasStreamLabel: any;
    invokeOutput: any;
    loopydata_cache: any;
    idxcache: any;
    loopcount: any;
}): {
    outputData: any;
    loopydata_cache: any;
    idxcache: any;
};
export function resolveLoopyDefaultLambdaComponent({ nodelambda, etaTree }?: {}): {
    componentKey: string;
    componentMeta: any;
    componentMembers: any[];
} | undefined;
export function resolveLoopyDataflowInvocationRefnode({ loopyLambdaComponent, etaTree }?: {}): any;

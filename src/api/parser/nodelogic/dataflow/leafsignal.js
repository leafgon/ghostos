import { Observable, Subject } from "rxjs";
import { share } from "rxjs/operators";
import { etaReduceLambdaGraphs } from "../../eta.js";
import { doBottle } from "../datautils/bottling.js";

const parseSignalInterval = (text) => {
  const maxDelay = 2_147_483_647;
  if (typeof text !== "string") throw new Error("leafsignal requires an interval label");
  const fixed = /^([0-9]+(?:\.[0-9]+)?)s$/.exec(text.trim());
  if (fixed) {
    const seconds = Number(fixed[1]);
    if (seconds > 0 && seconds * 1000 <= maxDelay) return () => seconds * 1000;
  }
  const random = /^rand:([0-9]+(?:\.[0-9]+)?):([0-9]+(?:\.[0-9]+)?)$/.exec(text.trim());
  if (random) {
    const min = Number(random[1]);
    const max = Number(random[2]);
    if (min > 0 && max >= min && max * 1000 <= maxDelay) {
      return () => (min + Math.random() * (max - min)) * 1000;
    }
  }
  throw new Error(`Invalid leafsignal interval: ${text}`);
};

const _leafsignal = {
  dataflow:
    (lambdactrl) =>
    async ({ refnode, nodelambda, contextuallambda } = {}) => {
      const labels = await etaReduceLambdaGraphs({
        refnode,
        nodelambda,
        contextuallambda,
        etaTree: lambdactrl.gos.etaTree,
      });
      const labelKeys = Object.keys(labels).filter(
        (key) => key !== "_default" && key !== "_nodelut" && Object.keys(labels[key]).length === 0,
      );
      if (labelKeys.length !== 1) {
        throw new Error("leafsignal requires exactly one lambda-connected interval label");
      }
      const nextDelay = parseSignalInterval(labelKeys[0]);

      return (_inputs, controlflow) => {
        const data$ = new Subject();
        const control$ = new Observable((subscriber) => {
          let timeout;
          let sequence = 0;
          const schedule = () => {
            timeout = setTimeout(() => {
              data$.next(doBottle("signal", "signal"));
              subscriber.next({ _bname: "signal", _content: sequence++ });
              if (!subscriber.closed) schedule();
            }, nextDelay());
          };
          schedule();
          return () => clearTimeout(timeout);
        }).pipe(share());
        return { _stream: data$, _control: { ...controlflow, _stream: control$ } };
      };
    },
};

export { _leafsignal, parseSignalInterval };

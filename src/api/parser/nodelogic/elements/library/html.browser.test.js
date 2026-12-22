import { describe, expect, it } from "vitest";
import { ReplaySubject, firstValueFrom, of } from "rxjs";
import { delay, take, toArray } from "rxjs/operators";

import { driveDataflowByCtrlflow } from "../../../leaf.js";
import { doBottle } from "../../datautils/bottling.js";
import { ElemCacheKeyLUT, initStdElementProps } from "./index.js";

const TEST_REFNODE = "f1789497-0d4f-4d4e-bc70-296a9df56fa2";

const makeTemplateLambda = () => {
  return (_input$objArr, controlflow$obj) => {
    return {
      _stream: of("<section>{{topic}}</section>").pipe(delay(20)),
      _control: { _stream: controlflow$obj._stream },
    };
  };
};

const initHtmlFlow = () => {
  const streamCache = {
    [ElemCacheKeyLUT.LAMBDA_OBJ]: {
      _default: makeTemplateLambda(),
    },
    [ElemCacheKeyLUT.REFNODE]: TEST_REFNODE,
    [ElemCacheKeyLUT.RTCONTEXT]: {
      graphdomain: "breezyforest",
      graphappid: "tests",
      refnode: TEST_REFNODE,
      nodelambda: [],
      contextuallambda: [],
    },
  };

  const htmlProps = initStdElementProps(streamCache, "html");
  const datainput$ = new ReplaySubject(1);
  const ctrlinput$ = new ReplaySubject(1);

  const output$obj = driveDataflowByCtrlflow(
    { _stream: ctrlinput$, _config: {} },
    [{ _stream: datainput$ }],
    undefined,
    {
      codebase: "html.browser.test.js",
      refnode: TEST_REFNODE,
    },
    {
      leaflogic: htmlProps.leaflogic,
      datalogic: htmlProps.datalogic,
    },
  );

  return { output$obj, datainput$, ctrlinput$, htmlProps };
};

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const withTimeout = (promise, timeoutMs, message) =>
  Promise.race([
    promise,
    new Promise((_, reject) => setTimeout(() => reject(new Error(message)), timeoutMs)),
  ]);

describe("html leafelement", () => {
  it("emits on the first cold-start input while template parsing is still synchronizing", async () => {
    const { output$obj, datainput$, ctrlinput$ } = initHtmlFlow();
    const ctrlSub = output$obj._control._stream.subscribe(() => {});

    try {
      const outputsPromise = withTimeout(
        firstValueFrom(output$obj._stream.pipe(take(2), toArray())),
        1000,
        "expected two html outputs within 1s",
      );

      datainput$.next(doBottle("menu", { topic: "hero" }));
      ctrlinput$.next({ _bname: "accio", _content: "ctrl_accio" });
      await wait(80);

      datainput$.next(doBottle("menu", { topic: "cards" }));
      ctrlinput$.next({ _bname: "accio", _content: "ctrl_accio" });

      const outputs = await outputsPromise;
      expect(outputs).toHaveLength(2);
      expect(outputs[0]?._bname).toBe("screenio");
      expect(outputs[1]?._bname).toBe("screenio");
      expect(outputs[0]?._content?.element?.componentdata?.innerhtml).toContain("hero");
      expect(outputs[1]?._content?.element?.componentdata?.innerhtml).toContain("cards");
    } finally {
      ctrlSub.unsubscribe();
    }
  });

  it("emits elementio callback events after cold-start template sync", async () => {
    const { output$obj, datainput$, ctrlinput$ } = initHtmlFlow();
    const ctrlSub = output$obj._control._stream.subscribe(() => {});

    try {
      const outputs = [];
      output$obj._stream.subscribe((value) => {
        outputs.push(value);
      });

      datainput$.next(doBottle("menu", { topic: "hero" }));
      ctrlinput$.next({ _bname: "accio", _content: "ctrl_accio" });
      await wait(120);

      const callback = outputs[0]?._content?.element?.componentdata?.callback;
      expect(typeof callback).toBe("function");

      callback({
        _bname: "hero.pick",
        _content: { action: "pick-topic", topic: "intro" },
      });
      await wait(80);

      callback({
        _bname: "card.open",
        _content: { action: "open-card-a", topic: "card-a" },
      });
      await wait(80);

      expect(outputs).toHaveLength(3);
      expect(outputs[0]?._bname).toBe("screenio");
      expect(outputs[1]).toMatchObject({
        _bname: "elementio",
        _content: {
          _bname: "hero.pick",
        },
      });
      expect(outputs[2]).toMatchObject({
        _bname: "elementio",
        _content: {
          _bname: "card.open",
        },
      });
    } finally {
      ctrlSub.unsubscribe();
    }
  });

  it("buffers first elementio ingress emitted before template readiness and replays in order", async () => {
    const { output$obj, datainput$, ctrlinput$, htmlProps } = initHtmlFlow();
    const ctrlSub = output$obj._control._stream.subscribe(() => {});

    try {
      const outputs = [];
      output$obj._stream.subscribe((value) => {
        outputs.push(value);
      });

      datainput$.next(doBottle("menu", { topic: "hero" }));
      ctrlinput$.next({ _bname: "accio", _content: "ctrl_accio" });

      htmlProps.elementio$.next(doBottle("elementio", { action: "first" }));
      await wait(5);
      htmlProps.elementio$.next(doBottle("elementio", { action: "second" }));

      await wait(200);

      const elementioOutputs = outputs.filter((value) => value?._bname === "elementio");
      expect(outputs[0]?._bname).toBe("screenio");
      expect(elementioOutputs).toHaveLength(2);
      expect(elementioOutputs[0]?._content?.action).toBe("first");
      expect(elementioOutputs[1]?._content?.action).toBe("second");
    } finally {
      ctrlSub.unsubscribe();
    }
  });
});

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

const makeStreamCache = () => {
  return {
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
};

const initHtmlFlow = () => {
  const streamCache = makeStreamCache();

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
  it("reuses the same html runtime nodeuuid across repeated init calls with shared cache", async () => {
    const streamCache = makeStreamCache();

    const renderOnce = async (topic) => {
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

      const ctrlSub = output$obj._control._stream.subscribe(() => {});
      try {
        const firstOutputPromise = withTimeout(
          firstValueFrom(output$obj._stream.pipe(take(1))),
          1000,
          "expected html output within 1s",
        );

        datainput$.next(doBottle("menu", { topic }));
        ctrlinput$.next({ _bname: "accio", _content: "ctrl_accio" });

        return await firstOutputPromise;
      } finally {
        ctrlSub.unsubscribe();
      }
    };

    const firstOutput = await renderOnce("hero");
    const secondOutput = await renderOnce("cards");

    expect(firstOutput?._bname).toBe("screenio");
    expect(secondOutput?._bname).toBe("screenio");
    expect(firstOutput?._content?.element?.nodeuuid).toBeDefined();
    expect(secondOutput?._content?.element?.nodeuuid).toBe(
      firstOutput?._content?.element?.nodeuuid,
    );
  });

  it('supports inport option `:_html {:refpolicy "change"}` for per-render runtime nodeuuid', async () => {
    const { output$obj, datainput$, ctrlinput$ } = initHtmlFlow();
    const ctrlSub = output$obj._control._stream.subscribe(() => {});

    try {
      const outputsPromise = withTimeout(
        firstValueFrom(output$obj._stream.pipe(take(2), toArray())),
        1000,
        "expected two html outputs within 1s",
      );

      datainput$.next(
        doBottle("menu", {
          topic: "hero",
          ":_html": { ":refpolicy": "change" },
        }),
      );
      ctrlinput$.next({ _bname: "accio", _content: "ctrl_accio" });
      await wait(80);

      datainput$.next(
        doBottle("menu", {
          topic: "cards",
          ":_html": { ":refpolicy": "change" },
        }),
      );
      ctrlinput$.next({ _bname: "accio", _content: "ctrl_accio" });

      const outputs = await outputsPromise;
      const firstNodeuuid = outputs[0]?._content?.element?.nodeuuid;
      const secondNodeuuid = outputs[1]?._content?.element?.nodeuuid;

      expect(outputs[0]?._bname).toBe("screenio");
      expect(outputs[1]?._bname).toBe("screenio");
      expect(firstNodeuuid).toBeDefined();
      expect(secondNodeuuid).toBeDefined();
      expect(secondNodeuuid).not.toBe(firstNodeuuid);
    } finally {
      ctrlSub.unsubscribe();
    }
  });

  it('supports inport option `:_html {:refpolicy "stable"}` for stable runtime nodeuuid', async () => {
    const { output$obj, datainput$, ctrlinput$ } = initHtmlFlow();
    const ctrlSub = output$obj._control._stream.subscribe(() => {});

    try {
      const outputsPromise = withTimeout(
        firstValueFrom(output$obj._stream.pipe(take(2), toArray())),
        1000,
        "expected two html outputs within 1s",
      );

      datainput$.next(
        doBottle("menu", {
          topic: "hero",
          ":_html": { ":refpolicy": "stable" },
        }),
      );
      ctrlinput$.next({ _bname: "accio", _content: "ctrl_accio" });
      await wait(80);

      datainput$.next(
        doBottle("menu", {
          topic: "cards",
          ":_html": { ":refpolicy": "stable" },
        }),
      );
      ctrlinput$.next({ _bname: "accio", _content: "ctrl_accio" });

      const outputs = await outputsPromise;
      const firstNodeuuid = outputs[0]?._content?.element?.nodeuuid;
      const secondNodeuuid = outputs[1]?._content?.element?.nodeuuid;

      expect(outputs[0]?._bname).toBe("screenio");
      expect(outputs[1]?._bname).toBe("screenio");
      expect(firstNodeuuid).toBeDefined();
      expect(secondNodeuuid).toBe(firstNodeuuid);
    } finally {
      ctrlSub.unsubscribe();
    }
  });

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

      const interactionSpec = outputs[0]?._content?.element?.componentdata?.interactionSpec;
      expect(interactionSpec).toMatchObject({
        schemaVersion: "leaf-screenio-elementio-v1",
        mode: "descriptor",
        route: {
          targetRefnode: TEST_REFNODE,
          routeKey: TEST_REFNODE,
        },
        envelope: {
          bname: "elementio",
        },
      });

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
        _label: {
          refnode: TEST_REFNODE,
          routeKey: TEST_REFNODE,
        },
      });
      expect(outputs[2]).toMatchObject({
        _bname: "elementio",
        _content: {
          _bname: "card.open",
        },
        _label: {
          refnode: TEST_REFNODE,
          routeKey: TEST_REFNODE,
        },
      });
    } finally {
      ctrlSub.unsubscribe();
    }
  });

  it("normalizes descriptor-shaped iframe events through callback compatibility path", async () => {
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
      const interactionSpec = outputs[0]?._content?.element?.componentdata?.interactionSpec;
      expect(typeof callback).toBe("function");
      expect(interactionSpec).toBeDefined();

      const serializedInteractionSpec = JSON.parse(JSON.stringify(interactionSpec));
      expect(serializedInteractionSpec?.schemaVersion).toBe("leaf-screenio-elementio-v1");

      callback({
        kind: "leaf-elementio",
        payload: {
          action: "kick",
          topic: "hero",
        },
      });
      await wait(80);

      expect(outputs).toHaveLength(2);
      expect(outputs[1]).toMatchObject({
        _bname: "elementio",
        _content: {
          action: "kick",
          topic: "hero",
        },
        _label: {
          refnode: TEST_REFNODE,
          routeKey: TEST_REFNODE,
        },
      });
    } finally {
      ctrlSub.unsubscribe();
    }
  });

  it("normalizes descriptor payload when envelope uses bname", async () => {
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
        envelope: {
          bname: "elementio",
        },
        payload: {
          action: "kick",
          topic: "hero",
        },
      });
      await wait(80);

      expect(outputs).toHaveLength(2);
      expect(outputs[1]).toMatchObject({
        _bname: "elementio",
        _content: {
          action: "kick",
          topic: "hero",
        },
      });
    } finally {
      ctrlSub.unsubscribe();
    }
  });

  it("normalizes descriptor payload when envelope uses legacy _bname", async () => {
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
        envelope: {
          _bname: "elementio",
        },
        payload: {
          action: "kick",
          topic: "hero",
        },
      });
      await wait(80);

      expect(outputs).toHaveLength(2);
      expect(outputs[1]).toMatchObject({
        _bname: "elementio",
        _content: {
          action: "kick",
          topic: "hero",
        },
      });
    } finally {
      ctrlSub.unsubscribe();
    }
  });

  it("keeps descriptor route metadata stable when iframe label spoofing is attempted", async () => {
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
      const descriptorLabel =
        outputs[0]?._content?.element?.componentdata?.interactionSpec?.envelope?.label;
      expect(typeof callback).toBe("function");
      expect(descriptorLabel).toBeDefined();

      callback({
        kind: "leaf-elementio",
        payload: {
          action: "kick",
          topic: "hero",
        },
        _label: {
          source: "spoof-source",
          refnode: "spoof-refnode",
          routeKey: "spoof-route",
          nodeuuid: "spoof-nodeuuid",
          tag: "spoof-tag",
          passthrough: "ok",
        },
      });
      await wait(80);

      expect(outputs).toHaveLength(2);
      expect(outputs[1]).toMatchObject({
        _bname: "elementio",
        _content: {
          action: "kick",
          topic: "hero",
        },
        _label: {
          source: descriptorLabel.source,
          refnode: descriptorLabel.refnode,
          routeKey: descriptorLabel.routeKey,
          nodeuuid: descriptorLabel.nodeuuid,
          tag: descriptorLabel.tag,
          passthrough: "ok",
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

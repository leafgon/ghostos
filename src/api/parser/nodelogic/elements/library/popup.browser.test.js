import { describe, expect, it, vi } from "vitest";
import { ReplaySubject } from "rxjs";

import { driveDataflowByCtrlflow } from "../../../leaf.js";
import { doBottle } from "../../datautils/bottling.js";
import { ElemCacheKeyLUT, initStdElementProps } from "./index.js";

const TEST_REFNODE = "c2fd37fd-9775-43da-a6da-c7e870f6e813";

const wait = (ms) =>
  new Promise((resolve) => {
    setTimeout(resolve, ms);
  });

const initPopupFlow = () => {
  const streamCache = {
    [ElemCacheKeyLUT.LAMBDA_OBJ]: {},
    [ElemCacheKeyLUT.REFNODE]: TEST_REFNODE,
    [ElemCacheKeyLUT.RTCONTEXT]: {
      graphdomain: "breezyforest",
      graphappid: "tests",
      refnode: TEST_REFNODE,
      nodelambda: [],
      contextuallambda: [],
    },
  };

  const popupProps = initStdElementProps(streamCache, "popup");
  const datainput$ = new ReplaySubject(1);
  const ctrlinput$ = new ReplaySubject(1);

  const output$obj = driveDataflowByCtrlflow(
    { _stream: ctrlinput$, _config: {} },
    [{ _stream: datainput$ }],
    undefined,
    {
      codebase: "popup.browser.test.js",
      refnode: TEST_REFNODE,
    },
    {
      leaflogic: popupProps.leaflogic,
      datalogic: popupProps.datalogic,
    },
  );

  return { popupProps, output$obj, datainput$, ctrlinput$ };
};

describe("popup leafelement", () => {
  it("relays popup-routed elementio events into child callbacks when available", async () => {
    const childCallback = vi.fn();
    const { popupProps, output$obj, datainput$, ctrlinput$ } = initPopupFlow();
    const ctrlSub = output$obj._control._stream.subscribe(() => {});

    const outputs = [];
    output$obj._stream.subscribe((value) => {
      outputs.push(value);
    });

    try {
      datainput$.next(
        doBottle("screenio", {
          element: {
            nodeuuid: "child-html-node",
            type: "html",
            componentdata: {
              callback: childCallback,
            },
          },
        }),
      );
      ctrlinput$.next({ _bname: "accio", _content: "ctrl_accio" });
      await wait(40);

      popupProps.elementio$.next(
        doBottle("elementio", {
          _bname: "hero.pick",
          _content: { action: "pick-topic", topic: "intro" },
        }),
      );
      await wait(40);

      expect(childCallback).toHaveBeenCalledTimes(1);
      expect(childCallback).toHaveBeenCalledWith({
        _bname: "hero.pick",
        _content: { action: "pick-topic", topic: "intro" },
      });

      const directPopupElementioOutputs = outputs.filter(
        (value) => value?._bname === "elementio" && value?._content?.element !== "popup",
      );
      expect(directPopupElementioOutputs).toHaveLength(0);
    } finally {
      ctrlSub.unsubscribe();
    }
  });

  it("keeps popup lifecycle elementio events on the popup output stream", async () => {
    const childCallback = vi.fn();
    const { popupProps, output$obj, datainput$, ctrlinput$ } = initPopupFlow();
    const ctrlSub = output$obj._control._stream.subscribe(() => {});

    const outputs = [];
    output$obj._stream.subscribe((value) => {
      outputs.push(value);
    });

    try {
      datainput$.next(
        doBottle("screenio", {
          element: {
            nodeuuid: "child-html-node",
            type: "html",
            componentdata: {
              callback: childCallback,
            },
          },
        }),
      );
      ctrlinput$.next({ _bname: "accio", _content: "ctrl_accio" });
      await wait(40);

      popupProps.elementio$.next(
        doBottle("elementio", {
          element: "popup",
          nodeuuid: TEST_REFNODE,
        }),
      );
      await wait(40);

      expect(childCallback).not.toHaveBeenCalled();

      const popupLifecycleOutputs = outputs.filter(
        (value) => value?._bname === "elementio" && value?._content?.element === "popup",
      );
      expect(popupLifecycleOutputs).toHaveLength(1);
    } finally {
      ctrlSub.unsubscribe();
    }
  });
});

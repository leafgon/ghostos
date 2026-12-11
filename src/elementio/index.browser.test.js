import { describe, expect, it, vi } from "vitest";

import {
  ELEMENTIO_EVENT_TYPE,
  IFRAMEIO_EVENT_TYPE,
  createBridgeMessage,
  createElementIOBridge,
  installElementIOBridge,
} from "./index.js";

describe("elementio bridge", () => {
  it("creates bridge payloads with optional ids", () => {
    expect(createBridgeMessage({ type: ELEMENTIO_EVENT_TYPE, message: { ok: true } })).toEqual({
      type: ELEMENTIO_EVENT_TYPE,
      message: { ok: true },
    });

    expect(
      createBridgeMessage({
        type: IFRAMEIO_EVENT_TYPE,
        id: "iframe-123",
        message: "loaded",
      }),
    ).toEqual({
      type: IFRAMEIO_EVENT_TYPE,
      id: "iframe-123",
      message: "loaded",
    });
  });

  it("posts elementio and iframeio events to the target window", () => {
    const postMessage = vi.fn();
    const targetWindow = { postMessage };
    const bridge = createElementIOBridge({
      id: "iframe-test",
      targetWindow,
      targetOrigin: "https://leafgon.test",
    });

    expect(bridge.doelementio({ event: "click" })).toBe(true);
    expect(bridge.doiframeio("loaded")).toBe(true);

    expect(postMessage).toHaveBeenNthCalledWith(
      1,
      {
        type: ELEMENTIO_EVENT_TYPE,
        id: "iframe-test",
        message: { event: "click" },
      },
      "https://leafgon.test",
    );
    expect(postMessage).toHaveBeenNthCalledWith(
      2,
      {
        type: IFRAMEIO_EVENT_TYPE,
        id: "iframe-test",
        message: "loaded",
      },
      "https://leafgon.test",
    );
  });

  it("uses elementio as the default doscreenio channel and supports override", () => {
    const postMessage = vi.fn();
    const targetWindow = { postMessage };

    const defaultBridge = createElementIOBridge({
      id: "iframe-screen-default",
      targetWindow,
    });
    defaultBridge.doscreenio({ route: "default" });

    const customBridge = createElementIOBridge({
      id: "iframe-screen-custom",
      targetWindow,
      screenioEventType: "screenio",
    });
    customBridge.doscreenio({ route: "custom" });

    expect(postMessage).toHaveBeenNthCalledWith(
      1,
      {
        type: ELEMENTIO_EVENT_TYPE,
        id: "iframe-screen-default",
        message: { route: "default" },
      },
      "*",
    );
    expect(postMessage).toHaveBeenNthCalledWith(
      2,
      {
        type: "screenio",
        id: "iframe-screen-custom",
        message: { route: "custom" },
      },
      "*",
    );
  });

  it("installs global helpers onto the provided host object", () => {
    const postMessage = vi.fn();
    const host = { parent: { postMessage } };

    const bridge = installElementIOBridge({
      host,
      id: "iframe-install",
      targetOrigin: "https://leafgon.example",
    });

    expect(typeof host.doelementio).toBe("function");
    expect(typeof host.doiframeio).toBe("function");
    expect(typeof host.doscreenio).toBe("function");

    host.doelementio({ hello: "world" });
    host.doiframeio("loaded");

    expect(postMessage).toHaveBeenNthCalledWith(
      1,
      {
        type: ELEMENTIO_EVENT_TYPE,
        id: "iframe-install",
        message: { hello: "world" },
      },
      "https://leafgon.example",
    );
    expect(postMessage).toHaveBeenNthCalledWith(
      2,
      {
        type: IFRAMEIO_EVENT_TYPE,
        id: "iframe-install",
        message: "loaded",
      },
      "https://leafgon.example",
    );
    expect(bridge.id).toBe("iframe-install");
  });
});


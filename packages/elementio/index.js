const DEFAULT_TARGET_ORIGIN = "*";

const IFRAMEIO_EVENT_TYPE = "iframeio";
const ELEMENTIO_EVENT_TYPE = "elementio";
const SCREENIO_EVENT_TYPE = "screenio";
const DEFAULT_SCREENIO_EVENT_TYPE = ELEMENTIO_EVENT_TYPE;

const hasPostMessage = (candidate) =>
  Boolean(candidate) && typeof candidate.postMessage === "function";

const resolveTargetWindow = (targetWindow, host) => {
  if (hasPostMessage(targetWindow)) return targetWindow;
  if (hasPostMessage(host?.parent)) return host.parent;
  return null;
};

const normalizeBridgeId = (id) => {
  if (id === undefined || id === null || id === "") return undefined;
  return String(id);
};

const resolveBridgeId = (id, host) => {
  if (id !== undefined && id !== null && id !== "") return normalizeBridgeId(id);
  return normalizeBridgeId(host?.__leafIframeId ?? host?.__leafIframeID ?? host?.__leaf_bridge_id);
};

const createBridgeMessage = ({ type, id, message }) => {
  const payload = { type, message };
  const normalizedId = normalizeBridgeId(id);
  if (normalizedId !== undefined) payload.id = normalizedId;
  return payload;
};

const postBridgeMessage = ({ type, id, message, targetWindow, targetOrigin }) => {
  if (!hasPostMessage(targetWindow)) return false;
  targetWindow.postMessage(createBridgeMessage({ type, id, message }), targetOrigin);
  return true;
};

const createElementIOBridge = (options = {}) => {
  const host = options.host ?? globalThis;
  const defaultId = resolveBridgeId(options.id, host);
  const defaultTargetWindow = resolveTargetWindow(options.targetWindow, host);
  const defaultTargetOrigin = options.targetOrigin ?? DEFAULT_TARGET_ORIGIN;
  const defaultScreenioEventType =
    options.screenioEventType ??
    options.screenioType ??
    options.screenEventType ??
    DEFAULT_SCREENIO_EVENT_TYPE;

  const post = (type, message, overrides = {}) => {
    const targetWindow =
      overrides.targetWindow === undefined
        ? defaultTargetWindow
        : (resolveTargetWindow(overrides.targetWindow, host) ?? defaultTargetWindow);
    const targetOrigin = overrides.targetOrigin ?? defaultTargetOrigin;
    const id = resolveBridgeId(overrides.id, host) ?? defaultId;
    return postBridgeMessage({
      type,
      id,
      message,
      targetWindow,
      targetOrigin,
    });
  };

  return {
    id: defaultId,
    targetOrigin: defaultTargetOrigin,
    screenioEventType: defaultScreenioEventType,
    doiframeio: (message, overrides = {}) => post(IFRAMEIO_EVENT_TYPE, message, overrides),
    doelementio: (message, overrides = {}) => post(ELEMENTIO_EVENT_TYPE, message, overrides),
    doscreenio: (message, overrides = {}) => post(defaultScreenioEventType, message, overrides),
    postBridgeMessage: (type, message, overrides = {}) => post(type, message, overrides),
  };
};

const installElementIOBridge = (options = {}) => {
  const host = options.host ?? globalThis;
  const overwrite = options.overwrite ?? true;
  const names = {
    doiframeio: options.doiframeioName ?? "doiframeio",
    doelementio: options.doelementioName ?? "doelementio",
    doscreenio: options.doscreenioName ?? "doscreenio",
  };

  const bridge = createElementIOBridge({
    ...options,
    host,
  });

  const attach = (name, fn) => {
    if (typeof name !== "string" || name.length === 0) return;
    if (!overwrite && Object.hasOwn(host, name)) return;
    host[name] = fn;
  };

  attach(names.doiframeio, bridge.doiframeio);
  attach(names.doelementio, bridge.doelementio);
  attach(names.doscreenio, bridge.doscreenio);

  return bridge;
};

export {
  DEFAULT_TARGET_ORIGIN,
  IFRAMEIO_EVENT_TYPE,
  ELEMENTIO_EVENT_TYPE,
  SCREENIO_EVENT_TYPE,
  DEFAULT_SCREENIO_EVENT_TYPE,
  createBridgeMessage,
  postBridgeMessage,
  createElementIOBridge,
  installElementIOBridge,
};

export const DEFAULT_TARGET_ORIGIN: "*";
export const IFRAMEIO_EVENT_TYPE: "iframeio";
export const ELEMENTIO_EVENT_TYPE: "elementio";
export const SCREENIO_EVENT_TYPE: "screenio";
export const DEFAULT_SCREENIO_EVENT_TYPE: "elementio";

export interface BridgeMessageTarget {
  postMessage: (message: unknown, targetOrigin: string) => void;
}

export interface BridgeHost {
  parent?: BridgeMessageTarget | null;
  __leafIframeId?: string;
  __leafIframeID?: string;
  __leaf_bridge_id?: string;
  [key: string]: unknown;
}

export interface BridgePostOverrides {
  id?: string | null;
  targetWindow?: BridgeMessageTarget | null;
  targetOrigin?: string;
}

export interface CreateElementIOBridgeOptions extends BridgePostOverrides {
  host?: BridgeHost;
  screenioEventType?: string;
  screenioType?: string;
  screenEventType?: string;
}

export interface InstallElementIOBridgeOptions extends CreateElementIOBridgeOptions {
  overwrite?: boolean;
  doiframeioName?: string;
  doelementioName?: string;
  doscreenioName?: string;
}

export interface BridgeMessage {
  type: string;
  message: unknown;
  id?: string;
}

export interface ElementIOBridge {
  id?: string;
  targetOrigin: string;
  screenioEventType: string;
  doiframeio: (message: unknown, overrides?: BridgePostOverrides) => boolean;
  doelementio: (message: unknown, overrides?: BridgePostOverrides) => boolean;
  doscreenio: (message: unknown, overrides?: BridgePostOverrides) => boolean;
  postBridgeMessage: (
    type: string,
    message: unknown,
    overrides?: BridgePostOverrides,
  ) => boolean;
}

export function createBridgeMessage(input: {
  type: string;
  id?: string | null;
  message: unknown;
}): BridgeMessage;

export function postBridgeMessage(input: {
  type: string;
  id?: string | null;
  message: unknown;
  targetWindow?: BridgeMessageTarget | null;
  targetOrigin?: string;
}): boolean;

export function createElementIOBridge(options?: CreateElementIOBridgeOptions): ElementIOBridge;

export function installElementIOBridge(options?: InstallElementIOBridgeOptions): ElementIOBridge;

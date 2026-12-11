"use strict";

Object.defineProperty(exports, "__esModule", {
  value: true
});
exports.postBridgeMessage = exports.installElementIOBridge = exports.createElementIOBridge = exports.createBridgeMessage = exports.SCREENIO_EVENT_TYPE = exports.IFRAMEIO_EVENT_TYPE = exports.ELEMENTIO_EVENT_TYPE = exports.DEFAULT_TARGET_ORIGIN = exports.DEFAULT_SCREENIO_EVENT_TYPE = void 0;
function _typeof(o) { "@babel/helpers - typeof"; return _typeof = "function" == typeof Symbol && "symbol" == typeof Symbol.iterator ? function (o) { return typeof o; } : function (o) { return o && "function" == typeof Symbol && o.constructor === Symbol && o !== Symbol.prototype ? "symbol" : typeof o; }, _typeof(o); }
function ownKeys(e, r) { var t = Object.keys(e); if (Object.getOwnPropertySymbols) { var o = Object.getOwnPropertySymbols(e); r && (o = o.filter(function (r) { return Object.getOwnPropertyDescriptor(e, r).enumerable; })), t.push.apply(t, o); } return t; }
function _objectSpread(e) { for (var r = 1; r < arguments.length; r++) { var t = null != arguments[r] ? arguments[r] : {}; r % 2 ? ownKeys(Object(t), !0).forEach(function (r) { _defineProperty(e, r, t[r]); }) : Object.getOwnPropertyDescriptors ? Object.defineProperties(e, Object.getOwnPropertyDescriptors(t)) : ownKeys(Object(t)).forEach(function (r) { Object.defineProperty(e, r, Object.getOwnPropertyDescriptor(t, r)); }); } return e; }
function _defineProperty(e, r, t) { return (r = _toPropertyKey(r)) in e ? Object.defineProperty(e, r, { value: t, enumerable: !0, configurable: !0, writable: !0 }) : e[r] = t, e; }
function _toPropertyKey(t) { var i = _toPrimitive(t, "string"); return "symbol" == _typeof(i) ? i : i + ""; }
function _toPrimitive(t, r) { if ("object" != _typeof(t) || !t) return t; var e = t[Symbol.toPrimitive]; if (void 0 !== e) { var i = e.call(t, r || "default"); if ("object" != _typeof(i)) return i; throw new TypeError("@@toPrimitive must return a primitive value."); } return ("string" === r ? String : Number)(t); }
var DEFAULT_TARGET_ORIGIN = exports.DEFAULT_TARGET_ORIGIN = "*";
var IFRAMEIO_EVENT_TYPE = exports.IFRAMEIO_EVENT_TYPE = "iframeio";
var ELEMENTIO_EVENT_TYPE = exports.ELEMENTIO_EVENT_TYPE = "elementio";
var SCREENIO_EVENT_TYPE = exports.SCREENIO_EVENT_TYPE = "screenio";
var DEFAULT_SCREENIO_EVENT_TYPE = exports.DEFAULT_SCREENIO_EVENT_TYPE = ELEMENTIO_EVENT_TYPE;
var hasPostMessage = function hasPostMessage(candidate) {
  return Boolean(candidate) && typeof candidate.postMessage === "function";
};
var resolveTargetWindow = function resolveTargetWindow(targetWindow, host) {
  if (hasPostMessage(targetWindow)) return targetWindow;
  if (hasPostMessage(host === null || host === void 0 ? void 0 : host.parent)) return host.parent;
  return null;
};
var normalizeBridgeId = function normalizeBridgeId(id) {
  if (id === undefined || id === null || id === "") return undefined;
  return String(id);
};
var resolveBridgeId = function resolveBridgeId(id, host) {
  var _ref, _host$__leafIframeId;
  if (id !== undefined && id !== null && id !== "") return normalizeBridgeId(id);
  return normalizeBridgeId((_ref = (_host$__leafIframeId = host === null || host === void 0 ? void 0 : host.__leafIframeId) !== null && _host$__leafIframeId !== void 0 ? _host$__leafIframeId : host === null || host === void 0 ? void 0 : host.__leafIframeID) !== null && _ref !== void 0 ? _ref : host === null || host === void 0 ? void 0 : host.__leaf_bridge_id);
};
var createBridgeMessage = exports.createBridgeMessage = function createBridgeMessage(_ref2) {
  var type = _ref2.type,
    id = _ref2.id,
    message = _ref2.message;
  var payload = {
    type: type,
    message: message
  };
  var normalizedId = normalizeBridgeId(id);
  if (normalizedId !== undefined) payload.id = normalizedId;
  return payload;
};
var postBridgeMessage = exports.postBridgeMessage = function postBridgeMessage(_ref3) {
  var type = _ref3.type,
    id = _ref3.id,
    message = _ref3.message,
    targetWindow = _ref3.targetWindow,
    targetOrigin = _ref3.targetOrigin;
  if (!hasPostMessage(targetWindow)) return false;
  targetWindow.postMessage(createBridgeMessage({
    type: type,
    id: id,
    message: message
  }), targetOrigin);
  return true;
};
var createElementIOBridge = exports.createElementIOBridge = function createElementIOBridge() {
  var _options$host, _options$targetOrigin, _ref4, _ref5, _options$screenioEven;
  var options = arguments.length > 0 && arguments[0] !== undefined ? arguments[0] : {};
  var host = (_options$host = options.host) !== null && _options$host !== void 0 ? _options$host : globalThis;
  var defaultId = resolveBridgeId(options.id, host);
  var defaultTargetWindow = resolveTargetWindow(options.targetWindow, host);
  var defaultTargetOrigin = (_options$targetOrigin = options.targetOrigin) !== null && _options$targetOrigin !== void 0 ? _options$targetOrigin : DEFAULT_TARGET_ORIGIN;
  var defaultScreenioEventType = (_ref4 = (_ref5 = (_options$screenioEven = options.screenioEventType) !== null && _options$screenioEven !== void 0 ? _options$screenioEven : options.screenioType) !== null && _ref5 !== void 0 ? _ref5 : options.screenEventType) !== null && _ref4 !== void 0 ? _ref4 : DEFAULT_SCREENIO_EVENT_TYPE;
  var post = function post(type, message) {
    var _resolveTargetWindow, _overrides$targetOrig, _resolveBridgeId;
    var overrides = arguments.length > 2 && arguments[2] !== undefined ? arguments[2] : {};
    var targetWindow = overrides.targetWindow === undefined ? defaultTargetWindow : (_resolveTargetWindow = resolveTargetWindow(overrides.targetWindow, host)) !== null && _resolveTargetWindow !== void 0 ? _resolveTargetWindow : defaultTargetWindow;
    var targetOrigin = (_overrides$targetOrig = overrides.targetOrigin) !== null && _overrides$targetOrig !== void 0 ? _overrides$targetOrig : defaultTargetOrigin;
    var id = (_resolveBridgeId = resolveBridgeId(overrides.id, host)) !== null && _resolveBridgeId !== void 0 ? _resolveBridgeId : defaultId;
    return postBridgeMessage({
      type: type,
      id: id,
      message: message,
      targetWindow: targetWindow,
      targetOrigin: targetOrigin
    });
  };
  return {
    id: defaultId,
    targetOrigin: defaultTargetOrigin,
    screenioEventType: defaultScreenioEventType,
    doiframeio: function doiframeio(message) {
      var overrides = arguments.length > 1 && arguments[1] !== undefined ? arguments[1] : {};
      return post(IFRAMEIO_EVENT_TYPE, message, overrides);
    },
    doelementio: function doelementio(message) {
      var overrides = arguments.length > 1 && arguments[1] !== undefined ? arguments[1] : {};
      return post(ELEMENTIO_EVENT_TYPE, message, overrides);
    },
    doscreenio: function doscreenio(message) {
      var overrides = arguments.length > 1 && arguments[1] !== undefined ? arguments[1] : {};
      return post(defaultScreenioEventType, message, overrides);
    },
    postBridgeMessage: function postBridgeMessage(type, message) {
      var overrides = arguments.length > 2 && arguments[2] !== undefined ? arguments[2] : {};
      return post(type, message, overrides);
    }
  };
};
var installElementIOBridge = exports.installElementIOBridge = function installElementIOBridge() {
  var _options$host2, _options$overwrite, _options$doiframeioNa, _options$doelementioN, _options$doscreenioNa;
  var options = arguments.length > 0 && arguments[0] !== undefined ? arguments[0] : {};
  var host = (_options$host2 = options.host) !== null && _options$host2 !== void 0 ? _options$host2 : globalThis;
  var overwrite = (_options$overwrite = options.overwrite) !== null && _options$overwrite !== void 0 ? _options$overwrite : true;
  var names = {
    doiframeio: (_options$doiframeioNa = options.doiframeioName) !== null && _options$doiframeioNa !== void 0 ? _options$doiframeioNa : "doiframeio",
    doelementio: (_options$doelementioN = options.doelementioName) !== null && _options$doelementioN !== void 0 ? _options$doelementioN : "doelementio",
    doscreenio: (_options$doscreenioNa = options.doscreenioName) !== null && _options$doscreenioNa !== void 0 ? _options$doscreenioNa : "doscreenio"
  };
  var bridge = createElementIOBridge(_objectSpread(_objectSpread({}, options), {}, {
    host: host
  }));
  var attach = function attach(name, fn) {
    if (typeof name !== "string" || name.length === 0) return;
    if (!overwrite && Object.hasOwn(host, name)) return;
    host[name] = fn;
  };
  attach(names.doiframeio, bridge.doiframeio);
  attach(names.doelementio, bridge.doelementio);
  attach(names.doscreenio, bridge.doscreenio);
  return bridge;
};

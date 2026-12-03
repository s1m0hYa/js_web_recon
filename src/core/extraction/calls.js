import {combineAxios} from '../url/index.js';
import {member, sourceOfBinding} from './scope.js';
import {constant, option, property} from './values.js';

function name(node, index) {
  return index.path(node)?.replace(/^(?:window|self|globalThis)\./, '') || null;
}
const methodName = value => typeof value === 'string' && /^[A-Za-z]+$/.test(value) ? value.toUpperCase() : null;
const axiosMethods = new Set(['get','delete','head','options','post','put','patch','request']);

function library(node, index, packageName) {
  if (index.globalName(node) === packageName || name(node, index) === packageName) return true;
  const binding = node?.type === 'Identifier' && index.binding(node);
  return binding?.module === packageName && binding.imported === 'default' && !binding.changed;
}

function axiosClient(node, index) {
  if (library(node, index, 'axios')) return {config: null, modified: index.changes(node)?.size};
  const init = sourceOfBinding(node, index, true, true);
  if (init?.type === 'CallExpression' && member(init.callee) === 'create' && library(init.callee.object, index, 'axios')) {
    return {config: init.arguments[0], modified: index.changes(node)?.size || index.changes(init.callee.object)?.size};
  }
  return null;
}

function matchAxios(call, index, emit) {
  const fn = call.callee, args = call.arguments;
  const alias = member(fn);
  const direct = axiosClient(fn, index);
  const client = direct || (axiosMethods.has(alias) && axiosClient(fn.object, index));
  if (!client) return false;
  const configArg = args[0]?.type === 'ObjectExpression' || sourceOfBinding(args[0], index)?.type === 'ObjectExpression';
  const isConfig = (Boolean(direct) || alias === 'request') && configArg;
  const cfg = isConfig ? args[0] : args[['post','put','patch'].includes(alias) ? 2 : 1];
  const urlProp = isConfig ? property(cfg, 'url', index) : {node: args[0], known: true};
  const base = option(cfg, 'baseURL', index, option(client.config, 'baseURL', index, ''));
  const absolute = option(cfg, 'allowAbsoluteUrls', index, option(client.config, 'allowAbsoluteUrls', index, true));
  const method = !direct && alias !== 'request' ? alias : option(cfg, 'method', index, option(client.config, 'method', index, 'get'));
  const paramNode = urlProp.node || args[0];
  if (!paramNode) return true;
  const transform = path => {
    if (client.modified || !urlProp.known || typeof absolute !== 'boolean') return undefined;
    if (absolute && /^(?:[a-z][a-z\d+.\-]*:)?\/\//i.test(path)) return path;
    if (typeof base !== 'string') return undefined;
    return combineAxios(base, path, absolute);
  };
  emit(paramNode, {rule: 'axios-request', method: client.modified ? null : methodName(method), transform, reason: 'dynamic-axios-config',
    resolutionBase: base || undefined, call});
  return true;
}

function xhrReceiver(node, index) {
  const modified = index.changes(node);
  if (modified?.has('open') || modified?.has('*')) return false;
  const init = sourceOfBinding(node, index, false, true) || node;
  return init?.type === 'NewExpression' && name(init.callee, index) === 'XMLHttpRequest';
}

export function matchCall(node, index, emit) {
  const fn = node.callee, [first, second] = node.arguments;
  const path = name(fn, index), key = member(fn);
  if (!first) return;
  if (path === 'fetch' || (node.type === 'NewExpression' && path === 'Request')) {
    const input = sourceOfBinding(first, index) || first;
    const nestedRequest = input.type === 'NewExpression' && name(input.callee, index) === 'Request';
    const ref = nestedRequest ? input.arguments[0] : first;
    const fallback = nestedRequest ? option(input.arguments[1], 'method', index, 'get') :
      (typeof constant(first, index) === 'string' || isNewURL(input, index) ? 'get' : undefined);
    emit(ref, {rule: path === 'fetch' ? 'fetch' : 'request-constructor', method: methodName(option(second, 'method', index, fallback)), call: node});
  } else if (key === 'open' && second && xhrReceiver(fn.object, index)) {
    emit(second, {rule: 'xhr-open', method: methodName(constant(first, index)), call: node});
  } else if (path === 'navigator.sendBeacon') {
    emit(first, {rule: 'beacon', method: 'POST', call: node});
  } else if (node.type === 'NewExpression' && (path === 'WebSocket' || path === 'EventSource')) {
    emit(first, {rule: path === 'WebSocket' ? 'websocket' : 'event-source', method: path === 'EventSource' ? 'GET' : null, call: node});
  } else if (['location.assign','location.replace','document.location.assign','document.location.replace'].includes(path) ||
             ['window.open','self.open','globalThis.open'].includes(index.path(fn))) {
    emit(first, {kind: 'page', rule: 'window-navigation', call: node});
  } else if ((node.type === 'NewExpression' && (path === 'Worker' || path === 'SharedWorker')) || path === 'navigator.serviceWorker.register') {
    const rule = path === 'Worker' ? 'worker-script' : path === 'SharedWorker' ? 'shared-worker-script' : 'service-worker-script';
    emit(first, {kind: 'script', rule, call: node});
  } else if (!matchAxios(node, index, emit) && ['get','post','ajax'].includes(key)) {
    const owner = fn.object;
    if (!['$', 'jQuery'].includes(name(owner, index)) && !library(owner, index, 'jquery')) return;
    const isConfig = key === 'ajax' && (first.type === 'ObjectExpression' || sourceOfBinding(first, index)?.type === 'ObjectExpression');
    const config = isConfig ? first : second;
    const url = isConfig ? property(first, 'url', index).node : first;
    const method = key === 'ajax' ? option(config, 'method', index, option(config, 'type', index, 'get')) : key;
    if (url) emit(url, {rule: 'jquery-' + key, method: methodName(method), call: node});
  }
}

export function isNewURL(node, index) {
  return node?.type === 'NewExpression' && name(node.callee, index) === 'URL';
}

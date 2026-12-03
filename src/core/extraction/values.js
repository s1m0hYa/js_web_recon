import {sourceOfBinding} from './scope.js';

const maxText = 65536;
const bounded = value => typeof value === 'string' && value.length > maxText ? undefined : value;

/** Resolve only primitive literal expressions. No member getter or application code is invoked. */
export function constant(node, index, depth = 0) {
  if (!node || depth > 24) return undefined;
  const cache = index.values ??= new WeakMap();
  if (cache.has(node)) return cache.get(node);
  const value = evaluate(node, index, depth);
  cache.set(node, value);
  return value;
}

function evaluate(node, index, depth) {
  const read = child => constant(child, index, depth + 1);
  switch (node.type) {
    case 'Literal':
      return ['string','number','boolean'].includes(typeof node.value) ? bounded(node.value) : undefined;
    case 'Identifier': return read(sourceOfBinding(node, index));
    case 'TemplateLiteral': {
      let value = node.quasis[0].value.cooked;
      if (value === null) return undefined;
      for (let i = 0; i < node.expressions.length; i++) {
        const piece = read(node.expressions[i]);
        if (piece === undefined || node.quasis[i + 1].value.cooked === null) return undefined;
        value += String(piece) + node.quasis[i + 1].value.cooked;
        if (value.length > maxText) return undefined;
      }
      return bounded(value);
    }
    case 'BinaryExpression': {
      if (node.operator !== '+') return undefined;
      const left = read(node.left), right = read(node.right);
      if (left === undefined || right === undefined) return undefined;
      return bounded(left + right);
    }
    case 'ChainExpression': return read(node.expression);
    default: return undefined;
  }
}

/** A later unknown spread/computed property can override an earlier known setting. */
export function property(node, name, index, depth = 0) {
  if (!node) return {known: true, node: null};
  if (node.type === 'Identifier' && depth < 16) {
    const binding = sourceOfBinding(node, index);
    return binding ? property(binding, name, index, depth + 1) : {known: false};
  }
  if (node.type !== 'ObjectExpression' || depth > 16) return {known: false};
  let result = {known: true, node: null};
  for (const prop of node.properties) {
    if (prop.type === 'SpreadElement') {
      const spread = property(prop.argument, name, index, depth + 1);
      if (!spread.known || spread.node) result = spread;
      continue;
    }
    const key = prop.computed ? constant(prop.key, index) : prop.key.name ?? prop.key.value;
    if (key === undefined) result = {known: false};
    if (key === name) result = prop.kind === 'init' ? {known: true, node: prop.value} : {known: false};
  }
  return result;
}

export function option(node, name, index, fallback) {
  const entry = property(node, name, index);
  if (!entry.known) return undefined;
  return entry.node ? constant(entry.node, index) : fallback;
}

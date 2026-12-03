function children(node) {
  const result = [];
  for (const value of Object.values(node)) {
    if (Array.isArray(value)) {
      for (const child of value) if (child?.type) result.push(child);
    } else if (value?.type) result.push(value);
  }
  return result;
}

function patternNames(node) {
  if (!node) return [];
  switch (node.type) {
    case 'Identifier': return [node.name];
    case 'RestElement': return patternNames(node.argument);
    case 'AssignmentPattern': return patternNames(node.left);
    case 'ArrayPattern': return node.elements.flatMap(patternNames);
    case 'ObjectPattern': return node.properties.flatMap(p => patternNames(p.value || p.argument));
    default: return [];
  }
}

function bind(scope, pattern, info = {}) {
  for (const name of patternNames(pattern)) {
    if (scope.names.has(name)) scope.names.set(name, {changed: true});
    else scope.names.set(name, {...info});
  }
}

export function member(node) {
  if (node?.type !== 'MemberExpression') return null;
  if (!node.computed) return node.property.name;
  return node.property.type === 'Literal' ? node.property.value : null;
}

export function lexicalIndex(tree) {
  const root = {names: new Map(), parent: null, functionScope: true};
  const scopes = new WeakMap(), nodes = [], writes = [];
  function binding(node) {
    for (let scope = scopes.get(node); scope; scope = scope.parent) {
      if (scope.names.has(node.name)) return scope.names.get(node.name);
    }
    return null;
  }
  function visit(node, parentScope) {
    let scope = parentScope;
    const fn = ['FunctionDeclaration', 'FunctionExpression', 'ArrowFunctionExpression'].includes(node.type);
    if (node.type === 'FunctionDeclaration' || node.type === 'ClassDeclaration') bind(scope, node.id);
    if (fn || ['BlockStatement','CatchClause','ForStatement','ForOfStatement','ForInStatement','SwitchStatement','ClassExpression'].includes(node.type)) {
      scope = {names: new Map(), parent: parentScope, functionScope: fn};
    }
    if (fn) {
      if (node.id) bind(scope, node.id);
      for (const param of node.params) bind(scope, param);
    } else if (node.type === 'CatchClause') bind(scope, node.param);
    else if (node.type === 'ClassExpression') bind(scope, node.id);
    else if (node.type === 'VariableDeclaration') {
      let owner = scope;
      if (node.kind === 'var') while (!owner.functionScope) owner = owner.parent;
      for (const {id, init} of node.declarations) {
        bind(owner, id, {kind: node.kind, init: id.type === 'Identifier' ? init : null});
      }
    } else if (node.type === 'ImportDeclaration') {
      for (const spec of node.specifiers) {
        bind(scope, spec.local, {module: node.source.value, imported: spec.imported?.name || (spec.type === 'ImportDefaultSpecifier' ? 'default' : '*')});
      }
    }
    scopes.set(node, scope);
    nodes.push(node);
    if (node.type === 'AssignmentExpression' || node.type === 'UpdateExpression') writes.push(node.left || node.argument);
    if (node.type === 'ForOfStatement' || node.type === 'ForInStatement') writes.push(node.left);
    for (const child of children(node)) visit(child, scope);
  }
  visit(tree, root);
  const changedGlobals = new Set(), globalProperties = new Map();
  function mark(node, property = '') {
    if (!node) return;
    if (node.type === 'MemberExpression') return mark(node.object, member(node) || '*');
    if (node.type === 'Identifier') {
      const value = binding(node);
      if (value && property) (value.propertiesChanged ??= new Set()).add(property);
      else if (value) value.changed = true;
      else if (!property) changedGlobals.add(node.name);
      else {
        if (!globalProperties.has(node.name)) globalProperties.set(node.name, new Set());
        globalProperties.get(node.name).add(property);
      }
    } else if (node.type.endsWith('Pattern') || node.type === 'RestElement') {
      for (const child of children(node)) mark(child);
    } else if (node.type === 'Property') mark(node.value);
  }
  for (const node of writes) mark(node);
  // An interceptor can alter even a literal request config. Keep that result unresolved.
  for (const node of nodes) {
    const interceptors = node.callee?.object?.object;
    if (node.type === 'CallExpression' && member(node.callee) === 'use' && member(interceptors) === 'interceptors') mark(interceptors);
  }
  const globalName = node => node?.type === 'Identifier' && !binding(node) && !changedGlobals.has(node.name) ? node.name : null;
  const path = node => {
    if (node?.type === 'ChainExpression') return path(node.expression);
    if (node?.type === 'Identifier') return globalName(node);
    const prop = member(node);
    if (typeof prop !== 'string') return null;
    const prefix = path(node.object);
    if (['window','self','globalThis'].includes(prefix) && globalProperties.get(prefix)?.has(prop)) return null;
    return prefix ? prefix + '.' + prop : null;
  };
  function changes(node) {
    if (node?.type === 'Identifier') return binding(node)?.propertiesChanged || globalProperties.get(node.name);
    return null;
  }
  return {nodes, binding, globalName, path, changes};
}

export function sourceOfBinding(node, index, immutableOnly = true, allowPropertyChanges = false) {
  if (node?.type !== 'Identifier') return null;
  const b = index.binding(node);
  if (!b?.init || b.changed || (b.propertiesChanged && !allowPropertyChanges) || (immutableOnly && b.kind !== 'const') || b.init.end > node.start) return null;
  return b.init;
}

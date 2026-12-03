import {parse, tokenizer} from 'acorn';
import {resolveReference, isBareSpecifier} from '../url/index.js';
import {lexicalIndex, member, sourceOfBinding} from './scope.js';
import {constant} from './values.js';
import {isNewURL, matchCall} from './calls.js';

const stringCandidate = value => typeof value === 'string' && value.length <= 4096 &&
  /^(?:https?:\/\/[^/\s]+|\/[^/\s]|\.\.?\/[^\s])/.test(value) && !/[\s<>{}]/.test(value);
const htmlLocation = /^(?:(?:window|self|globalThis|document)\.)?location(?:\.href)?$/;

function importMeta(node) {
  return member(node) === 'url' && node.object.type === 'MetaProperty' &&
    node.object.meta.name === 'import' && node.object.property.name === 'meta';
}

function literalText(node, source) {
  const text = source.slice(node.start, node.end);
  return node.type === 'Literal' && typeof node.value === 'string' ? text.slice(1, -1) : text;
}

/** AST and fallback results are references, never observations. Input text is never evaluated. */
export function extractJS(source, {documentBase, resourceUrl = null, isModule = false, maxCandidates = 5000} = {}) {
  const findings = [], issues = [], comments = [], omitted = [], usedURLs = new WeakSet();
  const max = Number.isFinite(maxCandidates) ? Math.max(0, maxCandidates) : 5000;
  let index, truncated = false;
  const moduleBase = resourceUrl || documentBase;
  const options = {ecmaVersion: 'latest', sourceType: isModule ? 'module' : 'script',
    allowReturnOutsideFunction: true, locations: true, onComment: (block, text, start, end, startLoc) => {
      const match = /^\s*[#@]\s*sourceMappingURL\s*=\s*(\S+)\s*$/.exec(text);
      if (match && !/^data:/i.test(match[1]) && comments.length < max) comments.push({value: match[1], start, end, startLoc});
    }};

  function emit(node, {kind = 'endpoint', rule, method = null, call = node, transform, resolutionBase,
                      moduleSpecifier = false, reason = 'dynamic-expression', low = false} = {}) {
    if (!node) return;
    if (findings.length >= max) { truncated = true; return; }
    if (!low) omitted.push([call.start, call.end]);
    const raw = literalText(node, source);
    const expr = index && (sourceOfBinding(node, index) || node);
    let value = index ? constant(node, index) : node.value;
    let base = moduleSpecifier ? moduleBase : documentBase;
    if (expr && isNewURL(expr, index)) {
      usedURLs.add(expr);
      const [relative, basis] = expr.arguments;
      value = constant(relative, index);
      base = importMeta(basis) && isModule ? moduleBase : constant(basis, index);
      if (basis && typeof base !== 'string') { value = undefined; reason = 'unknown-explicit-base'; }
    }
    let address = {baseUrl: base || null, resolvedUrl: null, requestUrl: null, resolution: 'unresolved', reason};
    if (typeof value === 'string') {
      if (moduleSpecifier && isBareSpecifier(value)) address.reason = 'bare-module-specifier';
      else {
        const path = transform ? transform(value) : value;
        if (typeof path === 'string') {
          address = resolveReference(path, base);
          if (resolutionBase && path !== value) address.baseUrl = resolveReference(resolutionBase, documentBase).resolvedUrl;
          if (rule === 'websocket' && address.resolvedUrl) {
            address = {...address, resolvedUrl: address.resolvedUrl.replace(/^http/i,'ws'),
              requestUrl: address.requestUrl?.replace(/^http/i,'ws') ?? null};
          }
        }
      }
    }
    const {line, column} = node.loc.start;
    findings.push({kind, raw, value: typeof value === 'string' ? value : null,
      ...address, template: address.resolution === 'unresolved' ? raw : null,
      locator: {line, column, offset: node.start}, rule, method,
      snippet: source.slice(node.start, Math.min(node.end, node.start + 220)),
      confidence: low ? 'low' : 'high', sourceKind: low ? 'string' : 'syntax'});
  }

  try {
    const tree = parse(source, options);
    index = lexicalIndex(tree);
    for (const node of index.nodes) {
      if (findings.length >= max) { truncated = true; break; }
      switch (node.type) {
        case 'CallExpression':
        case 'NewExpression':
          matchCall(node, index, emit);
          if (isNewURL(node, index) && !usedURLs.has(node)) emit(node, {rule:'new-url'});
          break;
        case 'ImportDeclaration':
        case 'ExportAllDeclaration':
        case 'ExportNamedDeclaration':
        case 'ImportExpression':
          if (node.source) emit(node.source, {kind:'script', rule: node.type.startsWith('Export') ? 'module-export' : 'module-import',
            moduleSpecifier:true, call:node.source});
          break;
        case 'AssignmentExpression':
          if (node.operator === '=' && htmlLocation.test(index.path(node.left) || '')) {
            emit(node.right, {kind:'page', rule:'location-assignment'});
          }
          break;
        case 'ObjectExpression': {
          const props = node.properties.filter(p => p.type === 'Property' && !p.computed);
          const key = prop => prop.key.name ?? prop.key.value;
          const path = props.find(p => key(p) === 'path');
          if (path && props.some(p => ['component','element','children','loadComponent','Component'].includes(key(p)))) {
            emit(path.value, {kind:'route', rule:'route-declaration'});
          }
          break;
        }
      }
    }
    // Exclude consumed call arguments (including options/bodies) from the low-confidence pass.
    omitted.sort((a,b) => a[0] - b[0]);
    let cursor = 0, end = -1;
    for (const node of index.nodes) {
      if (node.type !== 'Literal' || !stringCandidate(node.value)) continue;
      while (cursor < omitted.length && omitted[cursor][0] <= node.start) end = Math.max(end, omitted[cursor++][1]);
      if (node.start >= end) emit(node, {rule:'url-string', low:true});
    }
  } catch (error) {
    issues.push({code:'js-parse-incomplete', message:String(error.message || error).slice(0,240)});
    // Tokenization skips comments, and keeps only complete string tokens before a syntax error.
    index = null;
    try {
      for (const token of tokenizer(source, {...options, onComment: undefined})) {
        if (findings.length >= max) { truncated = true; break; }
        if (token.type.label === 'string' && stringCandidate(token.value)) emit({...token, type:'Literal'}, {rule:'token-string', low:true});
      }
    } catch { /* The parse issue above also covers the unreadable tail. */ }
  }
  for (const c of comments) {
    if (findings.length >= max) {truncated = true; break;}
    findings.push({kind:'sourceMap', raw:c.value, value:c.value, ...resolveReference(c.value, moduleBase), template:null,
      rule:'source-map-comment', method:null, confidence:'high', sourceKind:'syntax',
      locator:{line:c.startLoc.line, column:c.startLoc.column, offset:c.start}, snippet:source.slice(c.start, Math.min(c.end,c.start+220))});
  }
  if (truncated) issues.push({code:'js-candidate-limit', message:'JS 자료의 참조 수 상한에 도달했다.'});
  return {findings, issues};
}

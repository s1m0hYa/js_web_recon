import {parse} from 'parse5';

const targetAttrs = new Set(['src', 'href', 'action', 'formaction', 'method', 'formmethod', 'rel', 'as', 'type', 'name', 'content', 'data-url', 'data-api', 'data-endpoint', 'data-href']);
const controls = new Set(['input', 'select', 'textarea', 'button']);
const relevant = new Set(['a','area','form','button','input','script','link','iframe','meta']);

function selector(tag, id, path) {
  return id && id.length < 120 && globalThis.CSS?.escape ? tag + '#' + CSS.escape(id) : path;
}
function subtreePath(element) {
  const parts = [];
  for (let current = element; current?.localName; current = current.parentElement) {
    const tag = current.localName;
    let index = 1;
    for (let n = current.previousElementSibling; n; n = n.previousElementSibling) index++;
    parts.unshift(tag + ':nth-child(' + index + ')');
  }
  return parts.join(' > ');
}
function allowAttr(name) { return targetAttrs.has(name) || /^on[a-z]+$/.test(name); }
function formNames(elements) {
  const result = new Set();
  for (const node of elements) {
    const name = node.getAttribute?.('name') ?? node.attrs?.find(a => a.name === 'name')?.value;
    if (typeof name === 'string' && name) result.add(name.slice(0, 160));
    if (result.size >= 100) break;
  }
  return [...result];
}

export function walkLive(session, root, context) {
  const start = root.nodeType === 1 ? [root] : Array.from(root.children || []);
  const stack = start.reverse().map(node => ({node, path: subtreePath(node)}));
  while (stack.length && session.checkTime()) {
    if (!session.takeDomNode()) break;
    const {node, path} = stack.pop();
    const tag = node.localName;
    if (!tag || node.hasAttribute('data-wem-export')) continue;
    const actualPath = selector(tag, node.id, path);
    const attrList = node.getAttributeNames();
    if (relevant.has(tag) || attrList.some(n => n.startsWith('data-') || /^on[a-z]+$/.test(n))) {
      const attrs = Object.create(null);
      for (const name of attrList) {
        if (name === 'content' && (tag !== 'meta' || node.getAttribute('name')?.toLowerCase() !== 'generator')) continue;
        if (allowAttr(name)) attrs[name] = node.getAttribute(name);
      }
      const locator = {selector: actualPath};
      if (actualPath !== path) locator.domPath = path;
      if (context.shadowHostSelector) locator.shadowHostSelector = context.shadowHostSelector;
      session.element({
        tag, attrs, text: () => node.textContent || '', position: () => locator,
        fields: () => formNames(node.elements || []),
        absolute: attr => {
          if (!['href','src','action','formaction'].includes(attr)) return null;
          const prop = attr === 'formaction' ? 'formAction' : attr;
          const value = node[prop];
          return typeof value === 'string' ? value : null;
        },
      }, context);
    }
    if (tag === 'iframe' && context.frameDepth < session.options.maxFrameDepth) {
      try {
        const doc = node.contentDocument;
        const inherited = doc && ['about:blank','about:srcdoc'].includes(doc.URL);
        const parentOrigin = context.doc.defaultView.origin || new URL(context.page.url).origin;
        if (doc?.documentElement && (inherited || new URL(doc.URL).origin === parentOrigin)) {
          const locator = {selector: path};
          if (context.shadowHostSelector) locator.shadowHostSelector = context.shadowHostSelector;
          session.attachDocument(doc, context.frameDepth + 1, {parentPage: context.page, locator, raw: node.getAttribute('src')});
        }
        else session.ledger.issue('inaccessible-frame', 'frame 문서가 공개되지 않았다.', {contextPageId: context.page.id});
      } catch { session.ledger.issue('inaccessible-frame', 'frame 문서가 공개되지 않았다.', {contextPageId: context.page.id}); }
    }
    if (node.shadowRoot && (context.shadowDepth || 0) < session.options.maxShadowDepth) {
      const shadowHostSelector = context.shadowHostSelector ? context.shadowHostSelector + ' / ' + path : path;
      const next = {...context, shadowHostSelector, shadowDepth: (context.shadowDepth || 0) + 1};
      session.observeRoot(node.shadowRoot, next);
      walkLive(session, node.shadowRoot, next);
    } else if (node.shadowRoot) session.ledger.issue('shadow-depth-limit', 'open shadow root 깊이 상한에 도달했다.', {contextPageId: context.page.id});
    const children = node.children;
    const available = Math.max(0, session.options.maxDomNodes - session.ledger.counts.domNodes);
    // The first child is visited first. Bound both visits and the pending stack for wide inputs.
    const count = Math.min(children.length, Math.max(0, available - stack.length));
    if (count < children.length) session.ledger.issue('dom-limit', 'DOM 노드 상한으로 일부 요소를 생략했다.');
    for (let i = count - 1; i >= 0; i--) {
      const child = children[i];
      stack.push({node: child, path: path + ' > ' + child.localName + ':nth-child(' + (i + 1) + ')'});
    }
  }
}

function* htmlElements(root) {
  const stack = [root];
  while (stack.length) {
    const node = stack.pop();
    if (node.tagName) yield node;
    const children = node.childNodes || [];
    for (let i = children.length - 1; i >= 0; i--) stack.push(children[i]);
  }
}

export function walkHTML(session, source, context) {
  // parse5 is a pure tree builder. None of the parsed nodes enters a browser Document.
  const tree = parse(source, {sourceCodeLocationInfo: true, scriptingEnabled: true});
  let base = context.page.url;
  let scanned = 0;
  for (const node of htmlElements(tree)) {
    if (++scanned > session.options.maxDomNodes || !session.checkTime()) break;
    if (node.tagName !== 'base') continue;
    const href = node.attrs.find(a => a.name === 'href');
    if (!href) continue;
    try {
      const candidate = new URL(href.value, context.page.url);
      if (!['http:', 'https:'].includes(candidate.protocol)) continue;
      base = candidate.href;
      break;
    } catch { /* Try the next valid base. */ }
  }
  context.page.baseUrl = base;
  const next = {...context, baseUrl: base};
  for (const node of htmlElements(tree)) {
    if (!session.checkTime() || !session.takeDomNode()) break;
    const tag = node.tagName;
    const attrs = Object.create(null);
    for (const {name, value} of node.attrs) if (allowAttr(name)) attrs[name] = value;
    const loc = node.sourceCodeLocation;
    if (!loc) continue; // The parser can synthesize anonymous html/head/body elements.
    session.element({
      tag, attrs, text: () => node.childNodes.map(n => n.value || '').join(''),
      position: name => {
        const at = loc.attrs?.[name] || loc;
        return {line: at.startLine, column: at.startCol - 1, offset: at.startOffset};
      },
      attributeSource: name => {
        const at = loc.attrs?.[name];
        return at ? source.slice(at.startOffset, Math.min(at.endOffset, at.startOffset + 180)) : null;
      },
      fields: () => formNames((function* () { for (const el of htmlElements(node)) if (controls.has(el.tagName)) yield el; })()),
      absolute: () => null,
    }, next);
  }
}

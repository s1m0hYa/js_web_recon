import {resolveReference} from '../../core/url/index.js';

const isWeb = url => typeof url === 'string' && /^(?:https?|file):/i.test(url);
const clip = value => typeof value === 'string' ? value.slice(0, 180) : null;

export function collectElement(session, el, context) {
  const {tag, attrs} = el;
  const base = context.baseUrl;
  const {page, resource} = context;
  const dom = (attr, rule, extra = {}) => {
    const source = el.attributeSource?.(attr);
    return {
      kind: 'dom', actor: 'unknown', contextPageId: page.id, resourceId: resource?.id ?? null, rule,
      raw: attrs[attr] ?? null, locator: el.position(attr), attribute: attr || null, propertyUrl: el.absolute(attr),
      snippet: source ?? clip(attrs[attr]), snippetKind: source == null ? 'dom-attribute-value' : 'html-source', ...extra,
    };
  };
  const reference = (attr, kind, rule, extra = {}) => {
    const raw = attrs[attr];
    if (typeof raw !== 'string') return;
    if (raw.length > session.options.maxResponseBytes) {
      session.ledger.issue('attribute-size-limit', '속성의 길이가 자료 상한을 넘었다.', {contextPageId: page.id});
      return;
    }
    if (/^\s*(?:javascript|data|blob|mailto|tel):/i.test(raw)) return;
    const address = resolveReference(raw, base);
    if (!address.resolvedUrl || !isWeb(address.resolvedUrl)) {
      if (address.resolvedUrl) return;
      const unresolved = session.ledger.endpoint({...address, raw, rule, kind}, page, JSON.stringify(el.position(attr)));
      const relation = kind === 'page' ? 'links_to' : kind === 'script' ? 'references_script' : 'references_endpoint';
      session.ledger.fact(relation, page, unresolved, dom(attr, rule, {...extra, resolution: address.resolution}), true);
      return;
    }
    if (kind === 'script') {
      const script = session.ledger.resource('script', address.resolvedUrl, null, 'reference', {requestUrl: address.requestUrl});
      session.ledger.fact('references_script', page, script, dom(attr, rule), true);
      if (script) session.queue.add('script', address.requestUrl, page, script, context.depth, 0, extra.isModule);
    } else if (kind === 'page') {
      const fragment = !!new URL(address.resolvedUrl).hash;
      const target = session.ledger.page(address.resolvedUrl, fragment ? 'fragment' : 'discovered');
      const route = raw.trim().startsWith('#');
      session.ledger.fact(route ? 'has_route' : 'links_to', page, target, dom(attr, rule), true);
      if (target && !route && tag !== 'iframe') session.queue.add('document', address.requestUrl, page, null, context.depth + 1, 0, false);
    } else {
      const target = session.ledger.endpoint({...address, raw, rule}, page, JSON.stringify(el.position(attr)));
      session.ledger.fact('references_endpoint', page, target, dom(attr, rule, extra), true);
    }
  };
  if (tag === 'a' || tag === 'area') reference('href', 'page', tag + '-href');
  if (tag === 'iframe') reference('src', 'page', 'iframe-src');
  if (tag === 'form') reference('action', 'endpoint', 'form-action', {method: attrs.method?.toUpperCase() || null, fieldNames: el.fields(), serverRequired: null});
  if (tag === 'button' || tag === 'input') reference('formaction', 'endpoint', 'control-formaction', {method: attrs.formmethod?.toUpperCase() || null});
  if (tag === 'link') {
    const rel = (attrs.rel || '').toLowerCase().split(/\s+/);
    if (rel.includes('modulepreload') || (rel.includes('preload') && attrs.as?.toLowerCase() === 'script')) {
      reference('href', 'script', 'link-script', {isModule: rel.includes('modulepreload')});
    }
  }
  if (tag === 'script') {
    const type = (attrs.type || '').toLowerCase().trim();
    if (!type || type === 'module' || /(?:java|ecma)script/.test(type)) {
      if ('src' in attrs) reference('src', 'script', 'script-src', {isModule: type === 'module'});
      else session.inline(el.text(), el.position(''), context, 'inline-script', type === 'module');
    }
  }
  for (const name of Object.keys(attrs)) {
    if (['data-url','data-api','data-endpoint','data-href'].includes(name)) reference(name, 'endpoint', 'data-attribute');
    if (/^on[a-z]+$/.test(name)) session.inline(attrs[name], el.position(name), context, name, false);
  }
  if (tag === 'meta' && attrs.name?.toLowerCase() === 'generator' && attrs.content) {
    const clue = session.ledger.fact(null, null, null, dom('content', 'meta-generator', {raw: clip(attrs.content), confidence: 'medium'}), true);
    if (clue) session.ledger.site(page.url).technologies.push({role: 'generator', value: clip(attrs.content), status: 'declared', evidenceIds: [clue.id]});
  }
}

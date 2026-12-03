import {extractJS} from '../core/extraction/index.js';
import {resolveReference} from '../core/url/index.js';
import {Ledger} from './model.js';
import {ReadQueue} from './crawl/queue.js';
import {walkHTML, walkLive} from './dom/read.js';
import {collectElement} from './dom/collect.js';
import {installHooks} from './runtime/hooks.js';

const isWeb = url => typeof url === 'string' && /^(?:https?|file):/i.test(url);
const timestamp = () => new Date().toISOString();
const clip = (value, length = 180) => typeof value === 'string' ? value.slice(0, length) : null;

export class Session {
  constructor(win, options, onFinish) {
    this.win = win;
    this.options = options;
    this.ledger = new Ledger(win, options);
    this.queue = new ReadQueue(this, win.fetch);
    this.seedRequest = new URL(win.location.href);
    this.seedRequest.hash = '';
    this.seedRequest = this.seedRequest.href;
    this.onFinish = onFinish;
    this.live = true;
    this.state = 'running';
    this.cleanups = [];
    this.docs = new WeakMap();
    this.roots = new WeakSet();
    this.scripts = [];
    this.pendingSources = new Set();
    this.inlineVersions = new Map();
    this.inlineBytes = 0;
    this.callIds = new WeakMap();
    this.deadline = Date.now() + options.maxDurationMs;
    this.observeUntil = Date.now() + options.observeMs;
    this.completion = new Promise(resolve => { this.resolve = resolve; });
  }
  start() {
    this.timer = setTimeout(() => this.finish('duration-limit'), this.options.maxDurationMs);
    try { this.attachDocument(this.win.document, 0); }
    catch { this.ledger.issue('dom-read', '현재 DOM의 일부를 읽을 수 없다.'); }
    this.drain().catch(() => {
      if (!this.live) return;
      this.ledger.issue('collector-error', '수집을 계속할 수 없어 부분 결과를 남겼다.');
      this.finish('collector-error');
    });
    return this.completion;
  }
  checkTime() {
    if (this.live && Date.now() >= this.deadline) this.finish('duration-limit');
    return this.live;
  }
  takeDomNode() {
    if (this.ledger.counts.domNodes >= this.options.maxDomNodes) {
      this.ledger.issue('dom-limit', 'DOM 노드 상한으로 일부 요소를 생략했다.');
      return false;
    }
    this.ledger.counts.domNodes++;
    return true;
  }
  async delayUntil(time) {
    while (this.checkTime() && Date.now() < time) await this.wait(Math.min(this.deadline, time) - Date.now());
  }
  wait(ms) {
    return new Promise(resolve => {
      const stop = () => { clearTimeout(timer); this.signal = null; resolve(); };
      const timer = setTimeout(stop, Math.max(0, ms));
      this.signal = stop;
    });
  }
  wake() { this.signal?.(); }
  async drain() {
    let completedReads = 0;
    while (this.checkTime()) {
      if (this.scripts.length) {
        const job = this.scripts.shift();
        this.analyze(job);
        await this.wait(0);
      } else if (this.queue.jobs.length) {
        await this.queue.next();
        if (++completedReads % 16 === 0 && this.live) await this.wait(0);
      } else if (this.options.mode !== 'snapshot' && Date.now() < this.observeUntil) {
        await this.wait(Math.min(this.observeUntil, this.deadline) - Date.now());
      } else { this.finish('completed'); return; }
    }
  }
  finish(reason) {
    if (!this.live) return;
    this.live = false;
    this.state = reason === 'stopped' ? 'stopped' : 'completed';
    this.ledger.run.stopReason = reason;
    this.ledger.run.endedAt = timestamp();
    if (reason === 'duration-limit') this.ledger.issue(reason, '실행 시간 상한에서 부분 결과를 남겼다.');
    clearTimeout(this.timer);
    this.queue.stop();
    this.scripts.length = 0;
    this.pendingSources.clear();
    this.inlineVersions.clear();
    for (const cleanup of this.cleanups.splice(0)) { try { cleanup(); } catch { /* Best effort for detached contexts. */ } }
    this.wake();
    this.ledger.tally();
    try { this.onFinish(this); } finally { this.resolve(); }
  }
  attachDocument(doc, frameDepth, frame = null) {
    if (this.docs.has(doc) || !this.checkTime()) return;
    const win = doc.defaultView;
    if (!win || !doc.documentElement) return;
    const href = doc.URL, base = doc.baseURI;
    const frameKey = frame && JSON.stringify([frame.parentPage.id, frame.locator]);
    const page = this.ledger.page(href, 'document', base, frameKey);
    if (!page) return;
    const site = this.ledger.site(href);
    if (doc.title && !site.title) site.title = clip(doc.title, 250);
    const context = {page, baseUrl: base, resource: null, depth: 0, frameDepth, frameKey, scriptDepth: 0, liveDOM: true, doc};
    if (frame) {
      this.ledger.fact('links_to', frame.parentPage, page, {kind: 'dom', actor: 'unknown',
        contextPageId: frame.parentPage.id, raw: frame.raw, locator: frame.locator, rule: 'accessible-frame-document'}, true);
    }
    this.docs.set(doc, context);
    if (this.options.mode !== 'snapshot') {
      this.cleanups.push(installHooks(win, (info, phase, status) => this.runtime(context, info, phase, status),
        name => this.ledger.issue('hook-unavailable', '공개 함수에 관측기를 설치할 수 없다.', {api: name, contextPageId: page.id})));
      this.observeRoot(doc, context);
      const route = () => { if (this.live) this.livePage(context); };
      win.addEventListener('hashchange', route);
      win.addEventListener('popstate', route);
      this.cleanups.push(() => { win.removeEventListener('hashchange', route); win.removeEventListener('popstate', route); });
    }
    this.watchTiming(win, context);
    walkLive(this, doc, context);
  }
  livePage(context) {
    const href = context.doc.URL;
    if (context.page.url !== href) {
      const next = this.ledger.page(href, 'route', context.doc.baseURI, context.frameKey);
      if (next) {
        next.routeStatus = 'observed-location';
        this.ledger.fact('has_route', context.page, next, {kind: 'dom', actor: 'unknown', contextPageId: context.page.id,
          raw: href, rule: 'document-location-change', observedAt: timestamp()}, true);
        context.page = next;
      }
    }
    context.baseUrl = context.doc.baseURI;
    context.page.baseUrl = context.baseUrl;
    return context.page;
  }
  observeRoot(root, context) {
    if (this.options.mode === 'snapshot' || this.roots.has(root)) return;
    this.roots.add(root);
    const win = context.doc.defaultView;
    if (!win.MutationObserver) return;
    try {
      const observer = new win.MutationObserver(records => {
        if (!this.checkTime()) return;
        this.livePage(context);
        for (const record of records) {
          try {
            if (record.type === 'attributes') {
              const name = record.attributeName;
              if (['src','href','action','formaction','rel','type','method','formmethod','as','data-url','data-href','data-api','data-endpoint'].includes(name) || /^on[a-z]+$/.test(name)) {
                walkLive(this, record.target, context);
              }
            } else if (record.target.localName === 'script' || record.target.parentElement?.localName === 'script') {
              walkLive(this, record.target.localName === 'script' ? record.target : record.target.parentElement, context);
            } else for (const node of record.addedNodes) if (node.nodeType === 1) walkLive(this, node, context);
          } catch { this.ledger.issue('mutation-read', '변경된 요소 일부를 읽을 수 없다.', {contextPageId: context.page.id}); }
        }
      });
      observer.observe(root, {subtree: true, childList: true, attributes: true, characterData: true});
      this.cleanups.push(() => observer.disconnect());
    } catch { this.ledger.issue('mutation-unavailable', 'DOM 변경 관측기를 사용할 수 없다.', {contextPageId: context.page.id}); }
  }
  watchTiming(win, context) {
    const seen = new WeakSet();
    const read = entry => {
      if (!this.live || !/^https?:/i.test(entry.name)) return;
      if (seen.has(entry) || this.ledger.run.evidence.length >= this.options.maxEvidence) return;
      seen.add(entry);
      const resource = this.ledger.resource(entry.initiatorType === 'script' ? 'script' : 'other', entry.name, null, 'resource-timing');
      if (!resource) return;
      const status = Number.isInteger(entry.responseStatus) && entry.responseStatus >= 100 && entry.responseStatus <= 599 ? entry.responseStatus : null;
      this.ledger.fact(null, null, null, {kind: 'timing', actor: 'unknown', raw: entry.name, contextPageId: context.page.id,
        resourceId: resource.id, rule: 'resource-timing-entry', confidence: 'high', status,
        initiatorType: entry.initiatorType || null, nextHopProtocol: entry.nextHopProtocol || null, startTime: entry.startTime});
    };
    try {
      if (this.options.mode !== 'snapshot' && win.PerformanceObserver) {
        const observer = new win.PerformanceObserver(list => { for (const item of list.getEntries()) { try { read(item); } catch { /* Entry not exposed. */ } } });
        observer.observe({type: 'resource'});
        this.cleanups.push(() => observer.disconnect());
      }
      for (const item of win.performance.getEntriesByType('resource')) read(item);
    } catch { this.ledger.issue('timing-unavailable', '리소스 기록의 일부를 읽을 수 없다.', {contextPageId: context.page.id}); }
  }
  runtime(context, info, phase, status) {
    if (!this.checkTime()) return;
    let observation = this.callIds.get(info);
    if (!observation) {
      const page = this.livePage(context);
      observation = {id: 'call-' + (++this.ledger.serial), page, baseUrl: info.baseUrl || context.baseUrl};
      this.callIds.set(info, observation);
    }
    const {page, baseUrl} = observation;
    if (phase === 'attempt') this.ledger.counts.applicationAttempts++;
    const rule = info.api + '-' + phase;
    const details = {kind: 'runtime', actor: 'application', raw: info.raw, contextPageId: page.id, rule,
      phase, status, method: info.method, observedAt: timestamp(), observationId: observation.id, callerReason: 'script-not-observed'};
    if (typeof info.raw !== 'string') {
      this.ledger.fact(null, null, null, {...details, reason: 'argument-not-readable-without-conversion'});
      return;
    }
    if (info.raw.length > this.options.maxResponseBytes || /^\s*(?:data|blob|javascript):/i.test(info.raw)) {
      this.ledger.fact(null, null, null, {...details, raw: null, reason: 'omitted-argument'});
      return;
    }
    const address = resolveReference(info.raw, baseUrl);
    if (address.resolvedUrl && !isWeb(address.resolvedUrl)) {
      this.ledger.fact(null, null, null, {...details, reason: 'non-network-reference'});
      return;
    }
    const endpoint = this.ledger.endpoint({...address, raw: info.raw, rule: 'window-request-base'}, page, observation.id);
    this.ledger.fact('invokes_request', page, endpoint, details);
  }
  element(el, context) { collectElement(this, el, context); }
  inline(text, locator, context, rule, isModule) {
    const {page} = context;
    const slot = JSON.stringify([page.id, locator, rule]);
    const previous = this.inlineVersions.get(slot);
    if (!text || (text.length <= this.options.maxResponseBytes && !text.trim())) return;
    if (previous?.text === text) {
      this.scheduleSource(text, previous.resource, context, isModule);
      return;
    }
    const revision = (previous?.revision || 0) + 1;
    const inline = this.ledger.resource('inline', null, JSON.stringify([slot, revision]), context.liveDOM ? 'live-dom' : 'static-html',
      {contextPageId: page.id, locator, resourceId: context.resource?.id ?? null, revision, acquiredAt: timestamp()});
    if (!inline) return;
    this.ledger.fact('references_script', page, inline, {kind: 'dom', actor: 'unknown', contextPageId: page.id, resourceId: context.resource?.id ?? null,
      locator, raw: null, rule}, true);
    if (text.length > this.options.maxResponseBytes) {
      inline.parseStatus = 'partial';
      this.ledger.issue('source-size-limit', '인라인 자료 크기 상한을 넘었다.', {resourceId: inline.id});
      return;
    }
    inline.byteLength = new TextEncoder().encode(text).byteLength;
    if (inline.byteLength > this.options.maxResponseBytes || this.inlineBytes + inline.byteLength > this.options.maxTotalBytes) {
      inline.parseStatus = 'partial';
      this.ledger.issue('inline-byte-limit', '인라인 자료 읽기 예산에서 분석을 생략했다.', {resourceId: inline.id});
      return;
    }
    this.inlineBytes += inline.byteLength;
    this.ledger.counts.inlineBytes = this.inlineBytes;
    this.inlineVersions.set(slot, {text, revision, resource: inline});
    this.scheduleSource(text, inline, context, isModule);
  }
  scheduleSource(text, resource, context, isModule) {
    if (text.length > this.options.maxResponseBytes) {
      this.ledger.issue('source-size-limit', '소스 분석 크기 상한을 넘었다.', {resourceId: resource.id});
      resource.parseStatus = 'partial';
      return;
    }
    const key = JSON.stringify([resource.id, context.page.id, context.baseUrl, isModule]);
    if (this.pendingSources.has(key)) return;
    if (this.scripts.length >= this.options.maxCandidates) { this.ledger.issue('source-limit', '대기 중인 소스 수 상한에 도달했다.'); return; }
    this.pendingSources.add(key);
    this.scripts.push({text, resource, context: {...context, doc: undefined}, isModule});
    this.wake();
  }
  analyze({text, resource, context, isModule}) {
    const {page} = context;
    try {
      const result = extractJS(text, {documentBase: context.baseUrl, resourceUrl: resource.url, isModule, maxCandidates: this.options.maxCandidates});
      const issues = result.issues || [];
      resource.parseStatus = issues.length ? 'partial' : 'parsed';
      for (const issue of issues) this.ledger.issue(issue.code || 'parse-issue', issue.message || 'JS 일부를 해석할 수 없다.', {resourceId: resource.id, contextPageId: page.id});
      for (const f of result.findings) {
        if (!this.checkTime()) break;
        const details = {kind: f.sourceKind, actor: 'unknown', contextPageId: page.id, resourceId: resource.id, raw: f.raw,
          locator: f.locator, snippet: clip(f.snippet), rule: f.rule, confidence: f.confidence, method: f.method ?? null};
        if (f.kind === 'sourceMap') {
          const embedded = /^\s*data:/i.test(f.value || f.raw || '') || /sourceMappingURL\s*=\s*data:/i.test((f.raw || '').slice(0,120));
          const target = !embedded && f.resolvedUrl && isWeb(f.resolvedUrl)
            ? this.ledger.resource('other', f.resolvedUrl, null, 'source-map-reference', {requestUrl: f.requestUrl}) : null;
          const note = this.ledger.fact(null, null, null, {...details, kind: 'string', raw: embedded ? null : f.raw,
            snippet: embedded ? null : details.snippet, sourceMapResourceId: target?.id ?? null,
            reason: embedded ? 'embedded-map-body-omitted' : f.reason ?? null}, true);
          if (note) (resource.sourceMapEvidenceIds ??= []).push(note.id);
          continue;
        }
        if (f.resolution === 'resolved' && !isWeb(f.resolvedUrl) && !(f.kind === 'endpoint' && /^wss?:/i.test(f.resolvedUrl))) {
          this.ledger.fact(null, null, null, {...details, reason: 'non-network-reference'}, true);
          continue;
        }
        if (f.resolution === 'resolved' && f.kind === 'script' && isWeb(f.resolvedUrl)) {
          const target = this.ledger.resource('script', f.resolvedUrl, null, 'reference', {requestUrl: f.requestUrl});
          this.ledger.fact('imports', resource, target, details, true);
          if (target && f.sourceKind === 'syntax' && !/worker/i.test(f.rule)) this.queue.add('script', f.requestUrl, page, target, context.depth, context.scriptDepth + 1, true);
        } else if (f.resolution === 'resolved' && ['page','route'].includes(f.kind) && isWeb(f.resolvedUrl)) {
          const target = this.ledger.page(f.resolvedUrl, f.kind === 'route' ? 'route' : 'discovered');
          if (target && f.kind === 'route') target.routeStatus ??= 'declared';
          this.ledger.fact(f.kind === 'route' ? 'has_route' : 'links_to', resource, target, details, true);
        } else {
          const target = this.ledger.endpoint(f, page, JSON.stringify([resource.id, f.locator]));
          const relation = {script: 'imports', page: 'links_to', route: 'has_route'}[f.kind] || 'references_endpoint';
          this.ledger.fact(relation, resource, target, details, true);
        }
      }
    } catch {
      resource.parseStatus = 'failed';
      this.ledger.issue('parse-failed', '이 자료의 JS 해석에 실패했다.', {resourceId: resource.id, contextPageId: page.id});
    }
  }
  consume(job, body) {
    if (!this.checkTime()) return;
    const {byteLength, acquiredAt, sha256, textEncoding, encodingSource} = body;
    const metadata = {byteLength, acquiredAt, sha256, textEncoding, encodingSource, acquisition: 'refetch'};
    if (job.kind === 'document') {
      const page = this.ledger.page(job.href, 'document', job.href);
      const resource = this.ledger.resource('html', job.href, null, 'refetch');
      if (!page || !resource) return;
      Object.assign(resource, metadata);
      walkHTML(this, body.text, {page, resource, depth: job.depth, scriptDepth: 0, frameDepth: 0, liveDOM: false});
      resource.parseStatus = this.live ? 'parsed' : 'partial';
    } else {
      Object.assign(job.resource, metadata);
      this.scheduleSource(body.text, job.resource, {page: job.page, baseUrl: job.baseUrl, depth: job.depth, scriptDepth: job.scriptDepth}, job.isModule);
    }
  }
}

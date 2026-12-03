import {readScope} from '../config.js';
import {mediaAllowed, readText} from '../resources/read.js';

export class ReadQueue {
  constructor(session, originalFetch) {
    this.session = session;
    this.originalFetch = originalFetch;
    this.jobs = [];
    this.seen = new Set();
    this.cache = new Map();
    this.variants = new Map();
    this.current = null;
    this.lastStart = null;
  }
  add(kind, url, page, resource, depth, scriptDepth, isModule) {
    const {options: o, ledger} = this.session;
    if (o.mode !== 'crawl' || !url || !page || !this.session.live) return;
    const skip = readScope(url, kind, o);
    if (skip) {
      ledger.issue(skip, '자료 읽기 범위에서 제외했다.', {url, contextPageId: page.id});
      return;
    }
    if (depth > o.maxPageDepth || scriptDepth > o.maxScriptDepth) {
      ledger.issue('depth-limit', '자료 깊이 상한에서 멈췄다.', {url, contextPageId: page.id});
      return;
    }
    const address = new URL(url);
    address.hash = '';
    const href = address.href;
    const key = JSON.stringify(kind === 'document' ? [kind, href] : [kind, resource.id, href, page.id, page.baseUrl, isModule]);
    if (this.seen.has(key)) return;
    if (kind === 'document' && href === this.session.seedRequest) return;
    const variantKey = address.origin + address.pathname;
    let variants = this.variants.get(variantKey);
    if (!variants) this.variants.set(variantKey, variants = new Set());
    if (!variants.has(address.search) && variants.size >= o.maxQueryVariants) {
      ledger.issue('query-variant-limit', '같은 경로의 query 변형 상한에서 자료 읽기를 생략했다.', {url, contextPageId: page.id});
      return;
    }
    variants.add(address.search);
    this.seen.add(key);
    this.jobs.push({kind, href, page, baseUrl: page.baseUrl, resource, depth, scriptDepth, isModule});
    this.session.wake();
  }
  async next() {
    const job = this.jobs.shift();
    const {session} = this;
    const {options: o, ledger} = session;
    const key = job.kind + ' ' + job.href;
    // Parse cached bytes separately for each execution document and module/classic context.
    if (this.cache.has(key)) {
      const saved = this.cache.get(key);
      if (saved && session.live) session.consume(job, saved);
      return;
    }
    this.cache.set(key, null);
    if (ledger.run.evidence.length >= o.maxEvidence) {
      ledger.issue('evidence-limit', '남은 근거 예산이 없어 자료 읽기를 중단했다.');
      return;
    }
    if (ledger.counts.collectorRequests >= o.maxRequests || ledger.counts.responseBytesRead >= o.maxTotalBytes) {
      ledger.issue('read-budget', '요청 또는 전체 읽기 예산을 모두 사용했다.', {url: job.href});
      return;
    }
    if (typeof this.originalFetch !== 'function') {
      ledger.issue('missing-fetch', '브라우저 자료 읽기 API를 사용할 수 없다.');
      return;
    }
    if (this.lastStart !== null) {
      const nextStart = this.lastStart + o.minIntervalMs + Math.floor(Math.random() * (o.jitterMs + 1));
      await session.delayUntil(nextStart);
    }
    if (!session.live) return;
    this.lastStart = Date.now();
    const ac = new AbortController();
    this.current = ac;
    let timedOut = false;
    const timer = setTimeout(() => { timedOut = true; ac.abort(); }, o.requestTimeoutMs);
    const target = job.kind === 'script' ? job.resource : ledger.page(job.href);
    const evidence = phase => ({
      kind: 'collector', actor: 'collector', phase, raw: job.href, method: 'GET',
      contextPageId: job.page.id, rule: 'bounded-' + job.kind + '-read', observedAt: new Date().toISOString(),
    });
    ledger.counts.collectorRequests++;
    ledger.fact('collector_fetches', job.page, target, evidence('attempt'));
    try {
      const response = await Reflect.apply(this.originalFetch, session.win, [job.href, {
        method: 'GET', credentials: 'same-origin', redirect: 'error', mode: 'cors', signal: ac.signal,
      }]);
      if (!session.live) return;
      const status = Number.isInteger(response.status) && response.status >= 100 && response.status <= 599 ? response.status : null;
      ledger.fact('collector_fetches', job.page, target, {...evidence('response'), status});
      if (response.redirected || response.type === 'opaqueredirect' ||
          (response.url && response.url.split('#')[0] !== job.href)) throw new Error('redirect-rejected');
      if (!response.ok) throw new Error('http-response');
      if (!mediaAllowed(job.kind, response.headers.get('content-type'), job.href)) throw new Error('content-type');
      const body = await readText(response, o, ledger.counts, ac.signal);
      if (!session.live) return;
      this.cache.set(key, body);
      session.consume(job, body);
    } catch (error) {
      if (!session.live) return;
      const known = ['redirect-rejected', 'http-response', 'content-type', 'response-byte-limit', 'total-byte-limit', 'unreadable-body'];
      const code = timedOut ? 'request-timeout' : known.includes(error?.message) ? error.message : 'read-failed';
      ledger.issue(code, '자료를 읽거나 해석하지 못했다. 브라우저가 공개하지 않은 네트워크 원인은 미확정이다.', {url: job.href, contextPageId: job.page.id});
      if (job.resource?.parseStatus === 'unread') job.resource.parseStatus = 'failed';
      ledger.fact('collector_fetches', job.page, target, {...evidence('failure'), status: null, reason: code});
    } finally {
      // Releases any unread response stream. The controller belongs solely to this read.
      ac.abort();
      clearTimeout(timer);
      this.current = null;
    }
  }
  stop() { this.current?.abort(); this.jobs.length = 0; this.cache.clear(); }
}

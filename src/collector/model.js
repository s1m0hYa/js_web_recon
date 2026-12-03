const now = () => new Date().toISOString();

export class Ledger {
  constructor(win, settings) {
    const id = win.crypto?.randomUUID?.() || 'run-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2);
    this.run = {
      id, seedUrl: win.location.href, mode: settings.mode, settings, startedAt: now(), endedAt: null, stopReason: null,
      provenance: {kind: 'browser', collectorVersion: '1.0', context: 'page-console'},
      sites: [], pages: [], resources: [], endpoints: [], evidence: [], edges: [], urls: [],
      pageMap: {pageIds: [], edgeIds: []}, issues: [], coverage: {counts: {}, limitations: [
        'Resource Timing은 공개된 버퍼의 기록이다. initiatorType은 호출 파일이나 actor를 식별하지 않는다.',
        '설치 전 호출·저장된 원본 함수·닫힌 shadow root·접근 불가 frame·Worker 내부에서 발생한 동작은 빠질 수 있다.',
        '호출 시도만으로 서버 도달과 성공을 알 수 없다. 페이지 문맥에서 IP·서버 필수 파라미터 여부는 미확정이다.',
      ]},
    };
    this.serial = 0;
    this.keys = new Map();
    this.knownUrls = new Set();
    this.pageIds = new Set();
    this.staticEvidence = new Set();
    this.issueKeys = new Set();
    this.counts = {domNodes: 0, collectorRequests: 0, responseBytesRead: 0, bytesRetained: 0, applicationAttempts: 0, evidenceDropped: 0, candidatesDropped: 0};
  }
  issue(code, message, detail = {}) {
    const key = JSON.stringify([code, detail.url, detail.resourceId, detail.contextPageId]);
    if (this.issueKeys.has(key)) return;
    if (this.issueKeys.size >= 300) {
      this.counts.issuesOmitted = (this.counts.issuesOmitted || 0) + 1;
      return;
    }
    this.issueKeys.add(key);
    this.run.issues.push({code, message, ...detail});
  }
  url(value) {
    if (value && !this.knownUrls.has(value)) {
      this.knownUrls.add(value);
      this.run.urls.push(value);
    }
  }
  hasCapacity() {
    const r = this.run;
    if (r.pages.length + r.resources.length + r.endpoints.length < r.settings.maxCandidates) return true;
    this.counts.candidatesDropped++;
    this.issue('candidate-limit', '후보 수 상한으로 추가 항목을 생략했다.');
    return false;
  }
  entity(group, prefix, keyParts, fields) {
    const key = JSON.stringify([group, ...keyParts]);
    if (this.keys.has(key)) return this.keys.get(key);
    const r = this.run;
    if (group !== 'sites' && !this.hasCapacity()) return null;
    const record = {id: prefix + (++this.serial), ...fields};
    this.keys.set(key, record);
    r[group].push(record);
    return record;
  }
  site(href) {
    const url = new URL(href);
    return this.entity('sites', 's', [url.origin], {
      origin: url.origin, hostname: url.hostname, scheme: url.protocol.slice(0, -1), port: url.port || null,
      title: null, ip: null, ipReason: 'not-exposed-to-page', technologies: [],
    });
  }
  page(href, kind = 'discovered', base = null, frameKey = null) {
    if (!href) return null;
    const key = frameKey ? [href, frameKey] : [href];
    if (!this.keys.has(JSON.stringify(['pages', ...key])) && !this.hasCapacity()) return null;
    const site = this.site(href);
    const record = this.entity('pages', 'p', key, {url: href, kind, baseUrl: base, siteId: site.id});
    if (!record) return null;
    if (kind === 'document') Object.assign(record, {kind, baseUrl: base});
    if (kind === 'route' && record.kind !== 'document') record.kind = 'route';
    if (!this.pageIds.has(record.id)) {
      this.pageIds.add(record.id);
      this.run.pageMap.pageIds.push(record.id);
    }
    this.url(href);
    return record;
  }
  resource(kind, href, key, acquisition = 'reference', extra = {}) {
    const record = this.entity('resources', 'r', [kind, href, href ? null : key], {kind, url: href, acquisition, parseStatus: 'unread', acquiredAt: null, byteLength: null, sha256: null, ...extra});
    if (record) {
      this.url(href);
      if (extra.requestUrl != null) record.requestUrl = extra.requestUrl;
    }
    return record;
  }
  endpoint(f, page, locationKey) {
    const contextPageId = page?.id ?? null;
    const record = this.entity('endpoints', 'u', [contextPageId, f.resolvedUrl ?? null, f.raw, f.resolvedUrl ? null : locationKey],
      {raw: f.raw || '', resolution: f.resolution, resolvedUrl: f.resolvedUrl, requestUrl: f.requestUrl,
        template: f.template ?? null, reason: f.reason ?? null, contextPageId, baseUrl: f.baseUrl ?? null, rule: f.rule, referenceKind: f.kind || 'endpoint',
        scope: f.resolvedUrl ? (this.run.settings.allowedOrigins.includes(new URL(f.resolvedUrl).origin) ? 'in' : 'out') : 'unknown'});
    if (record) this.url(f.resolvedUrl);
    return record;
  }
  fact(type, from, to, details, deduplicate = false) {
    const {contextPageId, actor} = details;
    if (type && (!from || !to)) return null;
    let key;
    if (deduplicate) {
      key = JSON.stringify([type, from?.id, to?.id, contextPageId, details.kind, details.resourceId, details.locator, details.raw, details.rule, details.method]);
      if (this.staticEvidence.has(key)) return null;
    }
    if (this.run.evidence.length >= this.run.settings.maxEvidence) {
      this.counts.evidenceDropped++;
      this.issue('evidence-limit', '근거 수 상한으로 추가 위치를 생략했다.');
      return null;
    }
    if (deduplicate) this.staticEvidence.add(key);
    const evidence = {id: 'v' + (++this.serial), resourceId: null, raw: null, locator: null, snippet: null, confidence: 'high', ...details};
    const resolved = to?.resolvedUrl || to?.url;
    if (resolved?.includes('?')) {
      try {
        evidence.queryNames = [];
        for (const name of new URL(resolved).searchParams.keys()) {
          if (evidence.queryNames.length >= 128) { evidence.queryNamesTruncated = true; break; }
          evidence.queryNames.push(name);
        }
      } catch { /* Unsupported address. */ }
    }
    if (type === 'references_endpoint' && evidence.method == null) evidence.methodReason = 'not-explicit-in-evidence';
    if (evidence.phase === 'response' && evidence.status == null) evidence.statusReason = 'not-exposed';
    this.run.evidence.push(evidence);
    if (!type) return evidence;
    const edgeKey = JSON.stringify(['edge', type, from.id, to.id, contextPageId, actor]);
    let edge = this.keys.get(edgeKey);
    if (!edge) {
      edge = {id: 'e' + (++this.serial), type, fromId: from.id, toId: to.id, contextPageId, actor, evidenceIds: []};
      this.run.edges.push(edge);
      this.keys.set(edgeKey, edge);
      if (['links_to', 'has_route'].includes(type) && this.pageIds.has(from.id) && this.pageIds.has(to.id)) {
        this.run.pageMap.edgeIds.push(edge.id);
      }
    }
    edge.evidenceIds.push(evidence.id);
    return evidence;
  }
  tally() {
    const counts = {...this.counts};
    for (const name of ['sites', 'pages', 'resources', 'endpoints', 'edges', 'evidence', 'issues']) counts[name] = this.run[name].length;
    this.run.coverage.counts = counts;
    return counts;
  }
}

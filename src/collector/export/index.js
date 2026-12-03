function maskRun(run) {
  const originalId = run.id;
  const unique = new Map();
  // Surrogates are scoped to the original run. Different concrete values never collapse into one URL.
  const alias = (value, kind) => {
    if (value == null) return null;
    const key = kind + '\0' + value;
    if (!unique.has(key)) unique.set(key, unique.size + 1);
    const n = unique.get(key);
    const namespace = originalId.replace(/[^a-z0-9-]/gi, '').slice(0, 50).toLowerCase();
    if (kind === 'origin') return 'https://h' + n + '.' + namespace + '.masked.invalid';
    if (kind === 'url') {
      try {
        const url = new URL(value);
        return alias(url.origin, 'origin') + '/u' + n;
      } catch { return 'masked-url-' + n; }
    }
    return 'masked-' + kind + '-' + n;
  };
  const text = v => typeof v === 'string' ? '[masked]' : v;
  const locator = loc => loc && Object.fromEntries(Object.entries(loc).map(([key,v]) => [key, typeof v === 'string' ? text(v) : v]));
  run.id = originalId + '-masked';
  run.provenance.masking = {policy: 'per-run-surrogates-v1', sourceRunId: originalId, snippets: 'removed', identification: 'distinct-concrete-values'};
  run.seedUrl = alias(run.seedUrl, 'url');
  run.settings.allowedOrigins = run.settings.allowedOrigins.map(v => alias(v, 'origin'));
  run.settings.includePaths = run.settings.includePaths.map(text);
  run.settings.excludePaths = run.settings.excludePaths.map(text);
  run.settings.mask = true;
  for (const site of run.sites) {
    site.origin = alias(site.origin, 'origin');
    site.hostname = new URL(site.origin).hostname;
    site.port = null; site.title = text(site.title);
    for (const clue of site.technologies || []) clue.value = text(clue.value);
  }
  for (const page of run.pages) { page.url = alias(page.url, 'url'); page.baseUrl = alias(page.baseUrl, 'url'); }
  for (const res of run.resources) {
    res.url = alias(res.url, 'url');
    if (res.requestUrl != null) res.requestUrl = alias(res.requestUrl, 'url');
    res.locator = locator(res.locator);
    res.sha256 = null;
  }
  for (const ep of run.endpoints) {
    ep.raw = alias(ep.raw, 'raw'); ep.template = text(ep.template); ep.reason = text(ep.reason);
    for (const key of ['resolvedUrl','requestUrl','baseUrl']) ep[key] = alias(ep[key], 'url');
  }
  for (const ev of run.evidence) {
    ev.raw = alias(ev.raw, 'raw'); ev.snippet = null; ev.locator = locator(ev.locator);
    if (ev.reason) ev.reason = '[masked]';
    if (ev.propertyUrl != null) ev.propertyUrl = alias(ev.propertyUrl, 'url');
    if (ev.fieldNames) ev.fieldNames = ev.fieldNames.map(v => alias(v, 'field'));
    if (ev.queryNames) ev.queryNames = ev.queryNames.map(v => alias(v, 'parameter'));
    if (ev.method && !/^(GET|HEAD|POST|PUT|PATCH|DELETE|OPTIONS|CONNECT|TRACE)$/i.test(ev.method)) ev.method = null;
    if (typeof ev.initiatorType === 'string' && !/^[a-z]+$/i.test(ev.initiatorType)) ev.initiatorType = 'other';
  }
  for (const issue of run.issues) {
    issue.message = text(issue.message);
    if (issue.url) issue.url = alias(issue.url, 'url');
  }
  run.urls = run.urls.map(v => alias(v, 'url'));
}

export function exportScan(runs, options = {}) {
  const scan = JSON.parse(JSON.stringify({kind: 'wem.scan', schemaVersion: '1.0', runs}));
  for (const run of scan.runs) if (options.mask ?? run.settings.mask) maskRun(run);
  return scan;
}
export function downloadScan(win, json) {
  const blob = new win.Blob([json], {type: 'application/json;charset=utf-8'});
  let href;
  try {
    href = win.URL.createObjectURL(blob);
    const a = win.document.createElement('a');
    a.href = href;
    a.download = 'wem-scan-' + Date.now() + '.json';
    a.dataset.wemExport = '';
    a.click();
    return {filename: a.download, fallback: 'window.__WEM__.json()'};
  } catch {
    const area = win.document.createElement('textarea');
    area.setAttribute('aria-label', 'WEM JSON 복사용');
    area.dataset.wemExport = '';
    area.value = json;
    win.document.body.append(area);
    area.focus();
    area.select();
    return {fallback: 'textarea', length: json.length};
  } finally { if (href) setTimeout(() => win.URL.revokeObjectURL(href), 1000); }
}

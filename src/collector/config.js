const limits = {
  minIntervalMs: [750, 0], jitterMs: [250, 0],
  maxPageDepth: [3, 0], maxScriptDepth: [5, 0], maxRequests: [150, 0],
  maxDurationMs: [300_000, 1], observeMs: [3_000, 0], requestTimeoutMs: [10_000, 1],
  maxResponseBytes: [5 * 1024 * 1024, 1], maxTotalBytes: [24 * 1024 * 1024, 1],
  maxCandidates: [12_000, 1], maxEvidence: [25_000, 1], maxDomNodes: [40_000, 1],
  maxQueryVariants: [5, 1], maxFrameDepth: [2, 0], maxShadowDepth: [8, 0],
};

export function configure(input = {}, seed) {
  const mode = input.mode ?? 'crawl';
  if (!['snapshot', 'observe', 'crawl'].includes(mode)) throw new TypeError('WEM mode: snapshot / observe / crawl');
  const options = { mode };
  for (const [key, [fallback, min]] of Object.entries(limits)) {
    const v = input[key] ?? fallback;
    if (!Number.isSafeInteger(v) || v < min || v > 2_147_483_647) throw new RangeError('Invalid WEM option: ' + key);
    options[key] = v;
  }
  const origin = new URL(seed).origin;
  for (const [key, fallback] of [['allowedOrigins', [origin]], ['includePaths', []], ['excludePaths', []]]) {
    const values = input[key] ?? fallback;
    if (!Array.isArray(values) || values.some(v => typeof v !== 'string')) throw new TypeError('Invalid WEM option: ' + key);
    options[key] = [...new Set(values)];
  }
  if ([...options.includePaths, ...options.excludePaths].some(p => !p.startsWith('/'))) {
    throw new TypeError('WEM path filters expect an absolute path');
  }
  options.allowedOrigins = options.allowedOrigins.map(value => {
    if (value === 'null') return value;
    const url = new URL(value);
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.pathname !== '/' || url.search || url.hash) {
      throw new TypeError('allowedOrigins expects an HTTP(S) origin');
    }
    return url.origin;
  });
  options.mask = input.mask === true;
  options.autoDownload = input.autoDownload === true;
  return options;
}

const actionSegment = /(?:^|[/?&=_-])(?:log[-_]?out|sign[-_]?(?:out|in|up)|login|auth|oauth|sso|delete|remove|destroy|purge|revoke|reset|unsubscribe|checkout|purchase|confirm|activate|deactivate)(?:$|[/?&=_.-])/i;
const apiSegment = /(?:^|\/)(?:api|graphql|rpc|rest)(?:\/|$)/i;
const documentExtension = /\.(?!html?$|xhtml$|php$|aspx?$|jsp$)[a-z0-9]{1,8}$/i;

function inPath(pathname, root) {
  return pathname === root || pathname.startsWith(root.endsWith('/') ? root : root + '/');
}

// Location selection applies only to collector-owned reads. Inventory and app traffic are independent.
export function readScope(href, kind, options) {
  let url;
  try { url = new URL(href); } catch { return 'invalid-url'; }
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) return 'unsupported-url';
  if (!options.allowedOrigins.includes(url.origin)) return 'outside-origin';
  let decodedPath = url.pathname;
  try { decodedPath = new URL(url.origin + decodeURIComponent(url.pathname)).pathname; } catch { /* Keep the recorded path. */ }
  if (options.includePaths.length && !options.includePaths.some(p => inPath(url.pathname, p) && inPath(decodedPath, p))) return 'outside-path';
  if (options.excludePaths.some(p => inPath(url.pathname, p) || inPath(decodedPath, p))) return 'excluded-path';
  let readable = url.pathname + url.search;
  try { readable = decodeURIComponent(readable); } catch { /* Keep the original spelling. */ }
  if (actionSegment.test(readable)) return 'action-link';
  if (kind === 'document' && (apiSegment.test(decodedPath) || documentExtension.test(decodedPath))) return 'non-document-link';
  return null;
}

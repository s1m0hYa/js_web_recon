/** Resolve in the document/module context supplied by the caller. Preserve URL spelling in raw. */
export function resolveReference(raw, base) {
  const baseUrl = typeof base === 'string' ? base : null;
  const result = {baseUrl, resolvedUrl: null, requestUrl: null, resolution: 'unresolved', reason: null};
  if (typeof raw !== 'string') return {...result, reason: 'nonliteral-reference'};
  try {
    const address = new URL(raw, baseUrl ?? undefined);
    const resolvedUrl = address.href;
    const network = ['http:', 'https:', 'ws:', 'wss:'].includes(address.protocol);
    return {...result, resolution: 'resolved', resolvedUrl,
      requestUrl: network ? resolvedUrl.split('#', 1)[0] : null};
  } catch {
    return {...result, reason: 'invalid-url-or-base'};
  }
}

export function isBareSpecifier(value) {
  return !/^(?:\.{1,2}\/|\/|[a-z][a-z\d+.\-]*:)/i.test(value);
}

/** Axios combines a configured prefix and a relative path before browser resolution. */
export function combineAxios(base, path, allowAbsolute = true) {
  if (!base || (allowAbsolute && /^(?:[a-z][a-z\d+.\-]*:)?\/\//i.test(path))) return path;
  return path ? base.replace(/\/+$/, '') + '/' + path.replace(/^\/+/, '') : base;
}

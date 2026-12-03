export function mediaAllowed(kind, contentType, url) {
  const mime = (contentType || '').split(';')[0].trim().toLowerCase();
  if (kind === 'document') return ['text/html', 'application/xhtml+xml'].includes(mime);
  return /(?:java|ecma)script/.test(mime) || (['text/plain', ''].includes(mime) && /\.m?js$/i.test(new URL(url).pathname));
}

export async function readText(response, options, counts, signal) {
  const expected = Number(response.headers.get('content-length'));
  const remaining = options.maxTotalBytes - counts.responseBytesRead;
  const available = Math.min(remaining, options.maxResponseBytes);
  if (remaining <= 0) throw new Error('total-byte-limit');
  if (Number.isFinite(expected) && expected > available) {
    throw new Error(remaining < expected && remaining <= options.maxResponseBytes ? 'total-byte-limit' : 'response-byte-limit');
  }
  if (!response.body?.getReader) throw new Error('unreadable-body');
  let reader, byob = false;
  try { reader = response.body.getReader({mode:'byob'}); byob = true; }
  catch { reader = response.body.getReader(); }
  const chunks = [];
  let length = 0;
  try {
    for (;;) {
      // Where the response exposes a byte reader, request at most one byte beyond the
      // remaining limit to distinguish an exact fit from a truncated source.
      const capacity = Math.min(65_536, options.maxResponseBytes - length + 1, options.maxTotalBytes - counts.responseBytesRead + 1);
      const {value, done} = byob ? await reader.read(new Uint8Array(capacity)) : await reader.read();
      if (signal?.aborted) throw new Error('read-aborted');
      if (done) break;
      counts.responseBytesRead += value.byteLength;
      length += value.byteLength;
      if (counts.responseBytesRead > options.maxTotalBytes) throw new Error('total-byte-limit');
      if (length > options.maxResponseBytes) throw new Error('response-byte-limit');
      chunks.push(value);
    }
  } catch (error) {
    try { await reader.cancel(); } catch { /* Aborted stream. */ }
    throw error;
  } finally { reader.releaseLock(); }
  const bytes = new Uint8Array(length);
  let offset = 0;
  for (const value of chunks) { bytes.set(value, offset); offset += value.length; }
  let sha256 = null;
  try {
    const digest = await globalThis.crypto.subtle.digest('SHA-256', bytes);
    sha256 = Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, '0')).join('');
  } catch { /* Digest support depends on secure context. */ }
  const supplied = /charset\s*=\s*["']?([-\w.]+)/i.exec(response.headers.get('content-type') || '')?.[1];
  let decoder;
  let encodingSource = supplied ? 'http-content-type' : 'utf-8-default';
  try { decoder = new TextDecoder(supplied || 'utf-8'); }
  catch { decoder = new TextDecoder(); encodingSource = 'unsupported-header-fallback'; }
  if (signal?.aborted) throw new Error('read-aborted');
  counts.bytesRetained += length;
  return {text: decoder.decode(bytes), byteLength: length, sha256, acquiredAt: new Date().toISOString(),
    textEncoding: decoder.encoding, encodingSource};
}

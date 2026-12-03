import test from 'node:test';
import assert from 'node:assert/strict';
import {configure, readScope} from '../../src/collector/config.js';
import {installHooks} from '../../src/collector/runtime/hooks.js';
import {ReadQueue} from '../../src/collector/crawl/queue.js';
import {readText} from '../../src/collector/resources/read.js';
import {exportScan} from '../../src/collector/export/index.js';
import {Ledger} from '../../src/collector/model.js';
import {walkHTML} from '../../src/collector/dom/read.js';

const url = 'https://fixture.invalid/a/';

test('scope and budgets use exact origins, action exclusion and explicit path prefixes', () => {
  const settings = configure({excludePaths: ['/private/']}, url);
  for (const bad of ['https://fixture.invalid.other.invalid/a/', 'https://fixture.invalid:444/a/', 'https://me@fixture.invalid/a/',
    'https://fixture.invalid/private/page', 'https://fixture.invalid/lo%67out', 'https://fixture.invalid/?action=delete',
    'https://fixture.invalid/api/items', 'https://fixture.invalid/items.json']) {
    assert.ok(readScope(bad, 'document', settings), bad);
  }
  assert.equal(readScope(url + 'index.html', 'document', settings), null);
  assert.equal(readScope(url + 'main.js', 'script', settings), null);
  const namedScope = configure({includePaths:['/a']},url);
  assert.equal(readScope(url + 'page','document',namedScope),null);
  assert.equal(readScope('https://fixture.invalid/another','document',namedScope),'outside-path');
  assert.throws(() => configure({allowedOrigins: ['https://fixture.invalid/secret']}, url));
  assert.throws(() => configure({maxRequests: Infinity}, url));
});

test('fetch preserves identity, receiver, arguments and body; observational code never reads user getters or aborts the app', async () => {
  const originalResponse = new Response('response contents');
  const returned = Promise.resolve(originalResponse);
  const request = new Request(url, {method: 'POST', body: 'app contents'});
  const init = {get method() { throw Error('collector invoked a getter'); }};
  const win = {URL, Request, location: {href: url}, document: {baseURI: url}, fetch(...args) {
    assert.equal(this, win);
    assert.deepEqual(args, [request, init]);
    return returned;
  }};
  const original = win.fetch;
  const events = [];
  const remove = installHooks(win, (info, phase, status) => events.push([info.raw, info.method, phase, status]), assert.fail);
  assert.equal(win.fetch(request, init), returned);
  await returned;
  assert.deepEqual(events, [[url,null,'attempt',null],[url,null,'response',200]]);
  assert.equal(request.bodyUsed, false);
  assert.equal(originalResponse.bodyUsed, false);
  assert.equal(await originalResponse.text(), 'response contents');
  remove();
  assert.equal(win.fetch, original);
});

test('XHR preserves open/send order and bodies, cleans listeners and leaves later app wrappers in place', () => {
  const calls = [];
  class Xhr extends EventTarget {
    open(...args) { calls.push(['open', ...args]); return 11; }
    send(body) { calls.push(['send',body]); this.status = 204; this.dispatchEvent(new Event('load')); return 12; }
  }
  const events = [];
  const win = {URL, location: {href: url}, document: {baseURI: url}, XMLHttpRequest: Xhr};
  const pristine = Xhr.prototype.open;
  const remove = installHooks(win, (info, phase, status) => events.push([info.method,info.raw,phase,status]), assert.fail);
  const xhr = new Xhr(), body = new Uint8Array([7, 8]);
  assert.equal(xhr.open('POST','submit',true),11);
  assert.equal(events.length,0);
  assert.equal(xhr.send(body),12);
  assert.deepEqual(events,[['POST','submit','attempt',null],['POST','submit','response',204]]);
  assert.deepEqual(calls, [['open','POST','submit',true],['send',body]]);
  const laterSend = () => 13;
  Xhr.prototype.send = laterSend;
  remove();
  assert.equal(Xhr.prototype.open, pristine);
  assert.equal(Xhr.prototype.send, laterSend);
});

test('stream byte limits hold without a Content-Length header; cancellation keeps a partial count', async () => {
  const counts = {responseBytesRead: 0, bytesRetained: 0};
  let cancelled = false;
  const response = new Response(new ReadableStream({start(c) { c.enqueue(new Uint8Array(8)); }, cancel() { cancelled = true; }}));
  await assert.rejects(readText(response, {maxResponseBytes: 4, maxTotalBytes: 20}, counts), /response-byte-limit/);
  assert.ok(cancelled);
  assert.equal(counts.bytesRetained, 0);
  assert.equal(counts.responseBytesRead, 8);
  const complete = await readText(new Response('한글'), {maxResponseBytes: 8,maxTotalBytes: 20}, counts);
  assert.equal(complete.byteLength,6);
  assert.equal(complete.text,'한글');
});

test('remote HTML keeps its own base, source spelling and offsets in a detached parse tree', () => {
  const source = '<base href="http://["><base href="/accepted/">\n<a href="find?a=1&amp;b=2">link</a>\n' +
    '<script>globalThis.wemDetachedMarker = 1</script><form action="post"><input name="topic" value="private"></form>';
  const parsed = [];
  const page = {url, baseUrl:url};
  walkHTML({
    options:{maxDomNodes:100}, checkTime:()=>true, takeDomNode:()=>true,
    element(el,ctx) {
      if (el.tag==='a') parsed.push([ctx.baseUrl,el.attrs.href,el.attributeSource('href'),el.position('href')]);
      if (el.tag==='form') assert.deepEqual(el.fields(),['topic']);
    },
  }, source,{page});
  const [[base,attribute,spelling,location]]=parsed;
  assert.equal(base,'https://fixture.invalid/accepted/');
  assert.equal(attribute,'find?a=1&b=2');
  assert.equal(spelling,'href="find?a=1&amp;b=2"');
  assert.equal(location.line,2);
  assert.equal(source.slice(location.offset,location.offset+spelling.length),spelling);
  assert.equal(globalThis.wemDetachedMarker,undefined);
});

test('queue deduplicates cycles/fragments, bounds query variants, and reuses script bytes in two contexts', async () => {
  const options = configure({minIntervalMs: 0, jitterMs: 0, maxQueryVariants: 1, maxRequests: 2}, url);
  const win = {location: {href: url}};
  const ledger = new Ledger(win, options);
  const a = ledger.page(url,'document',url);
  const b = ledger.page(new URL('../b/',url).href,'document',new URL('../b/',url).href);
  const sc = new URL('../shared.js',url).href;
  const resource = ledger.resource('script',sc,null);
  const consumes = [], reads = [];
  const session = {options,win,ledger,live:true,seedRequest:url,wake(){},async delayUntil(){},consume(job,body) { consumes.push([job.href,job.page.id,body.text]); }};
  const queue = new ReadQueue(session, async (href,init) => {
    assert.equal(init.redirect,'error'); assert.equal(init.method,'GET');
    assert.ok(init.signal instanceof AbortSignal); reads.push(href);
    return new Response('ok', {headers: {'content-type': href === sc ? 'text/javascript' : 'text/html'}});
  });
  queue.add('document',url + '#ignored',a,null,1,0,false);
  for (const page of [a,b]) queue.add('script',sc,page,resource,0,0,false);
  for (const query of ['?q=1','?q=1#fragment','?q=2']) queue.add('document',b.url + query,a,null,1,0,false);
  while (queue.jobs.length) await queue.next();
  assert.deepEqual(reads,[sc,b.url+'?q=1']);
  assert.deepEqual(consumes.map(c=>c[1]), [a.id,b.id,a.id]);
  assert.equal(ledger.counts.collectorRequests,2);
  assert.ok(ledger.run.issues.some(i=>i.code==='query-variant-limit'));
});

test('masking exports distinct derived identities without changing the local scan', () => {
  const options = configure({},url);
  const ledger = new Ledger({location:{href:url}},options);
  const page = ledger.page(url, 'document', url);
  const links = ['?token=alpha', '?token=beta'];
  for (const raw of links) {
    const href = url + raw;
    const item = ledger.endpoint({raw,resolution:'resolved',resolvedUrl:href,requestUrl:href,baseUrl:url,rule:'fetch'},page,null);
    ledger.fact('references_endpoint',page,item,{contextPageId:page.id,kind:'syntax',actor:'unknown',raw,rule:'fetch',snippet:raw,locator:{selector:'#alpha'}});
  }
  const before = JSON.stringify(ledger.run);
  const {runs:[masked]} = exportScan([ledger.run],{mask:true});
  assert.equal(JSON.stringify(ledger.run),before);
  assert.notEqual(masked.id,ledger.run.id);
  assert.equal(new Set(masked.endpoints.map(e=>e.requestUrl)).size,2);
  assert.ok(!/fixture\.invalid|alpha|beta|token=/.test(JSON.stringify(masked)));
  assert.deepEqual(masked.edges,ledger.run.edges);
});

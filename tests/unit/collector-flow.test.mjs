import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {install} from '../../src/collector/entry.js';

const startUrl = 'https://fixture.invalid/a/';
const fixture = new URL('../browser/fixtures/shared-script/', import.meta.url);

function element(tag, attrs = {}, text = '', children = []) {
  const node = {nodeType:1, localName: tag, id: attrs.id || '', children, textContent: text,
    getAttributeNames: () => Object.keys(attrs),
    getAttribute: name => attrs[name] ?? null,
    hasAttribute: name => Object.hasOwn(attrs,name),
  };
  children.forEach((child,i) => { child.parentElement = node; child.previousElementSibling = children[i-1] || null; });
  return node;
}
function pageWindow(mode, elements, fetch, options = {}) {
  const win = new EventTarget();
  const root = element('html',{},'', elements);
  Object.assign(win, {URL, Request, fetch, location:{href:startUrl}, console:{info(){},warn(){}}, performance:{getEntriesByType:()=>[]},
    __WEM_OPTIONS__: {mode,minIntervalMs:0,jitterMs:0,observeMs:30,maxDurationMs:3000,...options}});
  win.document = {nodeType:9,children:[root],documentElement:root,defaultView:win,URL:startUrl,baseURI:startUrl,title:'문서 A'};
  return win;
}

test('snapshot, repeat paste, and stop retain facts without reading external material or executing inline code', async () => {
  const rawFetch = () => { throw new Error('unexpected request'); };
  const form = element('form',{action:'submit',method:'post'});
  form.elements = [element('input',{name:'user',value:'private fixture form value'})];
  const win = pageWindow('snapshot', [
    element('a',{href:'../b/'}), form,
    element('script',{src:'../shared.js'}),
    element('script',{},"globalThis.wemUnitMarker = 42; fetch('inline.json?x=b&x=a')"),
  ],rawFetch);
  const api = install(win);
  const result = await api.start(); // Existing JS analysis yields once before completion.
  assert.equal(install(win),api);
  assert.equal(result.runs.length,1);
  const run = result.runs[0];
  assert.equal(run.mode,'snapshot');
  assert.equal(run.coverage.counts.collectorRequests,0);
  assert.equal(win.fetch,rawFetch);
  assert.equal(globalThis.wemUnitMarker,undefined);
  assert.equal(run.edges.filter(e=>e.type==='invokes_request').length,0);
  assert.ok(run.endpoints.some(e=>e.resolvedUrl===startUrl + 'inline.json?x=b&x=a'));
  const formFact = run.evidence.find(e=>e.rule==='form-action');
  assert.deepEqual(formFact.fieldNames,['user']);
  assert.equal(formFact.method,'POST');
  assert.ok(!api.json().includes('private fixture form value'));
  const second = api.start({mode:'observe',observeMs:250});
  assert.equal(api.stop().stopReason,'stopped');
  assert.deepEqual((await second).runs.map(r=>r.stopReason),['completed','stopped']);
});

test('two execution documents reuse a script while only A receives an application-call edge', async () => {
  const reads = [];
  const transport = async (input, init = {}) => {
    const href = new URL(input,startUrl).href;
    reads.push({href,collector:init.redirect==='error'});
    const path = new URL(href).pathname;
    if (path === '/shared.js') return new Response(await readFile(new URL('shared.js',fixture)),{headers:{'Content-Type':'text/javascript'}});
    if (path === '/b/') {
      const source = await readFile(new URL('b/index.html',fixture),'utf8');
      return new Response(source + '<img src="unused.png"><iframe src="frame.html"></iframe>',{headers:{'Content-Type':'text/html'}});
    }
    if (path === '/a/items.json') return new Response(await readFile(new URL('a/items.json',fixture)));
    throw Error('unexpected read ' + path);
  };
  const win = pageWindow('crawl',[element('script',{src:'../shared.js'}),element('a',{href:'../b/'})],transport);
  const api = install(win);
  const done = api.start();
  const raw = 'items.json?tag=B&tag=A&q=%2F';
  assert.equal((await (await win.fetch(raw,{method:'GET'})).json()).label,'문서 A의 자료');
  const run = (await done).runs[0];
  assert.equal(run.stopReason,'completed');
  const pages = Object.fromEntries(run.pages.map(p=>[p.url,p.id]));
  const eps = new Map(run.endpoints.map(ep=>[ep.id,ep]));
  const refs = run.edges.filter(e=>e.type==='references_endpoint').map(e=>[e.contextPageId,eps.get(e.toId)?.requestUrl]);
  for (const p of ['a','b']) {
    const url = 'https://fixture.invalid/'+p+'/';
    assert.ok(refs.some(([id,href])=>id===pages[url] && href===url+raw));
  }
  assert.equal(run.edges.filter(e=>e.type==='invokes_request').length,1);
  const call = run.edges.find(e=>e.type==='invokes_request');
  assert.equal(call.fromId,pages[startUrl]);
  assert.ok(run.evidence.filter(e=>call.evidenceIds.includes(e.id)).every(e=>e.resourceId===null));
  assert.deepEqual(reads.filter(r=>r.collector).map(r=>r.href).sort(),['https://fixture.invalid/b/','https://fixture.invalid/shared.js']);
  assert.equal(win.fetch,transport);
});

test('stop aborts only collector-owned reads and freezes the partial result', async () => {
  let collectorSignal, resolveApp;
  const appResponse = new Promise(resolve=>{resolveApp=resolve;});
  const transport = (_url,init) => {
    if (!init?.signal) return appResponse;
    collectorSignal=init.signal;
    return new Promise((_,reject)=>collectorSignal.addEventListener('abort',()=>reject(Error('stopped'))));
  };
  const win = pageWindow('crawl',[element('script',{src:'../shared.js'})],transport);
  const api = install(win);
  const done = api.start();
  assert.ok(collectorSignal);
  const actual = win.fetch('waiting');
  assert.equal(actual,appResponse);
  api.stop();
  assert.equal(collectorSignal.aborted,true);
  const finished = await done;
  const frozen = api.json();
  resolveApp(new Response('app result'));
  assert.equal(await (await actual).text(),'app result');
  assert.equal(api.json(),frozen);
  assert.equal(finished.runs[0].stopReason,'stopped');
  assert.equal(win.fetch,transport);
});

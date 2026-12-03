import assert from 'node:assert/strict';
import test from 'node:test';
import {extractJS} from '../../src/core/extraction/index.js';

const context = {documentBase:'https://fixture.invalid/pages/a/', resourceUrl:'https://fixture.invalid/js/app.js', isModule:true};
const extract = (text, extra={}) => extractJS(text, {...context,...extra});
const syntax = text => extract(text).findings.filter(f => f.sourceKind === 'syntax');

test('URL evidence preserves literal spelling, decoded value, and UTF-16 location', () => {
  const text = '/* 한글 🪼 */\nfetch("it\\x65ms?q=B&q=A&n=%2f#view", {method:"PATCH",headers:{X:"private sample"}})';
  const [f] = syntax(text);
  assert.equal(f.raw, 'it\\x65ms?q=B&q=A&n=%2f#view');
  assert.equal(f.requestUrl, context.documentBase + 'items?q=B&q=A&n=%2f');
  assert.ok(f.resolvedUrl.endsWith('#view'));
  assert.equal(f.method, 'PATCH');
  assert.deepEqual(f.locator, {line:2,column:6,offset:text.indexOf('"')});
  assert.ok(!f.snippet.includes('headers'));
});

test('constant, template, unknown variable, re-assignment and shadowed APIs', () => {
  const text = [
    "const base='items/'; const id=1+2;",
    "fetch(`\${base}\${id}/`);",
    "function local(fetch){fetch('/mock')}",
    "let changed='/first'; changed='/second'; fetch(changed);",
    "function route(id){fetch('products/'+id)}",
    "function t(){fetch(later); const later='late.json'}"
  ].join('\n');
  const found = syntax(text);
  assert.equal(found.length,4);
  assert.equal(found[0].requestUrl, context.documentBase+'items/3/');
  for (const f of found.slice(1)) {
    assert.equal(f.resolution,'unresolved');
    assert.equal(f.requestUrl,null);
    assert.ok(f.template && f.reason);
  }
});

test('constructor and jQuery forms require a recognized receiver', () => {
  const found = syntax(`
    const xhr=new XMLHttpRequest(); xhr.onload=function(){}; xhr.open("PATCH","/xhr");
    const unrelated={open(){}}; unrelated.open("GET","/not-xhr");
    jQuery.ajax({url:"/jquery",type:"put"}); $.post("/form",{});
    fetch(new Request("/r",{method:"HEAD"}));
    navigator.sendBeacon("/metrics"); new WebSocket("channels"); new EventSource("/events");
    window.open("guide/"); location.href="#route"; window.location.replace("home");
  `);
  const byRule = rule => found.find(f=>f.rule===rule);
  assert.equal(byRule('xhr-open').method,'PATCH');
  assert.equal(byRule('jquery-ajax').method,'PUT');
  assert.equal(byRule('jquery-post').method,'POST');
  assert.equal(byRule('fetch').method,'HEAD');
  assert.equal(byRule('request-constructor').method,'HEAD');
  assert.equal(byRule('beacon').method,'POST');
  assert.equal(byRule('websocket').resolvedUrl,'wss://fixture.invalid/pages/a/channels');
  assert.equal(byRule('event-source').method,'GET');
  assert.deepEqual(found.filter(f=>f.kind==='page').map(f=>f.raw),['guide/','#route','home']);
  assert.ok(!found.some(f=>f.raw==='/not-xhr'));
});

test('Axios instance prefix, call overrides, dynamic config, interceptor and coincidental name', () => {
  const result = syntax(`
    import ax from "axios";
    const client=ax.create({baseURL:"/v1"});
    client.get("/list?z=B&z=A");
    client.request({baseURL:"/v2",url:"/list",method:"delete"});
    ax({baseURL:"/ignored",url:"https://other.invalid/item"});
    const uncertain=ax.create(settings); uncertain.get("/unknown-base");
    const modified=ax.create({baseURL:"/old"});
    modified.interceptors.request.use(config=>config); modified.get("/intercepted");
    const fake={get(){}}; fake.get("/fake");
  `).filter(f=>f.rule==='axios-request');
  assert.deepEqual(result.map(f=>f.requestUrl),[
    'https://fixture.invalid/v1/list?z=B&z=A','https://fixture.invalid/v2/list','https://other.invalid/item',null,null
  ]);
  assert.equal(result[1].method,'DELETE');
  assert.equal(result[4].method,null);
});

test('module dependencies and explicit bases have their own contexts; bare imports remain unresolved', () => {
  const text = `
    import "./lib.js"; export {x} from "./extra.js"; import("package/part");
    fetch("relative"); fetch(new URL("manifest",import.meta.url));
    new Worker(new URL("./worker.js",import.meta.url)); navigator.serviceWorker.register("./sw.js");
    const routes=[{path:"/people/:id",component:Profile}];
    //# sourceMappingURL=app.js.map
  `;
  const found = syntax(text);
  assert.deepEqual(found.filter(f=>f.rule==='module-import').map(f=>f.requestUrl),['https://fixture.invalid/js/lib.js',null]);
  assert.equal(found.find(f=>f.raw==='package/part').reason,'bare-module-specifier');
  assert.equal(found.find(f=>f.rule==='module-export').resolvedUrl,'https://fixture.invalid/js/extra.js');
  assert.deepEqual(found.filter(f=>f.rule==='fetch').map(f=>f.requestUrl),[context.documentBase+'relative','https://fixture.invalid/js/manifest']);
  assert.equal(found.find(f=>f.rule==='worker-script').requestUrl,'https://fixture.invalid/js/worker.js');
  assert.equal(found.find(f=>f.rule==='service-worker-script').requestUrl,context.documentBase+'sw.js');
  assert.equal(found.find(f=>f.kind==='route').raw,'/people/:id');
  assert.equal(found.find(f=>f.kind==='sourceMap').requestUrl,'https://fixture.invalid/js/app.js.map');
});

test('malformed source gives a limited low-confidence fallback and skips license comments', () => {
  const out=extract('/* https://license.invalid */ const first="/before"; const = "/later"');
  assert.ok(out.issues.some(i=>i.code==='js-parse-incomplete'));
  assert.ok(out.findings.some(f=>f.raw==='/before'));
  assert.ok(out.findings.every(f=>f.sourceKind==='string' && f.confidence==='low' && f.method===null));
  assert.ok(!out.findings.some(f=>/license/.test(f.raw)));
  const limited=extract('fetch("/one");fetch("/two")',{maxCandidates:1});
  assert.equal(limited.findings.length,1);
  assert.ok(limited.issues.some(i=>i.code==='js-candidate-limit'));
});

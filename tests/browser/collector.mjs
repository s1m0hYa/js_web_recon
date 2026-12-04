import assert from 'node:assert/strict';
import {createHash, randomUUID} from 'node:crypto';
import {mkdir, readFile, rename, writeFile} from 'node:fs/promises';
import {dirname, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {setTimeout as sleep} from 'node:timers/promises';
import {startFixtureServers} from './fixture-server.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const bundlePath = resolve(root, 'dist/endpoint-mapper.console.js');
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const options = {mode:'crawl', minIntervalMs:8, jitterMs:0, requestTimeoutMs:3000, observeMs:450, maxDurationMs:9000};

async function writeBytes(path, bytes) {
  await mkdir(dirname(path), {recursive:true});
  const temp = path + '.' + randomUUID() + '.tmp';
  await writeFile(temp, bytes, {flag:'wx'});
  await rename(temp, path);
  return hash(bytes);
}
function writeJson(path, value) {
  return writeBytes(path, Buffer.from(JSON.stringify(value, null, 2) + '\n'));
}
async function limited(promise, ms, label) {
  let timer;
  try {
    return await Promise.race([promise, new Promise((_,reject) => {
      timer = setTimeout(() => reject(Error('Timeout waiting for ' + label)),ms);
    })]);
  } finally { clearTimeout(timer); }
}
async function until(predicate, ms, label) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (predicate()) return;
    await sleep(10);
  }
  throw Error('Timeout waiting for '+label);
}
async function paste(page, code, opts) {
  await page.evaluate(value => { window.__WEM_OPTIONS__ = value; }, opts);
  // Playwright's page.evaluate(string) executes the shipped IIFE in the page's main world.
  await page.evaluate(code);
}
async function done(page) {
  await page.waitForFunction(() => ['completed','stopped'].includes(window.__WEM__?.status().state), null, {timeout:15000});
  return page.evaluate(() => window.__WEM__.getResult());
}
function docs(run, path, origin) { return run.pages.find(p => p.url === origin + path); }
function index(run) {
  const entities = new Map([...run.pages,...run.endpoints,...run.resources].map(item=>[item.id,item]));
  const evidence = new Map(run.evidence.map(e=>[e.id,e]));
  return run.edges.map(edge=>({edge, source:entities.get(edge.fromId), target:entities.get(edge.toId), evidence:edge.evidenceIds.map(id=>evidence.get(id))}));
}
function matches(edges, type, destination, contextId) {
  return edges.filter(({edge,target})=>edge.type===type && (target?.resolvedUrl || target?.url)===destination &&
    (contextId === undefined || edge.contextPageId === contextId));
}
function staticSyntax(edges, url, pageId) {
  const found = matches(edges,'references_endpoint',url,pageId).flatMap(r=>r.evidence).filter(e=>e.kind==='syntax');
  assert.ok(found.length, 'missing syntax evidence: '+url);
  for (const evidence of found) {
    assert.ok(evidence.resourceId && evidence.locator?.line >= 1 && evidence.locator.column >= 0 && evidence.locator.offset >= 0);
  }
  return found;
}

async function main() {
  const report = {suite:'collector Chromium main world',startedAt:new Date().toISOString(),criteria:[],setupErrors:{},externalAttempts:[]};
  let server, browser, code;
  const captured = {};
  const scenariosFor = n => n === 10 ? ['variants','requests','depth','size','total','duration','timeout','inventoryBudget'] :
    n === 12 ? ['snapshot'] : n === 14 ? ['csp','cors'] : n === 15 ? ['lifecycle','observe'] : ['main'];
  const check = (number,title,fn) => {
    const scenarios = scenariosFor(number);
    try {
      const observations = fn();
      report.criteria.push({number,title,status:'passed',scenarios,observations});
    } catch (error) {
      report.criteria.push({number,title,status:'failed',scenarios,error:error.message,actual:error.actual,expected:error.expected});
    }
  };
  const get = key => {
    if (!captured[key]) throw Error(key + ' fixture failed: ' + (report.setupErrors[key] || 'not run'));
    return captured[key];
  };
  try {
    const bytes = await readFile(bundlePath);
    code = bytes.toString('utf8');
    report.bundle = {path:'dist/endpoint-mapper.console.js',bytes:bytes.length,sha256:hash(bytes)};
    report.fixtureServerSha256 = hash(await readFile(new URL('./fixture-server.mjs',import.meta.url)));
    server = await startFixtureServers();
    const {first,second} = server.origins;
    report.fixtureOrigins = server.origins;
    report.fixtureFileSha256 = server.fixtureHashes;
    const {launchBrowser} = await import('./launch.mjs');
    browser = await launchBrowser();
    report.chromium = browser.version();

    async function scenario(name, route, fn) {
      const context = await browser.newContext({serviceWorkers:'block'});
      try {
        await context.route('**/*', intercepted => {
          const url = new URL(intercepted.request().url());
          if (!['http:', 'https:'].includes(url.protocol) || Object.values(server.origins).includes(url.origin)) return intercepted.continue();
          report.externalAttempts.push(url.href);
          return intercepted.abort();
        });
        const page = await context.newPage();
        page.setDefaultTimeout(7500);
        await page.goto(first + route, {waitUntil:'networkidle'});
        const from = server.mark();
        captured[name] = await fn(page,from);
      } catch (e) { report.setupErrors[name] = e.message; }
      finally { await context.close(); }
    }
    await scenario('snapshot','/a/',async (page,mark) => {
      await paste(page,code,{...options,mode:'snapshot'});
      const scan = await done(page);
      return {run:scan.runs[0],wire:server.since(mark)};
    });
    await scenario('main','/a/',async (page,mark) => {
      const gate = server.holdNext('/shared.js');
      try {
        await paste(page,code,{...options,observeMs:1200});
        const collectorRead = await limited(gate.started,4000,'collector shared.js read');
        const response = await page.evaluate(async () => {
          const response = await fetch('../shared.js',{method:'GET'});
          return {status:response.status,body:(await response.text()).includes('load-items')};
        });
        assert.deepEqual(response,{status:200,body:true});
        await until(()=>server.since(mark).some(e=>e.raw==='/shared.js' && e!==collectorRead && e.finished!==null),1000,'overlapping app script read');
        gate.release();
        await page.getByRole('button',{name:'자료 읽기'}).click();
        await page.waitForFunction(()=>document.querySelector('#result').textContent==='문서 A의 자료');
        const scan = await done(page);
        const run = scan.runs[0];
        const exported = Buffer.from(await page.evaluate(()=>window.__WEM__.json()),'utf8');
        assert.deepEqual(JSON.parse(exported),scan);
        let download;
        try {
          const [file,info]=await Promise.all([page.waitForEvent('download',{timeout:3000}),page.evaluate(()=>window.__WEM__.download())]);
          const blocks=[];
          for await (const block of await file.createReadStream()) blocks.push(block);
          const received=Buffer.concat(blocks);
          assert.ok(received.equals(exported));
          download={filename:file.suggestedFilename(),fallback:info.fallback,bytes:received.length,sha256:hash(received)};
        } catch (error) { download={error:error.message,alternative:'window.__WEM__.json()'}; }
        return {scan,run,edges:index(run),exported,download,wire:server.since(mark),collectorRead,marker:await page.evaluate(()=>window.wemParsedPageRan ?? null)};
      } finally { gate.release(); }
    });
    for (const [name,path,limits] of [
      ['variants','/cycle/?n=0',{maxQueryVariants:2,maxPageDepth:10,maxRequests:20}],
      ['requests','/cycle/?n=0',{maxQueryVariants:10,maxPageDepth:10,maxRequests:1}],
      ['depth','/cycle/?n=0',{maxQueryVariants:10,maxPageDepth:1,maxRequests:15}],
      ['size','/size/',{maxResponseBytes:150,maxTotalBytes:80_000}],
      ['total','/total/',{maxResponseBytes:1024,maxTotalBytes:190}],
      ['inventoryBudget','/a/',{mode:'snapshot',maxCandidates:4,maxEvidence:2}],
      ['csp','/policy/',{}], ['cors','/cors/',{allowedOrigins:[first,second]}],
    ]) {
      await scenario(name,path,async (page,mark) => {
        await paste(page,code,{...options,observeMs:0,...limits});
        return {run:(await done(page)).runs[0],wire:server.since(mark)};
      });
    }
    await scenario('observe','/observe/',async (page,mark) => {
      await page.evaluate(()=>{
        const shadow=document.querySelector('#shadow-host').attachShadow({mode:'open'});
        const link=document.createElement('a');
        link.setAttribute('href','initial-shadow');
        shadow.append(link);
      });
      await paste(page,code,{...options,mode:'observe',observeMs:450});
      await page.evaluate(()=>{
        const late=document.createElement('a');
        late.setAttribute('href','late-document-node');
        document.body.append(late);
        document.querySelector('#shadow-host').shadowRoot.querySelector('a').setAttribute('href','changed-shadow');
      });
      return {run:(await done(page)).runs[0],wire:server.since(mark)};
    });
    for (const [name,limits] of [['duration',{maxDurationMs:250,requestTimeoutMs:2000}],['timeout',{maxDurationMs:2000,requestTimeoutMs:150}]]) {
      await scenario(name,'/time/',async (page,mark) => {
        const gate = server.holdNext('/time-read/');
        try {
          await paste(page,code,{...options,observeMs:0,...limits});
          const event = await limited(gate.started,1800,'collector duration/timeout read');
          const run = (await done(page)).runs[0];
          await until(()=>event.aborted,1800,'server-side collector cancellation');
          return {run,wire:server.since(mark)};
        } finally { gate.release(); }
      });
    }
    await scenario('lifecycle','/stop/',async (page,mark) => {
      const waiting = server.holdNext('/collector-wait/');
      const app = server.holdNext('/app-delay');
      try {
        await page.evaluate(()=>{
          const original = window.fetch;
          const fixture = window.wemFixture = {open:XMLHttpRequest.prototype.open,send:XMLHttpRequest.prototype.send};
          window.fetch = fixture.fetch = function (...args) {
            const result = Reflect.apply(original,this,args);
            if (args[0] instanceof Request && new URL(args[0].url).pathname==='/app-delay') {
              fixture.promise=result;
              fixture.sameThis=this===window;
              fixture.sameArgs=args.length===1 && args[0]===fixture.request;
            }
            return result;
          };
        });
        await paste(page,code,options);
        const heldCollector = await limited(waiting.started,3000,'collector read to stop');
        await page.evaluate(()=>{
          window.wemFixture.firstAPI=window.__WEM__;
          window.wemFixture.firstHook=window.fetch;
        });
        await page.evaluate(code);
        const facts = await page.evaluate(()=>{
          const f=window.wemFixture;
          f.cancel=new AbortController();
          f.request=new Request('/app-delay',{method:'POST',body:'app body · 원문',signal:f.cancel.signal});
          const promise=window.fetch(f.request);
          f.response=promise.then(async r=>({untouched:!r.bodyUsed,body:await r.text()}));
          f.xhr=new Promise((resolve,reject)=>{
            const x=new XMLHttpRequest();
            x.open('POST','/xhr-echo');
            x.addEventListener('load',()=>resolve(x.responseText));
            x.addEventListener('error',reject);
            x.send('xhr body');
          });
          return {sameController:f.firstAPI===window.__WEM__,sameHook:f.firstHook===window.fetch,runs:window.__WEM__.status().runs,
            sameThis:f.sameThis,sameArgs:f.sameArgs,samePromise:promise===f.promise};
        });
        const heldApp = await limited(app.started,3000,'concurrent app request');
        const xhrOutput = await page.evaluate(()=>window.wemFixture.xhr);
        const stopped = await page.evaluate(()=>{
          const state=window.__WEM__.stop();
          const f=window.wemFixture;
          return {state:state.state,reason:state.stopReason,fetchRestored:window.fetch===f.fetch,openRestored:XMLHttpRequest.prototype.open===f.open,
            sendRestored:XMLHttpRequest.prototype.send===f.send,appAborted:f.cancel.signal.aborted,json:window.__WEM__.json()};
        });
        await until(()=>heldCollector.aborted,1800,'collector-only abort');
        const appStillOpen=!heldApp.aborted && heldApp.finished===null;
        app.release();
        const appOutput=await page.evaluate(()=>window.wemFixture.response);
        const frozen=await page.evaluate(()=>window.__WEM__.json());
        const after=await page.evaluate(async ()=>{
          window.__WEM__.start({mode:'observe',observeMs:1000});
          const signal=new AbortController();
          signal.abort();
          const abortName=await window.fetch('/pre-aborted-app',{signal:signal.signal}).then(()=>null,e=>e.name);
          const replacement=()=>Promise.resolve(new Response('application-installed wrapper'));
          window.fetch=replacement;
          window.__WEM__.stop();
          const last=window.__WEM__.getResult().runs.at(-1);
          return {newerWrapperKept:window.fetch===replacement,abortName,recordedFailure:last.evidence.some(e=>e.kind==='runtime' && e.phase==='failure' && e.status===null)};
        });
        return {facts,stopped,appStillOpen,appOutput,xhrOutput,frozen:frozen===stopped.json,...after,wire:server.since(mark)};
      } finally { app.release(); waiting.release(); }
    });

    check(1,'DOM, form, inline, external script and their locators',()=>{
      const {run,edges}=get('main');
      const a=docs(run,'/a/',first).id;
      const anchor=matches(edges,'links_to',first+'/b/',a).flatMap(e=>e.evidence).find(e=>e.raw==='../b/');
      const form=matches(edges,'references_endpoint',first+'/a/form-target',a).flatMap(e=>e.evidence).find(e=>e.rule==='form-action');
      assert.ok(anchor?.locator.selector);
      assert.deepEqual(form?.fieldNames,['topic']); assert.equal(form.method,'POST');
      const inline=staticSyntax(edges,first+'/a/only-inline.json',a);
      const external=staticSyntax(edges,first+'/a/items.json?tag=B&tag=A&q=%2F',a);
      const script=run.resources.find(r=>r.kind==='script' && r.url===first+'/shared.js');
      assert.equal(script.sha256,server.fixtureHashes['/shared.js']);
      assert.ok(matches(edges,'references_script',first+'/shared.js',a).some(e=>e.evidence.some(v=>v.locator?.selector)));
      assert.ok(!JSON.stringify(run).includes('fixture-private-form-value'));
      return {linkLocator:anchor.locator,formMethod:form.method,fieldNames:form.fieldNames,
        inlineLocator:inline[0].locator,externalLocator:external[0].locator,scriptSha256:script.sha256,resources:run.resources.length};
    });
    check(2,'first valid base and contextual resolution of shared.js',()=>{
      const {run,edges}=get('main');
      const expected={};
      for (const key of ['a','b']) {
        const page=docs(run,'/'+key+'/',first);
        const url=first+'/'+key+'/items.json?tag=B&tag=A&q=%2F';
        const evidence=staticSyntax(edges,url,page.id);
        assert.ok(evidence.some(e=>run.resources.find(r=>r.id===e.resourceId)?.url===first+'/shared.js'));
        expected[page.url]=url;
      }
      const remote=docs(run,'/base-case/',first);
      assert.equal(remote.baseUrl,first+'/changed/base/');
      staticSyntax(edges,first+'/changed/base/base-proof.json',remote.id);
      return {documentBases:expected,remoteDocument:remote.url,explicitBase:remote.baseUrl};
    });
    check(3,'module imports, Window fetch and Axios baseURL',()=>{
      const {run,edges}=get('main');
      const a=docs(run,'/a/',first).id;
      const imports=matches(edges,'imports',first+'/modules/leaf.js',a);
      assert.ok(imports.some(({source})=>source.url===first+'/modules/start.js'));
      const fetch=staticSyntax(edges,first+'/a/module-window.json',a);
      const axios=staticSyntax(edges,first+'/catalog/entries?lang=ko',a);
      return {moduleSource:first+'/modules/start.js',importTarget:first+'/modules/leaf.js',windowRule:fetch[0].rule,axiosRule:axios[0].rule};
    });
    check(4,'concrete query order, duplicate keys, percent spelling and slash',()=>{
      const {run,edges}=get('main');
      const expected=['/concrete?key=B&key=A&q=%2F','/concrete?key=A&key=B&q=%2F','/concrete?key=B&key=A&q=%2f','/unique-segment','/unique-segment/'];
      for (const path of expected) staticSyntax(edges,first+path,docs(run,'/a/',first).id);
      const ids=run.endpoints.filter(e=>expected.some(path=>e.requestUrl===first+path)).map(e=>e.id);
      assert.ok(new Set(ids).size>=expected.length);
      return {concretePathSpellings:expected,sourceEntityIds:ids};
    });
    check(5,'hash candidate is retained without another document read',()=>{
      const {run,wire}=get('main');
      const page=docs(run,'/a/#overview',first);
      assert.ok(page && run.pageMap.pageIds.includes(page.id));
      const rel=run.edges.find(e=>e.type==='has_route' && e.toId===page.id);
      assert.ok(run.pageMap.edgeIds.includes(rel.id));
      const seedRefetches=wire.filter(e=>e.raw==='/a/' || e.raw.includes('#')).length;
      assert.equal(seedRefetches,0);
      return {url:page.url,kind:page.kind,pageMapEdge:rel.id,seedRefetches};
    });
    check(6,'dynamic URL remains unresolved and is never requested',()=>{
      const {run,wire}=get('main');
      const item=run.endpoints.find(e=>e.resolution==='unresolved' && (e.raw+' '+e.template).includes('pending/'));
      assert.ok(item?.reason); assert.equal(item.resolvedUrl,null); assert.equal(item.requestUrl,null);
      assert.ok(run.edges.some(e=>e.toId===item.id && e.type==='references_endpoint'));
      const requests=wire.filter(e=>e.raw.includes('pending/')).length; assert.equal(requests,0);
      return {raw:item.raw,template:item.template,reason:item.reason,requests};
    });
    check(7,'two syntax locations survive for the same concrete address',()=>{
      const {run,edges}=get('main');
      const relevant=staticSyntax(edges,first+'/a/twice.json',docs(run,'/a/',first).id);
      const locators=relevant.map(e=>e.locator);
      assert.ok(new Set(locators.map(loc=>loc.offset)).size>=2);
      return {evidenceIds:relevant.map(e=>e.id),locators};
    });
    check(8,'static syntax, app attempt and response, collector-owned read',()=>{
      const {run,edges,wire}=get('main');
      const a=docs(run,'/a/',first).id, b=docs(run,'/b/',first).id;
      const call=matches(edges,'invokes_request',first+'/a/items.json?tag=B&tag=A&q=%2F',a);
      assert.equal(call.length,1); assert.equal(call[0].edge.fromId,a);
      const phases=call[0].evidence.map(e=>[e.phase,e.status]);
      assert.ok(phases.some(([p,s])=>p==='attempt' && s===null));
      assert.ok(phases.some(([p,s])=>p==='response' && s===200));
      assert.ok(call[0].evidence.every(e=>e.actor==='application' && e.resourceId===null));
      const appB=edges.filter(e=>e.edge.contextPageId===b && e.edge.type==='invokes_request');
      assert.equal(appB.length,0);
      const saves=matches(edges,'collector_fetches',first+'/shared.js',a);
      assert.ok(saves.length && saves.every(e=>e.edge.actor==='collector'));
      assert.equal(wire.filter(e=>e.raw==='/a/items.json?tag=B&tag=A&q=%2F').length,1);
      return {phases,unknownCallerScript:true,unobservedBCalls:appB.length,collectorEvidence:saves.flatMap(row=>row.edge.evidenceIds)};
    });
    check(9,'same-URL overlapping app/collector reads and neutral Resource Timing',()=>{
      const {run,edges,wire,collectorRead}=get('main');
      const a=docs(run,'/a/',first).id;
      const app=matches(edges,'invokes_request',first+'/shared.js',a);
      const own=matches(edges,'collector_fetches',first+'/shared.js',a);
      assert.ok(app.some(e=>e.evidence.some(v=>v.actor==='application' && v.phase==='attempt')));
      assert.ok(own.some(e=>e.evidence.some(v=>v.actor==='collector' && v.phase==='attempt')));
      const reads=wire.filter(e=>e.raw==='/shared.js');
      assert.equal(reads.length,2);
      const appRead=reads.find(e=>e!==collectorRead);
      assert.ok(appRead && collectorRead.started<=appRead.started && appRead.finished<=collectorRead.finished);
      const timing=run.evidence.filter(e=>e.kind==='timing' && e.raw===first+'/shared.js');
      assert.ok(timing.length>=1 && timing.every(e=>e.actor==='unknown'));
      return {typedActors:[app[0].edge.actor,own[0].edge.actor],wire:reads.map(e=>[e.started,e.finished]),timingEntries:timing.length};
    });
    check(10,'cycles, query variants, request/depth/time/stream/total budgets terminate',()=>{
      const table={};
      for (const [name,code] of [['variants','query-variant-limit'],['requests','read-budget'],['depth','depth-limit'],['size','response-byte-limit'],
        ['total','total-byte-limit'],['duration','duration-limit'],['timeout','request-timeout']]) {
        const {run,wire}=get(name);
        assert.ok(run.endedAt && run.stopReason,'missing end '+name);
        assert.ok(run.issues.some(e=>e.code===code), name+' missing '+code+'; got '+run.issues.map(e=>e.code));
        assert.equal(wire.length,run.coverage.counts.collectorRequests);
        table[name]={reason:run.stopReason,issue:code,wireTargets:wire.map(e=>e.raw),wireAborts:wire.filter(e=>e.aborted).length,
          bytesRead:run.coverage.counts.responseBytesRead,bytesRetained:run.coverage.counts.bytesRetained};
      }
      assert.deepEqual(table.variants.wireTargets,['/cycle/?n=1','/cycle/?n=2']);
      assert.equal(table.requests.wireTargets.length,1); assert.equal(table.depth.wireTargets.length,1);
      assert.ok(table.size.bytesRead>150 && table.size.bytesRetained===0);
      assert.ok(table.total.bytesRetained<=190);
      assert.equal(table.duration.reason,'duration-limit');
      assert.ok(table.duration.wireAborts && table.timeout.wireAborts);
      const {run:small}=get('inventoryBudget');
      assert.ok(small.evidence.length<=2 && small.pages.length+small.endpoints.length+small.resources.length<=4);
      assert.ok(small.issues.some(e=>e.code==='candidate-limit') && small.issues.some(e=>e.code==='evidence-limit'));
      table.inventoryBudget={counts:small.coverage.counts,codes:small.issues.map(e=>e.code)};
      return table;
    });
    check(11,'exact origin and out-of-scope redirect',()=>{
      const {run,wire}=get('main');
      const external=docs(run,'/outside/',second);
      assert.ok(external && run.issues.some(e=>e.code==='outside-origin' && e.url===external.url));
      assert.ok(wire.some(e=>e.raw==='/go-out/'));
      assert.ok(run.issues.some(e=>e.url===first+'/go-out/' && ['read-failed','redirect-rejected'].includes(e.code)));
      const foreign=wire.filter(e=>e.origin==='second').length;
      assert.equal(foreign,0);
      return {allowedOrigins:run.settings.allowedOrigins,recordedForeignUrl:external.url,redirectRequest:'/go-out/',foreignWireRequests:foreign};
    });
    check(12,'snapshot makes zero new requests',()=>{
      const {run,wire}=get('snapshot');
      assert.equal(run.mode,'snapshot'); assert.ok(run.evidence.length>0);
      assert.equal(run.coverage.counts.collectorRequests,0); assert.equal(wire.length,0);
      return {evidence:run.evidence.length,collectorRequests:0,wireRequests:0};
    });
    check(13,'parsing HTML and JS creates no marker image, frame or code requests',()=>{
      const {run,edges,wire,marker}=get('main');
      const b=docs(run,'/b/',first);
      assert.ok(b);
      staticSyntax(edges,first+'/markers/parsed-code',b.id);
      assert.ok(matches(edges,'links_to',first+'/markers/parsed-frame',b.id).length);
      assert.equal(marker,null);
      const markerReads=wire.filter(e=>e.raw.startsWith('/markers/'));
      assert.equal(markerReads.length,0);
      const sourceMap=run.resources.find(r=>r.url===first+'/patterns.js.map');
      assert.ok(sourceMap && run.evidence.some(e=>e.sourceMapResourceId===sourceMap.id));
      assert.equal(wire.filter(e=>e.raw==='/patterns.js.map').length,0);
      return {parsedPage:b.url,observedScriptMarker:marker,markerWireRequests:markerReads.length,sourceMapReadCount:0,sourceMapResource:sourceMap.id};
    });
    check(14,'restricted responses retain links, partial data and unknown cause',()=>{
      const outcomes={};
      for (const [key,url] of [['csp',first+'/policy-target/'],['cors',second+'/without-cors/']]) {
        const {run,wire}=get(key);
        const issue=run.issues.find(e=>e.url===url && e.code==='read-failed');
        assert.ok(issue && run.endedAt && run.evidence.length);
        assert.ok(matches(index(run),'links_to',url).length);
        const own=matches(index(run),'collector_fetches',url).flatMap(e=>e.evidence);
        assert.ok(own.some(e=>e.phase==='failure' && e.status===null));
        const reached=wire.filter(e=>e.raw===new URL(url).pathname).length;
        assert.equal(reached,key==='csp'?0:1);
        outcomes[key]={issue:issue.code,partialEvidence:run.evidence.length,serverRequests:reached};
      }
      return outcomes;
    });
    check(15,'double paste, restoration, own cancellation and intact app traffic',()=>{
      const {facts,stopped,appStillOpen,appOutput,xhrOutput,frozen,newerWrapperKept,abortName,recordedFailure,wire}=get('lifecycle');
      assert.deepEqual(facts,{sameController:true,sameHook:true,runs:1,sameThis:true,sameArgs:true,samePromise:true});
      assert.ok(stopped.fetchRestored && stopped.openRestored && stopped.sendRestored && !stopped.appAborted);
      assert.equal(stopped.state,'stopped'); assert.equal(stopped.reason,'stopped');
      assert.ok(appStillOpen && frozen && newerWrapperKept);
      assert.deepEqual(appOutput,{untouched:true,body:'앱 응답 보존'});
      assert.equal(xhrOutput,'xhr · xhr body');
      assert.equal(wire.find(e=>e.raw==='/app-delay')?.body,'app body · 원문');
      assert.equal(wire.find(e=>e.raw==='/xhr-echo')?.body,'xhr body');
      assert.equal(abortName,'AbortError'); assert.ok(recordedFailure);
      const observe=get('observe');
      const locators=Object.fromEntries(observe.run.evidence.filter(e=>e.kind==='dom' && e.raw).map(e=>[e.raw,e.locator]));
      for (const raw of ['initial-shadow','changed-shadow']) assert.ok(locators[raw]?.shadowHostSelector);
      assert.ok(locators['late-document-node'] && locators['child-link']);
      assert.ok(observe.run.issues.some(e=>e.code==='inaccessible-frame'));
      assert.equal(observe.wire.length,0);
      return {facts,restored:[stopped.fetchRestored,stopped.openRestored,stopped.sendRestored],reason:stopped.reason,appStillOpen,
        responseUnusedBeforeAppRead:appOutput.untouched,newerWrapperKept,frozen,abortName,observedDomLocations:Object.keys(locators),
        applicationRequestBodySha256:hash('app body · 원문')};
    });
    assert.deepEqual(report.externalAttempts,[]);
    const result=get('main');
    if (result.scan.kind === 'wem.scan' && result.run.provenance.kind === 'browser' && result.run.endedAt) {
      const file='examples/example-scan.json';
      report.example={path:file,sha256:await writeBytes(resolve(root,file),result.exported),runId:result.run.id,
        counts:result.run.coverage.counts,download:result.download,source:'window.__WEM__.json() UTF-8'};
    }
  } catch (error) {
    report.setupErrors.harness = error.message;
  } finally {
    await browser?.close();
    await server?.close();
    report.endedAt=new Date().toISOString();
    report.passed=report.criteria.filter(c=>c.status==='passed').length;
    report.scenarios=Object.fromEntries(Object.entries(captured).map(([name,entry])=>{
      const run=entry.run || JSON.parse(entry.stopped.json).runs[0];
      const wire=entry.wire.map(({origin,raw,method,body,responseSha256,responseBytes,aborted})=>(
        {origin,raw,method,requestBodySha256:hash(body),responseSha256:responseSha256 || null,responseBytes:responseBytes ?? null,aborted}
      ));
      return [name,{runId:run.id,runJsonSha256:hash(JSON.stringify(run)),stopReason:run.stopReason,wire}];
    }));
    report.status=report.passed===15 && !Object.keys(report.setupErrors).length ? 'passed' : 'failed';
    await writeJson(resolve(root,'test-results/collector.json'),report);
    console.log('Collector Chromium ' + report.passed + '/15; test-results/collector.json');
    for (const c of report.criteria.filter(c=>c.status==='failed')) console.error(c.number,c.title,c.error);
    if (Object.keys(report.setupErrors).length) console.error(report.setupErrors);
    if (report.status!=='passed') process.exitCode=1;
  }
}
await main();

import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {readFile, writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';

const origin = 'https://viewer-fixture.invalid';
const textMarker = '</script><wem-input-marker></wem-input-marker><span data-wem-literal onclick="">한글</span>';
const snippetMarker = '<img data-wem-literal src="https://asset.fixture.invalid/icon.png" onload=""> javascript:void(0)';

function fixture(raw, empty = false) {
  const url = origin + '/workspace/';
  const run = {
    id:'input-fixture', seedUrl:url, mode:'snapshot', settings:{}, startedAt:raw.runs[0].startedAt,
    endedAt:raw.runs[0].endedAt, stopReason:'fixture-end', provenance:{kind:'fixture', source:'viewer-inputs'},
    sites:[], pages:[], resources:[], endpoints:[], edges:[], evidence:[], urls:[],
    pageMap:{pageIds:[], edgeIds:[]}, issues:[], coverage:{counts:{}, limitations:[]}
  };
  if (!empty) {
    run.sites.push({id:'site', origin, ip:null});
    run.pages.push({id:'home', siteId:'site', kind:'document', url, baseUrl:url});
    run.pageMap.pageIds.push('home');
    run.urls.push(url);
  }
  return {kind:'wem.scan', schemaVersion:'1.0', runs:[run]};
}

function reference(scan, id, path, fromId = 'home') {
  const run = scan.runs[0];
  const url = origin + path;
  const resourceId = fromId === 'home' ? null : fromId;
  run.endpoints.push({id, raw:path, resolution:'resolved', resolvedUrl:url, requestUrl:url,
    contextPageId:'home', baseUrl:run.seedUrl, rule:'fixture-reference', scope:'in'});
  run.evidence.push({id:'ev-' + id, kind:'syntax', actor:'unknown', contextPageId:'home', resourceId,
    raw:path, locator:{line:3,column:2}, snippet:'확인한 경로 ' + path, rule:'fixture-reference', confidence:'high'});
  run.edges.push({id:'edge-' + id, type:'references_endpoint', fromId, toId:id, contextPageId:'home',
    actor:'unknown', evidenceIds:['ev-' + id]});
  run.urls.push(url);
  return url;
}

function observeDocument() {
  if (window.__wemInputCheck) return;
  const observation = window.__wemInputCheck = {connected:0, policyViolations:[], states:[]};
  customElements.define('wem-input-marker', class extends HTMLElement {
    connectedCallback() { observation.connected++; }
  });
  window.addEventListener('securitypolicyviolation', event => {
    observation.policyViolations.push({directive:event.effectiveDirective, blocked:event.blockedURI});
  });
  function observeState() {
    const status = document.getElementById('load-state');
    if (status) new MutationObserver(() => observation.states.push(status.dataset.state))
      .observe(status,{attributes:true,attributeFilter:['data-state']});
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded',observeState,{once:true});
  else observeState();
}

async function content(page, name, value, wanted, drop = false) {
  const text = typeof value === 'string' ? value : JSON.stringify(value);
  if (drop) {
    await page.evaluate(({name,text}) => {
      const transfer = new DataTransfer();
      transfer.items.add(new File([text],name,{type:'application/json'}));
      window.dispatchEvent(new DragEvent('drop',{dataTransfer:transfer,bubbles:true,cancelable:true}));
    },{name,text});
  } else {
    await page.locator('#file-input').setInputFiles({name, mimeType:'application/json', buffer:Buffer.from(text)});
  }
  await page.waitForFunction(([label,state]) =>
    document.querySelector('#file-name').textContent === label && document.querySelector('#load-state').dataset.state === state,
    [name,wanted],{timeout:10000});
}

async function chooseEdge(page, originalId) {
  const edge = page.locator('#graph-svg g[data-edge-id]').filter({has:page.locator('path')});
  const id = await edge.evaluateAll((items, id) => items.find(el => el.dataset.originalId === id)?.dataset.edgeId, originalId);
  assert.ok(id, 'missing original edge ' + originalId);
  const match = page.locator('#graph-svg g[data-original-id="' + originalId + '"]');
  await match.focus();
  await page.keyboard.press('Enter');
  assert.equal(await page.locator('#inspector-content').getAttribute('data-selection-id'),id);
}

async function textInInspector(page) {
  assert.equal(await page.locator('#inspector .raw-text').first().textContent(),textMarker);
  assert.equal(await page.locator('#inspector .snippet').first().textContent(),snippetMarker);
  const counts = await page.evaluate(() => ({
    constructed:window.__wemInputCheck.connected, elements:document.querySelectorAll('wem-input-marker,[data-wem-literal]').length,
    eventAttributes:document.querySelectorAll('#inspector [onclick],#inspector [onload]').length,
    unsafeLinks:document.querySelectorAll('a[href^="javascript:" i]').length,
    policyViolations:window.__wemInputCheck.policyViolations.length
  }));
  assert.deepEqual(counts,{constructed:0,elements:0,eventAttributes:0,unsafeLinks:0,policyViolations:0});
  return counts;
}

async function downloadText(page, selector) {
  const done = page.waitForEvent('download');
  await page.locator(selector).click();
  const download = await done;
  assert.equal(await download.failure(),null);
  return {name:download.suggestedFilename(), text:await readFile(await download.path(),'utf8')};
}

async function inputStates(page, raw, viewerUrl) {
  await page.goto(viewerUrl);
  await page.locator('#load-state[data-state=empty]').waitFor();
  assert.equal(await page.locator('#graph-svg [data-node-id]').count(),0);
  const noData = fixture(raw,true);
  await content(page,'empty.json',noData,'empty');
  assert.match(await page.locator('#center-state').innerText(),/기록된 노드가 없습니다/);
  assert.ok(await page.locator('#fixture-badge').isVisible());
  const failed=structuredClone(noData);
  failed.runs[0].issues.push({code:'fixture-read-failed',message:'유효한 자료를 읽지 못한 수집'});
  await content(page,'partial.json',failed,'partial');
  assert.equal(await page.locator('#graph-svg [data-node-id]').count(),0);
  await page.locator('#diagnostics > summary').click();
  assert.match(await page.locator('#diagnostic-list').innerText(),/fixture-read-failed/);
  await content(page,'invalid.json','{', 'error');
  assert.equal(await page.locator('#graph-svg [data-node-id]').count(),0);
  assert.match(await page.locator('#center-state').innerText(),/JSON 구문/);
  await content(page,'future-scan.json',{...noData,schemaVersion:'9.0'},'unsupported-version');
  assert.match(await page.locator('#center-state').innerText(),/9\.0/);
  await content(page,'future-analysis.json',{kind:'wem.analysis',analysisVersion:'9.1'},'unsupported-version');
  assert.match(await page.locator('#center-state').innerText(),/9\.1/);
  const broken=fixture(raw);
  reference(broken,'broken','/lookup');
  broken.runs[0].edges[0].evidenceIds=['absent'];
  await content(page,'broken-reference.json',broken,'error');
  const states = await page.evaluate(() => [...new Set(window.__wemInputCheck.states)]);
  assert.ok(states.includes('loading'),'file loading state was never observed');
  return {noInputNodes:0,emptyNodes:0,failedNodes:0,invalidJSON:'error',brokenReference:'error',
    unsupported:['wem.scan 9.0','wem.analysis 9.1'],observedStates:states};
}

async function markersAndDownloads({page,raw,cli,temp}) {
  const input = fixture(raw), run = input.runs[0];
  reference(input,'literal','/literal');
  const endpoint = run.endpoints[0];
  Object.assign(endpoint,{raw:'javascript:void(0)',template:'javascript:void(0)',resolution:'unresolved',
    resolvedUrl:null,requestUrl:null,reason:'unsupported-scheme',scope:'unknown'});
  run.urls.pop();
  Object.assign(run.evidence[0],{raw:textMarker,snippet:snippetMarker});
  // The sentinel has no inline program. If markup becomes DOM, its registered element counts the connection.
  const text = JSON.stringify(input,null,2)+'\n';
  await content(page,'literal-markers.json',text,'ready',true);
  assert.ok(await page.locator('#fixture-badge').isVisible());
  await chooseEdge(page,'edge-literal');
  const result = {rawDOM:await textInInspector(page)};
  await page.locator('#graph-svg g[data-original-id="literal"]').focus();
  await page.keyboard.press('Enter');
  assert.equal(await page.locator('#inspector-content .full-url').first().textContent(),'javascript:void(0)');
  assert.equal(await page.locator('#inspector [data-action=open-url]').count(),0);
  const original = await downloadText(page,'#export-json');
  assert.equal(original.name,'literal-markers.json'); assert.equal(original.text,text);
  await page.locator('[data-view="table"]').click();
  await page.locator('#search').fill('javascript:void(0)');
  const view = JSON.parse((await downloadText(page,'[data-action="export-view"]')).text);
  assert.equal(view.kind,'wem.view'); assert.equal(view.fixture,true);
  assert.equal(view.filters.query,'javascript:void(0)'); assert.ok(view.rows.some(row=>row.type==='unresolved'));
  result.export = {originalBytes:Buffer.byteLength(text),bytesPreserved:true,fixture:view.fixture,filteredRows:view.rows.length};
  const json = join(temp,'literal-input.json'), report = join(temp,'literal-report.html');
  await writeFile(json,text); cli('report',json,'-o',report);
  await page.goto(pathToFileURL(report).href);
  await page.locator('#load-state[data-state=ready]').waitFor();
  await chooseEdge(page,'edge-literal');
  result.reportDOM = await textInInspector(page);
  assert.deepEqual(await page.locator('#wem-data').evaluate(el=>JSON.parse(el.textContent)),input);
  return result;
}

async function routeGroup({page,raw,cli,temp}) {
  const input = fixture(raw), run = input.runs[0];
  run.resources.push({id:'script',kind:'script',url:origin+'/routes.js',acquisition:'fixture',parseStatus:'parsed'});
  run.urls.push(origin+'/routes.js');
  run.evidence.push({id:'ev-script',kind:'dom',actor:'unknown',contextPageId:'home',resourceId:null,raw:'/routes.js',
    locator:{selector:'script#routes'},rule:'script-src',confidence:'high'});
  run.edges.push({id:'load-script',type:'references_script',fromId:'home',toId:'script',contextPageId:'home',actor:'unknown',evidenceIds:['ev-script']});
  reference(input,'order-123','/orders/123','script');
  reference(input,'order-456','/orders/456','script');
  const source = join(temp,'route-candidates.scan.json'), target = join(temp,'route-candidates.analysis.json');
  await writeFile(source,JSON.stringify(input)); cli('normalize',source,'--route-groups','--derive','-o',target);
  const analysis = JSON.parse(await readFile(target,'utf8'));
  const group=analysis.graph.groups.find(g=>g.candidate && g.rule==='numeric-or-uuid-path');
  assert.ok(group); assert.equal(group.memberIds.length,2);
  assert.equal(analysis.graph.edges.filter(e=>e.type==='invokes_request').length,0);
  const candidateEdges=analysis.graph.edges.filter(e=>e.derived);
  assert.equal(candidateEdges.length,2);
  await content(page,'route-candidates.analysis.json',analysis,'ready');
  const toggle=page.locator('#groups [data-group-id="'+group.id+'"]');
  await toggle.click();
  assert.equal(await page.locator('#graph-svg [data-group-node-id="'+group.id+'"]').count(),1);
  assert.match(await page.locator('#inspector-content').innerText(),/후보 그룹/);
  const members=await page.locator('#inspector [data-select=node]').evaluateAll(items=>items.map(el=>el.dataset.id).sort());
  assert.deepEqual(members,[...group.memberIds].sort());
  await toggle.click();
  for (const id of group.memberIds) assert.equal(await page.locator('#graph-svg [data-node-id="'+id+'"]').count(),1);
  assert.equal(await page.locator('#graph-svg [data-relation=page_endpoint_candidate]').count(),candidateEdges.length);
  await page.locator('[data-relation-class=static]').uncheck();
  await page.locator('[data-relation-class=derived]').uncheck();
  assert.equal(await page.locator('[data-relation-class=application]').isChecked(),true);
  assert.equal(await page.locator('#graph-svg [data-edge-id]').count(),0);
  return {group:group.label,members:members.length,derivedEdges:candidateEdges.length,applicationEdgesShown:0};
}

async function largeAndNarrow(page, raw) {
  const scan=fixture(raw);
  for (let i=0;i<1000;i++) reference(scan,'item-'+i,'/items/'+i);
  const label='마지막-경로', longUrl=reference(scan,'long-tail','/'+label+'?설명='+'한글자료'.repeat(160)+'&키=값&키=%2F');
  await content(page,'large-fixture.json',scan,'ready');
  const n=await page.locator('#graph-svg [data-node-id]').count(), e=await page.locator('#graph-svg [data-edge-id]').count();
  assert.equal(n,18); assert.ok(e>0 && e<=40);
  assert.match(await page.locator('#visible-count').innerText(),/상한/);
  await page.locator('[data-view=table]').click();
  assert.equal(await page.locator('#results-table tbody tr').count(),25);
  await page.locator('[data-action=next]').click();
  assert.match(await page.locator('#page-range').textContent(),/^26–50/);
  await page.setViewportSize({width:390,height:844});
  await page.emulateMedia({reducedMotion:'reduce'});
  await page.locator('[data-view=graph]').click();
  const restingBorder = await page.locator('.search-field').evaluate(el => getComputedStyle(el).borderTopColor);
  await page.keyboard.press('/');
  assert.equal(await page.evaluate(()=>document.activeElement.id),'search');
  const focusRing = await page.locator('#search').evaluate(el => {
    const border = getComputedStyle(el.closest('.search-field'));
    return {keyboardVisible:el.matches(':focus-visible'), color:border.borderTopColor, width:parseFloat(border.borderTopWidth)};
  });
  assert.ok(focusRing.keyboardVisible && focusRing.color !== restingBorder && focusRing.width >= 1);
  await page.locator('#search').fill(label);
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowUp');
  await page.keyboard.press('Enter');
  assert.equal(await page.locator('#inspector-content').getAttribute('data-selection-kind'),'node');
  await page.locator('.mobile-tools [data-action=inspector]').click();
  const display=page.locator('#inspector-content .full-url').first();
  assert.ok(await display.isVisible()); assert.equal(await display.textContent(),longUrl);
  const dimensions=await display.evaluate(el=>({
    textWidth:el.scrollWidth,available:el.clientWidth,height:el.getBoundingClientRect().height,
    lineHeight:parseFloat(getComputedStyle(el).lineHeight),documentWidth:document.documentElement.scrollWidth,
    viewport:innerWidth,reducedMotion:matchMedia('(prefers-reduced-motion: reduce)').matches
  }));
  assert.ok(dimensions.textWidth<=dimensions.available+1 && dimensions.height>dimensions.lineHeight*2);
  assert.equal(dimensions.documentWidth,dimensions.viewport); assert.equal(dimensions.reducedMotion,true);
  const motion = await page.locator('#graph-world .graph-node.selected .node-shape').evaluate(el => ({
    animation:getComputedStyle(el).animationName, transition:getComputedStyle(el).transitionDuration,
    filter:getComputedStyle(el).filter
  }));
  assert.deepEqual(motion,{animation:'none',transition:'0s',filter:'none'});
  const hangulPainted = await page.evaluate(()=>{
    const canvas=document.createElement('canvas'); canvas.width=80; canvas.height=26;
    const ctx=canvas.getContext('2d'); ctx.font='18px '+getComputedStyle(document.body).fontFamily;
    function pixels(text){ctx.clearRect(0,0,80,26);ctx.fillText(text,0,20);return ctx.getImageData(0,0,80,26).data;}
    const hangul=pixels('한글'),missing=pixels('\u0378\u0378');
    return hangul.some((v,index)=>v!==missing[index]);
  });
  assert.equal(hangulPainted,true,'Korean glyphs rendered like missing glyphs');
  await page.keyboard.press('Escape');
  assert.equal(await page.locator('#inspector').isVisible(),false);
  await page.locator('#search').fill('존재하지않는검색어');
  assert.equal(await page.locator('#load-state').getAttribute('data-state'),'no-match');
  return {totalNodes:1003,totalEdges:1001,visibleNodes:n,visibleEdges:e,tablePageSize:25,
    reachedLastNode:true,longUrlCharacters:longUrl.length,hangulPainted,focusRing,motion,dimensions};
}

async function narrowScreenshot(page, analysis, reportUrl, output) {
  await page.goto(reportUrl);
  await page.locator('#graph-svg [data-node-id]').first().waitFor();
  const observed = analysis.graph.edges.filter(e=>e.type==='invokes_request');
  const targets=observed.map(e=>analysis.graph.nodes.find(n=>n.id===e.targetId));
  const target=targets.find(node=>node?.label.includes('?')) ?? targets[0];
  assert.ok(target,'actual example needs an application observation');
  await page.keyboard.press('/');
  await page.locator('#search').fill(target.label);
  await page.keyboard.press('Enter');
  assert.equal(await page.locator('#inspector-content').getAttribute('data-selection-id'),target.id);
  await page.locator('.mobile-tools [data-action=inspector]').click();
  await page.locator('#neighbors').click();
  await page.locator('#scope-strip').waitFor();
  assert.equal(await page.locator('#graph-svg [data-relation=invokes_request]').count(),1);
  await page.screenshot({path:output,animations:'disabled'});
  return {width:390,height:844,selectedId:target.id,selectedUrl:target.label,file:'docs/screenshots/narrow.png'};
}

export async function checkInputs({page, root, temp, raw, analysis, record}) {
  const reportUrl=page.url();
  assert.ok(reportUrl.startsWith('file:'),'checkInputs expects the standalone example report');
  const oldViewport=page.viewportSize();
  const requests=[],errors=[];
  const onRequest=req=>{if (/^https?:/i.test(req.url())) requests.push(req.url());};
  const onSocket=ws=>requests.push(ws.url());
  const onError=error=>errors.push(error.message);
  page.on('request',onRequest);page.on('websocket',onSocket);page.on('pageerror',onError);
  await page.addInitScript(observeDocument);
  const cli=(...args)=>execFileSync(process.env.PYTHON || 'python3',['-I','-S','-B',join(root,'dist','wem.pyz'),...args],{encoding:'utf8'});
  const results=record.inputCases={};
  try {
    await page.setViewportSize({width:1320,height:880});
    results.states=await inputStates(page,raw,pathToFileURL(join(root,'dist','wem-viewer.html')).href);
    results.markers=await markersAndDownloads({page,raw,cli,temp});
    results.candidates=await routeGroup({page,raw,cli,temp});
    results.largeAndNarrow=await largeAndNarrow(page,raw);
    results.screen=await narrowScreenshot(page,analysis,reportUrl,join(root,'docs','screenshots','narrow.png'));
    results.networkAttempts=requests; results.pageErrors=errors;
    assert.deepEqual(requests,[]); assert.deepEqual(errors,[]);
  } finally {
    page.off('request',onRequest);page.off('websocket',onSocket);page.off('pageerror',onError);
    if (oldViewport) await page.setViewportSize(oldViewport);
    await page.emulateMedia({reducedMotion:null});
  }
}

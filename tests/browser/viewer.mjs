import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {copyFile, mkdir, mkdtemp, readFile, readdir, rename, rm, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {basename, join} from 'node:path';
import {fileURLToPath, pathToFileURL} from 'node:url';
import {launchBrowser} from './launch.mjs';
import {checkInputs} from './viewer-inputs.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const temp = await mkdtemp(join(tmpdir(), 'wem-viewer-'));
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const record = {startedAt: new Date().toISOString(), files: {}, httpAttempts: [], pageErrors: []};
const sources = ['dist/wem-viewer.html', 'dist/wem.pyz', 'examples/example-scan.json',
  'examples/example-analysis.json', 'examples/example-report.html'];
const raw = JSON.parse(await readFile(join(root, sources[2]), 'utf8'));
const analysis = JSON.parse(await readFile(join(root, sources[3]), 'utf8'));
const run = raw.runs[0];
const graph = analysis.graph;
const categories = ['static', 'application', 'collector', 'derived'];
const screenshots = join(root, 'docs/screenshots');
const inspector = '#inspector-content';
const graphNodes = '#graph-world [data-node-id]';
const graphEdges = '#graph-world [data-edge-id]';
const layer = category => '[data-relation-class="' + category + '"]';
const attribute = (name, value) => '[' + name + '="' + value + '"]';
const evidenceKey = ref => JSON.stringify([ref.runId, ref.id]);
const sorted = items => [...items].sort();

function expectedClass(edge) {
  if (edge.derived) return 'derived';
  if (edge.type === 'collector_fetches') return 'collector';
  if (edge.type === 'invokes_request') return 'application';
  return 'static';
}

async function openWithPicker(page, path) {
  const chooser = page.waitForEvent('filechooser');
  await page.locator('#open-json').click();
  await (await chooser).setFiles(path);
  await page.waitForFunction(name => document.querySelector('#file-name').textContent === name &&
    ['ready', 'partial'].includes(document.querySelector('#load-state').dataset.state), basename(path));
}

async function getEvidence(page) {
  const cards = page.locator(inspector + ' details[data-evidence-id]');
  return cards.evaluateAll(entries => entries.map(card => ({
    runId: card.dataset.runId, id: card.dataset.evidenceId,
    raw: card.querySelector('.raw-text')?.textContent
  })));
}

async function raiseCanvasLimit(page) {
  if (!await page.locator('#advanced').evaluate(el => el.open)) {
    await page.locator('#advanced > summary').click();
  }
  await page.locator('#node-budget').selectOption('120');
  await page.locator('#edge-budget').selectOption('240');
  await page.locator(layer('collector')).check();
}

// The expected IDs and evidence come from the on-disk input, independent of the viewer model.
async function inspectEveryEdge(page) {
  await raiseCanvasLimit(page);
  const shown = await page.locator(graphEdges).evaluateAll(els => els.map(el => el.dataset.edgeId));
  assert.deepEqual(sorted(shown), sorted(graph.edges.map(edge => edge.id)));
  const rawEvidence = new Map(analysis.source.runs.flatMap(r => r.evidence.map(ev => [evidenceKey({runId:r.id, id:ev.id}), ev])));
  let refs = 0;
  for (const edge of graph.edges) {
    await page.locator('#graph-world ' + attribute('data-edge-id', edge.id)).press('Enter');
    assert.equal(await page.locator(inspector).getAttribute('data-selection-id'), edge.id);
    const cards = await getEvidence(page);
    assert.deepEqual(sorted(cards.map(evidenceKey)), sorted(edge.evidenceRefs.map(evidenceKey)));
    for (const card of cards) {
      const original = rawEvidence.get(evidenceKey(card));
      if (original.raw !== null) assert.equal(card.raw, original.raw);
    }
    if (edge.derived) {
      const basis = page.locator(inspector + ' [data-select="edge"]');
      assert.deepEqual(sorted(await basis.evaluateAll(els => els.map(el => el.dataset.id))), sorted(edge.basisEdgeIds));
      assert.ok((await page.locator(inspector).innerText()).includes(edge.derivationRule));
    }
    refs += cards.length;
  }
  return {edges: shown.length, evidenceReferences: refs, sortedEdgeIdsSha256: sha(sorted(shown).join('\n'))};
}

async function singleCategoryCounts(page) {
  const counts = {};
  for (const category of categories) {
    for (const name of categories) await page.locator(layer(name)).setChecked(name === category);
    const items = await page.locator(graphEdges).evaluateAll(els => els.map(el => ({id:el.dataset.edgeId, cls:el.dataset.class})));
    const expected = graph.edges.filter(edge => expectedClass(edge) === category);
    assert.deepEqual(sorted(items.map(it => it.id)), sorted(expected.map(edge => edge.id)));
    assert.ok(items.every(it => it.cls === category));
    const shown = Number(await page.locator('#canvas-counts').getAttribute('data-edges'));
    const hidden = Number((await page.locator('#visible-count').innerText()).match(/관계 (\d+)/)[1]);
    assert.equal(shown, expected.length);
    assert.equal(shown + hidden, graph.edges.length);
    counts[category] = {shown, hidden};
  }
  await page.locator('#reset-filters').click();
  return counts;
}

async function saveFrom(page, selector) {
  const download = page.waitForEvent('download');
  await page.locator(selector).click();
  return readFile(await (await download).path());
}

async function checkNavigation(page) {
  await page.locator('#search').fill('items.json');
  await page.locator('#search').press('Enter');
  const selected = await page.locator(inspector).getAttribute('data-selection-id');
  assert.ok(graph.nodes.find(node => node.id === selected).label.includes('items.json'));
  assert.equal(await page.locator('#graph-svg').evaluate(el => el === document.activeElement), true);
  await page.locator('[data-view="table"]').click();
  assert.equal(await page.locator('tr.selected').getAttribute('data-row-id'), selected);
  await page.locator('#reset-filters').click();
  await page.locator('[data-summary="edge"]').click();
  const row = page.locator('tr[data-row-kind="edge"]').first();
  const edgeId = await row.getAttribute('data-row-id');
  await row.locator('button').click();
  assert.equal(await page.locator(inspector).getAttribute('data-selection-id'), edgeId);
  await page.locator('[data-view="graph"]').click();
  assert.equal(await page.locator(graphEdges + '.selected').getAttribute('data-edge-id'), edgeId);
  await page.locator(inspector + ' [data-select="node"]').first().click();
  await page.locator('#neighbors').click();
  assert.match(await page.locator('#scope-description').innerText(), /1-hop/);
  const firstHop = await page.locator(graphNodes).count();
  await page.locator('#expand-neighbors').click();
  assert.match(await page.locator('#scope-description').innerText(), /2-hop/);
  const secondHop = await page.locator(graphNodes).count();
  assert.ok(secondHop >= firstHop);
  await page.locator('[data-action="clear-neighbors"]').click();
  await page.locator('[data-view="map"]').click();
  const mapTypes = await page.locator(graphEdges).evaluateAll(els => els.map(el => el.dataset.relation));
  assert.ok(mapTypes.length && mapTypes.every(type => ['links_to','has_route'].includes(type)));
  assert.equal(mapTypes.length, run.pageMap.edgeIds.length);
  await page.locator('[data-view="graph"]').click();
  await page.locator('#fit').click();
  const fit = await page.locator('#graph-world').getAttribute('transform');
  await page.locator('#zoom-in').click();
  const zoom = await page.locator('#graph-world').getAttribute('transform');
  await page.locator('#graph-svg').press('ArrowRight');
  assert.notEqual(zoom, fit);
  assert.notEqual(await page.locator('#graph-world').getAttribute('transform'), zoom);
  await page.locator('#fit').click();
  assert.equal(await page.locator('#graph-world').getAttribute('transform'), fit);
  const stage = await page.locator('#graph-svg').boundingBox();
  const x = stage.x + 6, y = stage.y + 6;
  await page.mouse.move(x,y);
  await page.mouse.down();
  await page.mouse.move(x + 43,y + 24);
  await page.mouse.up();
  assert.notEqual(await page.locator('#graph-world').getAttribute('transform'), fit);
  await page.locator('#fit').click();
  assert.equal(await page.locator('#graph-world').getAttribute('transform'), fit);
  await page.locator('[data-summary="evidence"]').click();
  assert.ok(await page.locator('#diagnostic-list [data-evidence-id]').count() > 0);
  await page.locator('#diagnostics > summary').click();
  return {searchSelected: selected, tableEdge: edgeId, firstHop, secondHop, pageMapEdges: mapTypes.length,
    keyboardPan:true, pointerPan:true, fitRestored:true};
}

async function checkGroups(page) {
  const group = [...graph.groups].sort((a,b) => b.memberIds.length - a.memberIds.length)[0];
  const toggle = page.locator('#groups ' + attribute('data-group-id', group.id));
  await toggle.click();
  assert.equal(await toggle.getAttribute('aria-expanded'), 'false');
  assert.equal(await page.locator('#graph-world [data-group-node-id]').count(), 1);
  while (await page.locator(inspector + ' [data-action="more-details"]').count()) {
    await page.locator(inspector + ' [data-action="more-details"]').first().click();
  }
  const members = await page.locator(inspector + ' [data-select="node"]').evaluateAll(els => els.map(el => el.dataset.id));
  assert.deepEqual(sorted(members), sorted(group.memberIds));
  const internal = graph.edges.filter(edge => members.includes(edge.sourceId) && members.includes(edge.targetId));
  const links = page.locator(inspector + ' [data-select="edge"]');
  assert.deepEqual(sorted(await links.evaluateAll(els => els.map(el => el.dataset.id))), sorted(internal.map(e => e.id)));
  const chosen = internal.find(edge => edge.derived) ?? internal[0];
  await page.locator(inspector + ' ' + attribute('data-id', chosen.id)).click();
  assert.equal(await toggle.getAttribute('aria-expanded'), 'true');
  assert.deepEqual(sorted((await getEvidence(page)).map(evidenceKey)), sorted(chosen.evidenceRefs.map(evidenceKey)));
  return {members: members.length, internalEdges: internal.length, reopened: chosen.id};
}

let browser;
try {
  await mkdir(screenshots, {recursive:true});
  for (const path of sources) record.files[path] = sha(await readFile(join(root, path)));
  browser = await launchBrowser();
  record.chromium = browser.version();
  const context = await browser.newContext({offline:true, serviceWorkers:'block', viewport:{width:1500,height:900}, locale:'ko-KR'});
  context.on('request', req => { if (/^https?:/.test(req.url())) record.httpAttempts.push(req.url()); });
  await context.route(/^https?:/, route => route.abort());
  const page = await context.newPage();
  page.setDefaultTimeout(6000);
  page.on('pageerror', err => record.pageErrors.push(String(err)));
  await page.goto(pathToFileURL(join(root, sources[0])).href);
  assert.equal(await page.locator('#load-state').getAttribute('data-state'), 'empty');
  await openWithPicker(page, join(root, sources[2]));
  assert.equal(Number(await page.locator('[data-summary="edge"] b').textContent()), run.edges.length);
  assert.equal(await page.locator(inspector + ' .inspect-lead .full-url').textContent(), run.seedUrl);
  const rawEdge = page.locator(graphEdges).first();
  const originalId = await rawEdge.getAttribute('data-original-id');
  await rawEdge.press('Enter');
  assert.deepEqual(sorted((await getEvidence(page)).map(ref => ref.id)), sorted(run.edges.find(e => e.id === originalId).evidenceIds));
  const rawSha = sha(await saveFrom(page, '#export-json'));
  assert.equal(rawSha, record.files[sources[2]]);
  record.raw = {directEdges:run.edges.length, openedEdge:originalId, exportedSha256:rawSha};

  await openWithPicker(page, join(root, sources[3]));
  assert.equal(await page.locator(inspector + ' .inspect-lead .full-url').textContent(), run.seedUrl);
  assert.equal(await page.locator(layer('collector')).isChecked(), false);
  assert.equal(await page.locator('#graph-world [data-class="collector"]').count(), 0);
  const desktop = await page.evaluate(() => {
    const box = id => {const r = document.getElementById(id).getBoundingClientRect(); return {left:r.left, right:r.right, width:r.width};};
    return {viewport:[innerWidth,innerHeight], layers:box('layers'), graph:box('graph-svg'), inspector:box('inspector'),
      nodes:Number(document.querySelector('#canvas-counts').dataset.nodes), edges:Number(document.querySelector('#canvas-counts').dataset.edges)};
  });
  assert.ok(desktop.layers.right <= desktop.graph.left && desktop.graph.right <= desktop.inspector.left && desktop.graph.width > 500);
  await page.locator('#toast').waitFor({state:'hidden'});
  await page.screenshot({path:join(screenshots,'graph.png')});
  record.desktop = desktop;
  record.analysis = await inspectEveryEdge(page);
  record.categories = await singleCategoryCounts(page);
  await page.locator('[data-summary="edge"]').click();
  const exported = JSON.parse(await saveFrom(page, '[data-action="export-view"]'));
  assert.equal(exported.kind,'wem.view');
  assert.deepEqual(sorted(exported.rows.map(edge => edge.id)), sorted(graph.edges.filter(e => expectedClass(e) !== 'collector').map(e => e.id)));
  await page.locator('[data-view="graph"]').click();
  record.navigation = await checkNavigation(page);
  record.group = await checkGroups(page);

  const isolated = join(temp, 'standalone');
  await mkdir(isolated);
  await copyFile(join(root, sources[4]),join(isolated, 'report.html'));
  assert.deepEqual(await readdir(isolated), ['report.html']);
  await page.goto(pathToFileURL(join(isolated, 'report.html')).href);
  await page.locator(graphNodes).first().waitFor();
  record.standalone = await inspectEveryEdge(page);
  assert.deepEqual(record.standalone, record.analysis);
  await checkInputs({page, root, temp, raw, analysis, record});
  assert.deepEqual(record.httpAttempts, []);
  assert.deepEqual(record.pageErrors, []);
  record.screenshots = {};
  for (const name of ['graph.png', 'narrow.png']) record.screenshots[name] = sha(await readFile(join(screenshots, name)));
  record.endedAt = new Date().toISOString();
  record.outcome = 'passed';
  const path = join(root, 'test-results/viewer.json');
  await mkdir(join(root,'test-results'), {recursive:true});
  await writeFile(path + '.tmp', JSON.stringify(record, null, 2) + '\n');
  await rename(path + '.tmp', path);
  console.log('Offline scan, analysis and isolated report passed:', record.analysis.edges, 'edges inspected in each normalized view.');
} finally {
  if (browser) await browser.close();
  await rm(temp, {recursive:true, force:true});
}

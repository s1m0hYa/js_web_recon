import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {createServer} from 'node:http';
import {mkdtemp, readFile, writeFile, mkdir, rm, rename} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath, pathToFileURL} from 'node:url';
import {launchBrowser} from './launch.mjs';

const root = fileURLToPath(new URL('../../',import.meta.url));
const pkg = JSON.parse(await readFile(join(root,'package.json'),'utf8'));
const temp = await mkdtemp(join(tmpdir(),'wem-zip-check-'));
const python = process.env.PYTHON || 'python3';
const sha = data => createHash('sha256').update(data).digest('hex');
const record = {version:pkg.version,testedAt:new Date().toISOString(),archives:{},files:{},examples:{},httpAttempts:[]};
let browser, server;
try {
  for (const variant of ['portable','source']) {
    const path = join(root,'release','wem-v'+pkg.version+'-'+variant+'.zip');
    const to = join(temp, variant);
    await mkdir(to);
    execFileSync(python,['-I','-S','-c',[
      'from pathlib import PurePosixPath',
      'from zipfile import ZipFile',
      'import sys',
      'with ZipFile(sys.argv[1]) as z:',
      ' assert not z.testzip()',
      ' assert all(not PurePosixPath(n).is_absolute() and ".." not in PurePosixPath(n).parts for n in z.namelist())',
      ' assert all(not {".git", ".cache", "node_modules", "__pycache__"}.intersection(PurePosixPath(n).parts) for n in z.namelist())',
      ' z.extractall(sys.argv[2])',
    ].join('\n'),path,to]);
    record.archives[variant] = sha(await readFile(path));
  }
  const portable = join(temp,'portable'), dist = join(portable,'dist');
  const sourceTree = join(temp,'source');
  for (const file of ['endpoint-mapper.console.js','wem-viewer.html','wem.pyz']) {
    const digest = sha(await readFile(join(dist,file)));
    assert.equal(digest,sha(await readFile(join(root,'dist',file))));
    assert.equal(digest,sha(await readFile(join(sourceTree,'dist',file))));
    record.files[file] = digest;
  }
  for (const file of ['example-scan.json','example-analysis.json','example-report.html']) {
    const digest = sha(await readFile(join(root,'examples',file)));
    for (const directory of [portable,sourceTree]) assert.equal(digest,sha(await readFile(join(directory,'examples',file))));
    record.examples[file] = digest;
  }
  const checks = execFileSync(python,['-I','-S','-B','scripts/verify_python.py'],{cwd:sourceTree,encoding:'utf8'});
  assert.match(checks,/Python acceptance 9\/9 \(passed\)/);
  record.sourcePythonAcceptance = 9;
  server = createServer((_req,res) => {
    res.writeHead(200,{'content-type':'text/html; charset=utf-8'});
    res.end('<title>배포 확인</title><a href="guide/">안내</a><script>function later(){return fetch("items.json")}</script>');
  });
  await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve);});
  browser = await launchBrowser();
  record.browser = browser.version();
  const context = await browser.newContext();
  const page = await context.newPage();
  await page.goto('http://127.0.0.1:'+server.address().port+'/');
  await page.evaluate(()=>{window.__WEM_OPTIONS__={mode:'snapshot'};});
  await page.evaluate(await readFile(join(dist,'endpoint-mapper.console.js'),'utf8'));
  await page.waitForFunction(()=>window.__WEM__?.status().state==='completed');
  const scan = join(temp,'fresh.json'), analysis = join(temp,'analysis.json'), report = join(temp,'report.html');
  await writeFile(scan,await page.evaluate(()=>window.__WEM__.json()));
  const source = JSON.parse(await readFile(scan,'utf8'));
  assert.equal(source.runs[0].coverage.counts.collectorRequests,0);
  assert.ok(source.runs[0].edges.some(e=>e.type==='references_endpoint'));
  const cli = (...args)=>execFileSync(python,['-I','-S',join(dist,'wem.pyz'),...args],{encoding:'utf8'}).trim();
  assert.match(cli('validate',scan),/OK/);
  cli('normalize',scan,'-o',analysis);
  cli('report',analysis,'-o',report);
  const srcResult = execFileSync(python,['-B','-S','-m','wem','summary',scan],{
    cwd:join(temp,'source','python'),encoding:'utf8'});
  assert.deepEqual(JSON.parse(srcResult),JSON.parse(cli('summary',scan)));
  await context.close();
  const offline = await browser.newContext({offline:true,serviceWorkers:'block'});
  offline.on('request', req=>{if (/^https?:/.test(req.url())) record.httpAttempts.push(req.url());});
  const viewer = await offline.newPage();
  await viewer.goto(pathToFileURL(join(dist,'wem-viewer.html')).href);
  await viewer.locator('#file-input').setInputFiles(scan);
  await viewer.locator('#graph-svg [data-edge-id]').first().focus();
  await viewer.keyboard.press('Enter');
  await viewer.locator('#inspector-content[data-selection-kind="edge"]').waitFor();
  assert.ok(await viewer.locator('#inspector-content [data-evidence-id]').count());
  await viewer.goto(pathToFileURL(report).href);
  await viewer.locator('#graph-svg [data-node-id]').first().waitFor();
  assert.deepEqual(record.httpAttempts,[]);
  record.snapshot = {pages:source.runs[0].pages.length,edges:source.runs[0].edges.length};
  record.outcome = 'passed';
  const evidence = join(root,'release','verification.json');
  await writeFile(evidence+'.tmp',JSON.stringify(record,null,2)+'\n');
  await rename(evidence+'.tmp',evidence);
  console.log('Portable console, source CLI, zipapp, standalone viewer and report passed.');
} finally {
  if (browser) await browser.close();
  if (server?.listening) await new Promise(resolve=>server.close(resolve));
  await rm(temp,{recursive:true,force:true});
}

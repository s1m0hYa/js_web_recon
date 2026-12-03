import {build} from 'esbuild';
import {readFile, mkdir, writeFile, rename, rm} from 'node:fs/promises';
import {dirname, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {randomUUID} from 'node:crypto';
import {execFileSync} from 'node:child_process';

const root = fileURLToPath(new URL('../', import.meta.url));
process.chdir(root);
const text = path => readFile(path, 'utf8');
async function save(path, data) {
  await mkdir(dirname(resolve(path)), {recursive:true});
  const tmp = path + '.' + randomUUID() + '.tmp';
  try {
    await writeFile(tmp, data);
    await rename(tmp, path);
  } finally { await rm(tmp, {force:true}); }
}
async function bundle(entry, opts = {}) {
  const result = await build({entryPoints:[entry], bundle:true, platform:'browser', format:'iife',
    target:'chrome100', charset:'utf8', minify:true, legalComments:'inline', write:false, ...opts});
  if (result.outputFiles.length !== 1) throw Error('Expected a single bundle for ' + entry);
  return result.outputFiles[0].text;
}
function insertOnce(html, marker, content) {
  if (html.split(marker).length !== 2) throw Error('Expected one template marker ' + marker);
  return html.replace(marker, () => content);
}
const licenses = [
  ['acorn','8.19.0','LICENSE','https://github.com/acornjs/acorn'],
  ['parse5','7.3.0','LICENSE','https://github.com/inikulin/parse5'],
  ['entities','6.0.1','LICENSE','https://github.com/fb55/entities'],
  ['esbuild','0.25.12','LICENSE.md','https://github.com/evanw/esbuild']
];
const notices = ['Web Endpoint Mapper v1.0.0 — Third-party notices\n'];
for (const [pkg, version, license, url] of licenses) {
  const folder = 'node_modules/' + pkg + '/';
  const meta = JSON.parse(await text(folder + 'package.json'));
  if (meta.version !== version) throw Error('Update third-party notices for ' + pkg);
  notices.push(pkg + ' ' + version + '\n' + url + '\n\n' + (await text(folder + license)).trim());
}
const noticesText = notices.join('\n\n') + '\n';
const [consoleJS, viewerJS, css, skeleton] = await Promise.all([
  bundle('src/collector/entry.js'), bundle('src/viewer/app.js'),
  bundle('src/viewer/styles/theme.css'), text('src/viewer/index.html')
]);
const collector = '/*! Web Endpoint Mapper v1.0.0\n' + noticesText + '*/\n' + consoleJS;
const styled = insertOnce(skeleton, '<!-- WEM_STYLES -->', '<style>' + css + '</style>');
const viewer = insertOnce(styled, '<!-- WEM_APP -->', '<script>' + viewerJS + '</script>');
await save('dist/endpoint-mapper.console.js', collector);
await save('dist/wem-viewer.html', viewer);
await save('python/wem/templates/viewer.html', viewer);
for (const name of ['report.schema.json','analysis.schema.json']) {
  await save('python/wem/templates/' + name, await text('contracts/' + name));
}
await save('THIRD_PARTY_NOTICES', noticesText);
execFileSync(process.env.PYTHON || 'python3', ['scripts/build_zipapp.py'], {stdio:'inherit'});
console.log('Built dist/endpoint-mapper.console.js, dist/wem-viewer.html and dist/wem.pyz');

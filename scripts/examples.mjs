import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';

process.chdir(fileURLToPath(new URL('../', import.meta.url)));
const run = (...args) => execFileSync(process.env.PYTHON || 'python3',
  ['-I','-S','dist/wem.pyz',...args], {stdio:'inherit'});
const scan = 'examples/example-scan.json', analysis = 'examples/example-analysis.json';
run('validate', scan);
run('normalize', scan, '--derive', '--route-groups', '-o', analysis);
run('validate', analysis);
run('report', analysis, '-o', 'examples/example-report.html');

import {createHash} from 'node:crypto';
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';

const paths = {
  '/a/': ['collector/main.html', 'text/html'],
  '/b/': ['collector/second.html', 'text/html'],
  '/patterns.js': ['collector/patterns.js', 'text/javascript'],
  '/shared.js': ['shared-script/shared.js', 'text/javascript'],
  '/modules/start.js': ['collector/modules/start.js', 'text/javascript'],
  '/modules/leaf.js': ['collector/modules/leaf.js', 'text/javascript'],
  '/a/items.json': ['shared-script/a/items.json', 'application/json'],
  '/b/items.json': ['shared-script/b/items.json', 'application/json'],
};
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const html = (body, head = '') => '<!doctype html><html lang="ko"><head><meta charset="utf-8"><link rel="icon" href="data:,"><title>로컬 검증</title>'+head+'</head><body>'+body+'</body></html>';

async function publicFiles() {
  const files = new Map();
  for (const [path, [name, type]] of Object.entries(paths)) {
    const bytes = await readFile(new URL('./fixtures/' + name, import.meta.url));
    files.set(path, {bytes, type, hash: hash(bytes)});
  }
  return files;
}
async function listen(server) {
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  return 'http://127.0.0.1:' + server.address().port;
}

export async function startFixtureServers() {
  const files = await publicFiles();
  const records = [];
  const gates = new Map();
  const origins = {};
  const servers = [];
  const mark = () => records.length;
  const since = from => records.slice(from);

  function holdNext(path) {
    let opened, release;
    const started = new Promise(resolve => { opened = resolve; });
    const wait = new Promise(resolve => { release = resolve; });
    const gate = {started, opened, wait, release};
    gates.set(path, gate);
    return gate;
  }

  function handler(name) {
    return async (req, res) => {
      const path = new URL(req.url, origins[name]).pathname;
      const event = {origin: name, raw: req.url, method: req.method, started: performance.now(), finished: null, aborted: false, body: ''};
      records.push(event);
      res.on('finish', () => { event.finished = performance.now(); });
      res.on('close', () => {
        if (!res.writableFinished) { event.aborted = true; event.finished = performance.now(); }
      });
      try {
        const chunks = [];
        let requestBytes = 0;
        for await (const chunk of req) {
          requestBytes += chunk.length;
          if (requestBytes > 8192) { res.writeHead(413); res.end(); return; }
          if (path === '/app-delay' || path === '/xhr-echo') chunks.push(chunk);
        }
        event.body = Buffer.concat(chunks).toString('utf8');
        res.setHeader('cache-control','no-store');
        const gate = gates.get(path);
        if (gate) {
          gates.delete(path);
          gate.opened(event);
          await gate.wait;
          if (res.destroyed) return;
        }
        const send = (type, body, status = 200) => {
          event.responseBytes = Buffer.byteLength(body);
          event.responseSha256 = hash(body);
          res.writeHead(status, {'content-type': type + '; charset=utf-8'});
          res.end(body);
        };
        if (name === 'second') return send('text/html', html('<p>다른 origin</p>'));
        const file = files.get(path);
        if (file) {
          const bytes = path === '/a/' ? file.bytes.toString().replace('CROSS_ORIGIN', origins.second) : file.bytes;
          return send(file.type, bytes);
        }
        switch (path) {
          case '/base-case/': return send('text/html', html('<script>function baseCase() { return fetch("base-proof.json"); }</script>','<base href="/changed/base/">'));
          case '/go-out/':
            event.redirectTo = origins.second + '/redirect-destination/';
            res.writeHead(302, {location: event.redirectTo}); return res.end();
          case '/policy/':
            res.setHeader('content-security-policy', "connect-src 'none'");
            return send('text/html', html('<a href="/policy-target/">읽기</a>'));
          case '/cors/': return send('text/html', html('<a href="'+origins.second+'/without-cors/">읽기</a>'));
          case '/stop/': return send('text/html', html('<a href="/collector-wait/">읽기</a>'));
          case '/observe/': return send('text/html', html('<div id="shadow-host"></div><iframe src="/child-frame/"></iframe><iframe src="'+origins.second+'/other-frame/"></iframe>'));
          case '/child-frame/': return send('text/html', html('<a id="frame-link" href="child-link">frame 자료</a>'));
          case '/time/': return send('text/html', html('<a href="/time-read/">읽기</a>'));
          case '/size/': return send('text/html', html('<a href="/large-response/">읽기</a>'));
          case '/large-response/':
            res.writeHead(200, {'content-type':'text/html; charset=utf-8'});
            res.write('A'.repeat(4096)); return res.end('B'.repeat(1024));
          case '/total/': return send('text/html', html('<a href="/one-block/">1</a><a href="/two-block/">2</a>'));
          case '/one-block/': case '/two-block/':
            res.writeHead(200, {'content-type':'text/html; charset=utf-8','content-length':128});
            return res.end(' '.repeat(128));
          case '/cycle/': {
            const n = Number(new URL(req.url, origins.first).searchParams.get('n') || '0');
            return send('text/html', html('<a href="/cycle/?n='+ (n+1) +'">다음</a><a href="/cycle/?n=0#visit">처음</a>'));
          }
          case '/app-delay': return send('text/plain','앱 응답 보존');
          case '/xhr-echo': return send('text/plain','xhr · '+event.body);
          case '/collector-wait/': case '/time-read/': case '/policy-target/': return send('text/html', html('<p>자료</p>'));
          default: return send('text/plain','fixture route unavailable',404);
        }
      } catch {
        if (!res.destroyed && !res.headersSent) res.writeHead(500);
        if (!res.destroyed) res.end();
      }
    };
  }
  try {
    for (const name of ['second','first']) {
      const server = createServer(handler(name));
      servers.push(server);
      origins[name] = await listen(server);
    }
  } catch (error) {
    for (const server of servers) server.close();
    throw error;
  }
  return {origins, mark, since, holdNext,
    fixtureHashes: Object.fromEntries([...files].map(([path,file])=>[path,file.hash])),
    async close() {
      for (const gate of gates.values()) gate.release();
      await Promise.all(servers.map(server => new Promise(resolve => {
        server.close(resolve);
        server.closeAllConnections();
      })));
    },
  };
}

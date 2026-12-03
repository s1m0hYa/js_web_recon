import {configure} from './config.js';
import {Session} from './session.js';
import {downloadScan, exportScan} from './export/index.js';

export function install(win) {
  if (win.__WEM__ !== undefined) {
    win.console.info('[WEM] 기존 설치를 유지합니다. window.__WEM__.status()');
    return win.__WEM__;
  }
  const runs = [];
  let current = null;
  let pending = null;
  const controller = {
    start(options = {}) {
      if (current?.live) return pending;
      const settings = configure(options, win.location.href);
      current = new Session(win, settings, s => {
        win.console.info('[WEM]', s.ledger.run.stopReason, s.ledger.tally(), 'window.__WEM__.download() · window.__WEM__.json()');
        if (settings.autoDownload) controller.download();
      });
      runs.push(current.ledger.run);
      const session = current;
      const end = runs.length;
      pending = session.completion.then(() => exportScan(runs.slice(0, end)));
      session.start();
      return pending;
    },
    stop() { current?.finish('stopped'); return controller.status(); },
    status() {
      return {state: current?.state ?? 'idle', mode: current?.options.mode ?? null,
        stopReason: current?.ledger.run.stopReason ?? null, counts: current?.ledger.tally() ?? {}, runs: runs.length};
    },
    getResult(options = {}) { current?.ledger.tally(); return exportScan(runs, options); },
    json(options = {}) { return JSON.stringify(controller.getResult(options), null, 2); },
    download(options = {}) { return downloadScan(win, controller.json(options)); },
  };
  Object.defineProperty(win, '__WEM__', {configurable: true, enumerable: false, value: controller});
  try { controller.start(win.__WEM_OPTIONS__ || {}); }
  catch (error) { win.console.warn('[WEM]', error.message); }
  return controller;
}
if (typeof window !== 'undefined' && window.document) install(window);

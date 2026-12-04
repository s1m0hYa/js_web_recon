import {existsSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {join, delimiter} from 'node:path';

/** An isolated test browser. WEM itself uses no browser automation APIs. */
export async function launchBrowser() {
  const local = fileURLToPath(new URL('../../.cache/', import.meta.url));
  if (!process.env.PLAYWRIGHT_BROWSERS_PATH && existsSync(join(local,'browser'))) {
    process.env.PLAYWRIGHT_BROWSERS_PATH = join(local, 'browser');
  }
  const libs = join(local, 'browser-runtime/usr/lib/x86_64-linux-gnu');
  const fonts = join(local, 'browser-runtime/fonts.conf');
  // Playwright checks system libraries before spawning the browser. Both processes need the same paths.
  if (existsSync(libs)) {
    const paths = new Set([libs, ...(process.env.LD_LIBRARY_PATH || '').split(delimiter).filter(Boolean)]);
    process.env.LD_LIBRARY_PATH = [...paths].join(delimiter);
  }
  if (existsSync(fonts)) process.env.FONTCONFIG_FILE = fonts;
  const {chromium} = await import('playwright-core');
  return chromium.launch({headless:true, executablePath:process.env.WEM_CHROMIUM || undefined});
}

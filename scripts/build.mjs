// Build for deployment: copy the app into dist/, check that the service worker
// caches every file, and stamp the service-worker version with a hash of all
// files so ANY change reaches the phone as an update (and an unchanged app
// never forces a re-download). No dependencies: node scripts/build.mjs
import { readFileSync, writeFileSync, mkdirSync, rmSync, readdirSync, statSync, copyFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join, dirname, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = join(root, 'dist');
const SHIP = ['index.html', 'manifest.webmanifest', 'sw.js', 'css', 'js', 'vendor', 'icons'];

const walk = (p) => (statSync(p).isDirectory() ? readdirSync(p).flatMap((f) => walk(join(p, f))) : [p]);
const files = SHIP.flatMap((p) => walk(join(root, p))).map((f) => relative(root, f).split('\\').join('/'));

// 1. every shipped file (except the service worker itself) must be in SHELL, or the app breaks offline
const sw = readFileSync(join(root, 'sw.js'), 'utf8');
const shellBlock = sw.match(/const SHELL = \[([\s\S]*?)\];/);
if (!shellBlock) throw new Error('sw.js: SHELL list not found');
const shell = new Set([...shellBlock[1].matchAll(/'([^']+)'/g)].map((m) => m[1]));
const missing = files.filter((f) => f !== 'sw.js' && !shell.has(f));
const stale = [...shell].filter((f) => f !== './' && !files.includes(f));
if (missing.length || stale.length) {
  console.error('sw.js SHELL is out of date.');
  if (missing.length) console.error('  not cached (add to SHELL):', missing.join(', '));
  if (stale.length) console.error('  cached but missing on disk:', stale.join(', '));
  process.exit(1);
}

// 2. version = app version + content hash
const appVersion = readFileSync(join(root, 'js/config.js'), 'utf8').match(/APP_VERSION\s*=\s*'([^']+)'/)?.[1];
if (!appVersion) throw new Error('js/config.js: APP_VERSION not found');
const h = createHash('sha256');
for (const f of files.filter((x) => x !== 'sw.js').sort()) h.update(f).update(readFileSync(join(root, f)));
const build = h.digest('hex').slice(0, 10);
const version = `bolo-${appVersion}-${build}`;

// 3. copy
rmSync(out, { recursive: true, force: true });
for (const f of files) {
  mkdirSync(dirname(join(out, f)), { recursive: true });
  copyFileSync(join(root, f), join(out, f));
}
const stamped = sw.replace(/const VERSION = '[^']*';/, `const VERSION = '${version}';`);
if (stamped === sw) throw new Error('sw.js: VERSION line not found');
writeFileSync(join(out, 'sw.js'), stamped);
const config = readFileSync(join(out, 'js/config.js'), 'utf8');
const configStamped = config.replace(/export const BUILD = '[^']*';/, `export const BUILD = '${build}';`);
if (configStamped === config) throw new Error('js/config.js: BUILD line not found');
writeFileSync(join(out, 'js/config.js'), configStamped);
writeFileSync(join(out, '.nojekyll'), ''); // GitHub Pages: serve files as they are

console.log(`Built ${files.length} files into dist/  (service worker ${version})`);

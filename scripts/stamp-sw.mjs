// Writes the asset list, hashes and release into public/sw.js.
// `--check` only verifies, and is what the tests and CI run.
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

export const ROOT = fileURLToPath(new URL('../public/', import.meta.url));
const sha = (x, as) => createHash('sha256').update(x).digest(as);

function hashes(root) {
  const files = readdirSync(root, { recursive: true, withFileTypes: true }).filter((d) => d.isFile())
    .map((d) => `${d.parentPath}/${d.name}`.slice(root.length).replaceAll('\\', '/').replace(/^\//, ''))
    .filter((f) => f !== 'sw.js' && !f.endsWith('LICENSE') && !f.split('/').some((p) => p.startsWith('.'))).sort();
  return Object.fromEntries(files.map((f) => [f, `sha256-${sha(readFileSync(root + f), 'base64')}`]));
}

export function readReleases(root = ROOT) {
  const src = readFileSync(`${root}js/version.js`, 'utf8').match(/RELEASES = (\[[\s\S]*?\n\]);/)[1];
  return JSON.parse(src.replace(/'((?:[^'\\]|\\.)*)'/g, (_, s) => JSON.stringify(s)).replace(/([{,]\s*)(\w+):/g, '$1"$2":').replace(/,(\s*[\]}])/g, '$1'));
}

const blankSw = (src) => src.replace(/const VERSION = '.*';/, "const VERSION = '';").replace(/const RELEASE = .*;/, 'const RELEASE = {};').replace(/const ASSETS = \{[^}]*\};/, 'const ASSETS = {};');

/** Identifies the code of a release, so a change without a new version is caught. */
export function buildHash(root = ROOT) {
  const { 'js/version.js': _, ...rest } = hashes(root);
  return sha(blankSw(readFileSync(`${root}sw.js`, 'utf8')) + JSON.stringify(rest), 'hex').slice(0, 12);
}

export function stamped(root = ROOT) {
  const assets = hashes(root);
  const src = readFileSync(`${root}sw.js`, 'utf8');
  const body = blankSw(src);
  const { version: name, notes } = readReleases(root)[0];
  const version = sha(body + JSON.stringify(assets), 'hex').slice(0, 12);
  const list = Object.entries(assets).map(([k, v]) => `  '${k}': '${v}',`).join('\n');
  const next = body.replace("const VERSION = '';", () => `const VERSION = '${version}';`).replace('const RELEASE = {};', () => `const RELEASE = ${JSON.stringify({ version: name, notes })};`)
    .replace('const ASSETS = {};', () => `const ASSETS = {\n${list}\n};`);
  return { src, next, version, files: Object.keys(assets) };
}

export const stamp = (root = ROOT) => { const s = stamped(root); writeFileSync(`${root}sw.js`, s.next); return s; };

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  if (process.argv.includes('--check')) {
    const { src, next } = stamped();
    if (src !== next) { console.error('public/sw.js is stale. Run: npm run stamp'); process.exit(1); }
    if (readReleases()[0].build !== buildHash()) { console.error('The app changed without a new version. Run: npm run release -- "What changed"'); process.exit(1); }
  } else stamp();
  const { version, files } = stamped();
  console.log(`sw.js ${version}, ${files.length} assets, ${readReleases()[0].version}`);
}

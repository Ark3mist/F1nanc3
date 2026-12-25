// Writes the asset list and hashes into public/sw.js.
// `--check` only verifies, and is what the tests and CI run.
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../public/', import.meta.url));

export function stamped() {
  const files = readdirSync(root, { recursive: true, withFileTypes: true }).filter((d) => d.isFile())
    .map((d) => `${d.parentPath}/${d.name}`.slice(root.length).replaceAll('\\', '/').replace(/^\//, ''))
    .filter((f) => f !== 'sw.js' && !f.endsWith('LICENSE') && !f.split('/').some((p) => p.startsWith('.'))).sort();
  const assets = Object.fromEntries(files.map((f) => [f, `sha256-${createHash('sha256').update(readFileSync(root + f)).digest('base64')}`]));
  const src = readFileSync(`${root}sw.js`, 'utf8');
  const body = src.replace(/const VERSION = '.*';/, "const VERSION = '';").replace(/const ASSETS = \{[^}]*\};/, 'const ASSETS = {};');
  const version = createHash('sha256').update(body + JSON.stringify(assets)).digest('hex').slice(0, 12);
  const list = Object.entries(assets).map(([k, v]) => `  '${k}': '${v}',`).join('\n');
  const next = body.replace("const VERSION = '';", `const VERSION = '${version}';`).replace('const ASSETS = {};', `const ASSETS = {\n${list}\n};`);
  return { src, next, version, files };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { src, next, version, files } = stamped();
  if (process.argv.includes('--check')) {
    if (src !== next) { console.error('public/sw.js is stale. Run: npm run stamp'); process.exit(1); }
  } else writeFileSync(`${root}sw.js`, next);
  console.log(`sw.js ${version}, ${files.length} assets`);
}

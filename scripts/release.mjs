// Names a release and stamps it: YY.MM.DD-vN, where N counts that day's updates.
//   npm run release -- "First note" "Second note"
//   npm run release -- --amend      keep the name, for a fix before pushing
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { buildHash, readReleases, stamp } from './stamp-sw.mjs';

const ZONE = 'Asia/Kuala_Lumpur'; // the owner's day, wherever this runs
const KEEP = 10;

export function nextVersion(latest, now = new Date()) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: ZONE, year: '2-digit', month: '2-digit', day: '2-digit' }).formatToParts(now).map((x) => [x.type, x.value]));
  const day = `${p.year}.${p.month}.${p.day}`;
  const [last, n] = (latest ?? '').split('-v');
  return `${day}-v${last === day ? Number(n) + 1 : 1}`;
}

export function release(root, args, now) {
  const amend = args.includes('--amend');
  const notes = args.filter((a) => a !== '--amend');
  const list = readReleases(root);
  if (amend) { if (notes.length) list[0].notes = notes; } else {
    if (!notes.length) throw new Error('Add at least one note: npm run release -- "What changed"');
    list.unshift({ version: nextVersion(list[0]?.version, now), build: '', notes });
  }
  list[0].build = buildHash(root);
  const line = (r) => `  { version: ${JSON.stringify(r.version)}, build: ${JSON.stringify(r.build)}, notes: ${JSON.stringify(r.notes)} },`;
  writeFileSync(`${root}js/version.js`, `// Written by \`npm run release\`. Newest first.\nexport const RELEASES = [\n${list.slice(0, KEEP).map(line).join('\n')}\n];\nexport const VERSION = RELEASES[0].version;\n`);
  stamp(root);
  return list[0];
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const r = release(fileURLToPath(new URL('../public/', import.meta.url)), process.argv.slice(2));
  console.log(`${r.version}\n${r.notes.map((n) => `- ${n}`).join('\n')}`);
}

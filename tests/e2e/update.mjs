// Publishes a second version while the app is open, and a broken third one.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { execSync } from 'node:child_process';
import { appendFileSync, cpSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { serve, BASE } from '../../scripts/serve.mjs';
import { release } from '../../scripts/release.mjs';
import { readReleases } from '../../scripts/stamp-sw.mjs';

const require = createRequire(import.meta.url);
let playwright;
try { playwright = require('playwright'); } catch { playwright = require(`${execSync('npm root -g').toString().trim()}/playwright`); }
const dir = mkdtempSync(`${tmpdir()}/safevault-`);
cpSync(fileURLToPath(new URL('../../public', import.meta.url)), dir, { recursive: true });
const root = `${dir}/`;
const v1 = readReleases(root)[0].version;
const server = await serve(0, dir);
const browser = await playwright.chromium.launch();
const page = await browser.newPage();
page.setDefaultTimeout(10000);
const pass = 'correct horse battery staple';
const open = async () => { await page.locator('nav').getByRole('button', { name: 'Vault & Rules' }).click(); };
try {
  await page.goto(`http://localhost:${server.address().port}${BASE}`);
  await page.locator('[name=pass]').fill(pass);
  await page.locator('[name=again]').fill(pass);
  await page.getByRole('checkbox').check();
  await page.getByRole('button', { name: 'Create vault' }).click();
  await page.locator('nav').waitFor();
  await page.waitForFunction(() => navigator.serviceWorker.controller);
  // The first load has no controller, so start again as a returning visitor.
  await page.reload();
  await page.getByLabel('Passphrase').fill(pass);
  await page.getByRole('button', { name: 'Unlock' }).click();
  await open();
  await page.getByText(`You have version ${v1}.`).waitFor();
  await page.getByRole('button', { name: 'Check for updates' }).click();
  await page.getByText(`Version ${v1} is the latest.`, { exact: false }).waitFor();
  console.log('ok - reports the current version as the latest');

  appendFileSync(`${root}css/app.css`, '\n/* v2 */\n');
  const v2 = release(root, ['Second test release']).version;
  assert.notEqual(v2, v1);
  await page.getByRole('button', { name: 'Check for updates' }).click();
  await page.getByText(`Version ${v2} is ready. You have ${v1}.`).waitFor();
  await page.locator('#update').getByText('Second test release').waitFor();
  await page.locator('#update').getByRole('button', { name: 'Later' }).click();
  await page.locator('main').getByRole('button', { name: 'Update and lock' }).click();
  await page.locator('.lock').getByText(`Version ${v2}`).waitFor();
  await page.getByLabel('Passphrase').fill(pass);
  await page.getByRole('button', { name: 'Unlock' }).click();
  await open();
  await page.getByText(`You have version ${v2}.`).waitFor();
  console.log('ok - names the new version first, installs on request, keeps the vault');

  appendFileSync(`${root}css/app.css`, '\n/* v3 */\n');
  release(root, ['Broken release']);
  appendFileSync(`${root}js/app.js`, '\n// altered after stamping\n');
  await page.getByRole('button', { name: 'Check for updates' }).click();
  await page.getByText('could not be downloaded and verified').waitFor();
  await page.reload();
  await page.locator('.lock').getByText(`Version ${v2}`).waitFor();
  console.log('ok - refuses a file that does not match its hash and stays on the old version');
} catch (e) { console.error('FAILED', e); process.exitCode = 1; } finally {
  await browser.close();
  server.close();
  rmSync(dir, { recursive: true, force: true });
}

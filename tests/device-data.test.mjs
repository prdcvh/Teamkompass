// SCRUM-573: „Daten auf diesem Gerät löschen“ muss den echten Firestore-Speicher leeren. Der Test nimmt das echte SDK und
// core/firebase/firestore-cache.ts, aber ein erfundenes Projekt ohne Verbindung nach außen, und sieht in der IndexedDB nach.
// Ohne Playwright wird er übersprungen, wie responsive.test.mjs.
/* global indexedDB, window */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const angular = resolve(fileURLToPath(import.meta.url), '..', '..', 'angular');
const require = createRequire(join(angular, 'package.json'));
const ORIGIN = 'http://geraet.test';

function loadPlaywright() {
  const dirs = [angular, ...(process.env.NODE_PATH ?? '').split(':').filter(Boolean), '/opt/node-tools/node_modules'];
  for (const dir of dirs) {
    try { return createRequire(join(dir, 'x.js'))('playwright'); } catch { /* weiter */ }
  }
  return null;
}

const ENTRY = `
  import { initializeApp } from 'firebase/app';
  import * as sdk from 'firebase/firestore';
  import { openFirestore, wipeFirestore } from './src/app/core/firebase/firestore-cache';
  const app = initializeApp({ projectId: 'demo-geraet', apiKey: 'demo' });
  let db = openFirestore(app, sdk);
  window.save = async () => { void sdk.setDoc(sdk.doc(db, 'teams/T/players/p1'), { name: 'Testkind' }).catch(() => {}); await sdk.getDocFromCache(sdk.doc(db, 'teams/T/players/p1')); };
  window.wipe = () => wipeFirestore(db, sdk);
`;

/** Läuft im Browser: alles, was in den Firestore-Datenbanken liegt, als Text; null = es gibt keine. */
async function readCache() {
  const done = (request) => new Promise((ok, fail) => { request.onsuccess = () => ok(request.result); request.onerror = () => fail(request.error); });
  const names = (await indexedDB.databases()).map((entry) => entry.name).filter((name) => name.startsWith('firestore/'));
  if (names.length === 0) return null;
  const all = [];
  for (const name of names) {
    const db = await done(indexedDB.open(name));
    for (const store of db.objectStoreNames) all.push(...await done(db.transaction(store).objectStore(store).getAll()));
    db.close();
  }
  return JSON.stringify(all);
}

const playwright = loadPlaywright();

test('SCRUM-573: das Löschen leert den echten Firestore-Speicher im Browser', { skip: !playwright && 'Playwright nicht installiert', timeout: 120_000 }, async (t) => {
  const { outputFiles } = await require('esbuild').build({
    stdin: { contents: ENTRY, resolveDir: angular, loader: 'ts' }, bundle: true, write: false, format: 'iife', platform: 'browser', tsconfigRaw: '{}',
  });
  const browser = await playwright.chromium.launch();
  t.after(() => browser.close());

  async function tabs(...kinds) {
    const context = await browser.newContext();
    // Nichts geht nach draußen: nur diese eine Seite wird beantwortet, auch das Firestore-Backend ist unerreichbar.
    await context.route('**/*', (route) => route.request().url().startsWith(ORIGIN)
      ? route.fulfill({ contentType: 'text/html', body: '<!doctype html><title>Test</title>' }) : route.abort());
    const pages = [];
    for (const kind of kinds) {
      const page = await context.newPage();
      await page.goto(ORIGIN);
      if (kind === 'app') await page.addScriptTag({ content: outputFiles[0].text });
      pages.push(page);
    }
    return { context, pages };
  }

  await t.test('ein Tab: danach gibt es die Datenbank nicht mehr', async () => {
    const { context, pages: [page] } = await tabs('app');
    await page.evaluate(() => window.save());
    assert.match(await page.evaluate(readCache), /Testkind/);
    assert.equal(await page.evaluate(() => window.wipe()), true);
    assert.equal(await page.evaluate(readCache), null);
    await context.close();
  });

  await t.test('zweiter Tab mit der App offen: der Speicher wird trotzdem geleert', async () => {
    const { context, pages: [page, other] } = await tabs('app', 'app');
    await other.evaluate(() => window.save());
    await page.evaluate(() => window.save());
    assert.equal(await page.evaluate(() => window.wipe()), true);
    assert.equal(await page.evaluate(readCache), null);
    await context.close();
  });

  await t.test('ein Tab hält den Speicher fest: kein Erfolg und kein endloses Warten', async () => {
    const { context, pages: [page, other] } = await tabs('app', 'leer');
    await page.evaluate(() => window.save());
    await other.evaluate(async () => {
      const { name } = (await indexedDB.databases()).find((entry) => entry.name.startsWith('firestore/'));
      await new Promise((ok) => { const request = indexedDB.open(name); request.onsuccess = () => { window.held = request.result; ok(); }; });
    });
    assert.equal(await page.evaluate(() => window.wipe()), false);
    await context.close();
  });
});

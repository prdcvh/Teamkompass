// SCRUM-317: Alle Seiten im App-Rahmen nutzen denselben Seitenkopf (ui/page-head); Höhen und Ränder kommen aus gemeinsamen Werten.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PARENTS } from './app-frame-lib.mjs';

const src = resolve(fileURLToPath(import.meta.url), '..', '..', 'angular', 'src');
const read = (path) => readFileSync(join(src, path), 'utf8');
const files = (dir, end) => readdirSync(join(src, dir), { recursive: true }).filter((name) => name.endsWith(end)).map((name) => `${dir}/${name}`);

/** Seiten im Rahmen `Shell` aus app.routes.ts: alles nach „Shell“ mit eigener Komponente. */
const routes = read('app/app.routes.ts');
const shell = routes.slice(routes.indexOf('component: Shell,'));
const pages = [...shell.matchAll(/path: '([^']+)'[^\n]*?import\('\.\/(pages\/[^']+)'\)/g)].map(([, path, file]) => ({ path: `/${path}`, file }));

test('Seitenkopf: jede Seite im App-Rahmen nutzt tk-page-head, keine hat einen eigenen alten Kopf', () => {
  assert.ok(pages.length > 20, `nur ${pages.length} Seiten gefunden`);
  const missing = [...new Set(pages.map(({ file }) => file))].filter((file) => !read(`app/${file}.html`).includes('<tk-page-head'));
  assert.deepEqual(missing, []);
  const old = [...new Set(pages.map(({ file }) => file))].filter((file) => /<header class="head"|<h1[ >]|class="sync"/.test(read(`app/${file}.html`)));
  assert.deepEqual(old, [], 'eigener Kopf, eigene Hauptüberschrift oder eigene Speicher-Zeile');
});

test('Seitenkopf: für jede Seite im App-Rahmen ist im Browser-Test ein Ziel von „Zurück“ festgelegt', () => {
  const covered = Object.keys(PARENTS).map((route) => route.split('?')[0]);
  const missing = pages.filter(({ path }) => !covered.some((route) => new RegExp(`^${path.replace(/:\w+/g, '[^/]+')}$`).test(route))).map(({ path }) => path);
  assert.deepEqual(missing, []);
});

test('Sichtbarer Bereich: kein 100vh, Seite bis an den Rand, sichere Ränder nur über die gemeinsamen Werte', () => {
  assert.match(read('index.html'), /name="viewport" content="[^"]*viewport-fit=cover/);
  const css = [...files('app', '.css'), ...files('styles', '.css')];
  // Das Blatt (ui/dialog) liegt als `<dialog>` über allem und regelt seine Höhe selbst (SCRUM-316).
  assert.deepEqual(css.filter((file) => !file.startsWith('app/ui/dialog/') && /\b100vh\b/.test(read(file))), []);
  const fixed = css.filter((file) => /--tk-tabbar\)/.test(read(file)) && !/^(app\/app|app\/shell\/|styles\/base)/.test(file));
  assert.deepEqual(fixed, [], 'Abstand zur Tab-Leiste über --tk-dock statt eigener Rechnung');
});

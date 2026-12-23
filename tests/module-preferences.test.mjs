// SCRUM-479: Die Modul-Kennungen stehen in der App und in firestore.rules. Laufen sie auseinander, lehnt die Datenbank
// das Speichern der Seite „Anpassung“ ab.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const names = (list) => [...list.matchAll(/'([A-Za-z]+)'/g)].map((match) => match[1]);

test('Optionale Module: App und firestore.rules kennen dieselben Kennungen', () => {
  const app = names(/MODULE_IDS = \[([^\]]+)\]/.exec(read('angular/src/app/core/modules/app-modules.ts'))[1]);
  const rule = /match \/modulePreferences\/\{uid\} \{([\s\S]*?)\n {6}\}/.exec(read('firestore.rules'))[1];
  assert.ok(app.length > 0);
  assert.deepEqual(names(/hidden\.hasOnly\(\[([^\]]+)\]\)/.exec(rule)[1]), app);
  assert.equal(Number(/hidden\.size\(\) <= (\d+)/.exec(rule)[1]), app.length);
});

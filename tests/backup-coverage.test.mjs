// SCRUM-576: Jede Sammlung aus firestore.rules steht in der Abdeckungsliste der Datensicherung – gesichert oder bewusst
// ausgenommen. Eine neue Sammlung fällt hier auf, statt unbemerkt in der Sicherung zu fehlen.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

/** Alle Pfade mit `match` (ohne die Abfragen über alle Sammlungen), als Schlüssel wie in backup-coverage.ts. */
function rulePaths(source) {
  const paths = new Set();
  const stack = [];
  let depth = 0;
  for (const line of source.split('\n')) {
    const match = /^\s*match\s+(\/\S+)\s*\{/.exec(line);
    // Zeichenketten und Kommentare dürfen die Klammertiefe nicht stören.
    const code = line.replace(/'[^']*'|"[^"]*"/g, '').replace(/\/\/.*$/, '');
    if (match) stack.push({ path: match[1], depth });
    // Im match-Pfad stehen Klammern als Platzhalter; sie gleichen sich je Zeile aus.
    depth += (code.match(/\{/g)?.length ?? 0) - (code.match(/\}/g)?.length ?? 0);
    if (match) {
      const full = stack.map((entry) => entry.path).join('');
      if (!full.includes('**')) paths.add(full);
    }
    while (stack.length && depth <= stack.at(-1).depth) stack.pop();
  }
  return [...paths].flatMap((full) => {
    const segments = full.split('/').filter(Boolean);
    // /databases/{database}/documents/…
    assert.deepEqual(segments.slice(0, 3), ['databases', '{database}', 'documents'], full);
    let rest = segments.slice(3);
    if (!rest.length) return [];
    const inTeam = rest[0] === 'teams' && rest.length > 2;
    if (inTeam) rest = rest.slice(2);
    if (rest.at(-1).startsWith('{')) rest = rest.slice(0, -1);
    const key = rest.map((segment) => (segment.startsWith('{') ? '*' : segment)).join('/');
    return [inTeam ? key : `/${key}`];
  });
}

function coverage() {
  const source = read('angular/src/app/core/export/backup-coverage.ts');
  const body = source.slice(source.indexOf('export const BACKUP_COVERAGE'));
  const entries = [...body.matchAll(/^\s+'?([\w/*]+)'?: \{ status: '([a-z-]+)'(.*)\},?$/gm)];
  return new Map(entries.map(([, key, status, rest]) => [key, { status, rest }]));
}

const rules = rulePaths(read('firestore.rules'));

test('jede Sammlung der Regeln ist in der Abdeckungsliste der Datensicherung', () => {
  assert.ok(rules.includes('players/*/wellness') && rules.includes('/clubs/*/admins') && rules.includes('meta/lineup'), 'Pfade nicht richtig gelesen');
  const listed = coverage();
  assert.deepEqual(rules.filter((path) => !listed.has(path)), [], 'Neue Sammlung: in backup-coverage.ts eintragen (sichern oder mit Grund ausnehmen)');
  assert.deepEqual([...listed.keys()].filter((path) => !rules.includes(path)), [], 'In der Liste, aber nicht (mehr) in den Regeln');
});

test('Ausgenommenes und Fehlendes hat einen Grund, Gesichertes einen Abschnitt', () => {
  for (const [path, { status, rest }] of coverage()) {
    if (status !== 'gesichert') assert.match(rest, /reason: '/, path);
    if (['gesichert', 'teilweise', 'nur-datei'].includes(status)) assert.match(rest, /sections: \['/, path);
  }
});

test('„offen“ ist nur der bekannte Altbestand – Neues wird entschieden', () => {
  const open = [...coverage()].filter(([, entry]) => entry.status === 'offen').map(([path]) => path).sort();
  // Nur kürzen (wenn etwas gesichert oder bewusst ausgenommen wird), nie verlängern.
  assert.deepEqual(open, ['competenceConfigs', 'meta/breaks', 'meta/lineup', 'meta/measurementPlan', 'meta/planning', 'tacticScenes']);
});

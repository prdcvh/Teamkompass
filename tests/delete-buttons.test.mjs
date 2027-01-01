// SCRUM-466: Knöpfe, die löschen, entfernen oder Zugang entziehen, sehen überall gleich aus – `variant="danger"` am
// Knopf-Baustein, keine eigenen Farbregeln der Seiten. Erkannt wird ein solcher Knopf an Beschriftung, aria-label oder
// Klick-Methode. Soll ein neuer Knopf trotzdem neutral bleiben, braucht er unten einen Eintrag mit Begründung.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const app = join(resolve(fileURLToPath(import.meta.url), '..', '..'), 'angular', 'src', 'app');
const walk = (dir) => readdirSync(dir).flatMap((name) => {
  const path = join(dir, name);
  return statSync(path).isDirectory() ? walk(path) : [path];
});
const files = walk(app).map((path) => ({ name: relative(app, path).split('\\').join('/'), path }));

const DESTRUCTIVE_TEXT = /lösch|entfern|sperr|entzieh|widerruf|zurückzieh|freigabe zurück|vom feld/i;
const DESTRUCTIVE_CLICK = /delete|remove|revoke|confirmSeries/i;
/** Reine Abbrüche einer Rückfrage (ihre Klick-Methode heißt oft „…Delete“). */
const CANCEL_LABELS = ['Abbrechen', 'Zurück'];

/** Bewusst neutral: Datei, Beschriftung, Grund. */
const NEUTRAL = [
  ['pages/events/event-dialog.html', 'Auswahl entfernen', 'leert nur ein Feld im noch nicht gespeicherten Formular'],
  ['pages/planning/series-dialog.html', 'Auswahl entfernen', 'leert nur ein Feld im noch nicht gespeicherten Formular'],
  ['pages/knowledge/path-dialog.html', 'Entfernen', 'noch nicht gespeicherte Formularzeile (Stufe)'],
  ['pages/knowledge/puzzle-dialog.html', 'Entfernen', 'noch nicht gespeicherte Formularzeile (Antwort)'],
  ['pages/settings/club-admin-card.html', 'Logo entfernen', 'wirkt erst mit „Name und Logo speichern“'],
];
/** SCRUM-573 baut diese Karte gerade um; ihr Aussehen wird dort entschieden. */
const SKIPPED_FILES = ['pages/settings/device-data-card.ts'];

const BUTTON = /<(button|a)\b((?:"[^"]*"|'[^']*'|[^>"'])*)>([\s\S]*?)<\/\1>/g;

function destructiveButtons() {
  return files
    .filter(({ name }) => /\.(html|ts)$/.test(name) && !name.endsWith('.spec.ts') && !name.startsWith('pages/styleguide/') && !SKIPPED_FILES.includes(name))
    .flatMap(({ name, path }) => [...readFileSync(path, 'utf8').matchAll(BUTTON)].flatMap(([, , attributes, body]) => {
      if (!/\btkButton\b/.test(attributes)) return [];
      const label = body.replace(/\s+/g, ' ').trim();
      if (CANCEL_LABELS.includes(label)) return [];
      const aria = /aria-label(?:\])?="([^"]*)"/.exec(attributes)?.[1] ?? '';
      const click = /\(click\)="([^"]*)"/.exec(attributes)?.[1] ?? '';
      if (!DESTRUCTIVE_TEXT.test(`${label} ${aria}`) && !DESTRUCTIVE_CLICK.test(click)) return [];
      const danger = /(?<![\w[-])variant="danger"/.test(attributes) || /\[variant\]="[^"]*'danger'/.test(attributes);
      return [{ name, label, danger }];
    }));
}

test('Löschen-, Entfernen- und Sperren-Knöpfe tragen variant="danger"', () => {
  const found = destructiveButtons();
  assert.ok(found.length > 60, `Zu wenige Knöpfe erkannt (${found.length}): Prüfung greift ins Leere`);
  const neutral = (button) => NEUTRAL.some(([file, label]) => file === button.name && label === button.label);
  const missing = found.filter((button) => !button.danger && !neutral(button)).map((button) => `${button.name}: ${button.label}`);
  assert.deepEqual(missing, [], 'Ohne variant="danger" (oder Eintrag in NEUTRAL mit Begründung)');
  const stale = NEUTRAL.filter(([file, label]) => !found.some((button) => button.name === file && button.label === label && !button.danger));
  assert.deepEqual(stale, [], 'Ausnahme ohne passenden neutralen Knopf: bitte streichen');
});

test('Keine Seite färbt Löschen-Knöpfe selbst: die Farbe kommt nur vom Knopf-Baustein', () => {
  const own = files.filter(({ name }) => name.startsWith('pages/') && name.endsWith('.css')).flatMap(({ name, path }) => {
    const css = readFileSync(path, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    return [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)]
      .filter(([, selector, body]) => /\.(danger|delete|remove)(?![\w-])/.test(selector) && /(^|[;\s])(color|background(-color)?|border(-color)?)\s*:/.test(body))
      .map(([, selector]) => `${name}: ${selector.trim()}`);
  });
  assert.deepEqual(own, []);
});

// SCRUM-467: Der Hilfedialog eines Info-Knopfs (<tk-info>) liegt im DOM innerhalb der Seite. Seitenregeln ohne
// Elternangabe würden in den Dialog hineinreichen (Überschrift auf dem Handy ausgeblendet, Panel schmaler, „?“-Punkt
// überfärbt). Und der Absatzabstand im Dialog darf nicht in der Ebene „base“ stehen, sonst verliert er (SCRUM-458).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const src = resolve(fileURLToPath(import.meta.url), '..', '..', 'angular', 'src');
const css = (path) => readFileSync(resolve(src, path), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
const selectors = (path) => [...css(path).matchAll(/([^{}]+)\{/g)].flatMap((rule) => rule[1].split(',').map((s) => s.trim()));

test('Anmeldung und Registrierung: keine Seitenregel trifft Teile des Info-Dialogs', () => {
  const login = ['login.css', 'login-hero.css', 'login-form.css', 'login-mobile.css'].flatMap((file) => selectors(`app/pages/login/${file}`));
  for (const bare of ['app-login h2', 'app-login .dot']) assert.ok(!login.includes(bare), `„${bare}“ trifft auch den Info-Dialog`);
  assert.ok(!selectors('app/pages/register/register.css').includes('app-register .panel'), '„app-register .panel“ trifft auch den Info-Dialog');
});

test('Absatzabstand im Info-Dialog steht beim Baustein, nicht im Grundstil', () => {
  assert.ok(selectors('app/ui/info-button/info-button.css').includes('tk-info p + p:not(.tk-x)'));
  assert.ok(!css('styles/base.css').includes('tk-info'));
});

test('Spielplan-Import: die Erfolgsmeldung-Regel trifft nicht „Verstanden“ im Info-Dialog (SCRUM-470)', () => {
  assert.ok(!selectors('app/pages/events/schedule-import-dialog.css').includes('tk-schedule-import-dialog .done'));
});

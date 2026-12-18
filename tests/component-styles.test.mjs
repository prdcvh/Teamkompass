// SCRUM-236 / SCRUM-458: Komponenten-Styles ziehen in globale Stylesheets um (Dateien statt <style>-Elemente), damit
// die CSP später ohne 'unsafe-inline' für Styles auskommt. Regel: angular/README.md, „Styles: global statt in der Komponente“.
//
// Wächter: Keine Komponente bekommt neue eigene Styles (styleUrl/styleUrls/styles); die Liste der noch nicht
// umgezogenen Komponenten darf nur schrumpfen. Umgezogene Stylesheets sind über einen Bereich in angular.json
// eingebunden, enthalten kein :host/::ng-deep mehr und beginnen jede Regel mit dem Element ihrer Komponente.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(fileURLToPath(import.meta.url), '..', '..');
const angular = join(root, 'angular');
const app = join(angular, 'src', 'app');
const stylesDir = join(angular, 'src', 'styles');

/** Noch nicht umgezogen (Teil 2–4 von SCRUM-236). Nur streichen, nie ergänzen. Pfade relativ zu angular/src/app.
 *  Ausnahme: extra-sessions-card und load-explanation kamen mit SCRUM-449–453 auf main, bevor dieser Wächter dort
 *  stand; sie gehören zum Spielerprofil und ziehen mit Teil 2 (SCRUM-459) um. */
const NOT_YET_MOVED = [
  'app.ts',
  'pages/access/access.ts',
  'pages/access/invite-dialog.ts',
  'pages/club/club-admins.ts',
  'pages/club/club.ts',
  'pages/event-rating/event-details.ts',
  'pages/event-rating/event-rating.ts',
  'pages/event-rating/match-check.ts',
  'pages/event-rating/tactic-scenes-panel.ts',
  'pages/events/event-delete-dialog.ts',
  'pages/events/event-dialog.ts',
  'pages/events/events.ts',
  'pages/events/schedule-import-dialog.ts',
  'pages/export/export.ts',
  'pages/export/season-report-panel.ts',
  'pages/field-tests/field-tests.ts',
  'pages/home/home-board/home-board.ts',
  'pages/home/home-lineup/home-lineup.ts',
  'pages/home/home-ranking/home-ranking.ts',
  'pages/home/home.ts',
  'pages/knowledge/entry-dialog.ts',
  'pages/knowledge/knowledge.ts',
  'pages/knowledge/learning-paths.ts',
  'pages/knowledge/path-dialog.ts',
  'pages/knowledge/puzzle-dialog.ts',
  'pages/knowledge/puzzles.ts',
  'pages/lineup/lineup.ts',
  'pages/live/live.ts',
  'pages/login/login.ts',
  'pages/measurement-plan/measurement-plan.ts',
  'pages/member-view/connect-email.ts',
  'pages/member-view/learning-panel.ts',
  'pages/member-view/member-view.ts',
  'pages/member-view/puzzle-panel.ts',
  'pages/member-view/rsvp-panel.ts',
  'pages/member-view/self-report-panel.ts',
  'pages/member-view/streak-panel.ts',
  'pages/opponents/opponent-dialog.ts',
  'pages/opponents/opponents.ts',
  'pages/planning/break-dialog.ts',
  'pages/planning/planning.ts',
  'pages/planning/school-holidays-hint.ts',
  'pages/planning/series-dialog.ts',
  'pages/profile/absence-dialog.ts',
  'pages/profile/behavior-observation-dialog.ts',
  'pages/profile/behavior-observations-card.ts',
  'pages/profile/cohort-card.ts',
  'pages/profile/competence-card.ts',
  'pages/profile/competence-observation-dialog.ts',
  'pages/profile/complaint-consent.ts',
  'pages/profile/complaint-signal.ts',
  'pages/profile/consent-panel.ts',
  'pages/profile/extra-sessions-card.ts',
  'pages/profile/field-test-card.ts',
  'pages/profile/grade-release-panel.ts',
  'pages/profile/grade-trend-card.ts',
  'pages/profile/growth-load-card.ts',
  'pages/profile/growth-review-dialog.ts',
  'pages/profile/growth-velocity-card.ts',
  'pages/profile/health-reasons-task.ts',
  'pages/profile/learning-summary.ts',
  'pages/profile/load-curve-card.ts',
  'pages/profile/load-explanation.ts',
  'pages/profile/load-report-action.ts',
  'pages/profile/maturity-card.ts',
  'pages/profile/maturity-explanation.ts',
  'pages/profile/measurement-dialog.ts',
  'pages/profile/plan-dialog.ts',
  'pages/profile/profile-extras.ts',
  'pages/profile/profile.ts',
  'pages/profile/self-report-history.ts',
  'pages/profile/tactic-diagnostics-card.ts',
  'pages/register/register.ts',
  'pages/search/search.ts',
  'pages/settings/club-admin-card.ts',
  'pages/settings/competence-settings-card.ts',
  'pages/settings/rating-scale-card.ts',
  'pages/settings/settings.ts',
  'pages/sign-out/sign-out.ts',
  'pages/squad/player-dialog.ts',
  'pages/squad/squad.ts',
  'pages/staff-account/staff-account.ts',
  'pages/styleguide/styleguide.ts',
  'pages/team-analysis/club-comparison-card.ts',
  'pages/team-analysis/development-view-card.ts',
  'pages/team-analysis/team-analysis.ts',
  'pages/team-choice/team-choice.ts',
  'pages/welcome/welcome.ts',
];

/** Grundstil, keine Komponenten-Styles: liegt in angular/src/styles/, aber in keinem Bereich. */
const BASE_SHEETS = ['tokens.css', 'base.css'];

const walk = (dir) => readdirSync(dir).flatMap((name) => {
  const path = join(dir, name);
  return statSync(path).isDirectory() ? walk(path) : [path];
});
const rel = (path) => relative(app, path).split('\\').join('/');
const stripComments = (css) => css.replace(/\/\*[\s\S]*?\*\//g, '');

const components = walk(app)
  .filter((file) => file.endsWith('.ts') && !file.endsWith('.spec.ts'))
  .map((file) => ({ file, text: readFileSync(file, 'utf8') }))
  .filter(({ text }) => /@Component\(/.test(text));

function styleUrls(file, text) {
  const urls = [];
  const one = /styleUrl:\s*'([^']+)'/.exec(text);
  if (one) urls.push(resolve(dirname(file), one[1]));
  const many = /styleUrls:\s*\[([^\]]*)\]/.exec(text);
  if (many) for (const m of many[1].matchAll(/'([^']+)'/g)) urls.push(resolve(dirname(file), m[1]));
  return urls;
}

const config = JSON.parse(readFileSync(join(angular, 'angular.json'), 'utf8'));
const build = Object.values(config.projects)[0].architect.build;
const areaFiles = build.options.styles.filter((s) => s.startsWith('src/styles/')).map((s) => join(angular, s));
const imported = areaFiles.flatMap((area) => [...readFileSync(area, 'utf8').matchAll(/@import\s+'([^']+)'/g)].map((m) => resolve(dirname(area), m[1])));

test('Keine neue Komponente mit eigenen Styles; die Liste der noch nicht umgezogenen schrumpft nur', () => {
  const withStyles = components.filter(({ text }) => /\bstyleUrls?\s*:|\bstyles\s*:/.test(text)).map(({ file }) => rel(file)).sort();
  const added = withStyles.filter((file) => !NOT_YET_MOVED.includes(file));
  assert.deepEqual(added, [], 'Diese Komponenten haben eigene Styles. Bitte global ablegen (angular/README.md, „Styles: global statt in der Komponente“, Werkzeug scripts/style-move.mjs).');
  const moved = NOT_YET_MOVED.filter((file) => !withStyles.includes(file));
  assert.deepEqual(moved, [], 'Diese Komponenten haben keine eigenen Styles mehr – bitte aus NOT_YET_MOVED in tests/component-styles.test.mjs streichen.');
});

test('Bereichs-Stylesheets stehen in angular.json (alle Builds, auch Team-Builds) hinter dem Grundstil', () => {
  assert.equal(build.options.styles[0], 'src/styles.css', 'Grundstil (src/styles.css) zuerst');
  assert.ok(areaFiles.length > 0, 'mindestens ein Bereich (src/styles/<bereich>.css) in build.options.styles');
  for (const [name, conf] of Object.entries(build.configurations)) {
    assert.equal(conf.styles, undefined, `Konfiguration „${name}“ darf styles nicht überschreiben, sonst fehlen dort die Bereiche`);
  }
  for (const file of readdirSync(stylesDir).filter((f) => f.endsWith('.css') && !BASE_SHEETS.includes(f))) {
    assert.ok(build.options.styles.includes(`src/styles/${file}`), `src/styles/${file} ist nicht in angular.json → styles eingetragen`);
  }
  const base = readFileSync(join(angular, 'src', 'styles.css'), 'utf8');
  for (const sheet of BASE_SHEETS) assert.match(base, new RegExp(`@import '\\./styles/${sheet}' layer\\(base\\);`), `${sheet} in der Ebene „base“ einbinden`);
});

test('Jedes CSS unter src/app ist genau einmal eingebunden: per styleUrl oder per @import in einem Bereich', () => {
  const used = new Set(components.flatMap(({ file, text }) => styleUrls(file, text)));
  for (const css of walk(app).filter((f) => f.endsWith('.css'))) {
    const viaComponent = used.has(css);
    const viaArea = imported.filter((i) => i === css).length;
    assert.ok(viaComponent || viaArea, `${rel(css)} wird nirgends eingebunden (leere/verwaiste Datei löschen oder im Bereich importieren)`);
    assert.ok(!(viaComponent && viaArea), `${rel(css)} ist zugleich Komponenten-Style und global eingebunden`);
    assert.ok(viaArea <= 1, `${rel(css)} wird mehrfach importiert`);
  }
  for (const file of imported) assert.ok(file.startsWith(app), `${file}: Bereiche importieren nur Dateien unter src/app`);
});

test('Umgezogene Stylesheets: kein :host/::ng-deep, jede Regel beginnt mit dem Element ihrer Komponente', () => {
  for (const css of imported) {
    const text = stripComments(readFileSync(css, 'utf8'));
    assert.doesNotMatch(text, /:host|::ng-deep/, `${rel(css)}: :host/::ng-deep wirken global nicht – siehe Umzugsregel`);
    // Komponente zur Datei: gleiche Basis im selben Ordner.
    const component = components.find(({ file }) => file === css.replace(/\.css$/, '.ts'));
    assert.ok(component, `${rel(css)}: keine Komponente gleichen Namens daneben`);
    const selector = /selector:\s*'([^']+)'/.exec(component.text)[1];
    const hostClass = /host:\s*\{[^}]*?\bclass:\s*'([^' ]+)/s.exec(component.text)?.[1];
    const hosts = [selector, hostClass && `.${hostClass}`].filter((h) => h && /^[.a-z][\w-]*$/.test(h));
    for (const prelude of rulePreludes(text)) {
      for (const sel of prelude.split(/,(?![^(]*\))/).map((s) => s.trim())) {
        const first = firstCompound(sel);
        const scoped = hosts.some((h) => new RegExp(`(^|[^\\w-])${h.replace('.', '\\.')}(?![\\w-])`).test(first));
        assert.ok(scoped, `${rel(css)}: „${sel}“ beginnt nicht mit ${hosts.join(' oder ')} und wirkt dadurch auf die ganze App`);
      }
    }
  }
});

/** Erster Teil eines Selektors bis zum ersten Kombinator außerhalb von Klammern. */
function firstCompound(selector) {
  let depth = 0;
  for (let i = 0; i < selector.length; i++) {
    const ch = selector[i];
    if (ch === '(' || ch === '[') depth++;
    else if (ch === ')' || ch === ']') depth--;
    else if (depth === 0 && /[\s>+~]/.test(ch)) return selector.slice(0, i);
  }
  return selector;
}

/** Selektoren aller Regeln (ohne @keyframes-Schritte), auch in @media/@container/@supports. */
function rulePreludes(css) {
  const out = [];
  const stack = [];
  let start = 0;
  for (let i = 0; i < css.length; i++) {
    if (css[i] === '{') {
      const prelude = css.slice(start, i).trim();
      const inKeyframes = stack.some((p) => /^@(-webkit-)?keyframes/.test(p));
      if (!prelude.startsWith('@') && !inKeyframes) out.push(prelude);
      stack.push(prelude);
      start = i + 1;
    } else if (css[i] === '}') {
      stack.pop();
      start = i + 1;
    } else if (css[i] === ';' && stack.every((p) => p.startsWith('@'))) {
      start = i + 1;
    }
  }
  return out;
}

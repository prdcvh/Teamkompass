// SCRUM-236 / SCRUM-458: Komponenten-Styles ziehen in globale Stylesheets um (Dateien statt <style>-Elemente), damit
// die CSP später ohne 'unsafe-inline' für Styles auskommt. Regel: angular/README.md, „Styles: global statt in der Komponente“.
//
// Wächter: Keine Komponente bekommt neue eigene Styles (styleUrl/styleUrls/styles); die Liste der noch nicht
// umgezogenen Komponenten darf nur schrumpfen. Umgezogene Stylesheets sind über einen Bereich in angular.json
// eingebunden, enthalten kein :host/::ng-deep mehr und beginnen jede Regel mit dem Element ihrer Komponente.
// SCRUM-473: Keine zwei Stylesheets mit (fast) denselben Regeln – geteilter Stil steht einmal, mit :is(…) davor.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(fileURLToPath(import.meta.url), '..', '..');
const angular = join(root, 'angular');
const app = join(angular, 'src', 'app');
const stylesDir = join(angular, 'src', 'styles');

/** Noch nicht umgezogen (Teil 2–4 von SCRUM-236). Nur streichen, nie ergänzen. Pfade relativ zu angular/src/app. */
const NOT_YET_MOVED = [];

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
    // Komponente zur Datei: gleiche Basis im selben Ordner. Geteilte Dateien (SCRUM-459, z. B. record-dialogs.css):
    // keine Komponente gleichen Namens, dann gilt jede Komponente aus demselben Ordner als Besitzer.
    // Seitenübergreifend geteilt (SCRUM-473, ui/chart/chart.css): Ordner ohne Komponente, dann beginnt jede Regel
    // mit :is(…) aus Elementen vorhandener Komponenten.
    const component = components.find(({ file }) => file === css.replace(/\.css$/, '.ts'));
    const owners = component ? [component] : components.filter(({ file }) => dirname(file) === dirname(css));
    const shared = owners.length === 0;
    const hosts = (shared ? components : owners).flatMap(({ text }) => {
      const selector = /selector:\s*'([^']+)'/.exec(text)?.[1];
      const hostClass = /host:\s*\{[^}]*?\bclass:\s*'([^' ]+)/s.exec(text)?.[1];
      return [selector, hostClass && `.${hostClass}`];
    }).filter((h) => h && /^[.a-z][\w-]*$/.test(h));
    for (const prelude of rulePreludes(text)) {
      for (const sel of prelude.split(/,(?![^(]*\))/).map((s) => s.trim())) {
        const first = firstCompound(sel);
        const hasHost = (text) => hosts.some((h) => new RegExp(`(^|[^\\w-])${h.replace('.', '\\.')}(?![\\w-])`).test(text));
        // Geteilte Datei mit :is(tk-a, tk-b) … davor: jede Alternative muss ein Besitzer sein.
        const alternatives = /^:is\(([^()]*)\)/.exec(first)?.[1].split(',').map((s) => s.trim());
        const scoped = !component && alternatives ? alternatives.every(hasHost) : !shared && hasHost(first);
        const expected = shared ? ':is(…) aus Komponenten-Elementen' : hosts.join(' oder ');
        assert.ok(scoped, `${rel(css)}: „${sel}“ beginnt nicht mit ${expected} und wirkt dadurch auf die ganze App`);
      }
    }
  }
});

test('Keine doppelten Stylesheets: keine zwei Dateien mit (fast) denselben Regeln', () => {
  // Verglichen wird ohne das Element davor, sonst sähe eine Kopie für eine andere Komponente verschieden aus.
  // Sehr kleine Dateien (ein, zwei Regeln wie `display: block`) gleichen sich zufällig und zählen nicht.
  const sheets = imported.map((css) => ({ css, rules: ruleSet(stripComments(readFileSync(css, 'utf8'))) })).filter((s) => s.rules.size >= 4);
  const doubles = sheets.flatMap((a, i) => sheets.slice(i + 1).flatMap((b) => {
    const common = [...a.rules].filter((rule) => b.rules.has(rule)).length;
    const share = common / (a.rules.size + b.rules.size - common);
    return share >= 0.8 ? [`${rel(a.css)} ≈ ${rel(b.css)} (${Math.round(share * 100)} % gleiche Regeln)`] : [];
  }));
  assert.deepEqual(doubles, [], 'Bitte nicht kopieren: den Stil einmal ablegen und die Elemente mit :is(…) davor aufzählen (angular/README.md).');
});

/** Regeln einer Datei als „At-Regeln | Selektoren ohne Element davor | Deklarationen“. */
function ruleSet(css) {
  const rules = new Set();
  const stack = [];
  let start = 0;
  let selector = null;
  const flat = (text) => text.trim().replace(/\s+/g, ' ');
  for (let i = 0; i < css.length; i++) {
    if (css[i] === '{') {
      const prelude = css.slice(start, i).trim();
      if (prelude.startsWith('@')) stack.push(flat(prelude));
      else selector = prelude;
      start = i + 1;
    } else if (css[i] === '}') {
      if (selector === null) {
        stack.pop();
      } else {
        const bare = selector.replace(/:not\(:where\([^()]*\)\s*\*\)/g, '').split(/,(?![^(]*\))/)
          .map((s) => flat(s).replace(/^(:is\([^()]*\)|\.tk-[\w-]+|[a-z]+-[a-z0-9-]+)\s*/, '')).sort();
        const body = css.slice(start, i).split(';').map(flat).filter(Boolean).sort();
        rules.add(`${stack.join(' ')}|${[...new Set(bare)].join(', ')}|${body.join('; ')}`);
        selector = null;
      }
      start = i + 1;
    }
  }
  return rules;
}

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

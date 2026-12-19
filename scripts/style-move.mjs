#!/usr/bin/env node
// SCRUM-236 / SCRUM-458: Zieht die Styles von Angular-Komponenten in ein globales Bereichs-Stylesheet um.
// Regel und Ablauf: angular/README.md, Abschnitt "Styles: global statt in der Komponente".
//
//   node scripts/style-move.mjs <bereich> <ordner-oder-komponente.ts> ... [--dry]
//
// Beispiel (Teil 1): node scripts/style-move.mjs ui angular/src/app/ui
//
// Für jede Komponente (*.ts mit @Component und styleUrl/styleUrls/styles) unter den angegebenen Pfaden:
//  - schreibt die CSS-Datei neben der Komponente um (`:host` → Komponenten-Tag, alle anderen Selektoren mit dem
//    Tag davor, @keyframes-Namen mit Komponenten-Präfix); Inline-`styles` werden dafür zuerst in `<name>.css` gelegt,
//  - entfernt styleUrl/styleUrls/styles aus der Komponente,
//  - trägt die Datei per @import in `angular/src/styles/<bereich>.css` ein (und den Bereich in angular.json → styles),
//  - meldet Stellen, die von Hand geprüft werden müssen: Regelpaare, bei denen durch die geänderte Spezifität eine
//    andere Regel gewinnt („Gewinner wechselt“), ::ng-deep, :host-context, html/body/:root.
// Danach: Meldungen abarbeiten, Wächterliste in tests/component-styles.test.mjs kürzen, Bildvergleich
// (scripts/style-snapshots.mjs) laufen lassen.
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { basename, dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { convertSelector, findFlips, specificity, splitList } from './style-move-lib.mjs';

const root = resolve(fileURLToPath(import.meta.url), '..', '..');
const angular = join(root, 'angular');
const appDir = join(angular, 'src', 'app');
const postcss = createRequire(join(angular, 'package.json'))('postcss');

const args = process.argv.slice(2);
const dry = args.includes('--dry');
const [area, ...targets] = args.filter((a) => a !== '--dry');
if (!area || !targets.length) {
  console.error('Aufruf: node scripts/style-move.mjs <bereich> <ordner-oder-komponente.ts> ... [--dry]');
  process.exit(2);
}

const walk = (dir) => readdirSync(dir).flatMap((name) => {
  const path = join(dir, name);
  return statSync(path).isDirectory() ? walk(path) : [path];
});
const isComponent = (file) => file.endsWith('.ts') && !file.endsWith('.spec.ts') && /@Component\(/.test(readFileSync(file, 'utf8'));

/** Stylesheets einer Komponente: { selector, host, urls: [absolute Pfade], inline: string|null }. */
function readComponent(file) {
  const text = readFileSync(file, 'utf8');
  const selector = /selector:\s*'([^']+)'/.exec(text)?.[1];
  const urls = [];
  const one = /styleUrl:\s*'([^']+)'/.exec(text);
  if (one) urls.push(resolve(dirname(file), one[1]));
  const many = /styleUrls:\s*\[([^\]]*)\]/.exec(text);
  if (many) for (const m of many[1].matchAll(/'([^']+)'/g)) urls.push(resolve(dirname(file), m[1]));
  const inline = /\bstyles:\s*\[?\s*`([\s\S]*?)`\s*\]?/.exec(text)?.[1] ?? null;
  const hostClass = /host:\s*\{[^}]*?\bclass:\s*'([^' ]+)/s.exec(text)?.[1];
  let host = null;
  if (selector && /^[a-z][\w-]*$/.test(selector)) host = selector;
  else if (hostClass) host = `.${hostClass}`;
  const templateUrl = /templateUrl:\s*'([^']+)'/.exec(text)?.[1];
  const template = templateUrl ? readFileSync(resolve(dirname(file), templateUrl), 'utf8') : (/template:\s*`([\s\S]*?)`/.exec(text)?.[1] ?? /template:\s*'([^']*)'/.exec(text)?.[1] ?? '');
  return { file, text, selector, host, urls, inline, template };
}

const all = walk(appDir).filter(isComponent).map(readComponent);
const chosen = new Set(targets.flatMap((t) => {
  const path = resolve(t);
  return statSync(path).isDirectory() ? walk(path).filter(isComponent) : [path];
}));
const moving = all.filter((c) => chosen.has(c.file) && (c.urls.length || c.inline !== null));

// Datei → Komponenten (geteilte Stylesheets gehen nur gemeinsam um).
const users = new Map();
for (const c of all) for (const url of c.urls) users.set(url, [...(users.get(url) ?? []), c]);

const problems = [];
for (const c of moving) {
  if (!c.host) problems.push(`${relative(root, c.file)}: Selektor „${c.selector}“ ist kein Element-Tag und der Host hat keine feste Klasse – von Hand umziehen.`);
  for (const url of c.urls) {
    const outside = users.get(url).filter((u) => !chosen.has(u.file));
    if (outside.length) problems.push(`${relative(root, url)} wird auch von ${outside.map((u) => relative(root, u.file)).join(', ')} benutzt – gemeinsam umziehen.`);
  }
}
if (problems.length) {
  console.error(problems.join('\n'));
  process.exit(1);
}

const report = [];
const sheets = new Map(); // Pfad → { hosts: Set, components: [] }
for (const c of moving) {
  const files = [...c.urls];
  if (c.inline !== null) {
    const target = join(dirname(c.file), `${basename(c.file, '.ts')}.css`);
    if (existsSync(target) && !c.urls.includes(target)) throw new Error(`${target} existiert schon`);
    if (!dry) writeFileSync(target, `${c.inline.trim()}\n`);
    files.push(target);
  }
  for (const file of files) {
    const entry = sheets.get(file) ?? { hosts: new Set(), components: [] };
    entry.hosts.add(c.host);
    entry.components.push(c);
    sheets.set(file, entry);
  }
}

const imports = [];
for (const [file, { hosts, components }] of sheets) {
  const css = dry && !existsSync(file) ? components[0].inline : readFileSync(file, 'utf8');
  const hostList = [...hosts];
  const host = hostList.length === 1 ? hostList[0] : `:is(${hostList.join(', ')})`;
  const slug = hostList[0].replace(/^\./, '');
  const tree = postcss.parse(css, { from: file });
  const rules = [];
  const warnings = [];
  const keyframes = new Map();
  tree.walkAtRules(/keyframes$/, (at) => {
    const renamed = `${slug}--${at.params}`;
    keyframes.set(at.params, renamed);
    at.params = renamed;
  });
  tree.walkRules((rule) => {
    if (rule.parent?.type === 'atrule' && /keyframes$/.test(rule.parent.name)) return;
    const next = [];
    for (const selector of splitList(rule.selector)) {
      const converted = convertSelector(selector, host);
      warnings.push(...converted.warnings);
      next.push(...converted.selectors);
      const props = [];
      rule.walkDecls((d) => { props.push(d.prop.toLowerCase()); });
      rules.push({ selector, selectorNew: converted.selectors[0], before: converted.before, after: specificity(converted.selectors[0]), isHost: converted.isHost, props });
    }
    rule.selector = next.join(',\n');
  });
  if (keyframes.size) {
    tree.walkDecls(/^(animation|animation-name)$/, (d) => {
      for (const [from, to] of keyframes) d.value = d.value.replace(new RegExp(`(^|[\\s,])${from}(?=$|[\\s,])`, 'g'), `$1${to}`);
    });
    warnings.push(`@keyframes umbenannt: ${[...keyframes].map(([a, b]) => `${a} → ${b}`).join(', ')}`);
  }
  const header = `/* Globale Styles von ${hostList.map((h) => (h.startsWith('.') ? `Host-Klasse ${h}` : `<${h}>`)).join(', ')} (SCRUM-236): Regel in angular/README.md, „Styles: global statt in der Komponente“. */\n`;
  const out = header + tree.toString().replace(/^\s+/, '');
  if (!dry) writeFileSync(file, out);
  imports.push(file);
  const flips = findFlips(rules);
  // Was die Emulated-Encapsulation bisher abgeschirmt hat: durchgereichte Inhalte und Kind-Komponenten.
  const descendantRules = rules.filter((r) => !r.isHost).map((r) => r.selector);
  for (const c of components) {
    if (!descendantRules.length) break;
    if (/<ng-content|<router-outlet/.test(c.template)) {
      warnings.push(`<${c.host}> reicht Inhalte durch (ng-content/router-outlet): Regeln wie „${descendantRules[0]}“ treffen jetzt auch diese – mit Kindkombinator „>“ entlang des Templates eingrenzen`);
    }
    const nested = [...new Set([...c.template.matchAll(/<((?:tk|app)-[\w-]+)/g)].map((m) => m[1]))];
    if (nested.length) warnings.push(`enthält ${nested.map((n) => `<${n}>`).join(', ')}: prüfen, ob Regeln (z. B. Tag-Selektoren wie „h3“, „a“) in deren Inneres wirken`);
  }
  if (flips.length || warnings.length) {
    report.push(`\n${relative(root, file)}:`);
    for (const w of warnings) report.push(`  ! ${w}`);
    for (const f of flips) report.push(`  ⇄ Gewinner wechselt bei ${f.props.join(', ')}: „${f.first}“ vs. „${f.second}“ (vorher gewann „${f.winnerBefore}“) – prüfen, ob beide dasselbe Element treffen`);
  }
}

// Komponenten-Dateien bereinigen.
for (const c of moving) {
  let text = c.text
    .replace(/^\s*styleUrl:\s*'[^']+',?\n/m, '')
    .replace(/^\s*styleUrls:\s*\[[^\]]*\],?\n/m, '')
    .replace(/^\s*styles:\s*\[?\s*`[\s\S]*?`\s*\]?,?\n/m, '');
  if (/styleUrls?:|\bstyles:/.test(text)) throw new Error(`${c.file}: styles nicht vollständig entfernt`);
  if (!dry) writeFileSync(c.file, text);
}

// Bereichsdatei und angular.json.
const areaFile = join(angular, 'src', 'styles', `${area}.css`);
let areaText = existsSync(areaFile)
  ? readFileSync(areaFile, 'utf8')
  : `/* Bereich „${area}“: globale Komponenten-Styles (SCRUM-236), eingebunden über angular.json → styles. */\n`;
for (const file of imports.sort()) {
  const line = `@import '${relative(dirname(areaFile), file).split('\\').join('/')}';`;
  if (!areaText.includes(line)) areaText += `${line}\n`;
}
if (!dry) writeFileSync(areaFile, areaText);
const configPath = join(angular, 'angular.json');
const configText = readFileSync(configPath, 'utf8');
const build = Object.values(JSON.parse(configText).projects)[0].architect.build;
const entry = `src/styles/${area}.css`;
if (!build.options.styles.includes(entry)) {
  // Nur die erste "styles"-Liste (build.options) textuell ergänzen, damit die Formatierung der Datei bleibt.
  const updated = configText.replace(/("styles":\s*\[)([^\]]*)(\])/, (_, open, list, close) => `${open}${list.trimEnd()}, "${entry}"${close}`);
  if (!JSON.parse(updated).projects || !Object.values(JSON.parse(updated).projects)[0].architect.build.options.styles.includes(entry)) throw new Error('angular.json: styles nicht gefunden');
  if (!dry) writeFileSync(configPath, updated);
  report.push(`\nangular.json: ${entry} hinten an build.options.styles angehängt – Reihenfolge prüfen (siehe README).`);
}
for (const [name, conf] of Object.entries(build.configurations)) {
  if (conf.styles) report.push(`\n! Konfiguration „${name}“ überschreibt styles – ${entry} dort ebenfalls eintragen.`);
}

console.log(`${dry ? '[nur Probe] ' : ''}${moving.length} Komponenten, ${imports.length} Stylesheets umgezogen nach ${relative(root, areaFile)}.`);
console.log(report.length ? report.join('\n') : 'Keine Stellen zum Prüfen gemeldet.');

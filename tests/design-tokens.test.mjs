// Design-Grundwerte (SCRUM-313): Kontrast je Farbpaar hell und dunkel, eine Quelle für Schrift, Abstände und Leistenfarbe.
// Was erst im Browser messbar ist (Schriftgrößen, Kontrast gerenderter Texte, Kartenbreite), steht in responsive.test.mjs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const angular = join(resolve(dirname(fileURLToPath(import.meta.url)), '..'), 'angular');
const read = (path) => readFileSync(join(angular, path), 'utf8');
const strip = (css) => css.replace(/\/\*[\s\S]*?\*\//g, '');
const walk = (dir) => readdirSync(dir).flatMap((name) => (statSync(join(dir, name)).isDirectory() ? walk(join(dir, name)) : [join(dir, name)]));

const tokensCss = strip(read('src/styles/tokens.css'));
const declarations = (block) => Object.fromEntries([...block.matchAll(/(--tk-[\w-]+):\s*([^;]+);/g)].map((m) => [m[1], m[2].trim()]));
const blockAfter = (selector) => {
  const start = tokensCss.indexOf(selector);
  assert.notEqual(start, -1, `${selector} fehlt in tokens.css`);
  return tokensCss.slice(tokensCss.indexOf('{', start) + 1, tokensCss.indexOf('}', start));
};
const light = declarations(blockAfter(':root {'));
const darkChosen = declarations(blockAfter("[data-theme='dark']"));
const darkSystem = declarations(tokensCss.slice(tokensCss.indexOf('prefers-color-scheme: dark')).match(/\{[^{]*\{([^}]*)\}/)[1]);
const themes = { hell: light, dunkel: { ...light, ...darkChosen } };

const luminance = (hex) => {
  assert.match(hex, /^#[0-9a-f]{6}$/i, `„${hex}“ ist keine sechsstellige Hex-Farbe`);
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a, b) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};

/** Paare, wie sie in der App vorkommen: [Bezeichnung, Vordergrund, Hintergründe, Mindestwert]. */
const PAIRS = [
  ['Fließtext', 'ink', ['bg', 'surface', 'surface-2', 'row-alt', 'field', 'soft-red', 'soft-green', 'soft-amber', 'soft-blue', 'soft-neutral'], 4.5],
  ['Nebentext und inaktive Beschriftung der Tab-Leiste', 'muted', ['bg', 'surface', 'surface-2', 'row-alt', 'soft-neutral', 'soft-red', 'soft-green', 'soft-amber', 'soft-blue'], 4.5],
  ['Platzhalter', 'placeholder', ['bg', 'surface', 'surface-2'], 4.5],
  ['Roter Text', 'red', ['bg', 'surface', 'surface-2', 'soft-red', 'soft-red-nav'], 4.5],
  ['Dunkelroter Text', 'red-dark', ['bg', 'surface', 'surface-2', 'soft-red'], 4.5],
  ['Status „Fit“', 'green', ['bg', 'surface', 'surface-2', 'soft-green'], 4.5],
  ['Status „Angeschlagen“', 'amber', ['bg', 'surface', 'surface-2', 'soft-amber'], 4.5],
  ['Status „Beobachten“', 'blue', ['bg', 'surface', 'surface-2', 'soft-blue'], 4.5],
  ['Weiße Schrift auf kräftiger Fläche (roter Knopf)', 'on-red', ['red-fill', 'red-fill-hover', 'green-fill', 'blue-fill'], 4.5],
  ['Rahmen von Feldern und Bedienelementen', 'line-strong', ['bg', 'surface', 'surface-2'], 3],
  ['Balken, Punkte und Diagrammlinien', 'red-fill', ['surface'], 3],
  ['Balken, Punkte und Diagrammlinien', 'green-fill', ['surface'], 3],
  ['Balken, Punkte und Diagrammlinien', 'blue-fill', ['surface'], 3],
  ['Balken, Punkte und Diagrammlinien', 'amber-fill', ['surface'], 3],
  ['Weiße Schrift auf der Hero-Karte ohne Bild', 'on-red', ['photo-bg', 'photo-bg-2'], 4.5],
  ['Schrift im Statusschild der Hero-Karte', 'photo-bg', ['photo-green', 'photo-amber', 'photo-red', 'photo-blue', 'photo-neutral'], 4.5],
  ['Ziffer auf dem Pokal', 'trophy-ink', ['gold', 'silver', 'bronze'], 4.5],
  ...['gold', 'silver', 'bronze'].map((n) => ['Rand des Pokals', `${n}-line`, ['surface', 'surface-2', 'row-alt', 'soft-red'], 3]),
  ...[1, 2, 3, 4].map((n) => ['Diagrammlinie', `chart-${n}`, ['surface'], 3]),
];

for (const [theme, tokens] of Object.entries(themes)) {
  for (const [name, front, backs, min] of PAIRS) {
    test(`Kontrast ${theme}: ${name} (${front}) mindestens ${min} : 1`, () => {
      for (const back of backs) {
        const ratio = contrast(tokens[`--tk-${front}`], tokens[`--tk-${back}`]);
        assert.ok(ratio >= min, `--tk-${front} auf --tk-${back}: ${ratio.toFixed(2)} : 1`);
      }
    });
  }
}

test('Dunkles Design: gewählt und per System sind gleich', () => {
  assert.ok(Object.keys(darkChosen).length > 20);
  assert.deepEqual(darkSystem, darkChosen);
});

test('Schriftstufen und Abstände: feste Werte in rem', () => {
  const px = (token) => {
    assert.match(light[token], /^[\d.]+rem$/, `${token} muss in rem stehen, sonst folgt es der Schriftgröße des Geräts nicht`);
    return parseFloat(light[token]) * 16;
  };
  assert.deepEqual(['title', 'xl', 'lg', 'md', 'sm', 'xs'].map((step) => px(`--tk-text-${step}`)), [32, 22, 18, 16, 14, 12]);
  assert.deepEqual([1, 2, 3, 4, 5, 6].map((step) => px(`--tk-space-${step}`)), [4, 8, 12, 16, 24, 32]);
  assert.match(tokensCss, /@media \(max-width: 45em\)\s*\{\s*:root\s*\{\s*--tk-gutter: 16px;/, 'Seitenrand am Handy: 16 px');
});

const sheets = [...walk(join(angular, 'src', 'app')), ...walk(join(angular, 'src', 'styles'))].filter((file) => file.endsWith('.css') && !file.endsWith('tokens.css'));
const offenders = (check) => sheets.flatMap((file) => [...strip(readFileSync(file, 'utf8')).matchAll(/([\w-]+)\s*:\s*([^;{}]+);/g)].filter((m) => check(m[1], m[2])).map((m) => `${relative(angular, file)}: ${m[0]}`));

test('Schriftgrößen nur aus den Schriftstufen', () => {
  const allowed = [/^inherit$/, /^var\(--tk-(text|chart)-[\w-]+\)$/, /^var\(--pad-font\)$/, /^(min|max|clamp)\([^;]*var\(--tk-(text|chart)-[^;]*\)$/, /^max\(16px, 1rem\) !important$/];
  assert.deepEqual(offenders((property, value) => property === 'font-size' && !allowed.some((rule) => rule.test(value.replace(/\s+/g, ' ')))), []);
});

test('Innen- und Außenabstände nur aus den Abstandsstufen', () => {
  // Reste nach Abzug der Grundwerte: 0, auto, Vorzeichen, Sicherheitsränder des Geräts. 4 und 16 px in der Tab-Leiste sind
  // Stufenwerte, die dort nicht mitwachsen dürfen (fünf Einträge auf fester Breite).
  const rest = (value) =>
    value
      .replace(/var\(--(tk-(space-\d|gutter|tabbar|fab-space)|rating-bar-height, 0px)\)/g, '')
      .replace(/env\([^)]*\)/g, '')
      .replace(/\b(calc|max|min|auto|inherit|0px)\b|!important/g, '');
  const known = (value) => /^(4px 16px|-1px)$/.test(value) || /9\.375rem|56px/.test(value);
  assert.deepEqual(offenders((property, value) => /^(padding|margin|gap|row-gap|column-gap)(-|$)/.test(property) && !known(value.trim()) && /\d*\.?\d+(px|r?em|%|vw)/.test(rest(value))), []);
});

test('Schriftfamilie steht an genau einer Stelle; Umbrüche folgen der Schriftgröße', () => {
  const families = offenders((property, value) => property === 'font-family' && !value.includes('monospace'));
  assert.deepEqual(families, ['src/styles/base.css: font-family: var(--tk-font);']);
  const px = sheets.flatMap((file) => [...strip(readFileSync(file, 'utf8')).matchAll(/@(?:media|container)[^{]*-width:\s*[\d.]+px[^{]*/g)].map((m) => `${relative(angular, file)}: ${m[0]}`));
  assert.deepEqual(px, [], 'Breiten in Media-/Container-Queries in em bzw. rem angeben');
});

test('Browser-/Statusleiste und Startbild haben die Farbe des App-Hintergrunds', () => {
  const index = read('src/index.html');
  const meta = (scheme) => index.match(new RegExp(`<meta name="theme-color" content="(#[0-9a-f]{6})" media="\\(prefers-color-scheme: ${scheme}\\)">`))?.[1];
  const [bgLight, bgDark] = [themes.hell['--tk-bg'], themes.dunkel['--tk-bg']];
  assert.deepEqual([meta('light'), meta('dark')], [bgLight, bgDark]);
  assert.match(read('src/app/core/device/theme.service.ts'), new RegExp(`BAR_COLORS = \\{ light: '${bgLight}', dark: '${bgDark}' \\}`));
  assert.match(read('public/splash.js'), new RegExp(`'dark' \\? '${bgDark}' : '${bgLight}'`));
  const splash = read('public/splash.css');
  for (const color of [bgLight, bgDark]) assert.ok(splash.includes(`background:${color}`), `splash.css: Hintergrund ${color}`);
  for (const team of readdirSync(join(angular, 'teams'))) {
    assert.equal(JSON.parse(read(`teams/${team}/manifest.webmanifest`)).theme_color, bgLight, `teams/${team}`);
  }
});

test('Bewegung: Feder und Dauer in tokens.css gehören zu core/motion/spring.ts (SCRUM-315)', () => {
  const source = read('src/app/core/motion/spring.ts');
  const response = Number(source.match(/SPRING_DEFAULT: Spring = \{ dampingRatio: 1, response: ([\d.]+) \}/)?.[1]);
  const seconds = Number(source.match(/PAGE_SECONDS = ([\d.]+);/)?.[1]);
  assert.equal(light['--tk-page-time'], `${seconds}s`);
  assert.ok(seconds <= 0.35 && parseFloat(light['--tk-fade-time']) <= 0.35, 'Seitenwechsel höchstens 0,35 s');
  // Kritisch gedämpfte Feder, unabhängig von spring.ts nachgerechnet.
  const w = (2 * Math.PI) / response;
  const at = (t) => 1 - (1 + w * t) * Math.exp(-w * t);
  const values = light['--tk-spring'].match(/^linear\((.*)\)$/)[1].split(', ').map(Number);
  values.forEach((value, i) => assert.ok(Math.abs(value - at((seconds * i) / (values.length - 1)) / at(seconds)) < 0.001, `Stelle ${i}: ${value}`));
});

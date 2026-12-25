#!/usr/bin/env node
// SCRUM-458 (Teil 1 von SCRUM-236): Vorher/Nachher-Bildvergleich für das Auslagern der Komponenten-Styles.
//
// Macht Bildschirmfotos der App im Build `-c e2e` (Firebase-Attrappen + Beispieldaten, wie tests/responsive.test.mjs)
// für jede Seite × Handy/Desktop × hell/dunkel und vergleicht zwei solcher Läufe Pixel für Pixel.
// Die Bilder gehören NICHT ins Repo (Standardablage: angular/dist/style-snapshots/, liegt in .gitignore).
//
// Ablauf für einen Umzug (Teil 2–4):
//   1. Auf dem Stand VOR dem Umzug (z. B. `git stash` / anderer Worktree auf main):
//        node scripts/style-snapshots.mjs shoot vorher
//   2. Umziehen, dann:
//        node scripts/style-snapshots.mjs shoot nachher
//   3. Vergleichen (Unterschiedsbilder landen in <out>/diff-vorher-nachher/):
//        node scripts/style-snapshots.mjs compare vorher nachher
//      Exit-Code 1, wenn sich ein Bild unterscheidet.
//
// Optionen:
//   --no-build        vorhandenes angular/dist/e2e/browser benutzen statt neu zu bauen
//   --dist <ordner>   anderen fertigen e2e-Build fotografieren (z. B. eine Kopie des Vorher-Builds)
//   --out <ordner>    Ablage der Bilder (Standard: angular/dist/style-snapshots)
//   --only <text>     nur Aufnahmen, deren Name <text> enthält (z. B. --only kader)
//   --now <zeit>      feste Uhrzeit im Browser (Standard 2026-12-16T10:00:00+01:00)
//   --tolerance <n>   Farbabstand je Kanal, der noch als gleich gilt (Standard 0)
//
// Playwright/Chromium wird wie in tests/responsive.test.mjs gesucht (angular/, Repo-Root, NODE_PATH, /opt/node-tools).
import { execSync } from 'node:child_process';
import { createReadStream, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { extname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(fileURLToPath(import.meta.url), '..', '..');
const angular = join(root, 'angular');

/** Seiten wie in tests/responsive.test.mjs (ROUTES) und geöffnete Dialoge. */
const SHOTS = [
  '/start', '/aufgaben', '/kader', '/events', '/events/e1', '/events/e1/live', '/events/e2', '/events/e3', '/events/e4', '/planung', '/wissen', '/profile', '/profile/p1',
  '/teamanalyse', '/gegneranalyse', '/aufstellung', '/mehr', '/suche', '/zugaenge', '/trainer-konto', '/scout-zugang', '/medizin-zugang', '/export',
  '/einstellungen', '/styleguide', '/anmelden?as=none', '/ansicht?as=player', '/ansicht/termine?as=player', '/ansicht/wissen?as=player', '/ansicht/rangliste?as=player', '/ansicht/ich?as=player', '/ansicht/ich?as=player-email', '/ansicht?as=physio', '/ansicht?as=scout',
  '/registrieren?as=none&code=ABCDEFGHJKLMNPQR', '/team-waehlen?as=multi', '/willkommen?as=fresh', '/feldtests',
].map((path) => ({ path }))
  .concat([
    { name: 'dialog-spieler', path: '/kader', click: { role: 'button', name: 'Spieler anlegen' } },
    { name: 'dialog-event', path: '/events', click: { role: 'button', name: 'Event anlegen' } },
    // Bearbeiten-Dialoge: Erst hier gibt es „Löschen“-Knöpfe, deren Farbe Seitenregeln gegen den Knopf-Baustein setzen.
    { name: 'dialog-spieler-bearbeiten', path: '/kader', click: { role: 'button', name: 'Bearbeiten:' } },
    { name: 'dialog-gegner-bearbeiten', path: '/gegneranalyse', click: { role: 'button', name: 'Bearbeiten:' } },
    { name: 'dialog-event-bearbeiten', path: '/events/e1', click: { role: 'button', name: 'Bearbeiten' } },
    { name: 'dialog-serie-bearbeiten', path: '/planung', click: { role: 'button', name: 'Serie bearbeiten:' } },
    { name: 'dialog-pause-bearbeiten', path: '/planung', click: { role: 'button', name: 'Pause bearbeiten:' } },
    { name: 'dialog-eintrag', path: '/wissen', click: { role: 'button', name: 'Eintrag anlegen' } },
    { name: 'dialog-lernpfad-bearbeiten', path: '/wissen', click: { role: 'button', name: 'Lernpfad bearbeiten:' } },
    { name: 'dialog-raetsel-bearbeiten', path: '/wissen', click: { role: 'button', name: 'Rätsel bearbeiten:' } },
    // SCRUM-459: Dialoge und Rückfragen im Spielerprofil.
    { name: 'profil-foerderplan', path: '/profile/p1', click: { role: 'button', name: '+ Förderplan' } },
    { name: 'profil-foerderplan-loeschen', path: '/profile/p1', click: { role: 'button', name: 'Förderplan löschen:' } },
    { name: 'profil-abwesenheit', path: '/profile/p1', click: { role: 'button', name: '+ Eintrag' } },
    { name: 'profil-messung', path: '/profile/p1', click: { role: 'button', name: '+ Messung' } },
    { name: 'profil-kompetenz', path: '/profile/p1', click: { role: 'button', name: '+ Beobachtung' } },
    { name: 'profil-verhalten', path: '/profile/p1', click: { role: 'button', name: 'Einschätzung zu Kommunikation eintragen' } },
    { name: 'profil-feldtest-loeschen', path: '/profile/p1', click: { role: 'button', name: 'Feldtest löschen:' } },
    { name: 'profil-beschwerden-zusatz', path: '/profile/p1', click: { role: 'button', name: 'Zusatz liegt vor' } },
    { name: 'profil-noten-freigabe', path: '/profile/p1', click: { role: 'button', name: 'Bewertung veröffentlichen' } },
    // Zustände aus SCRUM-449–453: alle Aufklapper offen, Info-Dialog offen (Profil und Spieleransicht).
    { name: 'profil-aufgeklappt', path: '/profile/p1', clickAll: 'tk-disclosure > .toggle' },
    { name: 'profil-info', path: '/profile/p1', click: { css: 'tk-info > .trigger' } },
    { name: 'ansicht-aufgeklappt', path: '/ansicht/ich?as=player&noten=frei', clickAll: 'tk-disclosure > .toggle' },
    // SCRUM-461: übrige Seiten und Dialoge (Verein, Messplan, Abmelden, Zugang erzeugen, Eintrag bearbeiten).
    { path: '/verein' },
    { path: '/messplan' },
    { path: '/abmelden' },
    { name: 'dialog-zugang', path: '/zugaenge', click: { role: 'button', name: 'Zugang erzeugen' } },
    { name: 'dialog-eintrag-bearbeiten', path: '/wissen', click: { role: 'button', name: 'Eintrag bearbeiten:' } },
    // Info-Dialoge und Aufklapper (SCRUM-449–453) auf den Seiten aus Teil 4: Seitenregeln dürfen nicht hineinwirken.
    { name: 'teamanalyse-info', path: '/teamanalyse', click: { css: 'tk-info > .trigger' } },
    { name: 'einstellungen-info', path: '/einstellungen', click: { css: 'tk-info > .trigger' } },
    { name: 'export-info', path: '/export', click: { css: 'tk-info > .trigger' } },
    { name: 'feldtests-info', path: '/feldtests', click: { css: 'tk-info > .trigger' } },
    { name: 'messplan-info', path: '/messplan', click: { css: 'tk-info > .trigger' } },
    { name: 'messplan-aufgeklappt', path: '/messplan', clickAll: 'tk-disclosure > .toggle' },
    { name: 'verein-info', path: '/verein', click: { css: 'tk-info > .trigger' } },
    { name: 'wissen-info', path: '/wissen', click: { css: 'tk-info > .trigger' } },
    { name: 'styleguide-info', path: '/styleguide', click: { css: 'tk-info > .trigger' } },
    { name: 'styleguide-aufgeklappt', path: '/styleguide', clickAll: 'tk-disclosure > .toggle' },
  ]);

const VIEWPORTS = {
  mobile: { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 1 },
  desktop: { viewport: { width: 1280, height: 900 }, deviceScaleFactor: 1 },
};
const SCHEMES = ['light', 'dark'];

function loadPlaywright() {
  for (const base of [join(angular, 'package.json'), join(root, 'package.json')]) {
    try { return createRequire(base)('playwright'); } catch { /* weiter */ }
  }
  for (const dir of (process.env.NODE_PATH ?? '').split(':').filter(Boolean).concat(['/opt/node-tools/node_modules'])) {
    try { return createRequire(join(dir, 'x.js'))('playwright'); } catch { /* weiter */ }
  }
  throw new Error('Playwright nicht gefunden (wie in tests/responsive.test.mjs gesucht).');
}

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.json': 'application/json', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json' };

function serve(dist) {
  const server = createServer((req, res) => {
    const path = decodeURIComponent((req.url ?? '/').split('?')[0]);
    let file = join(dist, path);
    if (!file.startsWith(dist) || !existsSync(file) || statSync(file).isDirectory()) file = join(dist, 'index.html');
    res.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream' });
    createReadStream(file).pipe(res);
  });
  return new Promise((done) => server.listen(0, '127.0.0.1', () => done(server)));
}

/** Läuft im Browser: eine Zeile je Element (Pfad, Box, ausgewählte berechnete Stile). */
function layoutDump() {
  const props = ['color', 'backgroundColor', 'borderTopColor', 'borderTopWidth', 'fontSize', 'fontWeight', 'padding', 'margin', 'display', 'boxShadow', 'outlineStyle', 'opacity', 'minHeight', 'borderRadius', 'textDecorationLine', 'whiteSpace', 'gap', 'strokeWidth', 'fill'];
  const path = (el) => {
    const parts = [];
    for (let e = el; e && e !== document.body; e = e.parentElement) {
      const cls = typeof e.className === 'string' && e.className.trim() ? `.${e.className.trim().split(/\s+/).join('.')}` : '';
      parts.unshift(`${e.tagName.toLowerCase()}${cls}`);
    }
    return parts.slice(-4).join(' > ');
  };
  return [...document.querySelectorAll('body *')].map((el) => {
    const r = el.getBoundingClientRect();
    const st = getComputedStyle(el);
    let depth = 0;
    for (let e = el; e && e !== document.body; e = e.parentElement) depth++;
    return `${depth} ${path(el)} | ${Math.round(r.x)},${Math.round(r.y + scrollY)} ${Math.round(r.width)}x${Math.round(r.height)} | ${props.map((p) => st[p]).join(' ; ')}`;
  });
}

function shotName(shot, viewport, scheme) {
  const base = shot.name ?? (shot.path.replace(/^\//, '').replace(/[^a-z0-9]+/gi, '_') || 'root');
  return `${base}__${viewport}__${scheme}.png`;
}

function parseArgs(argv) {
  const args = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--no-build') args.noBuild = true;
    else if (a.startsWith('--')) args[a.slice(2)] = argv[++i];
    else args._.push(a);
  }
  return args;
}

async function shoot(label, args) {
  const out = join(resolve(args.out ?? join(angular, 'dist', 'style-snapshots')), label);
  const dist = resolve(args.dist ?? join(angular, 'dist', 'e2e', 'browser'));
  if (!args.dist && !args.noBuild) execSync('npm run build:e2e', { cwd: angular, stdio: 'inherit' });
  if (!existsSync(join(dist, 'index.html'))) throw new Error(`Kein Build in ${dist}`);
  rmSync(out, { recursive: true, force: true });
  mkdirSync(out, { recursive: true });

  const { chromium } = loadPlaywright();
  const server = await serve(dist);
  const browser = await chromium.launch();
  const base = `http://127.0.0.1:${server.address().port}`;
  let count = 0;
  try {
    for (const [vpName, vp] of Object.entries(VIEWPORTS)) {
      for (const scheme of SCHEMES) {
        const context = await browser.newContext({ ...vp, colorScheme: scheme, reducedMotion: 'reduce', locale: 'de-DE', timezoneId: 'Europe/Berlin' });
        // Feste Uhrzeit: „aktualisiert 11:20“ u. ä. soll sich zwischen zwei Läufen nicht unterscheiden.
        await context.clock.setFixedTime(new Date(args.now ?? '2026-12-16T10:00:00+01:00'));
        const page = await context.newPage();
        page.setDefaultTimeout(15_000);
        for (const shot of SHOTS) {
          if (shot.only && shot.only !== vpName) continue;
          const file = shotName(shot, vpName, scheme);
          if (args.only && !file.includes(args.only)) continue;
          await page.goto(base + shot.path, { waitUntil: 'networkidle' });
          await page.evaluate(() => document.fonts.ready);
          // Startbild (Splash) entfernen: es blendet sich zeitgesteuert aus und läge sonst über dem sichtbaren Bereich.
          await page.evaluate(() => document.getElementById('tk-splash')?.remove());
          if (shot.click) {
            // Sichtbaren Knopf nehmen: auf dem Handy ist es oft der runde „+“-Knopf statt des Textknopfs.
            const target = shot.click.css
              ? page.locator(shot.click.css)
              : page.getByRole(shot.click.role, { name: shot.click.name, exact: shot.click.exact ?? false });
            await target.filter({ visible: true }).first().click();
            await page.waitForTimeout(300);
          }
          if (shot.clickAll) {
            // Alle sichtbaren Treffer nacheinander anklicken (z. B. jeden Aufklapper öffnen).
            const targets = page.locator(shot.clickAll).filter({ visible: true });
            for (let i = 0, n = await targets.count(); i < n; i++) await targets.nth(i).click();
            // Zurück nach oben: sonst hängt die Lage der mitlaufenden Seitenleiste im Ganzseitenbild vom letzten Klick ab.
            await page.evaluate(() => window.scrollTo(0, 0));
            await page.waitForTimeout(300);
          }
          await page.mouse.move(0, 0);
          await page.waitForTimeout(250);
          await page.screenshot({ path: join(out, file), fullPage: true, animations: 'disabled', caret: 'hide' });
          // Dazu eine Textliste aller Elemente mit Lage und wichtigsten Stilwerten: zeigt bei Unterschieden, WO es liegt.
          writeFileSync(join(out, file.replace(/\.png$/, '.txt')), (await page.evaluate(layoutDump)).join('\n'));
          count++;
        }
        await context.close();
      }
    }
  } finally {
    await browser.close();
    server.close();
  }
  console.log(`${count} Bilder in ${out}`);
}

/**
 * Vergleicht die Elementlisten zweier Aufnahmen. Ursache statt Folge: Elemente, deren eigene Größe oder Stilwerte
 * sich ändern (ohne Lage), und davon die, in deren Innerem sich nichts mehr ändert – Eltern werden nur mitgezogen.
 */
function layoutDifference(fileA, fileB) {
  if (!existsSync(fileA) || !existsSync(fileB)) return null;
  const la = readFileSync(fileA, 'utf8').split('\n');
  const lb = readFileSync(fileB, 'utf8').split('\n');
  if (la.join('\n') === lb.join('\n')) return null;
  const own = (line) => {
    const [who = '', box = '', styles = ''] = (line ?? '').split(' | ');
    return `${who} | ${box.split(' ')[1] ?? ''} | ${styles}`;
  };
  const depth = (line) => Number.parseInt(line, 10);
  const changed = la.map((_, i) => i).filter((i) => own(la[i]) !== own(lb[i]));
  const inside = (i, j) => j > i && la.slice(i + 1, j + 1).every((line) => depth(line) > depth(la[i]));
  const causes = changed.filter((i) => !changed.some((j) => inside(i, j)));
  if (causes.length) return `    Ursache vermutlich (${causes.length} Elemente, die ersten 3):\n${causes.slice(0, 3).map((i) => `      - ${la[i]}\n      + ${lb[i] ?? '(fehlt)'}`).join('\n')}`;
  if (la.length !== lb.length) return `    Elementanzahl ${la.length} → ${lb.length}`;
  return '    Elementliste nur in der Lage anders';
}

/** Vergleicht zwei PNGs im Browser (Canvas), damit keine Zusatzpakete nötig sind. Liefert Anzahl abweichender Pixel. */
async function compare(labelA, labelB, args) {
  const outRoot = resolve(args.out ?? join(angular, 'dist', 'style-snapshots'));
  const dirA = join(outRoot, labelA);
  const dirB = join(outRoot, labelB);
  const diffDir = join(outRoot, `diff-${labelA}-${labelB}`);
  rmSync(diffDir, { recursive: true, force: true });
  mkdirSync(diffDir, { recursive: true });
  const tolerance = Number(args.tolerance ?? 0);
  const files = [...new Set([...readdirSync(dirA), ...readdirSync(dirB)])].filter((f) => f.endsWith('.png')).sort();
  let differing = 0;

  const { chromium } = loadPlaywright();
  const browser = await chromium.launch();
  const page = await browser.newPage();
  const problems = [];
  try {
    for (const file of files) {
      if (args.only && !file.includes(args.only)) continue;
      if (!existsSync(join(dirA, file)) || !existsSync(join(dirB, file))) {
        differing++;
        problems.push(`${file}: fehlt in ${existsSync(join(dirA, file)) ? labelB : labelA}`);
        continue;
      }
      const a = readFileSync(join(dirA, file)).toString('base64');
      const b = readFileSync(join(dirB, file)).toString('base64');
      const result = a === b ? { count: 0 } : await page.evaluate(async ({ a, b, tolerance }) => {
        const load = (src) => new Promise((ok, fail) => { const img = new Image(); img.onload = () => ok(img); img.onerror = fail; img.src = `data:image/png;base64,${src}`; });
        const [ia, ib] = await Promise.all([load(a), load(b)]);
        const w = Math.max(ia.width, ib.width);
        const h = Math.max(ia.height, ib.height);
        const pixels = (img) => { const c = new OffscreenCanvas(w, h); const ctx = c.getContext('2d'); ctx.drawImage(img, 0, 0); return ctx.getImageData(0, 0, w, h).data; };
        const pa = pixels(ia);
        const pb = pixels(ib);
        const diff = new OffscreenCanvas(w, h);
        const dctx = diff.getContext('2d');
        const out = dctx.createImageData(w, h);
        let count = 0;
        for (let i = 0; i < pa.length; i += 4) {
          const same = Math.abs(pa[i] - pb[i]) <= tolerance && Math.abs(pa[i + 1] - pb[i + 1]) <= tolerance && Math.abs(pa[i + 2] - pb[i + 2]) <= tolerance && Math.abs(pa[i + 3] - pb[i + 3]) <= tolerance;
          if (same) { out.data[i] = pa[i]; out.data[i + 1] = pa[i + 1]; out.data[i + 2] = pa[i + 2]; out.data[i + 3] = 60; }
          else { count++; out.data[i] = 255; out.data[i + 1] = 0; out.data[i + 2] = 255; out.data[i + 3] = 255; }
        }
        if (!count) return { count, sizeA: [ia.width, ia.height], sizeB: [ib.width, ib.height] };
        dctx.putImageData(out, 0, 0);
        const blob = await diff.convertToBlob({ type: 'image/png' });
        const bytes = new Uint8Array(await blob.arrayBuffer());
        let bin = '';
        for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
        return { count, sizeA: [ia.width, ia.height], sizeB: [ib.width, ib.height], png: btoa(bin) };
      }, { a, b, tolerance });
      const layout = layoutDifference(join(dirA, file.replace(/\.png$/, '.txt')), join(dirB, file.replace(/\.png$/, '.txt')));
      if (!result.count && !layout) continue;
      differing++;
      if (result.count) {
        writeFileSync(join(diffDir, file), Buffer.from(result.png, 'base64'));
        const size = result.sizeA.join('x') === result.sizeB.join('x') ? '' : ` (Größe ${result.sizeA.join('x')} → ${result.sizeB.join('x')})`;
        problems.push(`${file}: ${result.count} Pixel anders${size}`);
      } else {
        problems.push(`${file}: Bild gleich, aber Stilwerte anders (z. B. in geschlossenen Dialogen)`);
      }
      if (layout) problems.push(layout);
    }
  } finally {
    await browser.close();
  }
  if (differing) {
    console.log(`Unterschiede (${differing} von ${files.length} Bildern), Unterschiedsbilder in ${diffDir}:`);
    for (const p of problems) console.log(`  ${p}`);
    process.exitCode = 1;
  } else {
    console.log(`Alle ${files.length} Bilder gleich.`);
  }
}

const args = parseArgs(process.argv.slice(2));
const [command, ...labels] = args._;
if (command === 'shoot' && labels.length === 1) await shoot(labels[0], args);
else if (command === 'compare' && labels.length === 2) await compare(labels[0], labels[1], args);
else {
  console.error('Aufruf: node scripts/style-snapshots.mjs shoot <name> [--no-build] [--dist <ordner>] [--out <ordner>] [--only <text>]\n'
    + '       node scripts/style-snapshots.mjs compare <name-a> <name-b> [--out <ordner>] [--only <text>] [--tolerance <n>]');
  process.exitCode = 2;
}

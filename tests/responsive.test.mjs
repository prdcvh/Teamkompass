// SCRUM-134: Auf keiner Seite der Angular-App (U14) darf es seitliches Scrollen geben, bei keiner Bildschirmbreite.
// Der Test startet den Build `-c e2e` (Attrappen + Beispieldaten statt Firebase) in Chromium und misst jede Seite.
// Ohne Playwright (lokal nicht installiert) wird er übersprungen; in der CI wird Playwright vorher installiert.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execSync } from 'node:child_process';
import { createReadStream, existsSync, statSync, mkdirSync, readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { extname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { closeServer, withCleanup, withTimeout } from './lifecycle-lib.mjs';
import { checkDesktopDialog, checkPhoneSheet, checkReducedMotion } from './sheet-checks.mjs';
import { checkHome, noon } from './home-checks.mjs';
import { checkMoves, checkPressed } from './motion-checks.mjs';
import { measureDesign } from './design-measure-lib.mjs';
import { checkPages, checkStates, checkWays } from './app-frame-lib.mjs';
import { checkProfileViews, checkProfileWays } from './profile-checks.mjs';
import { checkChartLabels } from './chart-label-checks.mjs';
import { checkSquadList } from './squad-checks.mjs';
import { checkKeyboard, checkSquadMetrics, checkTouchTargets } from './ui-checks.mjs';
import { checkCoachCards, checkCoachContrast } from './coach-checks.mjs';
import { checkAttendance } from './attendance-checks.mjs';
import { checkFileCancel } from './file-dialog-checks.mjs';
import { checkMemberWords } from './member-words-checks.mjs';
import { checkMemberTabs, checkMemberTabWays, checkRsvpAndCheckIn } from './member-tab-checks.mjs';
import { checkMemberSettings } from './member-settings-checks.mjs';
import { checkLive } from './live-checks.mjs';
import { checkCoachFocus, checkCoachImages, checkCoachViews, checkCoachWays } from './coach-views-checks.mjs';

const root = resolve(fileURLToPath(import.meta.url), '..', '..');
const angular = join(root, 'angular');
const dist = join(angular, 'dist', 'e2e', 'browser');

function loadPlaywright() {
  const candidates = [join(angular, 'package.json'), join(root, 'package.json')];
  for (const base of candidates) {
    try { return createRequire(base)('playwright'); } catch { /* weiter */ }
  }
  for (const dir of (process.env.NODE_PATH ?? '').split(':').filter(Boolean).concat(['/opt/node-tools/node_modules'])) {
    try { return createRequire(join(dir, 'x.js'))('playwright'); } catch { /* weiter */ }
  }
  return null;
}

export const WIDTHS = [320, 360, 390, 768, 1024, 1280, 1440, 1920];
export const ROUTES = [
  '/start', '/aufgaben', '/kader', '/events', '/events/e1', '/events/e1/live', '/events/e2', '/events/e3', '/events/e4', '/planung', '/wissen', '/profile', '/profile/p1', '/teamanalyse',
  '/gegneranalyse', '/aufstellung', '/mehr', '/suche', '/zugaenge', '/trainer-konto', '/scout-zugang', '/medizin-zugang', '/export', '/einstellungen', '/anpassung', '/styleguide',
  '/anmelden?as=none', '/ansicht?as=player', '/ansicht/termine?as=player', '/ansicht/wissen?as=player', '/ansicht/rangliste?as=player', '/ansicht/ich?as=player&noten=frei', '/ansicht/ich?as=player-email', '/ansicht/ich/einstellungen?as=player', '/ansicht?as=physio', '/ansicht?as=scout',
  // „Heute“ am Spieltag und ohne kommenden Termin (SCRUM-319).
  '/start?heute=spiel', '/start?termine=keine',
  // Registrierung, Teamauswahl und Einstieg (SCRUM-181).
  '/registrieren?as=none&code=ABCDEFGHJKLMNPQR', '/team-waehlen?as=multi', '/willkommen?as=fresh',
  // Feldtests (SCRUM-263).
  '/feldtests',
  // Statuszeilen leerer Abschnitte: neuer Spieler, Team ohne Vereinsvergleich, leeres Team (SCRUM-482).
  '/profile/p15?leer=1', '/teamanalyse?verein=aus', '/teamanalyse?as=fresh',
];

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.avif': 'image/avif', '.webp': 'image/webp', '.json': 'application/json', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json' };

function serve(headers = {}) {
  const server = createServer((req, res) => {
    const path = decodeURIComponent((req.url ?? '/').split('?')[0]);
    let file = join(dist, path);
    if (!file.startsWith(dist) || !existsSync(file) || statSync(file).isDirectory()) file = join(dist, 'index.html');
    res.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream', ...headers });
    createReadStream(file).pipe(res);
  });
  return new Promise((done) => server.listen(0, '127.0.0.1', () => done(server)));
}

/** Läuft im Browser: liefert alles, was breiter als das Fenster ist oder seitlich scrollt. */
function measure() {
  const width = document.documentElement.clientWidth;
  const problems = [];
  if (document.documentElement.scrollWidth > width) problems.push(`Seite scrollt seitlich (${document.documentElement.scrollWidth} > ${width})`);
  const describe = (el) => `${el.tagName.toLowerCase()}${el.className && typeof el.className === 'string' ? '.' + el.className.trim().split(/\s+/).join('.') : ''}`;
  // Zierde, die ein Elternelement innerhalb des Fensters abschneidet (z. B. Hintergrundgrafik), erzeugt kein Scrollen.
  const clipped = (el) => {
    for (let parent = el.parentElement; parent && parent !== document.body; parent = parent.parentElement) {
      const overflow = getComputedStyle(parent).overflowX;
      if (overflow === 'visible') continue;
      const box = parent.getBoundingClientRect();
      if (box.left >= -0.5 && box.right <= width + 0.5) return true;
    }
    return false;
  };
  for (const el of document.querySelectorAll('body *')) {
    const style = getComputedStyle(el);
    if (style.display === 'none' || style.visibility === 'hidden' || style.position === 'fixed' && el.closest('[aria-hidden="true"], [inert]')) continue;
    const rect = el.getBoundingClientRect();
    if (rect.width === 0 && rect.height === 0) continue;
    if (el.closest('.tk-sr-only, [hidden]')) continue;
    if ((rect.right > width + 0.5 || rect.left < -0.5) && !clipped(el)) problems.push(`${describe(el)} ragt über den Rand (${Math.round(rect.left)}–${Math.round(rect.right)} von ${width})`);
    if ((style.overflowX === 'auto' || style.overflowX === 'scroll') && el.scrollWidth > el.clientWidth + 1) problems.push(`${describe(el)} scrollt seitlich (${el.scrollWidth} > ${el.clientWidth})`);
  }
  // Datum, Typ-Schild und Wetterteile („80 % Regen“) dürfen nicht umbrechen, sonst steht dort „18.10.202 / 6“ (SCRUM-152, SCRUM-155).
  for (const cell of document.querySelectorAll('td.date, td .badge, tk-weather .part, tk-weather .home')) {
    const range = document.createRange();
    range.selectNodeContents(cell);
    if (range.getClientRects().length > 1) problems.push(`„${cell.textContent.trim()}“ bricht um`);
  }
  // Eventkarten: Titel und Text dürfen nicht unter den „Bearbeiten“-Knopf laufen (SCRUM-155).
  for (const row of document.querySelectorAll('.cards .row')) {
    const button = row.querySelector(':scope > button');
    const what = row.querySelector('.what');
    if (!button || !what) continue;
    const textRight = Math.max(...[...what.querySelectorAll('strong, small')].map((el) => {
      const range = document.createRange();
      range.selectNodeContents(el);
      return Math.max(...[...range.getClientRects()].map((r) => r.right));
    }));
    if (textRight > button.getBoundingClientRect().left + 0.5) problems.push(`Eventkarte „${what.querySelector('strong')?.textContent?.trim()}“ läuft unter „Bearbeiten“`);
  }
  // Touch-Geräte: Felder unter 16 px lassen das iPhone beim Antippen hineinzoomen, danach scrollt die Seite seitlich (SCRUM-154).
  if (matchMedia('(pointer: coarse)').matches) {
    for (const field of document.querySelectorAll('input:not([type="checkbox"]):not([type="radio"]):not([type="range"]), select, textarea')) {
      const size = parseFloat(getComputedStyle(field).fontSize);
      if (size < 16 && field.getBoundingClientRect().width > 0) problems.push(`${describe(field)} hat ${size}px Schrift (iPhone zoomt beim Antippen)`);
    }
  }
  return problems.slice(0, 8);
}

const playwright = loadPlaywright();

// Beide Tests prüfen denselben, einmal frisch gebauten Stand (sonst prüfte ein Test einen alten Stand).
// Zeitgrenzen (SCRUM-299): Ein hängender Build, Browser oder Seitenaufruf bricht mit klarer Meldung ab, statt `npm test` zu blockieren.
const BUILD_TIMEOUT_MS = 300_000;
const STEP_TIMEOUT_MS = 30_000;
let built = false;

/** Startet Server und Browser; beides wird von `withCleanup` in jedem Fall geschlossen. */
async function startServerAndBrowser(cleanup, headers) {
  const server = await withTimeout(serve(headers), STEP_TIMEOUT_MS, 'HTTP-Server starten');
  cleanup.add('HTTP-Server', () => closeServer(server));
  const browser = await withTimeout(playwright.chromium.launch(), STEP_TIMEOUT_MS, 'Chromium starten');
  cleanup.add('Browser', () => browser.close());
  return { base: `http://127.0.0.1:${server.address().port}`, browser };
}

function openPage(context) {
  return context.newPage().then((page) => {
    page.setDefaultTimeout(STEP_TIMEOUT_MS);
    page.setDefaultNavigationTimeout(STEP_TIMEOUT_MS);
    return page;
  });
}
function buildOnce() {
  if (!built) execSync('npm run build:e2e', { cwd: angular, stdio: 'inherit', timeout: BUILD_TIMEOUT_MS });
  built = true;
}

test('Keine Seite scrollt seitlich (alle Breiten, alle Seiten)', { skip: playwright ? false : 'Playwright nicht installiert', timeout: 600_000 }, async () => {
  buildOnce();
  const shots = process.env.RESPONSIVE_SHOTS;
  if (shots) mkdirSync(shots, { recursive: true });
  const failures = [];
  await withCleanup(async (cleanup) => {
    const { base, browser } = await startServerAndBrowser(cleanup);
    const widths = process.env.RESPONSIVE_WIDTHS ? process.env.RESPONSIVE_WIDTHS.split(',').map(Number) : WIDTHS;
    const routes = process.env.RESPONSIVE_ONLY ? ROUTES.filter((r) => r.includes(process.env.RESPONSIVE_ONLY)) : ROUTES;
    for (const width of widths) {
      const context = await browser.newContext({ viewport: { width, height: 900 }, hasTouch: width < 768, isMobile: width < 768 });
      cleanup.add(`Context ${width}px`, () => context.close());
      const page = await openPage(context);
      // Mittags: Das Beispiel-Training heute um 18 Uhr steht dann noch bevor.
      await page.clock.setFixedTime(noon());
      for (const route of routes) {
        await withTimeout(async () => {
          await page.goto(base + route);
          await page.waitForSelector('main, form, h1', { timeout: 15_000 });
          await page.waitForTimeout(400);
          const problems = await page.evaluate(measure);
          // SCRUM-308: Das Training „heute“ mit langem Titel muss auf der Startseite wirklich da sein, sonst misst der Test den Fall nicht.
          if (route === '/start' && !(await page.locator('.live-start').count())) problems.push('Knopf „Live-Modus“ fehlt (Beispiel-Training heute)');
          if (shots) await page.screenshot({ path: join(shots, `${route.replace(/[/?=]/g, '_')}-${width}.png`), fullPage: true });
          if (problems.length) failures.push(`${width}px ${route}: ${problems.join('; ')}`);
        }, STEP_TIMEOUT_MS * 2, `${width}px ${route}`);
      }
      await context.close();
    }
  });
  assert.deepEqual(failures, [], `Seitliches Scrollen bzw. Überstand gefunden:\n${failures.join('\n')}`);
});

/** Läuft im Browser: prüft jede Zeile der Kaderliste: nichts überlappt, bricht um oder ist höher als 64 px (SCRUM-309, SCRUM-325). */
function measureSquadRows() {
  const problems = [];
  const boxes = (el) => {
    const range = document.createRange();
    range.selectNodeContents(el);
    return [...range.getClientRects()].filter((r) => r.width > 0 && r.height > 0);
  };
  const overlap = (a, b) => a.left < b.right - 0.5 && b.left < a.right - 0.5 && a.top < b.bottom - 0.5 && b.top < a.bottom - 0.5;
  const rows = document.querySelectorAll('.cards li');
  if (rows.length === 0) problems.push('keine Kaderzeilen gefunden');
  for (const row of rows) {
    const name = row.querySelector('.label');
    const label = name.textContent.trim();
    // Gemessen wird, was sichtbar ist: Gekürzte Texte („…“) enden an ihrem Feld.
    const parts = [['Kürzel', 'tk-player-initials'], ['Nummer', '.number'], ['Name', '.label'], ['Position', '.positions'], ['Alter', '.age'], ['Hinweis', '.until'], ['Status', 'tk-status'], ['Pfeil', '.arrow']]
      .map(([kind, selector]) => ({ kind, rect: row.querySelector(selector)?.getBoundingClientRect() }))
      .filter(({ kind, rect }) => rect?.width || (['Name', 'Position', 'Status', 'Pfeil'].includes(kind) && problems.push(`„${label}“: ${kind} fehlt`) && false));
    for (let i = 0; i < parts.length; i++) {
      for (let j = i + 1; j < parts.length; j++) {
        if (overlap(parts[i].rect, parts[j].rect)) problems.push(`„${label}“: ${parts[i].kind} und ${parts[j].kind} überlappen`);
      }
    }
    for (const part of row.querySelectorAll('.label, .facts > span, tk-status')) {
      if (boxes(part).some((box, _, all) => Math.abs(box.top - all[0].top) > 2)) problems.push(`„${label}“: „${part.textContent.trim()}“ bricht um`);
    }
    for (const part of row.querySelectorAll('.positions, .age, .until, tk-status, .number')) {
      if (part.scrollWidth > part.clientWidth + 1 && getComputedStyle(part).display !== 'inline') problems.push(`„${label}“: „${part.textContent.trim()}“ abgeschnitten`);
    }
    const card = row.getBoundingClientRect();
    if (card.height > 64) problems.push(`„${label}“: Zeile ${card.height} px hoch (höchstens 64)`);
    for (const { kind, rect } of parts) {
      if (rect.right > card.right + 0.5 || rect.left < card.left - 0.5 || rect.bottom > card.bottom + 0.5) problems.push(`„${label}“: ${kind} ragt aus der Zeile`);
    }
  }
  return problems.slice(0, 8);
}

test('Kaderliste: keine überlappenden Texte, Zeilen höchstens 64 px, Wischen und Filter (320/360/390 px, SCRUM-309, SCRUM-325)', { skip: playwright ? false : 'Playwright nicht installiert', timeout: 600_000 }, async () => {
  buildOnce();
  const failures = [];
  await withCleanup(async (cleanup) => {
    const { base, browser } = await startServerAndBrowser(cleanup);
    for (const width of [320, 360, 390]) {
      const context = await browser.newContext({ viewport: { width, height: 900 }, hasTouch: true, isMobile: true });
      cleanup.add(`Context ${width}px`, () => context.close());
      const page = await openPage(context);
      await page.goto(`${base}/kader?kader=25`);
      await page.waitForSelector('.cards li', { timeout: 15_000 });
      await page.waitForTimeout(400);
      const problems = await page.evaluate(measureSquadRows);
      problems.push(...await checkSquadList(page, width));
      if (problems.length) failures.push(`${width}px /kader: ${problems.join('; ')}`);
      await context.close();
    }
  });
  assert.deepEqual(failures, [], `Kaderliste mit überlappenden oder umbrechenden Texten:\n${failures.join('\n')}`);
});

test('Spielerprofil: jede Ansicht passt aufs Handy, höchstens 2,5 Bildschirme, Kopf, Pfeile und Sprungziele (SCRUM-326)', { skip: playwright ? false : 'Playwright nicht installiert', timeout: 600_000 }, async () => {
  buildOnce();
  const problems = [];
  await withCleanup(async (cleanup) => {
    const { base, browser } = await startServerAndBrowser(cleanup);
    const env = { base, browser, cleanup, openPage };
    problems.push(...await checkProfileWays(env), ...await checkProfileViews(env, measure, shownProblems));
  });
  assert.deepEqual(problems, [], `Spielerprofil:\n${problems.join('\n')}`);
});

test('Spieler und Eltern: fünf Tabs, höchstens 2,5 Bildschirme, alles antippbar, Zurück und Neuladen bleiben im Tab (SCRUM-328)', { skip: playwright ? false : 'Playwright nicht installiert', timeout: 600_000 }, async () => {
  buildOnce();
  const problems = [];
  await withCleanup(async (cleanup) => {
    const { base, browser } = await startServerAndBrowser(cleanup);
    const env = { base, browser, cleanup, openPage };
    problems.push(...await checkMemberTabWays(env), ...await checkRsvpAndCheckIn(env), ...await checkMemberTabs(env, measure, shownProblems), ...await checkMemberSettings(env, measure, shownProblems));
  });
  assert.deepEqual(problems, [], `Spieler- und Eltern-Ansicht:\n${problems.join('\n')}`);
});

test('Coach-Ansichten: Zustände bei 320/360/390 px hell und dunkel, ganze Wörter, keine toten Tippflächen (SCRUM-489)', { skip: playwright ? false : 'Playwright nicht installiert', timeout: 600_000 }, async () => {
  buildOnce();
  let problems = [];
  await withCleanup(async (cleanup) => {
    const { base, browser } = await startServerAndBrowser(cleanup);
    problems = await checkCoachViews({ base, browser, cleanup, openPage }, measure, shownProblems);
  });
  assert.deepEqual(problems, [], `Coach-Ansichten:\n${problems.join('\n')}`);
});

test('Coach-Ansichten: Weg Heute → Kader → Profil → Reiter → zurück, sichtbarer Fokus, Fotos verschieben nichts (SCRUM-489)', { skip: playwright ? false : 'Playwright nicht installiert', timeout: 600_000 }, async () => {
  buildOnce();
  const problems = [];
  await withCleanup(async (cleanup) => {
    const { base, browser } = await startServerAndBrowser(cleanup);
    const env = { base, browser, cleanup, openPage };
    problems.push(...await checkCoachWays(env), ...await checkCoachFocus(env), ...await checkCoachImages(env));
  });
  assert.deepEqual(problems, [], `Coach-Ansichten:\n${problems.join('\n')}`);
});

test('Live-Modus: 14 Spieler ohne Scrollen, große Tasten, 7 : 1 hell und dunkel (SCRUM-324)', { skip: playwright ? false : 'Playwright nicht installiert', timeout: 600_000 }, async () => {
  buildOnce();
  let problems = [];
  await withCleanup(async (cleanup) => {
    const { base, browser } = await startServerAndBrowser(cleanup);
    problems = await checkLive({ base, browser, cleanup, openPage });
  });
  assert.deepEqual(problems, [], `Live-Modus:\n${problems.join('\n')}`);
});

test('Kader-Statusübersicht: keine Gruppe überlappt, bis 200 % Schrift (SCRUM-533)', { skip: playwright ? false : 'Playwright nicht installiert', timeout: 600_000 }, async () => {
  buildOnce();
  let problems = [];
  await withCleanup(async (cleanup) => {
    const { base, browser } = await startServerAndBrowser(cleanup);
    problems = await checkSquadMetrics(browser, base, openPage);
  });
  assert.deepEqual(problems, [], `Kader-Zähler überlappen oder sind abgeschnitten:\n${problems.join('\n')}`);
});

// SCRUM-119/121, SCRUM-236/462: `style-src 'self'` ohne 'unsafe-inline' ist seit SCRUM-462 die echte CSP aller Targets in
// firebase.json (die Komponenten-Styles liegen seit SCRUM-458–461 in globalen Stylesheets). Der Test lädt jede Seite mit
// genau dieser CSP; jede Verletzung – auch ein von Angular eingefügtes <style> – lässt ihn fehlschlagen. Gestaltung per CSSOM
// ([style.x]-Bindungen, konstruierte Stylesheets) ist von der CSP nicht betroffen und erlaubt.

function hostingCsp() {
  const config = JSON.parse(readFileSync(join(root, 'firebase.json'), 'utf8'));
  const u14 = config.hosting.find((target) => target.target === 'u14');
  const csp = u14.headers.flatMap((entry) => entry.headers).find((entry) => entry.key === 'Content-Security-Policy').value;
  assert.match(csp, /style-src 'self'(;|$)/, "style-src muss genau 'self' sein");
  assert.doesNotMatch(csp, /unsafe-inline/, "die CSP darf kein 'unsafe-inline' enthalten");
  return csp;
}

test('Strenge CSP für Styles: keine Inline-Style-Attribute, Berichte per CSSOM (SCRUM-119/121)', { skip: playwright ? false : 'Playwright nicht installiert', timeout: 600_000 }, async () => {
  buildOnce();
  const index = readFileSync(join(dist, 'index.html'), 'utf8');
  assert.doesNotMatch(index, /<style|\sstyle\s*=|\son[a-z]+\s*=/i, 'index.html enthält Inline-Styles oder Inline-Handler');
  const failures = [];
  await withCleanup(async (cleanup) => {
    const { base, browser } = await startServerAndBrowser(cleanup, { 'content-security-policy': hostingCsp() });
    const routes = process.env.RESPONSIVE_ONLY ? ROUTES.filter((r) => r.includes(process.env.RESPONSIVE_ONLY)) : ROUTES;
    for (const viewport of [{ width: 390, height: 844 }, { width: 1365, height: 900 }]) {
      const mobile = viewport.width < 768;
      const context = await browser.newContext({ viewport, isMobile: mobile, hasTouch: mobile, serviceWorkers: 'block' });
      await context.addInitScript(() => {
        window.__cspViolations = [];
        document.addEventListener('securitypolicyviolation', (event) => {
          window.__cspViolations.push({ directive: event.violatedDirective, sample: event.sample });
        });
      });
      cleanup.add(`Context ${viewport.width}px`, () => context.close());
      const page = await openPage(context);
      for (const route of routes) {
        await page.goto(base + route);
        await page.waitForSelector('main, form, h1', { timeout: 15_000 });
        await page.waitForTimeout(300);
        const violations = await page.evaluate(() => window.__cspViolations);
        if (violations.length) failures.push(`${viewport.width}px ${route}: ${violations.map((v) => `${v.directive} „${v.sample}“`).join('; ')}`);
      }
      await context.close();
    }
    // PDF-Bericht: läuft im sandboxed iframe, das die CSP der App erbt; die Gestaltung muss trotzdem greifen.
    const context = await browser.newContext({ serviceWorkers: 'block' });
    cleanup.add('Context PDF-Bericht', () => context.close());
    const page = await openPage(context);
    await page.addInitScript(() => { window.print = () => {}; });
    await page.goto(`${base}/export`);
    await page.getByRole('button', { name: 'Bericht erstellen' }).click();
    const report = await page.waitForFunction(() => {
      const doc = document.querySelector('iframe[sandbox]')?.contentDocument;
      if (!doc?.body?.textContent?.includes('Spielerprofil')) return null;
      return { margin: getComputedStyle(doc.body).marginTop, inline: doc.querySelectorAll('style, [style]').length };
    });
    const { margin, inline } = await report.jsonValue();
    if (margin !== '32px') failures.push(`PDF-Bericht ungestaltet (Rand ${margin} statt 32px)`);
    if (inline) failures.push(`PDF-Bericht enthält ${inline} Inline-Styles`);
    await context.close();
  });
  assert.deepEqual(failures, [], `CSP-Verstöße bei strengem style-src:\n${failures.join('\n')}`);
});

// SCRUM-449: Die gemeinsamen Bausteine gegen Textlast im echten Browser – Info-Knopf und aufklappbare Details lassen sich
// per Tastatur (Enter, Leertaste, Esc) und per Touch bedienen; nach dem Schließen liegt der Fokus wieder am Info-Knopf.
test('Info-Knopf und aufklappbare Details: Tastatur und Touch (Styleguide, SCRUM-449)', { skip: playwright ? false : 'Playwright nicht installiert', timeout: 600_000 }, async () => {
  buildOnce();
  const failures = [];
  const check = (ok, message) => { if (!ok) failures.push(message); };
  await withCleanup(async (cleanup) => {
    const { base, browser } = await startServerAndBrowser(cleanup);
    for (const viewport of [{ width: 390, height: 844 }, { width: 1365, height: 900 }]) {
      const mobile = viewport.width < 768;
      const context = await browser.newContext({ viewport, isMobile: mobile, hasTouch: mobile, serviceWorkers: 'block' });
      cleanup.add(`Context ${viewport.width}px`, () => context.close());
      const page = await openPage(context);
      await page.goto(`${base}/styleguide`);
      const section = page.locator('[data-testid="sg-compact"]');
      await section.waitFor();
      const info = section.getByRole('button', { name: 'Erklärung: Wie wird der Notenverlauf berechnet?' });
      const dialog = section.locator('tk-info dialog').first();
      const isOpen = () => dialog.evaluate((el) => el.open);
      const waitOpen = (open) => page.waitForFunction(([el, want]) => el.open === want, [dialogHandle, open]);
      const dialogHandle = await dialog.elementHandle();
      const tag = `${viewport.width}px`;
      // Angular aktualisiert nach dem Ereignis asynchron; deshalb auf den erwarteten Zustand warten (höchstens 2 s).
      const expanded = (locator, want) => locator.evaluate((el, value) => new Promise((done) => {
        const started = Date.now();
        const poll = () => (el.getAttribute('aria-expanded') === value || Date.now() - started > 2000 ? done(el.getAttribute('aria-expanded') === value) : requestAnimationFrame(poll));
        poll();
      }), want);

      // Tastatur: Enter öffnet, Esc schließt, Fokus zurück am Knopf; Leertaste öffnet, „Verstanden“ schließt.
      await info.focus();
      await page.keyboard.press('Enter');
      await waitOpen(true);
      check(await page.evaluate(() => !!document.activeElement?.closest('dialog')), `${tag}: Fokus nicht im Hilfe-Dialog`);
      await page.keyboard.press('Escape');
      await waitOpen(false);
      check(await info.evaluate((el) => el === document.activeElement), `${tag}: Fokus nach Esc nicht am Info-Knopf`);
      await page.keyboard.press('Space');
      await waitOpen(true);
      await section.getByRole('button', { name: 'Verstanden' }).first().click();
      await waitOpen(false);

      // Touch (bzw. Klick am Desktop): öffnen und über × schließen.
      if (mobile) await info.tap(); else await info.click();
      await waitOpen(true);
      const close = dialog.getByRole('button', { name: 'Schließen' });
      if (mobile) await close.tap(); else await close.click();
      await waitOpen(false);
      check(!(await isOpen()), `${tag}: Hilfe-Dialog lässt sich nicht schließen`);
      if (mobile) {
        const box = await info.boundingBox();
        check(box && box.width >= 44 && box.height >= 44, `${tag}: Info-Knopf kleiner als 44 px (${box?.width}×${box?.height})`);
      }

      // Aufklappbare Details: standardmäßig zu; Enter, Leertaste und Tippen schalten um.
      const toggle = section.getByRole('button', { name: 'Wie wird das berechnet?' });
      check(await expanded(toggle, 'false'), `${tag}: Details nicht standardmäßig zu`);
      await toggle.focus();
      await page.keyboard.press('Enter');
      check(await expanded(toggle, 'true'), `${tag}: Enter klappt Details nicht auf`);
      await page.keyboard.press('Space');
      check(await expanded(toggle, 'false'), `${tag}: Leertaste klappt Details nicht zu`);
      const names = section.getByRole('button', { name: /^7 Spieler noch nicht beurteilbar/ });
      if (mobile) await names.tap(); else await names.click();
      check(await expanded(names, 'true'), `${tag}: Namensliste klappt nicht auf`);
      check((await section.locator('tk-name-list li').first().isVisible()), `${tag}: Namen nach dem Aufklappen nicht sichtbar`);
      await context.close();
    }
  });
  assert.deepEqual(failures, [], `Bausteine nicht bedienbar:\n${failures.join('\n')}`);
});

for (const [name, run] of [['Tippflächen ab 44 × 44 px', checkTouchTargets], ['Tastatur, Rollen und Namen', checkKeyboard]]) {
  test(`Bausteine: ${name} (Styleguide, Anmeldung, Zugänge, Schalter, SCRUM-314)`, { skip: playwright ? false : 'Playwright nicht installiert', timeout: 600_000 }, async () => {
    buildOnce();
    await withCleanup(async (cleanup) => {
      const { base, browser } = await startServerAndBrowser(cleanup);
      const problems = await run(browser, base, openPage);
      assert.deepEqual(problems, [], problems.join('\n'));
    });
  });
}

for (const [name, run] of [['Kontrast gemessen auf jedem Motiv', checkCoachContrast], ['Balken, fehlendes Bild, schmale Handys, weniger Bewegung', checkCoachCards]]) {
  test(`Hero-Karten: ${name} (Styleguide, SCRUM-487)`, { skip: playwright ? false : 'Playwright nicht installiert', timeout: 600_000 }, async () => {
    buildOnce();
    await withCleanup(async (cleanup) => {
      const { base, browser } = await startServerAndBrowser(cleanup);
      const problems = await run(browser, base, openPage);
      assert.deepEqual(problems, [], problems.join('\n'));
    });
  });
}

// SCRUM-469: Im echten Browser, weil nur dort die Stylesheets wirken – das Protokoll der Hinweise ist zugeklappt wirklich
// unsichtbar (eine Panel-Regel hatte sonst `hidden` überschrieben), die aktiven Hinweise bleiben sichtbar.
test('„Heute“: Hauptaktion, Aufgaben und Zahlen ohne Scrollen, Wege in die Aufgaben und zurück (SCRUM-319, SCRUM-527)', { skip: playwright ? false : 'Playwright nicht installiert', timeout: 600_000 }, async () => {
  buildOnce();
  await withCleanup(async (cleanup) => {
    const { base, browser } = await startServerAndBrowser(cleanup);
    const failures = await checkHome({ base, browser, cleanup, openPage });
    assert.deepEqual(failures, [], failures.join('\n'));
  });
});

test('Automatische Hinweise: Protokoll erst auf Abruf, Hinweise sichtbar (SCRUM-469)', { skip: playwright ? false : 'Playwright nicht installiert', timeout: 600_000 }, async () => {
  buildOnce();
  await withCleanup(async (cleanup) => {
    const { base, browser } = await startServerAndBrowser(cleanup);
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, serviceWorkers: 'block' });
    cleanup.add('Context Hinweise', () => context.close());
    const page = await openPage(context);
    for (const route of ['/aufgaben', '/ansicht?as=physio']) {
      await page.goto(base + route);
      const panel = page.locator('[data-testid="alerts-panel"]');
      await panel.locator('[data-testid="alert-hint"]').first().waitFor();
      assert.ok(await panel.locator('[data-testid="alert-hint"]').first().isVisible(), `${route}: Hinweis nicht sichtbar`);
      const entry = panel.locator('[data-testid="alert-log-entry"]').first();
      assert.equal(await entry.isVisible(), false, `${route}: Protokoll nicht zugeklappt`);
      await panel.getByRole('button', { name: /^Verlauf/ }).tap();
      await entry.waitFor({ state: 'visible', timeout: 5_000 });
    }
    await context.close();
  });
});

// SCRUM-429: Die Felder der Aufstellung sind bei jeder Breite gleich groß, überlappen nicht, bleiben im Spielfeld und
// zeigen weder Rückennummer noch Note.
function measurePitch() {
  const problems = [];
  const pitch = document.querySelector('.pitch').getBoundingClientRect();
  if (pitch.right > document.querySelector('.pitch').parentElement.getBoundingClientRect().right + 0.5) problems.push('Spielfeld ragt aus der Karte');
  const boxes = [...document.querySelectorAll('.pitch .chip, .pitch .slot')].map((el) => ({ text: el.textContent.trim(), chip: el.classList.contains('chip'), rect: el.getBoundingClientRect() }));
  const sizes = new Set(boxes.map(({ rect }) => `${rect.width.toFixed(1)}×${rect.height.toFixed(1)}`));
  if (boxes.length < 14 || sizes.size !== 1) problems.push(`Felder nicht gleich groß (${boxes.length}: ${[...sizes].join(', ')})`);
  boxes.forEach(({ text, chip, rect: a }, i) => {
    if (chip && /\d|Note/.test(text)) problems.push(`„${text}“ zeigt Nummer oder Note`);
    if (a.left < pitch.left - 0.5 || a.right > pitch.right + 0.5 || a.top < pitch.top - 0.5 || a.bottom > pitch.bottom + 0.5) problems.push(`„${text}“ ragt aus dem Spielfeld`);
    for (const other of boxes.slice(i + 1)) {
      const b = other.rect;
      if (a.left < b.right - 0.5 && b.left < a.right - 0.5 && a.top < b.bottom - 0.5 && b.top < a.bottom - 0.5) problems.push(`„${text}“ und „${other.text}“ überlappen`);
    }
  });
  return problems.slice(0, 8);
}

test('Aufstellung: gleich große Felder ohne Überlappung (320/390/768/1440 px, SCRUM-429)', { skip: playwright ? false : 'Playwright nicht installiert', timeout: 600_000 }, async () => {
  buildOnce();
  const failures = [];
  await withCleanup(async (cleanup) => {
    const { base, browser } = await startServerAndBrowser(cleanup);
    for (const width of [320, 390, 768, 1440]) {
      const context = await browser.newContext({ viewport: { width, height: 900 }, hasTouch: width < 768, isMobile: width < 768 });
      cleanup.add(`Context ${width}px`, () => context.close());
      const page = await openPage(context);
      await page.goto(`${base}/aufstellung`);
      await page.waitForSelector('.pitch .chip', { timeout: 15_000 });
      await page.waitForTimeout(400);
      const problems = await page.evaluate(measurePitch);
      if (problems.length) failures.push(`${width}px /aufstellung: ${problems.join('; ')}`);
      await context.close();
    }
  });
  assert.deepEqual(failures, [], `Spielfeld der Aufstellung:\n${failures.join('\n')}`);
});

/** Läuft im Browser: misst die Spielerbewertung einer Person (SCRUM-425). */
function measureRatingCard() {
  const problems = [];
  const rect = (el) => el.getBoundingClientRect();
  const stepper = document.querySelector('.stepper-nav');
  const groups = [...document.querySelectorAll('.rating-card [role="group"]')];
  if (!stepper || groups.length !== 4) return { problems: ['Bewertungskarte nicht gefunden'] };
  for (const group of groups) {
    const chips = [...group.querySelectorAll('.chip')];
    const words = chips.map((chip) => chip.textContent.trim()).join('|');
    if (words !== '–|sehr gut|gut|befriedigend|ausreichend|mangelhaft|ungenügend') problems.push(`Auswahl falsch: ${words}`);
    for (const chip of chips) {
      const box = rect(chip);
      if (box.width < 43.5 || box.height < 43.5) problems.push(`„${chip.textContent.trim()}“ kleiner als 44 px (${Math.round(box.width)}×${Math.round(box.height)})`);
      const range = document.createRange();
      range.selectNodeContents(chip);
      const lines = [...range.getClientRects()];
      if (lines.length > 1 || lines.some((line) => line.left < box.left - 0.5 || line.right > box.right + 0.5)) problems.push(`„${chip.textContent.trim()}“ passt nicht in eine Zeile (${Math.round(box.width)} px)`);
    }
  }
  return {
    problems: problems.slice(0, 8),
    three: Math.round(rect(groups[2]).bottom - rect(groups[0]).top),
    fromStepper: Math.round(rect(groups[2]).bottom - rect(stepper).top),
    visible: Math.round(window.innerHeight - rect(document.querySelector('tk-tab-bar')).height),
  };
}

test('Spielerbewertung am Handy: Einsatz, Fehlerquote und Spielwirkung auf einem Bildschirm (SCRUM-425)', { skip: playwright ? false : 'Playwright nicht installiert', timeout: 600_000 }, async () => {
  buildOnce();
  const failures = [];
  await withCleanup(async (cleanup) => {
    const { base, browser } = await startServerAndBrowser(cleanup);
    // 390 × 664: iPhone mit sichtbaren Safari-Leisten; 320 × 568: kleinstes Gerät.
    for (const [width, height] of [[320, 568], [360, 740], [390, 664], [430, 932]]) {
      const context = await browser.newContext({ viewport: { width, height }, hasTouch: true, isMobile: true });
      cleanup.add(`Context ${width}px`, () => context.close());
      const page = await openPage(context);
      await page.goto(`${base}/events/e1`);
      await page.waitForSelector('.rating-card', { timeout: 15_000 });
      await page.evaluate(() => document.fonts.ready);
      const { problems, three, fromStepper, visible } = await page.evaluate(measureRatingCard);
      if (three > visible) problems.push(`drei Kriterien ${three} px hoch, sichtbar sind ${visible} px`);
      // Ab 390 px passt auch der Spielerwechsel darüber noch mit auf den Bildschirm.
      if (width >= 390 && fromStepper > visible) problems.push(`Spielerwechsel bis Spielwirkung ${fromStepper} px, sichtbar sind ${visible} px`);
      if (problems.length) failures.push(`${width}×${height}: ${problems.join('; ')}`);
      await context.close();
    }
  });
  assert.deepEqual(failures, [], `Spielerbewertung nicht kompakt genug:\n${failures.join('\n')}`);
});

/** Läuft im Browser: Bewertungstabelle am Desktop (SCRUM-480), vor dem Scrollen. */
function measureRatingTable() {
  const problems = [];
  const visible = document.documentElement.clientHeight;
  const rows = document.querySelectorAll('tbody tr');
  if (rows.length !== 25) problems.push(`${rows.length} statt 25 Zeilen`);
  const first = document.querySelector('tbody .grade-select')?.getBoundingClientRect();
  if (!first || first.bottom > visible) problems.push(`erste Note erst bei ${Math.round(first?.bottom ?? -1)} px, sichtbar sind ${visible} px`);
  for (const el of document.querySelectorAll('main *')) {
    if (/auto|scroll/.test(getComputedStyle(el).overflowY) && el.scrollHeight > el.clientHeight + 1) problems.push(`${el.tagName.toLowerCase()}.${el.className} scrollt für sich`);
  }
  // Jeder wählbare Text muss ganz in das zugeklappte Feld passen, nicht nur der gerade gewählte.
  const pen = document.createElement('canvas').getContext('2d');
  const cut = new Set();
  for (const select of document.querySelectorAll('tbody select')) {
    const style = getComputedStyle(select);
    pen.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
    const room = select.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
    for (const option of select.options) {
      const text = pen.measureText(option.text).width;
      if (text > room + 0.5) cut.add(`„${option.text}“ braucht ${Math.ceil(text)} px, das Feld hat ${Math.floor(room)} px`);
    }
  }
  return [...problems, ...cut];
}

/** Läuft im Browser: nach dem Scrollen stehen Bereichsleiste, Werkzeugleiste und Spaltenüberschriften untereinander oben. */
function measureRatingHeaders() {
  const problems = [];
  const areas = document.querySelector('.area-bar').getBoundingClientRect();
  const bar = document.querySelector('.toolbar').getBoundingClientRect();
  if (scrollY < 100) problems.push('Seite ließ sich nicht scrollen');
  if (Math.abs(areas.top) > 1) problems.push(`Bereichsleiste bei ${Math.round(areas.top)} px statt oben`);
  if (Math.abs(bar.top - areas.bottom) > 1.5) problems.push(`Leiste bei ${Math.round(bar.top)} px statt unter der Bereichsleiste (${Math.round(areas.bottom)} px)`);
  for (const part of ['.area-bar tk-segmented', '.area-bar .progress', '.toolbar .view select', '.toolbar .sync']) if (!document.querySelector(part)) problems.push(`${part} fehlt`);
  for (const th of document.querySelectorAll('thead th')) {
    const top = th.getBoundingClientRect().top;
    if (Math.abs(top - bar.bottom) > 1.5) problems.push(`Überschrift „${th.textContent.trim()}“ bei ${Math.round(top)} px statt unter der Leiste (${Math.round(bar.bottom)} px)`);
  }
  return problems;
}

test('Eventbewertung am Desktop: erste Note ohne Scrollen, ein Scrollbereich, nichts abgeschnitten (25 Spieler, SCRUM-480)', { skip: playwright ? false : 'Playwright nicht installiert', timeout: 600_000 }, async () => {
  buildOnce();
  const failures = [];
  await withCleanup(async (cleanup) => {
    const { base, browser } = await startServerAndBrowser(cleanup);
    // 1280 px mit Touch: dort haben die Felder 16 px Schrift.
    for (const [width, height, hasTouch = false] of [[1024, 768], [1363, 936], [1440, 900], [1280, 800, true]]) {
      const context = await browser.newContext({ viewport: { width, height }, hasTouch, isMobile: hasTouch });
      cleanup.add(`Context ${width}px`, () => context.close());
      const page = await openPage(context);
      for (const event of ['e1', 'e2']) { // Training und Spiel
        await page.goto(`${base}/events/${event}?kader=25`);
        await page.waitForSelector('tbody tr', { timeout: 15_000 });
        await page.evaluate(() => document.fonts.ready);
        const problems = await page.evaluate(measureRatingTable);
        await page.evaluate(() => new Promise((done) => {
          scrollTo(0, 400);
          requestAnimationFrame(() => requestAnimationFrame(done));
        }));
        problems.push(...(await page.evaluate(measureRatingHeaders)));
        if (problems.length) failures.push(`${event} ${width}×${height}${hasTouch ? ' Touch' : ''}: ${problems.join('; ')}`);
      }
      await context.close();
    }
  });
  assert.deepEqual(failures, [], `Eventbewertung am Desktop:\n${failures.join('\n')}`);
});

/** Läuft im Browser: erste Eingabe des offenen Bereichs ohne Scrollen sichtbar, Bereichswahl einzeilig, nichts seitlich. */
function measureEventArea() {
  const problems = [];
  const panel = [...document.querySelectorAll('.area-panel > *')].find((el) => !el.hidden);
  const tabs = document.querySelector('tk-tab-bar').getBoundingClientRect().top;
  const first = panel.querySelector('select, input, button, textarea')?.getBoundingClientRect();
  if (window.innerWidth >= 390 && (!first || first.bottom > tabs)) problems.push(`erste Eingabe bei ${Math.round(first?.bottom ?? -1)} px, sichtbar sind ${Math.round(tabs)} px`);
  if (document.documentElement.scrollWidth > document.documentElement.clientWidth) problems.push('seitliches Scrollen');
  for (const tab of document.querySelectorAll('tk-segmented button')) {
    const range = document.createRange();
    range.selectNodeContents(tab);
    if (new Set([...range.getClientRects()].map((line) => Math.round(line.top))).size > 1) problems.push(`„${tab.textContent.trim()}“ bricht um`);
  }
  return problems;
}

test('Event-Seite am Handy: erste Eingabe ohne Scrollen, Bereiche ohne Umbruch, Wahl bleibt erhalten (SCRUM-321)', { skip: playwright ? false : 'Playwright nicht installiert', timeout: 600_000 }, async () => {
  buildOnce();
  const failures = [];
  await withCleanup(async (cleanup) => {
    const { base, browser } = await startServerAndBrowser(cleanup);
    for (const [width, height] of [[320, 568], [360, 740], [390, 844]]) {
      const context = await browser.newContext({ viewport: { width, height }, hasTouch: true, isMobile: true, serviceWorkers: 'block' });
      cleanup.add(`Context Event ${width}px`, () => context.close());
      const page = await openPage(context);
      for (const event of ['e1', 'e2', 'e4']) { // vergangenes Training, vergangenes Spiel, Training morgen
        await page.goto(`${base}/events/${event}`);
        await page.waitForSelector('tk-segmented', { timeout: 15_000 });
        await page.waitForSelector('#tk-splash', { state: 'detached' });
        await page.evaluate(() => document.fonts.ready);
        for (const area of ['attendance', 'rating']) {
          await page.locator(`#event-area-${area}`).tap();
          await page.evaluate(() => scrollTo(0, 0));
          const problems = await page.evaluate(measureEventArea);
          if (problems.length) failures.push(`${event} ${area} ${width}×${height}: ${problems.join('; ')}`);
        }
      }
      // Zurück zur Liste und wieder hinein: Der gewählte Bereich ist noch offen.
      await page.locator('#event-area-details').tap();
      await page.locator('.back').tap();
      await page.waitForURL('**/events');
      await page.locator('a[href="/events/e4"]').filter({ visible: true }).first().tap();
      await page.waitForSelector('tk-segmented');
      const selected = await page.locator('tk-segmented [aria-selected="true"]').textContent();
      if (selected.trim() !== 'Details') failures.push(`${width}: nach Zurück ist „${selected.trim()}“ offen statt „Details“`);
      await context.close();
    }
  });
  assert.deepEqual(failures, [], `Event-Seite am Handy:\n${failures.join('\n')}`);
});

test('Anwesenheit am Handy: 9 Zeilen auf einen Blick, Tippflächen, kein seitliches Scrollen (SCRUM-322)', { skip: playwright ? false : 'Playwright nicht installiert', timeout: 600_000 }, async () => {
  buildOnce();
  await withCleanup(async (cleanup) => {
    const { base, browser } = await startServerAndBrowser(cleanup);
    assert.deepEqual(await checkAttendance(browser, base, openPage), []);
  });
});

// SCRUM-472: Bei stark vergrößerter Schrift darf die Karte „Entwicklungsraster“ die Seite nicht verbreitern. Die Schriftgrößen
// der App stehen seit SCRUM-313 in rem; dieser Test verdoppelt trotzdem jede berechnete Schriftgröße einzeln, weil das strenger
// ist: Abstände und Umbrüche wachsen hier nicht mit (die Geräteeinstellung selbst prüfen die Tests zu SCRUM-313 unten). Gemessen wird auch der Text selbst: er darf nicht aus der Karte laufen.
test('Entwicklungsraster: kein seitliches Scrollen bei 200 % Schrift (390 px, SCRUM-472)', { skip: playwright ? false : 'Playwright nicht installiert', timeout: 600_000 }, async () => {
  buildOnce();
  await withCleanup(async (cleanup) => {
    const { base, browser } = await startServerAndBrowser(cleanup);
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, serviceWorkers: 'block' });
    cleanup.add('Context 390px', () => context.close());
    const page = await openPage(context);
    await page.goto(`${base}/einstellungen`);
    // Mit gewähltem Profil, damit auch die Gewichtefelder da sind.
    await page.getByTestId('competence-profile').selectOption({ index: 1 });
    await page.getByTestId('competence-weight-sum').waitFor();
    // Der Startbildschirm liegt sonst noch im Dokument und würde mitgemessen.
    await page.locator('#tk-splash').waitFor({ state: 'detached' });
    await page.evaluate(() => {
      const sizes = [...document.querySelectorAll('body, body *')].map((el) => [el, parseFloat(getComputedStyle(el).fontSize)]);
      for (const [el, size] of sizes) el.style.fontSize = `${size * 2}px`;
      return document.fonts.ready;
    });
    const result = await page.evaluate(() => {
      const card = document.querySelector('[data-testid="competence-settings"]');
      const right = card.getBoundingClientRect().right;
      const outside = [];
      const walker = document.createTreeWalker(card, NodeFilter.SHOW_TEXT);
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        if (!node.textContent.trim() || node.parentElement.closest('dialog:not([open])')) continue;
        const range = document.createRange();
        range.selectNodeContents(node);
        if ([...range.getClientRects()].some((rect) => rect.right > right + 0.5)) outside.push(node.textContent.trim());
      }
      return { page: document.documentElement.scrollWidth, window: window.screen.width, outside };
    });
    assert.deepEqual(result, { page: 390, window: 390, outside: [] });
  });
});

// SCRUM-496: Die Einstellungsseite samt Karte „Bewertungsskala“ passt auf schmale Handys, auch bei doppelter Schrift aus dem
// Browser oder vom iPhone (dort greift styles/large-text.css). Mit gewähltem Gewichtsprofil, damit alle Felder da sind.
test('Einstellungen bei 200 % Schrift: Bewertungsskala und ganze Seite passen bei 320/360/390 px, hell und dunkel (SCRUM-496)', { skip: playwright ? false : 'Playwright nicht installiert', timeout: 600_000 }, async () => {
  buildOnce();
  const failures = [];
  await withCleanup(async (cleanup) => {
    const { base, browser } = await startServerAndBrowser(cleanup);
    for (const width of [320, 360, 390]) {
      for (const [via, colorScheme] of [['browser', 'light'], ['browser', 'dark'], ['iphone', 'light'], ['iphone', 'dark']]) {
        const context = await browser.newContext({ viewport: { width, height: 844 }, isMobile: true, hasTouch: true, colorScheme, serviceWorkers: 'block' });
        cleanup.add(`Context ${width} ${via} ${colorScheme}`, () => context.close());
        const page = await openPage(context);
        await setTextSize(context, page, 200, via);
        await page.goto(`${base}/einstellungen`);
        await page.waitForSelector('#tk-splash', { state: 'detached' });
        await page.getByTestId('competence-profile').selectOption({ index: 1 });
        await page.getByTestId('competence-weight-sum').waitFor();
        await page.evaluate(() => document.fonts.ready);
        const problems = await page.evaluate(measureSettings);
        problems.push(...await page.evaluate(shrunkChoices, 'tk-rating-scale-card'));
        // Das gewählte Profil endet im geschlossenen Auswahlfeld mit „…“ (styles/large-text.css); die offene Liste zeigt es ganz.
        problems.push(...(await shownProblems(page, ['text'])).filter((problem) => !/^Auswahl abgeschnitten: [^„]*„Ausgewogen \(gleiche Gewichte\)“/.test(problem)));
        if (problems.length) failures.push(`${width} px ${via} ${colorScheme}: ${problems.slice(0, 5).join('; ')}`);
        await context.close();
      }
    }
  });
  assert.deepEqual(failures, [], failures.join('\n'));
});

/** Läuft im Browser: Auswahlknöpfe und Häkchen unter `scope`, die schmaler als hoch oder kleiner als 13 px sind (SCRUM-549). */
function shrunkChoices(scope) {
  const inputs = [...document.querySelectorAll(`${scope} input:is([type="radio"], [type="checkbox"])`)];
  if (!inputs.length) return [`${scope}: keine Auswahlknöpfe gefunden`];
  return inputs.map((input) => ({ input, box: input.getBoundingClientRect() }))
    .filter(({ box }) => box.width < 12.5 || Math.abs(box.width - box.height) > 0.5)
    .map(({ input, box }) => `${scope}: Auswahl „${input.name}“ gestaucht (${box.width.toFixed(1)}×${box.height.toFixed(1)})`);
}

/** Auswahlzeilen der Bewertungsskala bei normaler Schrift: am Handy ab 44 px, am Desktop flach wie bisher (SCRUM-549). */
const rowHeights = () => [...document.querySelectorAll('tk-rating-scale-card label.row')].map((row) => row.getBoundingClientRect().height);

test('Auswahlknöpfe und Häkchen: volle Größe bei 200 % Schrift, Skalenzeilen am Handy ab 44 px (SCRUM-549)', { skip: playwright ? false : 'Playwright nicht installiert', timeout: 600_000 }, async () => {
  buildOnce();
  const failures = [];
  await withCleanup(async (cleanup) => {
    const { base, browser } = await startServerAndBrowser(cleanup);
    const openAt = async (width, mobile, text) => {
      const context = await browser.newContext({ viewport: { width, height: 844 }, isMobile: mobile, hasTouch: mobile, serviceWorkers: 'block' });
      cleanup.add(`Context ${width} ${text}`, () => context.close());
      const page = await openPage(context);
      await setTextSize(context, page, text, 'browser');
      return page;
    };
    for (const [width, mobile] of [[320, true], [360, true], [390, true], [1280, false]]) {
      const page = await openAt(width, mobile, 100);
      await page.goto(`${base}/einstellungen`);
      await page.locator('tk-rating-scale-card label.row').first().waitFor();
      const heights = await page.evaluate(rowHeights);
      if (heights.length !== 2 || heights.some((height) => (mobile ? height < 44 : height >= 44))) failures.push(`${width} px: Zeilenhöhen ${heights.join(', ')}`);
    }
    const page = await openAt(320, true, 200);
    // Stellen, an denen die Auswahl neben langem Text bis auf einen Strich zusammenlief.
    for (const [route, clicks, scope] of [
      ['/events/e1', [/^\s*Details/], 'tk-event-details'],
      ['/ansicht/ich?as=player', [/^\s*So sehe ich mich/], 'tk-self-assessment-panel'],
      ['/messplan', [/Messrunde starten/, /Messung eintragen/, /Sitzhöhe/], 'tk-measurement-dialog'],
      ['/profile/p1', [/^\s*Belastung\s*$/, /Reife-Kompass/, /Angaben ergänzen/], 'tk-maturity-card'],
    ]) {
      await page.goto(base + route);
      await page.waitForSelector('#tk-splash', { state: 'detached' });
      for (const name of clicks) await page.locator('button:visible, summary:visible').filter({ hasText: name }).first().click();
      await page.locator(`${scope} input:is([type="radio"], [type="checkbox"])`).first().waitFor();
      failures.push(...await page.evaluate(shrunkChoices, scope));
    }
  });
  assert.deepEqual(failures, [], failures.join('\n'));
});

/** Läuft im Browser: Seite und Bewertungsskala nicht breiter als das Fenster, Texte in ihrer Karte, Auswahlzeilen antippbar. */
function measureSettings() {
  const width = document.documentElement.clientWidth;
  const problems = [];
  if (!document.documentElement.hasAttribute('data-large-text')) problems.push('große Schrift nicht erkannt');
  if (document.documentElement.scrollWidth > width) problems.push(`Seite scrollt seitlich (${document.documentElement.scrollWidth} > ${width})`);
  const labels = [...document.querySelectorAll('tk-rating-scale-card label.row')];
  if (labels.length !== 2) problems.push(`${labels.length} statt 2 Bewertungsskalen`);
  for (const el of [...labels, ...document.querySelectorAll('tk-rating-scale-card :is(fieldset, h2, input)')]) {
    const rect = el.getBoundingClientRect();
    if (rect.left < 0 || rect.right > width + 0.5) problems.push(`${el.tagName.toLowerCase()} der Bewertungsskala ragt über den Rand (${Math.round(rect.right)})`);
  }
  for (const label of labels) if (label.getBoundingClientRect().height < 44) problems.push(`Auswahlzeile „${label.textContent.trim()}“ niedriger als 44 px`);
  for (const card of document.querySelectorAll('.page tk-card')) {
    const box = card.getBoundingClientRect();
    const walker = document.createTreeWalker(card, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      if (!node.textContent.trim() || node.parentElement.closest('dialog:not([open]), .tk-sr-only')) continue;
      const range = document.createRange();
      range.selectNodeContents(node);
      if ([...range.getClientRects()].some((rect) => rect.left < box.left - 0.5 || rect.right > box.right + 0.5)) problems.push(`„${node.textContent.trim()}“ läuft aus der Karte`);
    }
  }
  return problems;
}

test('Spieleransicht: keine zerhackten Wörter in Schildern, Knöpfen und Überschriften (320/390 px bis 200 %, SCRUM-560)', { skip: playwright ? false : 'Playwright nicht installiert', timeout: 600_000 }, async () => {
  buildOnce();
  let failures = [];
  await withCleanup(async (cleanup) => {
    const { base, browser } = await startServerAndBrowser(cleanup);
    const open = async (width, text, via) => {
      const context = await browser.newContext({ viewport: { width, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: 'block' });
      cleanup.add(`Context ${width} ${text} ${via}`, () => context.close());
      const page = await openPage(context);
      await setTextSize(context, page, text, via);
      return page;
    };
    failures = await checkMemberWords({ base, open });
  });
  assert.deepEqual(failures, [], failures.join('\n'));
});

// SCRUM-498: „Neue Version verfügbar“ lag am Handy auf der Anmeldeseite auf „Mit Einladungscode registrieren“. Jeder Link
// und Knopf muss sich antippen lassen, auch ganz unten (dort kann man nicht weiterscrollen), auch im Querformat.
/** Läuft im Browser: Links und Knöpfe, deren Mitte vom Versionshinweis verdeckt ist. */
function measureCoveredByNotice() {
  const notice = document.querySelector('app-root > .update');
  const covered = [];
  for (const position of [0, document.documentElement.scrollHeight]) {
    scrollTo(0, position);
    for (const el of document.querySelectorAll('a[href], button')) {
      if (notice.contains(el)) continue;
      const r = el.getBoundingClientRect();
      const y = r.y + r.height / 2;
      if (r.width === 0 || y < 0 || y > innerHeight) continue;
      if (notice.contains(document.elementFromPoint(r.x + r.width / 2, y))) covered.push(el.textContent.trim());
    }
  }
  return covered;
}

test('Anmeldung und Registrierung am Handy: der Versionshinweis verdeckt keinen Link und Knopf (SCRUM-498)', { skip: playwright ? false : 'Playwright nicht installiert', timeout: 600_000 }, async () => {
  buildOnce();
  const views = [
    ['/anmelden?as=none'],
    ['/anmelden?as=none', '#reset-open'],
    ['/anmelden?as=none', '#tab-code'],
    ['/registrieren?as=none&code=ABCDEFGHJKLMNPQR'],
  ];
  const failures = [];
  await withCleanup(async (cleanup) => {
    const { base, browser } = await startServerAndBrowser(cleanup);
    for (const [width, height] of [[390, 844], [320, 844], [844, 390]]) {
      const context = await browser.newContext({ viewport: { width, height }, isMobile: true, hasTouch: true, serviceWorkers: 'block' });
      cleanup.add(`Context ${width}×${height}`, () => context.close());
      const page = await openPage(context);
      for (const [route, click] of views) {
        await page.goto(`${base}${route}&update=ready`);
        await page.waitForSelector('app-root > .update');
        await page.waitForSelector('form');
        if (click) await page.locator(click).click();
        // Start-Animation (liegt über allem) und Einblend-Animationen der Anmeldung abwarten, sonst misst der Test nichts.
        await page.waitForSelector('#tk-splash', { state: 'detached' });
        await page.waitForTimeout(900);
        const covered = await page.evaluate(measureCoveredByNotice);
        if (covered.length) failures.push(`${width}×${height} ${route}${click ?? ''}: ${covered.join(', ')}`);
      }
      await context.close();
    }
  });
  assert.deepEqual(failures, [], `Vom Versionshinweis verdeckt:\n${failures.join('\n')}`);
});

// ---------- Design-Grundwerte (SCRUM-313) ----------

/** Bewusst gekürzt: Bei Namen steht der volle Name im zugänglichen Namen und eine Ansicht weiter, bei Auswahlfeldern in der offenen Liste. */
const SHORTENED = [
  /^Text (abgeschnitten|läuft aus)[^:]*: (span\.first|button\.chip)/, // Kärtchen auf dem Spielfeld (SCRUM-429)
  /„Spieler mit einem sehr langen Namen, der“/, // Styleguide: Beispielzeile, die mit „…“ endet (SCRUM-314); gemessen wird der ungekürzte Text
  /^Text (abgeschnitten|läuft aus)[^:]*: button\.tk-button \(in div\) „Einverständnis der Eltern/, // Styleguide: Knopf mit `truncate`
  /^Text abgeschnitten: span\.label \(in span\) „Maximilian Alexander von Hohenzollern/, // Kaderzeile: Name einzeilig mit „…“ (SCRUM-325)
  // Ein Auswahlfeld kann nicht umbrechen: Diese langen Einträge haben schon die volle Zeile und enden bei großer Schrift mit „…“.
  /^Auswahl abgeschnitten: [^„]*„(Allgemeine Startelf|Eigene Aufstellung|Hypothese Aufbaubereich|Einwilligung dokumentiert|Bitte wählen …|nicht angegeben)/,
];

/** Befunde aus {@link measureDesign} ohne die gewollten Kürzungen aus {@link SHORTENED}. */
async function shownProblems(page, checks) {
  return (await page.evaluate(measureDesign, { checks })).filter((problem) => !SHORTENED.some((rule) => rule.test(problem)));
}

/** Stellt die Schrift in Prozent ein: „browser“ wie in Chrome/Android, „iphone“ nur am <html> (siehe base.css). */
async function setTextSize(context, page, text, via) {
  if (text !== 100 && via === 'browser') {
    const session = await context.newCDPSession(page);
    await session.send('Page.enable');
    await session.send('Page.setFontSizes', { fontSizes: { standard: Math.round(0.16 * text), fixed: Math.round(0.13 * text) } });
  }
  if (via === 'iphone') {
    await context.addInitScript((size) => {
      new MutationObserver((_, observer) => {
        if (!document.head) return;
        observer.disconnect();
        const sheet = new CSSStyleSheet();
        sheet.replaceSync(`html { font-size: ${size}px !important; }`);
        document.adoptedStyleSheets = [sheet];
      }).observe(document, { childList: true, subtree: true });
    }, 0.17 * text);
  }
}

/**
 * Öffnet alle Seiten (drei Fenster nebeneinander) und misst mit {@link measureDesign}. `text` = Schriftgröße in Prozent,
 * `via`: „browser“ (Einstellung in Chrome/Android) oder „iphone“ (dort kommt nur die Schrift am <html> an, siehe base.css).
 */
async function measureAllPages({ width, dark = false, text = 100, via = 'browser', checks }) {
  buildOnce();
  const failures = [];
  await withCleanup(async (cleanup) => {
    const { base, browser } = await startServerAndBrowser(cleanup);
    const queue = process.env.RESPONSIVE_ONLY ? ROUTES.filter((r) => r.includes(process.env.RESPONSIVE_ONLY)) : [...ROUTES];
    const mobile = width < 768;
    await Promise.all([1, 2, 3].map(async (worker) => {
      const context = await browser.newContext({ viewport: { width, height: 844 }, isMobile: mobile, hasTouch: mobile, colorScheme: dark ? 'dark' : 'light', serviceWorkers: 'block' });
      cleanup.add(`Context ${worker}`, () => context.close());
      const page = await openPage(context);
      await setTextSize(context, page, text, via);
      for (let route = queue.shift(); route; route = queue.shift()) {
        await page.goto(base + route);
        await page.waitForSelector('main, form, h1');
        await page.waitForSelector('#tk-splash', { state: 'detached' });
        await page.waitForTimeout(150);
        const [scroll, client] = await page.evaluate(() => [document.documentElement.scrollWidth, document.documentElement.clientWidth]);
        const problems = scroll > client ? [`Seite scrollt seitlich (${scroll} statt ${client} px)`] : [];
        problems.push(...(await page.evaluate(measureDesign, { checks })).filter((problem) => !SHORTENED.some((rule) => rule.test(problem))));
        if (problems.length) failures.push(`${route}: ${problems.slice(0, 5).join('; ')}`);
      }
    }));
  });
  assert.deepEqual(failures, [], failures.join('\n'));
}

for (const [width, dark] of [[390, false], [390, true], [1440, false], [1440, true]]) {
  test(`Grundwerte auf jeder Seite: Schrift ab 12 px, Kontrast, Flächen, ganze Texte (${width} px, ${dark ? 'dunkel' : 'hell'}, SCRUM-313)`, { skip: playwright ? false : 'Playwright nicht installiert', timeout: 600_000 }, () =>
    measureAllPages({ width, dark, checks: ['schrift', 'ziffern', 'kontrast', 'flaechen', 'text'] }));
}

for (const [width, text, via] of [[390, 200, 'browser'], [390, 200, 'iphone'], [390, 100, 'iphone'], [320, 200, 'browser'], [1440, 200, 'browser']]) {
  test(`Große Schrift: ${text} % (${via}) bei ${width} px, nichts überlappt, nichts abgeschnitten, kein seitliches Scrollen (SCRUM-313)`, { skip: playwright ? false : 'Playwright nicht installiert', timeout: 600_000 }, () =>
    measureAllPages({ width, text, via, checks: ['schrift', 'text'] }));
}

test('Dialoge: Schrift, Kontrast und ganze Texte, auch bei 200 % Schrift (390 px, SCRUM-313)', { skip: playwright ? false : 'Playwright nicht installiert', timeout: 600_000 }, async () => {
  buildOnce();
  const failures = [];
  const dialogs = [
    ['/kader', (page) => page.getByRole('button', { name: 'Spieler anlegen' })],
    ['/kader', (page) => page.getByRole('button', { name: /^Filtern und sortieren/ })],
    ['/kader', async (page) => {
      const menu = page.getByRole('button', { name: /^Aktionen für/ }).first();
      await menu.focus();
      await menu.press('Enter');
      return page.getByRole('menuitem', { name: 'Status ändern' });
    }],
    ['/events', (page) => page.locator('.fab')],
    ['/wissen', (page) => page.getByRole('button', { name: 'Lernpfad anlegen' })],
    ['/aufgaben', (page) => page.locator('tk-alerts-panel tk-info .trigger').first()],
  ];
  await withCleanup(async (cleanup) => {
    const { base, browser } = await startServerAndBrowser(cleanup);
    for (const [size, dark] of [[16, false], [16, true], [32, false]]) {
      const context = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, colorScheme: dark ? 'dark' : 'light', serviceWorkers: 'block' });
      cleanup.add(`Context ${size}/${dark}`, () => context.close());
      const page = await openPage(context);
      const session = await context.newCDPSession(page);
      await session.send('Page.enable');
      await session.send('Page.setFontSizes', { fontSizes: { standard: size, fixed: 13 } });
      for (const [route, button] of dialogs) {
        await page.goto(base + route);
        await page.waitForSelector('#tk-splash', { state: 'detached' });
        await (await button(page)).click();
        await page.waitForSelector('dialog[open]');
        await page.waitForTimeout(300);
        const title = await page.locator('dialog[open] h2').first().textContent();
        const problems = (await page.evaluate(measureDesign, { checks: ['schrift', 'ziffern', 'kontrast', 'text'] })).filter((problem) => !SHORTENED.some((rule) => rule.test(problem)));
        const wide = await page.evaluate(() => [...document.querySelectorAll('dialog[open], dialog[open] form')].some((el) => el.scrollWidth > el.clientWidth + 1));
        if (wide) problems.push('Inhalt breiter als der Dialog');
        if (problems.length) failures.push(`„${title.trim()}“ (${size} px${dark ? ', dunkel' : ''}): ${problems.slice(0, 5).join('; ')}`);
      }
      await context.close();
    }
  });
  assert.deepEqual(failures, [], failures.join('\n'));
});

test('App-Rahmen am Handy: Kopfzeile, Zurück, Tab-Leiste, „+“-Knopf, sichere Ränder (SCRUM-317)', { skip: playwright ? false : 'Playwright nicht installiert', timeout: 600_000 }, async () => {
  buildOnce();
  const failures = await withCleanup(async (cleanup) => {
    const env = { ...await startServerAndBrowser(cleanup), cleanup, openPage };
    return (await Promise.all([checkPages(env), checkWays(env), checkStates(env)])).flat();
  });
  assert.deepEqual(failures, [], failures.join('\n'));
});

test('Bewegung: gedrückter Zustand überall, Seitenwechsel, Vorgaben des Geräts (SCRUM-315)', { skip: playwright ? false : 'Playwright nicht installiert', timeout: 600_000 }, async () => {
  buildOnce();
  const failures = await withCleanup(async (cleanup) => {
    const env = { ...await startServerAndBrowser(cleanup), cleanup, openPage };
    return (await Promise.all([checkPressed(env, ROUTES), checkMoves(env)])).flat();
  });
  assert.deepEqual(failures, [], failures.join('\n'));
});

// SCRUM-316: Blatt von unten im echten Browser, mit der echten CSP (die Kopie beim Schließen darf keine Styles verlieren).
test('Blatt von unten: ziehen, umkehren, Rückfrage, Tastatur, Fokus; Desktop bleibt Fenster (SCRUM-316)', { skip: playwright ? false : 'Playwright nicht installiert', timeout: 600_000 }, async () => {
  buildOnce();
  const failures = [];
  await withCleanup(async (cleanup) => {
    const { base, browser } = await startServerAndBrowser(cleanup, { 'content-security-policy': hostingCsp() });
    const phone = { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true };
    const runs = [
      ['Handy', phone, checkPhoneSheet],
      ['Handy, Bewegung reduziert', { ...phone, reducedMotion: 'reduce' }, checkReducedMotion],
      ['Desktop', { viewport: { width: 1365, height: 900 } }, checkDesktopDialog],
      ['Handy, Dateiauswahl (SCRUM-521)', phone, checkFileCancel],
      ['Desktop, Dateiauswahl (SCRUM-521)', { viewport: { width: 1365, height: 900 } }, checkFileCancel],
    ];
    for (const [name, options, run] of runs) {
      const context = await browser.newContext({ ...options, serviceWorkers: 'block' });
      cleanup.add(`Context ${name}`, () => context.close());
      await context.addInitScript(() => {
        window.__violations = [];
        document.addEventListener('securitypolicyviolation', (event) => window.__violations.push(event.violatedDirective));
      });
      const page = await openPage(context);
      page.on('pageerror', (error) => failures.push(`${name}: ${error.message}`));
      await withTimeout(run(page, base, (ok, message) => { if (!ok) failures.push(`${name}: ${message}`); }), 120_000, name);
      failures.push(...(await page.evaluate(() => window.__violations)).map((directive) => `${name}: CSP-Verletzung ${directive}`));
    }
  });
  assert.deepEqual(failures, [], `Blatt von unten:\n${failures.join('\n')}`);
});

test('Kompetenzstufen-Diagramme am Handy: Werte, Achse und Markierung überdecken sich nicht (SCRUM-477)', { skip: playwright ? false : 'Playwright nicht installiert', timeout: 600_000 }, async () => {
  buildOnce();
  const failures = [];
  await withCleanup(async (cleanup) => {
    const { base, browser } = await startServerAndBrowser(cleanup);
    failures.push(...(await checkChartLabels({ base, browser, cleanup, openPage })));
  });
  assert.deepEqual(failures, [], failures.join('\n'));
});

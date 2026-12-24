/**
 * Abnahme der Coach-Ansichten (SCRUM-489): „Heute“, Kader und Spielerprofil im Browser. Geprüft wird nur, was die Prüfungen
 * je Seite (home-, squad-, profile-checks, Grundwerte) nicht abdecken: Zustände und Breiten, die dort fehlen, mitten
 * getrennte Wörter, tote Tippflächen, sichtbarer Fokus, Verschieben durch nachladende Bilder und der Weg durch alle drei.
 * Aufgerufen aus responsive.test.mjs; jede Prüfung liefert eine Liste von Problemen in Klartext.
 */
import { atHour } from './home-checks.mjs';

/* global document, getComputedStyle, NodeFilter, location */

/** Zustände der fünf Zielansichten; `shows` muss dort stehen, sonst wäre der Fall gar nicht gemessen. */
const STATES = [
  { url: '/start', shows: 'Live-Modus starten' },
  { url: '/start?termine=keine', shows: 'Kein Termin geplant' },
  { url: '/start?heute=spiel', shows: 'Anwesenheit eintragen' },
  { url: '/kader?kader=25', shows: 'Gesperrt' },
  { url: '/kader?as=fresh', shows: 'Noch keine Spieler im Kader' },
  { url: '/profile/p1', shows: 'Letzte Bewertungen' },
  { url: '/profile/p3', shows: 'Maximilian Alexander von Hohenzollern' }, // sehr langer Name, verletzt
  { url: '/profile/p2', shows: 'Gesperrt' },
  { url: '/profile/p1?bereich=entwicklung', shows: 'Eventnoten im Schnitt' },
  { url: '/profile/p1?bereich=belastung', shows: 'Noch nicht beurteilbar' },
  { url: '/profile/p8?bereich=belastung', shows: 'Noch keine erfassten Termine' }, // ohne Belastungsdaten
];
const TARGETS = ['/start', '/kader?kader=25', '/profile/p1', '/profile/p1?bereich=entwicklung', '/profile/p1?bereich=belastung'];

async function openContext({ browser, cleanup, openPage }, { width, height = 844, dark, font, scale, hour = 12 }) {
  const context = await browser.newContext({
    viewport: { width, height }, isMobile: true, hasTouch: true, deviceScaleFactor: scale, colorScheme: dark ? 'dark' : 'light', serviceWorkers: 'block',
  });
  cleanup.add(`Coach-Ansichten ${width}px`, () => context.close());
  const page = await openPage(context);
  if (font) await (await context.newCDPSession(page)).send('Page.setFontSizes', { fontSizes: { standard: font, fixed: 26 } });
  await page.clock.setFixedTime(atHour(hour));
  return { context, page };
}

async function load(page, url, shows) {
  await page.goto(url);
  await page.waitForSelector('#tk-splash', { state: 'detached' });
  if (shows) await page.getByText(shows).first().waitFor({ state: 'attached', timeout: 10_000 }).catch(() => undefined);
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(250);
}

/** Läuft im Browser: Wörter, die mitten durchgetrennt in der nächsten Zeile weitergehen (ohne Trennstrich). */
function brokenWords() {
  const broken = [];
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const el = node.parentElement;
    if (!el.checkVisibility({ visibilityProperty: true }) || el.closest('.tk-sr-only, dialog:not([open]), svg')) continue;
    if (getComputedStyle(el).hyphens === 'auto') continue;
    for (const word of node.textContent.matchAll(/[^\s\-–/·@.]+/g)) {
      const range = document.createRange();
      range.setStart(node, word.index);
      range.setEnd(node, word.index + word[0].length);
      const lines = new Set([...range.getClientRects()].filter((r) => r.width > 1).map((r) => Math.round(r.top)));
      if (lines.size > 1) broken.push(`Wort getrennt: „${word[0]}“`);
    }
  }
  return broken;
}

/** Läuft im Browser: Tippflächen, deren Mitte etwas anderes trifft (verdeckt) – dort passiert beim Antippen nichts Passendes. */
function deadTargets() {
  const dead = [];
  // Die Wisch-Aktionen liegen absichtlich hinter der Zeile; squad-checks.mjs prüft sie nach dem Wischen.
  const all = document.querySelectorAll('a[href], button, input, select, textarea, [role="tab"]');
  for (const el of all) {
    if (!el.checkVisibility({ visibilityProperty: true, opacityProperty: true }) || el.closest('.swipe-actions, .tk-sr-only, dialog:not([open]), [inert]')) continue;
    if (el.matches(':disabled, [aria-disabled="true"]')) continue;
    el.scrollIntoView({ block: 'center', inline: 'nearest' });
    const r = el.getBoundingClientRect();
    if (r.width <= 1 || r.height <= 1) continue;
    const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    if (!hit || !(el.contains(hit) || hit.closest('label')?.contains(el))) {
      dead.push(`Tippfläche verdeckt: „${(el.getAttribute('aria-label') ?? el.textContent ?? '').trim().slice(0, 40)}“ (${el.tagName.toLowerCase()}, getroffen: ${hit?.tagName.toLowerCase()})`);
    }
  }
  return dead;
}

/**
 * Jeder Zustand bei 320, 360 und 390 px, hell und dunkel (dazu neue Zustände mit 200 % Schrift): nichts ragt über den Rand,
 * Grundwerte, ganze Wörter, keine verdeckte Tippfläche. Danach führt jeder Link der Zielansichten wirklich dorthin.
 */
export async function checkCoachViews(env, measure, design) {
  const problems = [];
  const variants = [320, 360, 390].flatMap((width) => [{ width }, { width, dark: true }]).concat({ width: 320, font: 32 });
  const links = new Set();
  // Drei Fenster nebeneinander.
  await Promise.all([0, 1, 2].map(async () => {
    for (let size = variants.shift(); size; size = variants.shift()) {
      const { context, page } = await openContext(env, size);
      const where = `${size.width}px${size.dark ? ' dunkel' : ''}${size.font ? ' Schrift 200 %' : ''}`;
      for (const { url, shows } of STATES) {
        await load(page, env.base + url, shows);
        const found = [...await page.evaluate(measure), ...await design(page, size.font ? ['schrift', 'text'] : ['schrift', 'ziffern', 'kontrast', 'flaechen', 'text'])];
        if (!(await page.getByText(shows).count())) found.push(`„${shows}“ fehlt`);
        // Bei großer Schrift sind Trennungen langer Namen gewollt.
        if (!size.font) found.push(...await page.evaluate(brokenWords), ...await page.evaluate(deadTargets));
        problems.push(...found.map((text) => `${where} ${url}: ${text}`));
        for (const href of await page.locator('main a[href^="/"], tk-tab-bar a[href^="/"]').evaluateAll((all) => all.map((a) => a.getAttribute('href')))) links.add(href);
      }
      await context.close();
    }
  }));
  const { context, page } = await openContext(env, { width: 390 });
  if (links.size < 8) problems.push(`nur ${links.size} Links gefunden`);
  for (const href of links) {
    await load(page, env.base + href);
    const path = await page.evaluate(() => location.pathname);
    if (path !== href.split(/[?#]/)[0]) problems.push(`Link ${href} landet auf ${path}`);
  }
  await context.close();
  return problems;
}

/** Tastatur: Jedes Element, das auf den Zielansichten den Fokus bekommt, sieht dann anders aus als ohne (nichts abgeschnitten). */
export async function checkCoachFocus(env) {
  const problems = [];
  const { context, page } = await openContext(env, { width: 390 });
  for (const url of TARGETS) {
    await load(page, env.base + url);
    let count = 0;
    for (let i = 0; i < 30; i++) {
      await page.keyboard.press('Tab');
      await page.waitForTimeout(60);
      const el = await page.evaluateHandle(() => document.activeElement);
      const target = await el.evaluate((node) => {
        if (node === document.body) return null;
        const r = node.getBoundingClientRect();
        return { x: r.left - 6, y: r.top - 6, right: r.right + 6, bottom: r.bottom + 6, label: (node.getAttribute('aria-label') ?? node.textContent ?? '').trim().slice(0, 40) };
      });
      if (!target) continue;
      const x = Math.max(0, target.x);
      const y = Math.max(0, target.y);
      const clip = { x, y, width: Math.min(390, target.right) - x, height: Math.min(844, target.bottom) - y };
      if (clip.width <= 0 || clip.height <= 0) continue; // z. B. Sprunglink außerhalb des Bildschirms
      count++;
      const shot = () => page.screenshot({ clip, animations: 'disabled', caret: 'hide' });
      const focused = await shot();
      await el.evaluate((node) => node.blur());
      await page.waitForTimeout(60);
      if (focused.equals(await shot())) problems.push(`${url}: Fokus auf „${target.label}“ nicht sichtbar`);
      await el.evaluate((node) => node.focus({ preventScroll: true, focusVisible: true }));
    }
    if (count < 8) problems.push(`${url}: nur ${count} Elemente per Tastatur erreicht`);
  }
  await context.close();
  return problems;
}

/** Läuft im Browser: Lage aller Überschriften und Bedienelemente auf der ganzen Seite. */
function positions() {
  return [...document.querySelectorAll('main :is(h1, h2, a[href], button, input, tk-hero), tk-tab-bar a')].map((el) => {
    const r = el.getBoundingClientRect();
    return `${el.tagName.toLowerCase()} „${el.textContent.trim().slice(0, 30)}“ ${[r.x, r.y + scrollY, r.width, r.height].map(Math.round)}`;
  });
}

/**
 * Bilder kommen erst, wenn die Seite schon steht: Nichts darf sich dabei verschieben. Dazu das Bildbudget am Handy:
 * höchstens ein Foto je Ansicht und höchstens 200 KB (bei dreifacher Pixeldichte, also mit den großen Varianten).
 */
export async function checkCoachImages(env) {
  const problems = [];
  const { context, page } = await openContext(env, { width: 390, scale: 3 });
  let held = [];
  let bytes = [];
  await page.route('**/assets/coach/**', (route) => held.push(route));
  page.on('response', async (response) => {
    if (/\.(avif|webp|png|jpe?g)$/.test(new URL(response.url()).pathname)) bytes.push((await response.body()).length);
  });
  for (const url of TARGETS) {
    held = [];
    bytes = [];
    await page.goto(env.base + url, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('#tk-splash', { state: 'detached' });
    await page.waitForTimeout(600);
    const before = await page.evaluate(positions);
    const photo = url === '/start' || url.startsWith('/kader');
    if (held.length !== (photo ? 1 : 0)) problems.push(`${url}: ${held.length} Fotos angefordert, erwartet ${photo ? 1 : 0}`);
    await Promise.all(held.map((route) => route.continue()));
    if (held.length) await page.waitForFunction(() => [...document.querySelectorAll('tk-coach-backdrop img')].every((img) => img.complete && img.naturalWidth > 0));
    await page.waitForTimeout(400);
    const after = await page.evaluate(positions);
    const moved = before.filter((entry, i) => entry !== after[i]);
    if (before.length !== after.length || moved.length) problems.push(`${url}: verschoben durch das Foto: ${moved.slice(0, 3).join('; ')}`);
    const total = bytes.reduce((sum, size) => sum + size, 0);
    if (total > 200 * 1024 || (photo && !total)) problems.push(`${url}: ${Math.round(total / 1024)} KB Bilder`);
  }
  await context.close();
  return problems;
}

/** Heute → Kader → Profil → Reiter → Unteransicht → zurück → Heute; dazu „Anpassen“ und am Spieltag die Anwesenheit. */
export async function checkCoachWays(env) {
  const problems = [];
  for (const width of [320, 390]) {
    const { context, page } = await openContext(env, { width });
    const check = async (what, path, more) => {
      await page.waitForFunction((want) => location.pathname === want, path, { timeout: 5000 }).catch(() => undefined);
      const at = await page.evaluate(() => location.pathname);
      if (at !== path) problems.push(`${width}px ${what}: auf ${at} statt ${path}`);
      else if (more) await more.waitFor({ timeout: 5000 }).catch(() => problems.push(`${width}px ${what}: Inhalt fehlt`));
    };
    const label = async (want) => {
      const text = (await page.locator('.back').textContent()).trim();
      if (text !== want) problems.push(`${width}px: „Zurück“ heißt „${text}“ statt „${want}“`);
    };
    const view = (name) => page.locator(`.area-panel[data-view="${name}"]`);

    await load(page, `${env.base}/start`);
    await page.locator('.quick a[href="/kader"]').tap();
    await check('Schnellzugriff Kader', '/kader');
    await page.locator('app-squad .player-row').filter({ visible: true }).first().tap();
    await check('Spielerzeile', '/profile/p1', view('uebersicht'));
    await label('Kader');
    for (const [name, key] of [['Entwicklung', 'entwicklung'], ['Belastung', 'belastung']]) {
      await page.getByRole('tab', { name }).tap();
      await view(key).waitFor();
    }
    await page.getByRole('button', { name: 'Messwerte' }).tap();
    await view('messwerte').waitFor();
    await page.locator('.area-panel > .up').tap();
    await view('belastung').waitFor();
    await label('Kader');
    // Nach Reitern und Unteransicht führt „Zurück“ mit einem Tipp zum Kader, nicht durch die Reiter.
    await page.locator('.back').tap();
    await check('Zurück aus dem Profil', '/kader');
    await page.locator('tk-tab-bar a', { hasText: 'Heute' }).tap();
    await check('Tab Heute', '/start');

    await page.locator('.quick a[href="/anpassung"]').tap();
    await check('Schnellzugriff Anpassen', '/anpassung', page.locator('main [role="switch"]').first());
    await label('Heute');
    await page.locator('.back').tap();
    await check('Zurück aus der Anpassung', '/start');

    await load(page, `${env.base}/start?heute=spiel`);
    await page.locator('.next-action').tap();
    await check('„Anwesenheit eintragen“', '/events/e5', page.getByRole('tab', { name: 'Anwesenheit', selected: true }));
    await context.close();
  }
  return problems;
}

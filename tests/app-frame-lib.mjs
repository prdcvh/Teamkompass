// SCRUM-317: App-Rahmen am Handy (Kopfzeile, Tab-Leiste, „+“-Knopf, sichere Ränder) im Browser geprüft.
// Aufgerufen aus responsive.test.mjs, das Build, Server und Browser stellt. Jede Prüfung liefert eine Liste von Problemen.

/** Übergeordnete Seite je Seite, wenn man sie direkt über einen Link öffnet; null = kein „Zurück“. */
export const PARENTS = {
  '/start': null, '/aufgaben': '/start', '/kader': null, '/events': null, '/profile': '/kader', '/teamanalyse': null, '/mehr': null, '/ansicht?as=player': null, '/ansicht/termine?as=player': null, '/ansicht/wissen?as=player': null, '/ansicht/rangliste?as=player': null, '/ansicht/ich?as=player': null, '/ansicht?as=physio': null, '/ansicht?as=scout': null,
  '/events/e1': '/events', '/events/e2': '/events', '/profile/p1': '/kader', '/verein': '/mehr', '/verein/U14': '/verein', '/verein?as=player': '/ansicht',
  '/planung': '/mehr', '/wissen': '/mehr', '/gegneranalyse': '/mehr', '/aufstellung': '/mehr', '/messplan': '/mehr', '/feldtests': '/mehr',
  '/suche': '/mehr', '/zugaenge': '/mehr', '/export': '/mehr', '/anpassung': '/mehr', '/einstellungen': '/mehr', '/willkommen?as=fresh': '/start',
  '/trainer-konto': '/zugaenge', '/scout-zugang': '/zugaenge', '/medizin-zugang': '/zugaenge',
};

/** Handys hoch und quer mit simulierten sicheren Rändern (Aussparung, Home-Balken) und einmal ohne. */
const PHONES = [
  { name: '320', width: 320, height: 568, insets: { top: 0, left: 0, right: 0, bottom: 0 } },
  { name: '390 mit Aussparung', width: 390, height: 844, insets: { top: 47, left: 0, right: 0, bottom: 34 } },
  { name: 'quer mit Aussparung', width: 667, height: 375, insets: { top: 0, left: 44, right: 44, bottom: 21 } },
];

async function openPhone({ browser, cleanup, openPage }, { width, height, insets, name = `${width}`, features = [], colorScheme = 'light', font }) {
  const context = await browser.newContext({ viewport: { width, height }, isMobile: true, hasTouch: true, serviceWorkers: 'block', colorScheme });
  cleanup.add(`Handy ${name}`, () => context.close());
  const page = await openPage(context);
  const session = await context.newCDPSession(page);
  if (insets) await session.send('Emulation.setSafeAreaInsetsOverride', { insets });
  if (font) await session.send('Page.setFontSizes', { fontSizes: { standard: font, fixed: 13 } });
  if (features.length) await session.send('Emulation.setEmulatedMedia', { features });
  return { context, page };
}

async function open(page, url, wait = 'tk-page-head') {
  await page.goto(url);
  await page.waitForSelector(wait);
  await page.waitForSelector('#tk-splash', { state: 'detached' });
  await page.waitForTimeout(150);
}

/** Läuft im Browser. Oben an der Seite: genau ein Kopf, Tippflächen groß genug, alles innerhalb der sicheren Ränder. */
function measureTop({ insets, parent }) {
  const problems = [];
  const box = (el) => el.getBoundingClientRect();
  const heads = document.querySelectorAll('main tk-page-head');
  if (heads.length !== 1) problems.push(`${heads.length} Seitenköpfe`);
  if (document.querySelector('main header.head')) problems.push('alter eigener Kopf');
  if (document.querySelectorAll('main h1').length !== 1) problems.push('nicht genau eine Hauptüberschrift');
  const bar = document.querySelector('.head-bar');
  const back = bar.querySelector('.back');
  if ((back?.getAttribute('href') ?? null) !== parent) problems.push(`Zurück führt zu ${back?.getAttribute('href') ?? 'nichts'} statt ${parent ?? 'nichts'}`);
  if (back && !back.textContent.trim()) problems.push('Zurück ohne Namen');
  const actions = [...bar.querySelectorAll('.head-tools a, .head-tools button')].filter((el) => !el.closest('dialog'));
  if (actions.length > 2) problems.push(`${actions.length} Aktionen in der Kopfzeile`);
  const frame = { left: insets.left, top: insets.top, right: innerWidth - insets.right, bottom: innerHeight - insets.bottom };
  const inside = (el, what) => {
    const r = box(el);
    if (r.left < frame.left - 0.5 || r.top < frame.top - 0.5 || r.right > frame.right + 0.5 || r.bottom > frame.bottom + 0.5) problems.push(`${what} liegt im unsicheren Rand (${[r.left, r.top, r.right, r.bottom].map(Math.round)})`);
  };
  for (const el of [back, ...actions].filter(Boolean)) {
    inside(el, el.className);
    if (box(el).height < 44 || box(el).width < 44) problems.push(`${el.className}: Tippfläche ${Math.round(box(el).width)}×${Math.round(box(el).height)}`);
  }
  const title = document.querySelector('main h1');
  if (box(title).left < frame.left || box(title).top < frame.top) problems.push('Titel im unsicheren Rand');
  // Leiste und Seite beginnen an derselben Kante.
  const edge = parseFloat(getComputedStyle(bar).paddingLeft);
  if (Math.abs(box(title).left - edge) > 1) problems.push(`Titel beginnt bei ${Math.round(box(title).left)} px, die Leiste bei ${Math.round(edge)} px`);
  // Der große Titel darf nicht unter Zeichen und Knöpfen der Leiste liegen.
  const range = document.createRange();
  range.selectNodeContents(title);
  for (const text of range.getClientRects()) {
    for (const el of [back, ...bar.querySelector('.head-tools').children].filter(Boolean)) {
      const r = box(el);
      if (r.width && text.left < r.right - 0.5 && text.right > r.left + 0.5 && text.top < r.bottom - 6 && text.bottom > r.top + 6) problems.push(`Titel überlappt ${el.className || el.tagName}`);
    }
  }
  for (const tab of document.querySelectorAll('tk-tab-bar a, tk-tab-bar button')) {
    inside(tab, `Tab ${tab.textContent.trim()}`);
    if (box(tab).height < 48) problems.push(`Tab ${tab.textContent.trim()} nur ${Math.round(box(tab).height)} px hoch`);
  }
  const fab = document.querySelector('.fab');
  if (fab) {
    inside(fab, '„+“-Knopf');
    const gap = box(document.querySelector('tk-tab-bar')).top - box(fab).bottom;
    if (gap < 4 || gap > 24) problems.push(`„+“-Knopf ${Math.round(gap)} px über der Leiste`);
  }
  return problems;
}

/** Läuft im Browser, ganz nach unten gescrollt: Nichts vom Inhalt bleibt unter Leiste, „+“-Knopf oder Hinweis. */
function measureEnd(safeBottom = 0) {
  const problems = [];
  const page = document.querySelector('main .page');
  const covers = [document.querySelector('tk-tab-bar'), document.querySelector('.fab'), document.querySelector('app-root > .update')].filter(Boolean);
  for (const el of page.querySelectorAll('*')) {
    if (el.closest('tk-fab, dialog, .head-bar, .tk-sr-only, svg') || el.children.length || !el.textContent.trim() && !/^(BUTTON|INPUT|SELECT|IMG)$/.test(el.tagName)) continue;
    const r = el.getBoundingClientRect();
    if (!r.width || !r.height || !el.checkVisibility?.({ checkVisibilityCSS: true })) continue;
    for (const cover of covers) {
      const c = cover.getBoundingClientRect();
      if (r.right > c.left && r.left < c.right && r.bottom > c.top + 0.5) problems.push(`${el.tagName.toLowerCase()} „${el.textContent.trim().slice(0, 30)}“ endet unter ${cover.className || cover.tagName.toLowerCase()} (${Math.round(r.bottom)} > ${Math.round(c.top)})`);
    }
  }
  // Pauschaler Leerraum: Zwischen dem Ende der Seite und dem, was unten steht, bleibt nur ein normaler Abstand.
  const last = document.querySelector('.fab') ?? document.querySelector('app-root > .update') ?? document.querySelector('tk-tab-bar');
  const end = Math.max(...[...page.children].filter((el) => !el.matches('tk-fab, dialog, tk-dialog') && el.getBoundingClientRect().height > 0).map((el) => el.getBoundingClientRect().bottom));
  const gap = (last ? last.getBoundingClientRect().top : innerHeight - safeBottom) - end;
  if (document.documentElement.scrollHeight > innerHeight + 1 && gap > 72) problems.push(`${Math.round(gap)} px Leerraum am Seitenende`);
  return problems.slice(0, 4);
}

/** Läuft im Browser: Fläche und kleiner Titel sind ganz eingeblendet. */
function barShown() {
  const bar = document.querySelector('.head-bar');
  return getComputedStyle(bar, '::before').opacity === '1' && getComputedStyle(bar.querySelector('.head-small')).opacity === '1';
}

/** Läuft im Browser, gescrollt: Die Leiste steht oben fest, ist durchscheinend, zeigt den kleinen Titel und keine harte Linie. */
function measureScrolled() {
  const problems = [];
  const head = document.querySelector('tk-page-head');
  const bar = head.querySelector('.head-bar');
  const surface = getComputedStyle(bar, '::before');
  const title = head.querySelector('.head-small');
  if (Math.round(bar.getBoundingClientRect().top) !== 0) problems.push('Kopfzeile bleibt nicht oben');
  if (surface.opacity !== '1') problems.push('Kopfzeile ohne Fläche');
  if (!surface.backdropFilter.includes('blur')) problems.push('Kopfzeile ohne Unschärfe');
  if (surface.borderBottomWidth !== '0px') problems.push('Kopfzeile mit harter Linie');
  if (getComputedStyle(title).opacity !== '1' || title.getBoundingClientRect().width < 24) problems.push('kleiner Titel nicht sichtbar');
  const tabs = document.querySelector('tk-tab-bar');
  if (tabs && !getComputedStyle(tabs).backdropFilter.includes('blur')) problems.push('Tab-Leiste ohne Unschärfe');
  return problems;
}

/**
 * Läuft im Browser. Kontrast der Leisten im ungünstigsten Fall: Unter der durchscheinenden Fläche liegt reines Schwarz, Weiß
 * oder eine reine Farbe. Schrift braucht 4,5:1, das Zeichen der Speicher-Anzeige 3:1.
 */
function measureContrast() {
  const parse = (color) => {
    const values = color.match(/[\d.]+/g).map(Number);
    const scale = color.startsWith('rgb') ? 255 : 1;
    return { rgb: values.slice(0, 3).map((value) => value / scale), alpha: values[3] ?? 1 };
  };
  const luminance = (rgb) => rgb.map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)).reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i], 0);
  const ratio = (a, b) => (Math.max(luminance(a), luminance(b)) + 0.05) / (Math.min(luminance(a), luminance(b)) + 0.05);
  const under = Array.from({ length: 8 }, (_, i) => [i & 1, (i >> 1) & 1, (i >> 2) & 1]);
  const problems = [];
  const check = (surface, el, min) => {
    const { rgb, alpha } = parse(surface);
    const front = parse(getComputedStyle(el).color).rgb;
    const worst = Math.min(...under.map((colour) => ratio(front, rgb.map((v, i) => v * alpha + colour[i] * (1 - alpha)))));
    if (worst < min) problems.push(`${el.className || el.tagName} „${el.textContent.trim()}“ nur ${worst.toFixed(2)}:1`);
  };
  const tabs = document.querySelector('tk-tab-bar');
  const bar = document.querySelector('.head-bar');
  for (const tab of tabs.querySelectorAll('a, button')) check(getComputedStyle(tabs).backgroundColor, tab, 4.5);
  for (const el of bar.querySelectorAll('.back, .head-small, .create, .sync .text')) check(getComputedStyle(bar, '::before').backgroundColor, el, 4.5);
  for (const el of bar.querySelectorAll('.sync > tk-icon')) check(getComputedStyle(bar, '::before').backgroundColor, el, 3);
  return problems;
}

export async function checkPages(env) {
  const failures = [];
  // Je Handy zwei Seiten nebeneinander, sonst dauert es doppelt so lange.
  const jobs = PHONES.flatMap((phone) => [0, 1].map((part) => [phone, Object.entries(PARENTS).filter((_, i) => i % 2 === part)]));
  await Promise.all(jobs.map(async ([phone, routes]) => {
    const { page } = await openPhone(env, phone);
    for (const [route, parent] of routes) {
      await open(page, env.base + route);
      const problems = await page.evaluate(measureTop, { insets: phone.insets, parent });
      await page.evaluate(() => scrollTo(0, 1e6));
      await page.waitForTimeout(100);
      const scrolled = await page.evaluate(() => scrollY > 150);
      // Bis die Leiste fertig eingeblendet ist; bleibt sie aus, meldet measureScrolled genau, was fehlt.
      if (scrolled) await page.waitForFunction(barShown, null, { timeout: 3000 }).catch(() => undefined);
      if (scrolled) problems.push(...await page.evaluate(measureScrolled));
      problems.push(...await page.evaluate(measureEnd, phone.insets.bottom));
      if (problems.length) failures.push(`${phone.name} ${route}: ${problems.join('; ')}`);
    }
  }));
  return failures;
}

/** Wege: Herkunft im Namen, zurück an die alte Stelle, aktiver Tab nach oben, Tastatur nicht unter den Leisten. */
export async function checkWays(env) {
  const failures = [];
  const { page } = await openPhone(env, { ...PHONES[1], name: 'Wege' });
  const label = () => page.locator('.back').textContent().then((text) => text.trim());
  const expect = (ok, what) => { if (!ok) failures.push(what); };
  await open(page, `${env.base}/kader`);
  await page.evaluate(() => scrollTo(0, 400));
  await page.waitForTimeout(200);
  await page.locator('app-squad .player-row').filter({ visible: true }).nth(6).click();
  await page.waitForURL('**/profile/**');
  expect(await label() === 'Kader', `Profil aus dem Kader: „${await label()}“`);
  // Am Profil mit den Pfeilen im Kopf zum nächsten Spieler (SCRUM-326): Die Herkunft bleibt.
  const player = await page.locator('.hero-title').textContent();
  await page.locator('tk-profile-hero .next').click();
  await page.waitForFunction((before) => document.querySelector('.hero-title').textContent !== before, player);
  expect(await label() === 'Kader', `nach Spielerwechsel: „${await label()}“`);
  await page.locator('.back').click();
  await page.waitForURL('**/kader');
  await page.waitForTimeout(400);
  const y = await page.evaluate(() => scrollY);
  expect(Math.abs(y - 400) < 60, `Zurück zum Kader an Stelle ${y} statt 400`);
  await page.locator('tk-tab-bar a').filter({ hasText: 'Kader' }).click();
  await page.waitForFunction(() => scrollY === 0, null, { timeout: 5000 }).catch(() => failures.push('Tipp auf den aktiven Tab scrollt nicht nach oben'));
  // „Mehr“ → Planung: „Zurück“ führt wieder zu „Mehr“ (SCRUM-318).
  await page.locator('tk-tab-bar a', { hasText: 'Mehr' }).click();
  await page.locator('app-more a', { hasText: 'Planung' }).click();
  await page.waitForURL('**/planung');
  expect(await label() === 'Mehr', `Planung aus „Mehr“: „${await label()}“`);
  // Auf jedem Hauptbereich: Suche mit einem Tipp (Lupe, auf „Mehr“ das Suchfeld), Tab markiert.
  for (const [route, tab] of [['/start', 'Heute'], ['/events', 'Termine'], ['/kader', 'Kader'], ['/teamanalyse', 'Analyse']]) {
    await open(page, env.base + route);
    const marked = await page.locator('tk-tab-bar a.active').allTextContents();
    expect(marked.length === 1 && marked[0].trim() === tab, `${route}: markiert „${marked}“`);
    await page.locator('.head-bar .find').click();
    await page.waitForURL('**/suche');
    expect(await page.locator('app-search input').evaluate((el) => new Promise((done) => setTimeout(() => done(el === document.activeElement), 100))), `${route}: Suchfeld nach der Lupe nicht aktiv`);
    expect(await label() === tab, `Suche von ${route}: „${await label()}“`);
  }
  await open(page, `${env.base}/mehr`);
  await page.locator('app-more input[type="search"]').tap();
  await page.keyboard.type('export');
  await page.locator('app-more a.hit').first().click();
  await page.waitForURL('**/export');
  // Direkt geöffnet: Zurück ersetzt den Eintrag durch die übergeordnete Seite.
  await open(page, `${env.base}/events/e1`);
  await page.locator('.back').click();
  await page.waitForURL('**/events');
  // Tastatur: Was den Fokus hat, liegt nicht unter Kopfzeile oder Tab-Leiste.
  await open(page, `${env.base}/kader`);
  for (let i = 0; i < 24; i++) {
    await page.keyboard.press('Tab');
    const hidden = await page.evaluate(() => {
      const el = document.activeElement;
      if (!el || el === document.body || el.closest('.head-bar, tk-tab-bar, tk-fab')) return '';
      const r = el.getBoundingClientRect();
      return r.top < document.querySelector('.head-bar').getBoundingClientRect().bottom - 1 || r.bottom > document.querySelector('tk-tab-bar').getBoundingClientRect().top + 1 ? `${el.tagName} „${el.textContent.trim().slice(0, 30)}“` : '';
    });
    if (hidden) failures.push(`Fokus unter einer Leiste: ${hidden}`);
  }
  return failures;
}

/** Zustände: Speicher-Anzeige, Versionshinweis, „Transparenz reduzieren“, Computer. */
export async function checkStates(env) {
  const failures = [];
  const expect = (ok, what) => { if (!ok) failures.push(what); };
  // Handys nebeneinander: Jede Prüfung hat ihre eigene Seite.
  const phones = Promise.all([PHONES[0], { ...PHONES[0], name: '320 Schrift 200 %', font: 32 }, { ...PHONES[1], name: '390 Zustände' }, { ...PHONES[1], name: '390 Schrift 200 %', font: 32 }].map(async (phone) => {
    const { page } = await openPhone(env, phone);
    for (const [state, short, note] of [['syncing', 'Speichert …', ''], ['offline', 'Offline', 'Offline – Änderungen werden erst gespeichert'], ['error', 'Nicht gespeichert', 'Testspieler konnte nicht gespeichert werden.'], ['load', 'Laden fehlgeschlagen', 'Der Kader konnte nicht geladen werden.']]) {
      for (const route of ['/kader', '/planung', '/ansicht?as=player']) {
        await open(page, `${env.base}${route}${route.includes('?') ? '&' : '?'}sync=${state}`, `.head-bar .sync[data-state="${state === 'load' ? 'error' : state}"]`);
        const seen = await page.evaluate(() => {
          const text = document.querySelector('.sync .text');
          const title = document.querySelector('main h1');
          const range = document.createRange();
          range.selectNodeContents(title);
          const r = text.getBoundingClientRect();
          // „Zurück“, Anzeige und Aktionen nebeneinander, nichts übereinander oder außerhalb des Bildschirms.
          const parts = [...document.querySelectorAll('.head-bar > .back, .head-tools > *')].map((el) => el.getBoundingClientRect());
          return {
            row: parts.every((part, i) => part.left >= (parts[i - 1]?.right ?? 0) - 0.5 && part.right <= innerWidth + 0.5),
            // Kein Wort in der Mitte getrennt: höchstens so viele Zeilen wie Wörter.
            words: text.getClientRects().length && Math.round(r.height / parseFloat(getComputedStyle(text).lineHeight)) <= text.textContent.trim().split(/\s+/).length,
            short: text.textContent.trim(), full: text.scrollWidth <= text.clientWidth + 1 && r.right <= innerWidth && r.top >= 0 && r.bottom <= document.querySelector('.head-bar').getBoundingClientRect().bottom,
            note: document.querySelector('.head-note')?.textContent ?? '',
            overlap: [...range.getClientRects()].some((t) => t.left < r.right && t.right > r.left && t.top < r.bottom - 4 && t.bottom > r.top + 4),
          };
        });
        // Neben „+“ und Lupe bleibt am ganz schmalen Handy von „Speichert …“ nur das Zeichen (Vorleseprogramme hören den Satz).
        if (state === 'syncing' && route === '/kader' && !(await page.locator('.head-bar .sync .text').isVisible())) {
          expect(seen.row && await page.locator('.head-bar .sync > tk-icon').isVisible(), `${phone.name} ${route}: weder Text noch Zeichen beim Speichern`);
          continue;
        }
        expect(seen.short === short && seen.row && seen.words && seen.full && !seen.overlap && seen.note.includes(note) && !!seen.note === !!note, `${phone.name} ${route} ${state}: ${JSON.stringify(seen)}`);
      }
    }
    for (const route of ['/kader', '/einstellungen', '/ansicht?as=player']) {
      await open(page, `${env.base}${route}${route.includes('?') ? '&' : '?'}update=ready`);
      await page.waitForSelector('app-root > .update');
      const overlap = await page.evaluate(() => {
        const n = document.querySelector('app-root > .update').getBoundingClientRect();
        return ['tk-tab-bar', '.fab', '.head-bar'].filter((selector) => {
          const r = document.querySelector(selector)?.getBoundingClientRect();
          return r && r.left < n.right && r.right > n.left && r.top < n.bottom && r.bottom > n.top;
        });
      });
      expect(!overlap.length, `${phone.name} ${route}: Versionshinweis liegt auf ${overlap}`);
      const wide = await page.evaluate(() => [...document.querySelectorAll('tk-tab-bar :is(a, button)')].some((tab) => tab.querySelector('.pill').getBoundingClientRect().width > tab.getBoundingClientRect().width + 0.5));
      expect(!wide, `${phone.name} ${route}: Markierung breiter als ihr Tab`);
      await page.evaluate(() => scrollTo(0, 1e6));
      await page.waitForTimeout(200);
      failures.push(...(await page.evaluate(measureEnd, phone.insets.bottom)).map((problem) => `${phone.name} ${route} mit Versionshinweis: ${problem}`));
    }
  }));
  // Hauptbereiche mit Lupe: Meldung und großer Titel liegen in einer Zeile und dürfen sich nie berühren (SCRUM-318).
  const titles = Promise.all([320, 360, 390, 430].map(async (width) => {
    const { page } = await openPhone(env, { ...PHONES[1], name: `Titel ${width}`, width });
    for (const route of ['/start', '/events', '/kader', '/teamanalyse']) for (const state of ['syncing', 'offline', 'error', 'load']) {
      await open(page, `${env.base}${route}?sync=${state}`, `.sync[data-state="${state === 'load' ? 'error' : state}"]`);
      const hit = await page.evaluate(() => {
        const range = document.createRange();
        range.selectNodeContents(document.querySelector('main h1'));
        const s = document.querySelector('.head-bar .sync').getBoundingClientRect();
        return [...range.getClientRects()].some((t) => t.left < s.right && t.right > s.left && t.top < s.bottom - 4 && t.bottom > s.top + 4);
      });
      expect(!hit, `${width} ${route} ${state}: Meldung liegt auf dem Titel`);
    }
  }));
  // Schrift auf den durchscheinenden Leisten: 4,5:1, egal was darunter durchläuft.
  const contrast = Promise.all(['light', 'dark'].map(async (colorScheme) => {
    const { page } = await openPhone(env, { ...PHONES[1], name: `Kontrast ${colorScheme}`, colorScheme });
    for (const state of ['', 'syncing', 'offline', 'error']) {
      await open(page, `${env.base}/planung${state && `?sync=${state}`}`, state ? '.sync .text' : '.sync > tk-icon');
      failures.push(...(await page.evaluate(measureContrast)).map((problem) => `${colorScheme} ${state || 'gespeichert'}: ${problem}`));
    }
  }));
  await Promise.all([phones, titles, contrast]);

  const { page: solid } = await openPhone(env, { ...PHONES[0], name: 'deckend', features: [{ name: 'prefers-reduced-transparency', value: 'reduce' }] });
  await open(solid, `${env.base}/kader`);
  await solid.evaluate(() => scrollTo(0, 400));
  await solid.waitForTimeout(250);
  const surfaces = await solid.evaluate(() => [getComputedStyle(document.querySelector('.head-bar'), '::before'), getComputedStyle(document.querySelector('tk-tab-bar'))].map((style) => [style.backgroundColor, style.backdropFilter]));
  for (const [color, filter] of surfaces) expect(/^rgb\(/.test(color) && filter === 'none', `Transparenz reduzieren: ${color} ${filter}`);

  // Am Computer bleibt es bei der Seitenleiste: keine festen Leisten, „Zurück“ nur beim Event wie bisher.
  const desk = await env.browser.newContext({ viewport: { width: 1440, height: 900 }, serviceWorkers: 'block' });
  env.cleanup.add('Computer', () => desk.close());
  const page = await env.openPage(desk);
  for (const [route, back] of [['/start', false], ['/planung', false], ['/profile/p1', false], ['/events/e1', true]]) {
    await open(page, env.base + route);
    const seen = await page.evaluate(() => ({
      sidebar: !!document.querySelector('tk-sidebar'), tabs: !!document.querySelector('tk-tab-bar'), bar: getComputedStyle(document.querySelector('.head-bar')).display,
      small: document.querySelector('.head-small').getBoundingClientRect().height, back: !!document.querySelector('.back')?.getBoundingClientRect().height,
    }));
    expect(seen.sidebar && !seen.tabs && seen.bar === 'contents' && seen.small === 0 && seen.back === back, `Computer ${route}: ${JSON.stringify(seen)}`);
  }
  return failures;
}

/**
 * Spieler- und Eltern-Ansicht im echten Browser (SCRUM-328): fünf Tabs mit eigener Adresse, höchstens 2,5 Bildschirme lang,
 * nichts ragt über den Rand (auch aufgeklappt und bei großer Schrift), alles antippbar, Zurück und Neuladen bleiben im Tab.
 * Aufgerufen aus responsive.test.mjs; liefert gefundene Probleme als Text.
 */
/* global document, NodeFilter, localStorage */

export const MEMBER_TABS = [['', 'Heute'], ['/termine', 'Termine'], ['/wissen', 'Wissen'], ['/rangliste', 'Rangliste'], ['/ich', 'Ich']];
/** Höchstens 2,5 Handy-Bildschirme (390 × 844) je Tab mit Beispieldaten. */
const MAX_HEIGHT = 844 * 2.5;
/** Spieler mit und ohne freigegebene Noten, mit E-Mail, und Eltern mit zwei Kindern (je Kind ein Team). */
const PEOPLE = ['as=player&noten=frei', 'as=player', 'as=player-email', 'as=parent&noten=frei'];
/** iPhone, damit auch die Zeile „Auf den Startbildschirm“ da ist. */
const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';

async function openContext({ browser, cleanup, openPage }, { width, height = 844, font, dark }) {
  const mobile = width < 720;
  const context = await browser.newContext({ viewport: { width, height }, isMobile: mobile, hasTouch: mobile, colorScheme: dark ? 'dark' : 'light', serviceWorkers: 'block', ...(mobile ? { userAgent: IPHONE } : {}) });
  cleanup.add(`Spieler-Tabs ${width}px`, () => context.close());
  // Eltern haben zwei Teams: Das erste ist gemerkt, sonst käme bei jedem Aufruf erst die Teamauswahl.
  await context.addInitScript(() => localStorage.getItem('teamkompass.lastTeam') ?? localStorage.setItem('teamkompass.lastTeam', 'U14'));
  const page = await openPage(context);
  if (font) await (await context.newCDPSession(page)).send('Page.setFontSizes', { fontSizes: { standard: font, fixed: 13 } });
  return { context, page };
}

async function settle(page) {
  await page.waitForSelector('app-member-view tk-page-head');
  await page.locator('#tk-splash').waitFor({ state: 'detached' });
  await page.waitForTimeout(400);
}

/** Läuft im Browser: Die fünf Namen in der Leiste sind ganz zu lesen, keiner bricht um, der richtige ist markiert. */
function readBar(label) {
  const problems = [];
  const links = [...document.querySelectorAll('tk-tab-bar a, tk-sidebar ul.main a')];
  const names = links.map((link) => link.textContent.trim());
  if (names.join() !== 'Heute,Termine,Wissen,Rangliste,Ich') problems.push(`Leiste zeigt ${names.join(', ')}`);
  const active = links.filter((link) => link.getAttribute('aria-current') === 'page').map((link) => link.textContent.trim());
  if (active.join() !== label) problems.push(`markiert ist „${active}“ statt „${label}“`);
  for (const link of links) {
    const box = link.getBoundingClientRect();
    const walker = document.createTreeWalker(link, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      if (!node.data.trim()) continue;
      const range = document.createRange();
      range.selectNodeContents(node);
      const rects = [...range.getClientRects()].filter((rect) => rect.width > 0.5);
      if (rects.length > 1) problems.push(`„${node.data.trim()}“ bricht in der Leiste um`);
      if (rects.some((rect) => rect.left < box.left - 0.5 || rect.right > box.right + 0.5)) problems.push(`„${node.data.trim()}“ ragt aus seinem Tab`);
    }
  }
  return problems;
}

/**
 * Läuft im Browser: Tippflächen unter 44 px. Eine Auswahl ist mit ihrer ganzen Beschriftung antippbar; die Kästchen
 * 0–10 und 1–7 teilen sich eine Zeile und sind deshalb schmaler, bei ihnen zählt nur die Höhe.
 */
function smallTargets(scope) {
  const small = [];
  let count = 0;
  for (const el of document.querySelectorAll(`:is(${scope}) :is(button, a, input, select, textarea)`)) {
    if (!el.checkVisibility({ visibilityProperty: true }) || el.closest('dialog:not([open]), .tk-sr-only')) continue;
    count++;
    const target = /^(radio|checkbox)$/.test(el.type) ? el.closest('label') ?? el : el;
    const { width, height } = target.getBoundingClientRect();
    if (width < 43.9 && !el.closest('tk-scale') || height < 43.9) small.push(`„${(el.getAttribute('aria-label') ?? (target.textContent || el.name)).trim().slice(0, 40)}“ ${el.tagName.toLowerCase()} ${width.toFixed(1)}×${height.toFixed(1)}`);
  }
  return { small, count };
}

/** Läuft im Browser: Kennzahl-Kacheln unter „Ich“ – ganz zu lesen, und am normalen Handy nie eine allein in voller Breite (SCRUM-558). */
function readFigures() {
  const group = document.querySelector('[data-testid="figures"]');
  if (!group?.checkVisibility()) return [];
  const large = document.documentElement.hasAttribute('data-large-text');
  const tiles = [...group.querySelectorAll('tk-stat')];
  if (tiles.length < 4) return [`nur ${tiles.length} Kennzahlen`];
  return tiles.flatMap((tile) => {
    const name = tile.textContent.trim();
    const problems = [...tile.children].filter((el) => el.scrollWidth > el.clientWidth + 1).map(() => `Kennzahl „${name}“ ist abgeschnitten`);
    if (!large && tile.getBoundingClientRect().width > group.getBoundingClientRect().width * 0.6) problems.push(`Kennzahl „${name}“ steht allein in voller Breite`);
    return problems;
  });
}

/** Läuft im Browser: klappt im offenen Tab alles auf, auch was erst dadurch erscheint. */
export async function openFolds() {
  for (let round = 0; round < 4; round++) {
    for (const toggle of document.querySelectorAll('app-member-view tk-disclosure > .toggle[aria-expanded="false"]')) if (toggle.checkVisibility()) toggle.click();
    await new Promise((done) => setTimeout(done, 120));
  }
}

export async function checkMemberTabs(env, measure, design) {
  const problems = [];
  const sizes = [{ width: 390 }, { width: 390, dark: true }, { width: 360 }, { width: 320 }, { width: 390, font: 32 }, { width: 320, font: 32 }, { width: 1280, height: 900 }];
  await Promise.all(sizes.map(async (size) => {
    const { context, page } = await openContext(env, size);
    const mobile = size.width < 720;
    for (const person of size.width === 390 && !size.font && !size.dark ? PEOPLE : [PEOPLE[0], PEOPLE[3]]) {
      for (const [path, label] of MEMBER_TABS) {
        const where = `${size.width}px${size.font ? ' Schrift 200 %' : ''}${size.dark ? ' dunkel' : ''} ${person} ${label}`;
        const add = (list) => problems.push(...list.map((text) => `${where}: ${text}`));
        await page.goto(`${env.base}/ansicht${path}?${person}`);
        await settle(page);
        add(await page.evaluate(readBar, label));
        add(await page.evaluate(readFigures));
        if (size.width === 390 && !size.font) {
          const height = await page.evaluate(() => document.documentElement.scrollHeight);
          if (height > MAX_HEIGHT) add([`${height} px lang, höchstens ${MAX_HEIGHT}`]);
        }
        const look = async (state) => {
          add((await page.evaluate(measure)).map((text) => state + text));
          add((await design(page, size.font ? ['schrift', 'text'] : ['schrift', 'ziffern', 'kontrast', 'flaechen', 'text'])).map((text) => state + text));
          if (!mobile) return;
          const { small, count } = await page.evaluate(smallTargets, 'app-member-view, tk-tab-bar');
          if (count < 6) add([`${state}nur ${count} Bedienelemente gefunden`]);
          add(small.map((text) => `${state}Tippfläche unter 44 px: ${text}`));
        };
        await look('');
        await page.evaluate(openFolds);
        await page.waitForTimeout(200);
        await look('aufgeklappt: ');
      }
    }
    await context.close();
  }));
  return problems;
}

/** Wege: Leiste, Zurück, Neuladen, Hinweiszeilen, alte Adressen, angefangene Eingaben, Kind wechseln. */
export async function checkMemberTabWays(env) {
  const problems = [];
  const check = (ok, what) => { if (!ok) problems.push(what); };
  for (const size of [{ width: 390 }, { width: 1280, height: 900 }]) {
    const { context, page } = await openContext(env, size);
    const where = `${size.width}px`;
    const link = (label) => page.locator('tk-tab-bar a, tk-sidebar ul.main a').filter({ hasText: label });
    const now = () => page.evaluate(() => ({ path: location.pathname, tabs: [...document.querySelectorAll('[data-tab]')].filter((tab) => tab.checkVisibility()).map((tab) => tab.dataset.tab).join() }));
    const at = async (path, tab, what) => {
      await page.waitForFunction((want) => location.pathname === want, path).catch(() => undefined);
      await page.waitForTimeout(350);
      const seen = await now();
      check(seen.path === path && seen.tabs === tab, `${where} ${what}: ${seen.path} zeigt „${seen.tabs}“ statt ${path} „${tab}“`);
    };
    await page.goto(`${env.base}/?as=player&noten=frei`);
    await settle(page);
    await at('/ansicht', 'heute', 'nach der Anmeldung');
    const reason = page.locator('[data-tab="heute"] input[name="reason"]').first();
    await reason.fill('Klassenfahrt');
    for (const [path, label] of MEMBER_TABS.slice(1)) {
      await link(label).click();
      await at(`/ansicht${path}`, label.toLowerCase(), `Tipp auf „${label}“`);
      check(await page.evaluate(() => scrollY) === 0, `${where}: „${label}“ beginnt nicht oben`);
      await page.evaluate(() => scrollTo(0, 300));
    }
    await page.goBack();
    await at('/ansicht/rangliste', 'rangliste', 'Zurück');
    await page.goBack();
    await at('/ansicht/wissen', 'wissen', 'zweimal Zurück');
    await page.goForward();
    await at('/ansicht/rangliste', 'rangliste', 'Vor');
    await link('Heute').click();
    check(await reason.inputValue() === 'Klassenfahrt', `${where}: angefangener Grund ist nach dem Tab-Wechsel weg`);
    await page.goto(`${env.base}/ansicht/wissen?as=player`);
    await settle(page);
    await page.reload();
    await settle(page);
    await at('/ansicht/wissen', 'wissen', 'Neuladen');
    // Alte Adressen: Sprungmarken der langen Seite.
    await page.goto(`${env.base}/ansicht?as=player#bereich-entwicklung`);
    await settle(page);
    await at('/ansicht/ich', 'ich', 'alte Sprungmarke „Entwicklung“');
    // Offenes Blatt und Zurück: Die Seite darunter bleibt bedienbar.
    await page.goto(`${env.base}/ansicht?as=player`);
    await settle(page);
    await link('Ich').click();
    await page.locator('.release-note tk-info > button').click();
    await page.locator('dialog[open]').waitFor();
    await page.goBack();
    await at('/ansicht', 'heute', 'Zurück bei offenem Blatt');
    check(await page.locator('dialog[open]').count() === 0, `${where}: Blatt bleibt unsichtbar offen`);
    await link('Termine').click();
    await at('/ansicht/termine', 'termine', 'nach dem Schließen');
    if (size.width === 390) {
      for (const [hint, target] of [['hint-email', '#zugang'], ['hint-install', '#startbildschirm']]) {
        await page.goto(`${env.base}/ansicht?as=player`);
        await settle(page);
        await page.locator(`[data-testid="${hint}"]`).click();
        await at('/ansicht/ich', 'ich', hint);
        await page.waitForTimeout(600);
        const box = await page.locator(target).evaluate((el) => ({ top: el.getBoundingClientRect().top, head: document.querySelector('.head-bar').getBoundingClientRect().bottom, height: innerHeight }));
        check(box.top >= box.head - 1 && box.top < box.height * 0.7, `${hint}: Ziel bei ${Math.round(box.top)} px, Kopfzeile endet bei ${Math.round(box.head)}`);
      }
      check(await page.locator('#startbildschirm .toggle').getAttribute('aria-expanded') === 'true', 'Anleitung für den Startbildschirm nicht aufgeklappt');
    }
    // Eltern mit zwei Kindern: im Kopf wechseln, die Auswahl bleibt in jedem Tab und nach dem Neuladen.
    await page.goto(`${env.base}/ansicht?as=parent`);
    await settle(page);
    const child = () => page.locator('tk-page-head').textContent();
    check((await child()).includes('Jonas Keller'), `${where}: erstes Kind fehlt im Kopf`);
    await page.locator('tk-page-head a[href="/team-waehlen"]').click();
    await page.locator('button.item').nth(1).click();
    await page.waitForURL('**/ansicht');
    await settle(page);
    for (const [path, label] of MEMBER_TABS) {
      await link(label).click();
      await at(`/ansicht${path}`, label.toLowerCase(), `Eltern: ${label}`);
      check((await child()).includes('Elias Wagner'), `${where}: „${label}“ zeigt nicht das gewählte Kind`);
      check(await page.locator('tk-page-head a[href="/team-waehlen"]').isVisible(), `${where}: „${label}“ ohne „Team wechseln“`);
    }
    await page.goto(`${env.base}/ansicht/ich?as=parent`);
    await settle(page);
    check((await child()).includes('Elias Wagner'), `${where}: nach dem Neuladen nicht mehr das gewählte Kind`);
    await context.close();
  }
  return problems;
}

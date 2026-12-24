/**
 * Spielerprofil im echten Browser (SCRUM-326): Länge jeder Ansicht, schmaler Kopf beim Scrollen, Pfeile, Sprungziele,
 * Tippflächen und große Schrift. Aufgerufen aus responsive.test.mjs; liefert gefundene Probleme als Text.
 */
import { readFileSync } from 'node:fs';
import { smallTargets } from './ui-checks.mjs';

/* global document, NodeFilter, scrollTo, scrollY, innerHeight, getComputedStyle, history, dispatchEvent, PopStateEvent */

/** Alle Ansichten aus dem Quelltext, damit eine neue nicht ungeprüft bleibt. */
const source = readFileSync(new URL('../angular/src/app/pages/profile/profile-areas.ts', import.meta.url), 'utf8');
export const PROFILE_VIEWS = [...source.slice(source.indexOf('export const PROFILE_VIEWS')).matchAll(/^ {2}(\w+): \{ label: /gm)].map((match) => match[1]);

/** Höchstens 2,5 Handy-Bildschirme (390 × 844) je Ansicht mit Beispieldaten. */
const MAX_HEIGHT = 844 * 2.5;

/**
 * Läuft im Browser (SCRUM-541): Knopfbeschriftungen liegen ganz in ihrer Fläche, Wörter brechen höchstens an einem
 * Trennzeichen aus dem Text um (nicht „Kor-ri-gie-ren“), jeder Knopf ist mindestens 44 px hoch.
 */
function measureButtons() {
  const problems = [];
  for (const button of document.querySelectorAll('.area-panel .tk-button')) {
    const box = button.getBoundingClientRect();
    if (!box.width || button.closest('dialog, tk-info, [hidden]')) continue;
    const label = button.textContent.trim().replaceAll('\u00ad', '');
    if (box.height < 43.5) problems.push(`Knopf „${label}“ nur ${Math.round(box.height)} px hoch`);
    const walker = document.createTreeWalker(button, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      if (node.parentElement.closest('.tk-sr-only')) continue;
      for (const word of node.data.matchAll(/[^\s\u00ad–-]+/g)) {
        const range = document.createRange();
        // Zeichen für Zeichen, je das letzte Rechteck: Nach `&shy;` zählt der Browser sonst den Trennstrich davor mit.
        const rects = [...word[0]].map((_, i) => {
          range.setStart(node, word.index + i);
          range.setEnd(node, word.index + i + 1);
          return [...range.getClientRects()].filter((r) => r.width > 0).at(-1);
        }).filter(Boolean);
        if (rects.some((r) => Math.abs(r.top - rects[0].top) > 2)) problems.push(`Knopf „${label}“: „${word[0]}“ wird zerteilt`);
        if (rects.some((r) => r.left < box.left - 0.5 || r.right > box.right + 0.5)) problems.push(`Knopf „${label}“: „${word[0]}“ ragt aus der Fläche`);
      }
    }
  }
  return problems;
}

async function openContext({ browser, cleanup, openPage }, { width, height = 844, font, dark }) {
  const mobile = width < 768;
  const context = await browser.newContext({ viewport: { width, height }, isMobile: mobile, hasTouch: mobile, colorScheme: dark ? 'dark' : 'light', serviceWorkers: 'block' });
  cleanup.add(`Profil ${width}px`, () => context.close());
  const page = await openPage(context);
  if (font) await (await context.newCDPSession(page)).send('Page.setFontSizes', { fontSizes: { standard: font, fixed: 13 } });
  return { context, page };
}

async function openView(page, base, view) {
  await page.goto(`${base}/profile/p1?bereich=${view}`);
  await page.waitForSelector(`.area-panel[data-view="${view}"]`);
  await page.locator('#tk-splash').waitFor({ state: 'detached' });
  await page.waitForTimeout(350);
}

/** Wechselt die Ansicht über die Adresse, ohne die App neu zu laden (spart je Ansicht über eine Sekunde). */
async function switchView(page, view) {
  await page.evaluate((next) => {
    history.pushState(null, '', `/profile/p1?bereich=${next}`);
    dispatchEvent(new PopStateEvent('popstate'));
  }, view);
  await page.waitForSelector(`.area-panel[data-view="${view}"]`);
  await page.waitForTimeout(200);
}

/**
 * Jede Ansicht: nichts ragt über den Rand, Texte ganz und gut lesbar, alles antippbar, am Handy höchstens 2,5 Bildschirme lang.
 * `design` misst die Grundwerte (Schriftgröße, Kontrast, abgeschnittene und überlappende Texte) wie auf allen anderen Seiten.
 */
export async function checkProfileViews(env, measure, design) {
  const problems = [];
  if (PROFILE_VIEWS.length !== 21) problems.push(`${PROFILE_VIEWS.length} Ansichten gefunden, erwartet 21`);
  for (const size of [{ width: 390 }, { width: 320 }, { width: 1280, height: 900 }, { width: 390, dark: true }, { width: 390, font: 32 }, { width: 320, font: 32 }]) {
    const { context, page } = await openContext(env, size);
    const where = `${size.width}px${size.font ? ' Schrift 200 %' : ''}${size.dark ? ' dunkel' : ''}`;
    await openView(page, env.base, 'uebersicht');
    for (const view of PROFILE_VIEWS) {
      await switchView(page, view);
      problems.push(...(await page.evaluate(measure)).map((text) => `${where} ${view}: ${text}`));
      problems.push(...(await design(page, size.font ? ['schrift', 'text'] : ['schrift', 'ziffern', 'kontrast', 'flaechen', 'text'])).map((text) => `${where} ${view}: ${text}`));
      if (size.width < 768) {
        problems.push(...(await page.evaluate(measureButtons)).map((text) => `${where} ${view}: ${text}`));
        const { small, count } = await page.evaluate(smallTargets, 'tk-profile-hero, .area-bar, .area-panel > .up, tk-view-rows, tk-record-rows');
        if (count < 5) problems.push(`${where} ${view}: nur ${count} Bedienelemente gefunden`);
        problems.push(...small.map((text) => `${where} ${view}: Tippfläche unter 44 px: ${text}`));
      }
      if (size.width === 390 && !size.font && !size.dark) {
        const height = await page.evaluate(() => document.documentElement.scrollHeight);
        if (height > MAX_HEIGHT) problems.push(`${view}: ${height} px lang, höchstens ${MAX_HEIGHT}`);
      }
    }
    await context.close();
  }
  return problems;
}

/** Schmaler Kopf, Spielerwechsel ohne Sprung in einen anderen Bereich, Sprung zur Einwilligung nicht unter einer Leiste. */
export async function checkProfileWays(env) {
  const problems = [];
  const check = (ok, what) => { if (!ok) problems.push(what); };
  for (const size of [{ width: 320, height: 568 }, { width: 390 }, { width: 390, font: 32 }, { width: 1280, height: 800 }]) {
    const { context, page } = await openContext(env, size);
    const where = `${size.width}px${size.font ? ' Schrift 200 %' : ''}`;
    const mobile = size.width < 768;
    const name = () => page.locator('.hero-title').textContent().then((text) => text.trim());
    await openView(page, env.base, 'belastung');
    const first = await name();

    await page.evaluate(() => scrollTo(0, 600));
    const slim = page.locator(mobile ? '.head-small' : '[data-testid="slim-head"]').filter({ hasText: first });
    await slim.waitFor({ timeout: 5000 }).catch(() => problems.push(`${where}: Name fehlt im schmalen Kopf`));
    await page.waitForTimeout(300);
    const bar = await page.evaluate(() => {
      const area = document.querySelector('.area-bar');
      const head = document.querySelector('.head-bar')?.getBoundingClientRect();
      const { top, bottom } = area.getBoundingClientRect();
      return { sticky: getComputedStyle(area).position, top, bottom, head: head?.height ? head.bottom : 0, window: innerHeight };
    });
    // Bei großer Schrift und auf niedrigen Bildschirmen läuft die Umschaltleiste mit, sonst bliebe kaum Platz zum Lesen.
    if (size.font || bar.window <= 640) check(bar.sticky === 'static', `${where}: Umschaltleiste bleibt trotz wenig Platz stehen`);
    else {
      check(bar.top >= (mobile ? bar.head : 0) - 1 && bar.top < bar.head + 40, `${where}: Umschaltleiste beim Scrollen bei ${bar.top}, Kopfzeile endet bei ${bar.head}`);
      check(bar.bottom < bar.window / 3, `${where}: schmaler Kopf ist ${bar.bottom} px hoch`);
    }

    await page.evaluate(() => scrollTo(0, 0));
    await page.locator('tk-profile-hero .next').click();
    await page.waitForFunction((before) => document.querySelector('.hero-title')?.textContent.trim() !== before, first);
    check(await page.locator('.area-panel').getAttribute('data-view') === 'belastung', `${where}: Bereich beim Spielerwechsel verloren`);
    await page.locator('tk-profile-hero .previous').click();
    await page.waitForFunction((before) => document.querySelector('.hero-title')?.textContent.trim() === before, first);

    // Link von außen, z. B. „Zum Profil → Einwilligung“.
    await page.goto(`${env.base}/profile/p1#einwilligung`);
    await page.waitForSelector('.area-panel[data-view="verwaltung"] #einwilligung');
    await page.locator('#tk-splash').waitFor({ state: 'detached' });
    await page.waitForTimeout(700);
    const target = await page.evaluate(() => {
      const area = document.querySelector('.area-bar');
      const covered = [document.querySelector('.head-bar'), getComputedStyle(area).position === 'sticky' ? area : null].map((el) => (el?.getBoundingClientRect().height ? el.getBoundingClientRect().bottom : 0));
      return { top: document.querySelector('#einwilligung').getBoundingClientRect().top, covered: Math.max(...covered), window: innerHeight, y: scrollY };
    });
    check(target.top >= target.covered - 1 && target.top < target.window * 0.75, `${where}: Einwilligung nach dem Sprung bei ${target.top}, Leisten bis ${target.covered}`);
    await context.close();
  }
  return problems;
}

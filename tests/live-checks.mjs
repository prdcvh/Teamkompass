// Browser-Prüfung des Live-Modus (SCRUM-324), aufgerufen aus responsive.test.mjs: am Handy (390 × 844) stehen 14 Spieler ohne
// Scrollen da, die Tasten sind groß genug, Namen und Zahlen kontrastreich, und die Leiste unten verdeckt keine Taste.
// Liefert Klartext-Befunde. Das Beispiel-Training e3 hat keine Anwesenheit erfasst: alle 14 sind da.

/* global document, window, getComputedStyle */

/** Läuft in der Seite: Karten, die ganz zwischen Bildschirmoberkante und Leiste unten liegen, und die kleinste Taste. */
function layout() {
  const rects = (selector) => [...document.querySelectorAll(selector)].map((el) => el.getBoundingClientRect());
  const dockTop = document.querySelector('.dock')?.getBoundingClientRect().top ?? 0;
  return {
    visible: rects('li.player').filter((r) => r.top >= 0 && r.bottom <= dockTop + 0.5).length,
    columns: new Set(rects('li.player').map((r) => Math.round(r.left))).size,
    pad: Math.min(...rects('.pad').flatMap((r) => [r.width, r.height])),
    scroll: document.documentElement.scrollHeight - window.innerHeight,
  };
}

/** Läuft in der Seite: Kontrast von Schrift zu Fläche für Namen und Zahlen. */
function contrasts() {
  const channels = (color) => {
    const rgb = color.match(/^rgba?\(([^)]+)\)/);
    if (rgb) return rgb[1].split(/[ ,/]+/).slice(0, 3).map((v) => Number(v) / 255);
    return color.match(/^color\(srgb ([^)]+)\)/)[1].split(/[ /]+/).slice(0, 3).map(Number);
  };
  const luminance = (color) => channels(color).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)).reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i], 0);
  const background = (el) => {
    for (let node = el; node; node = node.parentElement) {
      const color = getComputedStyle(node).backgroundColor;
      if (color !== 'rgba(0, 0, 0, 0)') return color;
    }
    return 'rgb(255, 255, 255)';
  };
  return ['.tile .name', 'li:not(.negative) .score', 'li.negative .score', '.pad.minus span', '.pad.plus span', '.undo'].map((selector) => {
    const el = document.querySelector(selector);
    if (!el) return { selector, ratio: 0 };
    const [low, high] = [luminance(getComputedStyle(el).color), luminance(background(el))].sort((a, b) => a - b);
    return { selector, ratio: (high + 0.05) / (low + 0.05) };
  });
}

export async function checkLive({ base, browser, cleanup, openPage }) {
  const problems = [];
  for (const colorScheme of ['light', 'dark']) {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, colorScheme, reducedMotion: 'reduce' });
    cleanup.add(`Context Live ${colorScheme}`, () => context.close());
    const page = await openPage(context);
    await page.goto(`${base}/events/e3/live`);
    await page.waitForSelector('li.player', { timeout: 15_000 });
    await page.locator('#tk-splash').waitFor({ state: 'detached' });
    const check = async (when) => {
      const found = await page.evaluate(layout);
      const where = `390 × 844 ${colorScheme}, ${when}`;
      if (found.columns !== 2) problems.push(`${where}: ${found.columns} Spalten statt 2`);
      if (found.visible !== 14) problems.push(`${where}: nur ${found.visible} von 14 Spielern ohne Scrollen`);
      if (found.pad < 56) problems.push(`${where}: Taste nur ${found.pad} px`);
      if (found.scroll > 0) problems.push(`${where}: Seite scrollt um ${found.scroll} px`);
      // SCRUM-484: Passt der Kader auf den Bildschirm, gibt es keine Suche.
      if (await page.locator('.find').count()) problems.push(`${where}: Suchknopf trotz kleinem Kader`);
    };
    await check('Start');
    await page.locator('li.player .minus').first().click();
    await page.locator('li.player .plus').last().click();
    await check('nach zwei Tipps');
    // Erst messen, wenn das Aufblinken der Karten vorbei ist.
    await page.waitForFunction(() => document.getAnimations().every((animation) => animation.playState !== 'running'));
    for (const { selector, ratio } of await page.evaluate(contrasts)) {
      if (ratio < 7) problems.push(`${colorScheme}: ${selector} nur ${ratio.toFixed(2)} : 1`);
    }
    await context.setOffline(true);
    await page.locator('li.player .plus').nth(1).click();
    await page.locator('.save.offline').waitFor();
    // Offline rückt der Hinweis oben etwas nach unten; alle 14 bleiben sichtbar.
    await check('offline');
    await context.close();
  }
  problems.push(...await checkSearch({ base, browser, cleanup, openPage }));
  problems.push(...await checkTeams({ base, browser, cleanup, openPage }));
  problems.push(...await checkDraw({ base, browser, cleanup, openPage }));
  return problems;
}

/** SCRUM-484: 25 Spieler – Suchen, tippen, Punkt: drei Bedienaktionen; der Treffer bleibt über der Handytastatur (≈ 340 px). */
async function checkSearch({ base, browser, cleanup, openPage }) {
  const problems = [];
  for (const [width, height, offline] of [[390, 844, false], [320, 568, false], [320, 568, true]]) {
    const where = `${width} × ${height}, 25 Spieler${offline ? ', offline' : ''}`;
    const context = await browser.newContext({ viewport: { width, height }, hasTouch: true, isMobile: true, reducedMotion: 'reduce' });
    cleanup.add(`Context Live-Suche ${width} ${offline}`, () => context.close());
    const page = await openPage(context);
    await page.goto(`${base}/events/e3/live?kader=25`);
    await page.locator('#tk-splash').waitFor({ state: 'detached' });
    if (offline) {
      await context.setOffline(true);
      await page.locator('.save.offline').waitFor(); // der längere Hinweis macht den Kopf höher
    }
    await page.locator('.find').click();
    const input = page.locator('.search input');
    if (!(await input.evaluate((el) => el === document.activeElement))) problems.push(`${where}: Suchfeld ohne Cursor`);
    const name = (await page.locator('li.player .name').last().textContent()).trim();
    await page.setViewportSize({ width, height: height - 340 }); // Tastatur offen
    await input.fill(name);
    await page.waitForTimeout(350); // wie ein Mensch: nicht im Doppeltipp-Fenster nach dem Öffnen
    const hit = await page.evaluate(() => ({
      pad: document.querySelector('li.player .plus').getBoundingClientRect(),
      head: document.querySelector('.bar').getBoundingClientRect().bottom,
      height: window.innerHeight,
      wide: document.documentElement.scrollWidth - document.documentElement.clientWidth,
    }));
    // Die Tastatur liegt über der Seite (auch über der Leiste unten): Es zählt nur, was vom Fenster übrig bleibt.
    if (hit.pad.bottom > hit.height) problems.push(`${where}: Treffer nicht über der Tastatur (${Math.round(hit.pad.bottom)} px)`);
    if (hit.pad.top < hit.head) problems.push(`${where}: Kopf verdeckt den Treffer (${Math.round(hit.head)} > ${Math.round(hit.pad.top)} px)`);
    if (hit.pad.width < 56 || hit.pad.height < 56) problems.push(`${where}: Taste ${hit.pad.width} × ${hit.pad.height} px`);
    if (hit.wide > 0) problems.push(`${where}: scrollt seitlich um ${hit.wide} px`);
    await page.locator('li.player .plus').first().click();
    await page.setViewportSize({ width, height });
    await page.locator('.undo').waitFor();
    await page.locator('.show-all').click();
    if ((await page.locator('li.player').count()) !== 25) problems.push(`${where}: „Alle anzeigen“ zeigt nicht alle`);
    await context.close();
  }
  return problems;
}

/** Läuft in der Seite: Maße der Teamkarten bzw. des offenen Blatts. */
function teamLayout() {
  const visible = (selector) => [...document.querySelectorAll(selector)].filter((el) => el.getClientRects().length > 0);
  const smallest = (selector) => Math.min(...visible(selector).flatMap((el) => [el.getBoundingClientRect().width, el.getBoundingClientRect().height]));
  const cut = visible('app-live-teams :is(h3, .members, .count, .who, .word, .pad, .tk-button)').filter((el) => el.scrollWidth > el.clientWidth + 1 && getComputedStyle(el).display !== 'inline');
  return {
    pad: smallest('.pad'),
    button: smallest('app-live-teams button'),
    wide: document.documentElement.scrollWidth - document.documentElement.clientWidth,
    cut: cut.map((el) => el.textContent.trim()),
    // Ein Name darf umbrechen, aber nicht Buchstabe für Buchstabe untereinander stehen.
    stacked: visible('app-live-teams h3').filter((el) => el.getBoundingClientRect().height > 4 * Number.parseFloat(getComputedStyle(el).fontSize)).length,
  };
}

/** SCRUM-561: zwei Teams anlegen, einem ganzen Team Punkte geben, zurücknehmen, alle Teams löschen – die Punkte bleiben. */
async function checkTeams({ base, browser, cleanup, openPage }) {
  const problems = [];
  for (const [width, height, font] of [[390, 844, 100], [320, 568, 100], [320, 568, 200], [1280, 800, 100]]) {
    const where = `Teams ${width} × ${height}, Schrift ${font} %`;
    const context = await browser.newContext({ viewport: { width, height }, hasTouch: true, isMobile: width < 1000, reducedMotion: 'reduce' });
    cleanup.add(`Context Live-Teams ${width}/${font}`, () => context.close());
    const page = await openPage(context);
    await page.goto(`${base}/events/e3/live`);
    await page.waitForSelector('li.player', { timeout: 15_000 });
    await page.locator('#tk-splash').waitFor({ state: 'detached' });
    if (font !== 100) {
      await page.evaluate((size) => { document.documentElement.style.fontSize = `${size}%`; window.dispatchEvent(new Event('resize')); }, font);
      await page.locator('html[data-large-text]').waitFor();
    }
    const settle = () => page.waitForTimeout(350); // wie ein Mensch: nicht im Doppeltipp-Fenster
    const measure = async (when) => {
      const found = await page.evaluate(teamLayout);
      if (found.pad < 56) problems.push(`${where}, ${when}: Taste nur ${found.pad} px`);
      if (found.button < 44) problems.push(`${where}, ${when}: Knopf nur ${found.button} px`);
      if (found.wide > 0) problems.push(`${where}, ${when}: scrollt seitlich um ${found.wide} px`);
      if (found.cut.length > 0) problems.push(`${where}, ${when}: abgeschnitten: ${found.cut.join(' | ')}`);
      if (found.stacked > 0) problems.push(`${where}, ${when}: Teamname steht senkrecht`);
    };
    const create = async (picks) => {
      await page.getByRole('button', { name: 'Team anlegen' }).click();
      for (const index of picks) await page.locator('.pick').nth(index).click();
      await measure('Blatt');
      await page.getByRole('button', { name: 'Fertig' }).click();
      await page.locator('.team-form').waitFor({ state: 'detached' });
      await settle();
    };
    await page.getByRole('radio', { name: 'Teams' }).click();
    await create([0, 1, 2]);
    await create([2, 3]); // der dritte Spieler wechselt das Team
    await measure('Karten');
    const counts = await page.locator('li.team .count').allTextContents();
    if (counts.join() !== '2 Spieler,2 Spieler') problems.push(`${where}: Einteilung ${counts.join()}`);
    await page.locator('li.team .plus').first().click();
    await settle();
    await page.locator('li.team .plus').last().click();
    await settle();
    const undo = (await page.locator('.undo').textContent()).trim();
    if (undo !== '+1 Team Blau (2 Spieler) – Rückgängig') problems.push(`${where}: „${undo}“`);
    await page.locator('.undo').click();
    await settle();
    await page.getByRole('button', { name: 'Alle Teams löschen' }).click();
    await page.locator('dialog[open] .confirm-actions button').last().click();
    await page.locator('li.team').first().waitFor({ state: 'detached' });
    await settle();
    await page.getByRole('radio', { name: 'Spieler' }).click();
    await page.waitForSelector('li.player');
    const scores = (await page.locator('li.player .score').allTextContents()).map((text) => text.trim()).slice(0, 5).join();
    if (scores !== '1,1,0,0,0') problems.push(`${where}: Punkte ${scores} statt 1,1,0,0,0`);
    await context.close();
  }
  return problems;
}

/** SCRUM-563: auslosen – Vorschau mit 4 Teams und 14 Spielern, neu losen, übernehmen; beim zweiten Mal mit Ersetzen-Hinweis. */
async function checkDraw({ base, browser, cleanup, openPage }) {
  const problems = [];
  for (const [width, height, font, colorScheme] of [[390, 844, 100, 'light'], [320, 568, 100, 'dark'], [320, 568, 200, 'light'], [1280, 800, 100, 'dark']]) {
    const where = `Auslosen ${width} × ${height}, Schrift ${font} %, ${colorScheme}`;
    const context = await browser.newContext({ viewport: { width, height }, hasTouch: true, isMobile: width < 1000, colorScheme, reducedMotion: 'reduce' });
    cleanup.add(`Context Live-Losen ${width}/${font}`, () => context.close());
    const page = await openPage(context);
    await page.goto(`${base}/events/e3/live`);
    await page.waitForSelector('li.player', { timeout: 15_000 });
    await page.locator('#tk-splash').waitFor({ state: 'detached' });
    if (font !== 100) {
      await page.evaluate((size) => { document.documentElement.style.fontSize = `${size}%`; window.dispatchEvent(new Event('resize')); }, font);
      await page.locator('html[data-large-text]').waitFor();
    }
    const settle = () => page.waitForTimeout(350); // wie ein Mensch: nicht im Doppeltipp-Fenster
    const open = async () => {
      await page.getByRole('button', { name: 'Teams auslosen' }).click();
      await page.locator('.draw-teams').waitFor();
      await settle();
    };
    const apply = async () => {
      await page.getByRole('button', { name: 'Übernehmen' }).click();
      await page.locator('.draw-teams').waitFor({ state: 'detached' });
      await settle();
    };
    await page.getByRole('radio', { name: 'Teams' }).click();
    await open();
    await page.locator('dialog[open]').getByRole('radio', { name: '4' }).click();
    await page.getByRole('button', { name: 'Neu losen' }).click();
    await settle();
    const found = await page.evaluate(() => ({
      wide: Math.max(...[document.documentElement, document.querySelector('dialog[open] .panel')].map((el) => el.scrollWidth - el.clientWidth)),
      button: Math.min(...[...document.querySelectorAll('dialog[open] .confirm-actions button, dialog[open] tk-segmented button')].flatMap((el) => [el.offsetWidth, el.offsetHeight])),
      sizes: [...document.querySelectorAll('.draw-teams .members')].map((el) => el.textContent.split(',').length),
    }));
    if (found.wide > 0) problems.push(`${where}: scrollt seitlich um ${found.wide} px`);
    if (found.button < 44) problems.push(`${where}: Knopf nur ${found.button} px`);
    if (found.sizes.join() !== '4,4,3,3') problems.push(`${where}: Verteilung ${found.sizes.join()}`);
    await apply();
    await open();
    if (!(await page.locator('dialog[open]').textContent()).includes('Ersetzt die jetzigen Teams')) problems.push(`${where}: Hinweis aufs Ersetzen fehlt`);
    await page.locator('dialog[open]').getByRole('radio', { name: '2' }).click();
    await settle();
    await apply();
    const counts = await page.locator('li.team .count').allTextContents();
    if (counts.join() !== '7 Spieler,7 Spieler') problems.push(`${where}: nach dem Ersetzen ${counts.join()}`);
    await context.close();
  }
  return problems;
}

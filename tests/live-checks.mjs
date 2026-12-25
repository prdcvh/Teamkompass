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
  return problems;
}

// Browser-Prüfung des Bereichs „Anwesenheit“ (SCRUM-322), aufgerufen aus responsive.test.mjs: ganzer Kader am Handy.
// Liefert Klartext-Befunde.

/* global document, window */

/** Läuft in der Seite: scrollt, bis der Kopf der Liste stehen bleibt, und zählt die Zeilen zwischen Kopf und Tab-Leiste. */
function fullRows() {
  const head = document.querySelector('.attendance-head');
  const list = document.querySelector('.attendance-list');
  const stickyTop = parseFloat(window.getComputedStyle(head).top) || 0;
  window.scrollTo(0, list.getBoundingClientRect().top + window.scrollY - head.offsetHeight - stickyTop);
  const from = head.getBoundingClientRect().bottom;
  const to = document.querySelector('tk-tab-bar').getBoundingClientRect().top;
  return [...list.children].filter((row) => {
    const box = row.getBoundingClientRect();
    return box.top >= from - 0.5 && box.bottom <= to + 0.5;
  }).length;
}

/** Läuft in der Seite: Tippflächen unter 44 px, gemessen an allen Knöpfen des Bereichs. */
function smallButtons() {
  return [...document.querySelectorAll('tk-attendance-area button')]
    .filter((button) => button.checkVisibility())
    .filter((button) => button.getBoundingClientRect().width < 43.9 || button.getBoundingClientRect().height < 43.9)
    .map((button) => button.getAttribute('aria-label') ?? button.textContent.trim());
}

export async function checkAttendance(browser, base, openPage) {
  const problems = [];
  for (const [width, height] of [[320, 568], [390, 844]]) {
    for (const event of ['e4', 'e2?kader=25']) { // Training (drei Knöpfe), Spiel mit 25 Spielern (vier Knöpfe)
      const context = await browser.newContext({ viewport: { width, height }, hasTouch: true, isMobile: true, serviceWorkers: 'block' });
      const page = await openPage(context);
      await page.goto(`${base}/events/${event}`);
      await page.waitForSelector('tk-segmented', { timeout: 15_000 });
      await page.waitForSelector('#tk-splash', { state: 'detached' });
      await page.evaluate(() => document.fonts.ready);
      await page.locator('#event-area-attendance').tap();
      await page.locator('.attendance-list li').first().waitFor();
      const where = `${event} ${width}×${height}`;
      const small = await page.evaluate(smallButtons);
      if (small.length) problems.push(`${where}: Tippfläche unter 44 px: ${small.slice(0, 5).join(', ')}`);
      // Kriterium: ganzer Kader auf einen Blick – mindestens 9 Zeilen am üblichen Handy.
      const rows = await page.evaluate(fullRows);
      if (width === 390 && event === 'e4' && rows < 9) problems.push(`${where}: nur ${rows} ganze Zeilen über der Tab-Leiste`);
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      if (overflow > 0) problems.push(`${where}: seitliches Scrollen (${overflow} px)`);
      await context.close();
    }
  }
  return problems;
}

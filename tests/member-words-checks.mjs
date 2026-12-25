// SCRUM-560: In der Spieleransicht wird in Schildern, Knöpfen und Überschriften kein Wort zerhackt („Zu-ge-sagt“).
// Aufgerufen aus responsive.test.mjs. Wörter mit `&shy;` im Text sind ausgenommen: Dort ist die Trennstelle gewollt.

/* global document, NodeFilter */

/** Läuft im Browser: zerhackte Wörter, umbrechende Schilder und seitliches Scrollen. */
function splitWords() {
  const scope = 'app-member-view :is(h1, h2, h3, h4, summary, button, a, tk-chip, tk-status, .sr-done, tk-member-ranking .name)';
  const problems = [];
  const lines = (range) => {
    const tops = [...range.getClientRects()].filter((rect) => rect.width > 0.5).map((rect) => rect.top);
    return tops.length > 1 && Math.max(...tops) - Math.min(...tops) > 4;
  };
  let words = 0;
  for (const element of document.querySelectorAll(scope)) {
    if (!element.checkVisibility() || element.closest('.tk-sr-only, dialog:not([open])')) continue;
    const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      if (node.parentElement.closest('.tk-sr-only, option, select, svg') || !node.parentElement.checkVisibility()) continue;
      for (const match of node.textContent.matchAll(/[^\s\-–/]+/g)) {
        if (match[0].includes('\u00ad')) continue;
        const range = document.createRange();
        range.setStart(node, match.index);
        range.setEnd(node, match.index + match[0].length);
        words++;
        if (lines(range)) problems.push(`„${match[0]}“ ist zerhackt`);
      }
    }
  }
  for (const badge of document.querySelectorAll('app-member-view :is(tk-chip, tk-status, .sr-done)')) {
    if (!badge.checkVisibility()) continue;
    // Nur die Schrift messen: Der Punkt vor „Fit“ liegt höher als der Text.
    const tops = [];
    const walker = document.createTreeWalker(badge, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      if (!node.textContent.trim() || node.parentElement.closest('.tk-sr-only')) continue;
      const range = document.createRange();
      range.selectNodeContents(node);
      tops.push(...[...range.getClientRects()].filter((rect) => rect.width > 0.5).map((rect) => rect.top));
    }
    const wrapped = tops.length > 1 && Math.max(...tops) - Math.min(...tops) > 4;
    if (wrapped || (badge.clientWidth > 0 && badge.scrollWidth > badge.clientWidth + 1)) problems.push(`Schild „${badge.textContent.trim()}“ bricht um oder läuft über`);
  }
  if (words < 20) problems.push(`nur ${words} Wörter geprüft`);
  const root = document.documentElement;
  if (root.scrollWidth > root.clientWidth) problems.push(`Seite scrollt seitlich (${root.scrollWidth} > ${root.clientWidth})`);
  return problems;
}

/** `open(width, text, via)` liefert eine neue Seite mit eingestellter Schriftgröße. */
export async function checkMemberWords({ base, open }) {
  const failures = [];
  for (const width of [320, 390]) {
    for (const [text, via] of [[100, 'browser'], [130, 'iphone'], [200, 'iphone'], [200, 'browser']]) {
      const page = await open(width, text, via);
      await page.goto(`${base}/ansicht?as=player`);
      await page.waitForSelector('#tk-splash', { state: 'detached' });
      // Reserve: Auf anderen Geräten läuft dieselbe Schrift ein paar Pixel breiter (in der CI „Verfügbarkeit“, 1 px Luft).
      await page.evaluate(() => {
        const sheet = new CSSStyleSheet();
        sheet.replaceSync('app-member-view :is(h1, h2, h3, h4, summary, button, a, tk-chip) { letter-spacing: 0.01em !important; }');
        document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
        return document.fonts.ready;
      });
      const where = `${width} px, ${text} % (${via})`;
      const measure = async (state) => failures.push(...(await page.evaluate(splitWords)).map((problem) => `${where}${state}: ${problem}`));
      const items = page.locator('tk-rsvp-panel article');
      await items.first().waitFor();
      // Alle drei Stände: erst „Noch offen“, dann eine Zusage und eine Absage.
      await page.locator('tk-rsvp-panel tk-chip', { hasText: 'Noch offen' }).first().waitFor();
      await measure(', offen');
      await items.nth(0).locator('button[value="yes"]').click();
      await items.nth(1).locator('button[value="no"]').click();
      for (const label of ['Zugesagt', 'Abgesagt']) await page.locator('tk-rsvp-panel tk-chip', { hasText: label }).first().waitFor();
      await page.locator('[data-testid="xs-list"]').waitFor();
      await page.locator('tk-member-ranking tk-segmented').waitFor();
      await measure('');
      // SCRUM-559: auch die Namen der Monatsliste (sieben auf Platz 1, mit dem langen Namen) bleiben ganz.
      await page.locator('#member-ranking-month').click();
      await measure(', Monat');
      for (const fold of await page.locator('app-member-view details > summary').all()) await fold.click();
      await page.locator('[data-testid="history-toggle"]').click();
      await measure(', aufgeklappt');
      await page.context().close();
    }
  }
  return [...new Set(failures)];
}

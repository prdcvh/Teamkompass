// Browser-Prüfungen der Hero-Karten und Statusbalken (SCRUM-487), aufgerufen aus responsive.test.mjs. Der Kontrast wird an den
// fertigen Bildpunkten gemessen: über einem Foto lässt er sich nicht aus den CSS-Werten ablesen. Liefert Klartext-Befunde.
import { readdirSync } from 'node:fs';
import { measureDesign } from './design-measure-lib.mjs';

/* global document, getComputedStyle, NodeFilter, createImageBitmap, OffscreenCanvas */
const SCOPE = 'tk-styleguide-coach';
const MOTIFS = [...new Set(readdirSync(new URL('../angular/public/assets/coach', import.meta.url)).map((file) => file.replace(/-\d+\.\w+$/, '')))];

async function openStyleguide(browser, base, openPage, { width, fontSize = 16, ...options }) {
  const mobile = width < 768;
  const context = await browser.newContext({ viewport: { width, height: 900 }, isMobile: mobile, hasTouch: mobile, serviceWorkers: 'block', reducedMotion: 'reduce', ...options });
  const page = await openPage(context);
  if (fontSize !== 16) {
    const session = await context.newCDPSession(page);
    await session.send('Page.enable');
    await session.send('Page.setFontSizes', { fontSizes: { standard: fontSize, fixed: 13 } });
  }
  await page.goto(`${base}/styleguide`);
  await page.waitForSelector('#tk-splash', { state: 'detached' });
  await page.evaluate(() => document.fonts.ready);
  return { context, page };
}

/** Läuft in der Seite: setzt in alle Foto-Karten dasselbe Motiv und wartet, bis es wirklich gezeichnet werden kann. */
async function showMotif({ scope, name }) {
  const images = [...document.querySelectorAll(`${scope} tk-hero picture`)];
  await Promise.all(images.map(async (picture) => {
    for (const source of picture.querySelectorAll('source')) source.remove();
    const img = picture.querySelector('img');
    img.src = `assets/coach/${name}-720.webp`;
    await img.decode();
  }));
  return images.length;
}

/** Läuft in der Seite: Schriftfarbe und Zeilenkästen aller Texte einer Karte, relativ zur Karte. */
function textBoxes(card) {
  const origin = card.getBoundingClientRect();
  const boxes = [];
  const walker = document.createTreeWalker(card, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (!node.textContent.trim() || node.parentElement.closest('.tk-sr-only')) continue;
    const range = document.createRange();
    range.selectNodeContents(node);
    for (const r of range.getClientRects()) {
      if (r.width > 1) boxes.push({ text: node.textContent.trim(), color: getComputedStyle(node.parentElement).color.match(/[\d.]+/g).slice(0, 3).map(Number), x: r.x - origin.x, y: r.y - origin.y, w: r.width, h: r.height });
    }
  }
  return boxes;
}

/** Läuft in der Seite: kleinster Kontrast je Text gegen jeden einzelnen Bildpunkt hinter seiner Zeile. */
async function lowestContrast({ png, boxes }) {
  const bitmap = await createImageBitmap(await (await fetch(`data:image/png;base64,${png}`)).blob());
  const pen = new OffscreenCanvas(bitmap.width, bitmap.height).getContext('2d');
  pen.drawImage(bitmap, 0, 0);
  const channel = (v) => (v / 255 <= 0.03928 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4);
  const luminance = (r, g, b) => 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
  return boxes.map(({ text, color, x, y, w, h }) => {
    const { data } = pen.getImageData(Math.floor(x), Math.floor(y), Math.ceil(w), Math.ceil(h));
    const front = luminance(...color);
    let ratio = 21;
    for (let i = 0; i < data.length; i += 4) {
      const back = luminance(data[i], data[i + 1], data[i + 2]);
      ratio = Math.min(ratio, (Math.max(front, back) + 0.05) / (Math.min(front, back) + 0.05));
    }
    return { text, ratio };
  });
}

/** Jeder Text jeder Hero-Karte über jedem Motiv des Bildpools, am Handy und am Desktop, hell und dunkel. */
export async function checkCoachContrast(browser, base, openPage) {
  const problems = [];
  const lowest = { ratio: 21 };
  for (const [width, colorScheme] of [[320, 'light'], [390, 'dark'], [1280, 'light']]) {
    const { context, page } = await openStyleguide(browser, base, openPage, { width, colorScheme });
    for (const name of MOTIFS) {
      const count = await page.evaluate(showMotif, { scope: SCOPE, name });
      if (count < 4) problems.push(`${width} px: nur ${count} Karten mit Foto gefunden`);
      const cards = page.locator(`${SCOPE} tk-hero`);
      for (let i = 0; i < (await cards.count()); i++) {
        const card = cards.nth(i);
        const boxes = await card.evaluate(textBoxes);
        // Für das Foto der Fläche Schrift und Symbole ausblenden; Kasten und Umbruch bleiben gleich.
        await page.evaluate((scope) => {
          for (const el of document.querySelectorAll(`${scope} tk-hero, ${scope} tk-hero *`)) if (!el.closest('picture')) el.style.setProperty('color', 'transparent', 'important');
        }, SCOPE);
        const png = (await card.screenshot({ scale: 'css' })).toString('base64');
        await page.evaluate((scope) => {
          for (const el of document.querySelectorAll(`${scope} tk-hero, ${scope} tk-hero *`)) el.style.removeProperty('color');
        }, SCOPE);
        for (const { text, ratio } of await page.evaluate(lowestContrast, { png, boxes })) {
          if (ratio < lowest.ratio) Object.assign(lowest, { ratio, text, name, width });
          if (ratio < 4.5) problems.push(`${width} px, ${name}: „${text}“ nur ${ratio.toFixed(2)} : 1`);
        }
      }
    }
    await context.close();
  }
  if (process.env.COACH_REPORT) console.log(`Niedrigster Kontrast: ${JSON.stringify(lowest)}, Motive: ${MOTIFS.length}`);
  if (lowest.ratio === 21) problems.push('kein Text gemessen');
  return problems;
}

/** Läuft in der Seite: Die Breiten der Balkenteile stehen im Verhältnis der Zahlen in der Legende. */
function measureBars(scope) {
  const problems = [];
  const bars = [...document.querySelectorAll(`${scope} tk-status-bar`)];
  if (bars.length < 9) problems.push(`nur ${bars.length} Balken gefunden`);
  for (const bar of bars) {
    const values = [...bar.querySelectorAll('li')].map((li) => Number(li.textContent.match(/^\d+/)?.[0] ?? 0)).filter(Boolean);
    const widths = [...bar.querySelectorAll('.bar-segment')].map((el) => el.getBoundingClientRect().width);
    const sum = (list) => list.reduce((a, b) => a + b, 0);
    const label = bar.textContent.trim().slice(0, 50);
    if (widths.length !== values.length) problems.push(`„${label}“: ${widths.length} Teile für ${values.length} Werte über 0`);
    else widths.forEach((width, i) => {
      const expected = (values[i] / sum(values)) * sum(widths);
      if (Math.abs(width - expected) > 0.5) problems.push(`„${label}“: Teil ${i + 1} ist ${width.toFixed(1)} statt ${expected.toFixed(1)} px breit`);
    });
  }
  return problems;
}

export async function checkCoachCards(browser, base, openPage) {
  const problems = [];
  for (const [width, fontSize] of [[320, 16], [360, 16], [390, 16], [360, 32], [1280, 16]]) {
    const { context, page } = await openStyleguide(browser, base, openPage, { width, fontSize });
    const where = `${width} px${fontSize === 16 ? '' : ', 200 % Schrift'}`;
    const found = await page.evaluate(measureBars, SCOPE);
    // Die Beispielzeile mit dem sehr langen Namen endet absichtlich mit „…“ (SCRUM-314).
    found.push(...(await page.evaluate(measureDesign, { checks: ['schrift', 'text'] })).filter((text) => /hero|stat|bar-|tk-row|coach/i.test(text) && !text.includes('„Spieler mit einem sehr langen Namen')));
    if (await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth)) found.push('Seite scrollt seitlich');

    // Bild nicht ladbar: gleiche Größe, gleicher Text und dieselbe Aktion wie die Karte mit Foto.
    const [photo, broken] = [page.locator('[data-testid="sg-hero"] tk-hero').first(), page.locator('[data-testid="sg-hero-states"] tk-hero').first()];
    await broken.scrollIntoViewIfNeeded();
    await broken.locator('tk-coach-backdrop[data-image="none"]').waitFor();
    const [a, b] = await Promise.all([photo, broken].map((card) => card.evaluate((el) => ({ text: el.textContent.replace(/\s+/g, ' ').trim(), size: `${el.offsetWidth}×${el.offsetHeight}`, buttons: el.querySelectorAll('button').length }))));
    if (a.text !== b.text || a.size !== b.size || a.buttons !== b.buttons) found.push(`Karte ohne Bild weicht ab: ${JSON.stringify([a, b])}`);

    // „Weniger Bewegung“ ist eingeschaltet: kein Übergang, kein Pulsieren.
    const moving = await page.evaluate((scope) => [...document.querySelectorAll(`${scope} .bar-segment, ${scope} tk-skeleton`)].filter((el) => getComputedStyle(el).transitionDuration !== '0s' || getComputedStyle(el).animationName !== 'none').length, SCOPE);
    if (moving) found.push(`${moving} Elemente bewegen sich trotz „Weniger Bewegung“`);

    // Fehlerkarte: „Erneut versuchen“ per Tastatur bringt den Inhalt.
    const retry = page.locator(SCOPE).getByRole('button', { name: 'Erneut versuchen' });
    await retry.press('Enter');
    await retry.waitFor({ state: 'detached', timeout: 3_000 }).catch(() => found.push('„Erneut versuchen“ wirkt nicht'));
    problems.push(...found.map((text) => `${where}: ${text}`));
    await context.close();
  }
  return problems;
}

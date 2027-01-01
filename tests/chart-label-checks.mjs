/**
 * SCRUM-477: Kompetenzstufen im Notenverlauf (Profil) und in der Teamform (Teamanalyse) am Handy. Gemessen werden die
 * Rechtecke im Browser: Werte, Achsen, Datumszeile und Markierung dürfen sich nicht überdecken, und zwischen
 * Achsenwort und Wert auf gleicher Höhe bleiben mindestens 8 px (sonst liest man „kann kann es“). Aufgerufen aus
 * responsive.test.mjs; liefert gefundene Probleme als Text.
 */
/* global document, getComputedStyle, innerWidth, MutationObserver */

const CASES = [
  // Jede Stufe am ersten, mittleren und letzten Punkt.
  'lernt,lernt,lernt', 'kann,kann,kann', 'sicher,sicher,sicher', 'sicher,lernt,kann',
  // „Skala gewechselt“: dazwischen, zweimal, und kurz vor dem letzten Wert.
  'note,note,sicher,sicher', 'sicher,note,lernt', 'note,note,note,note,note,kann',
  // Dicht aufeinander.
  'lernt,kann,sicher,kann,lernt,sicher,kann,sicher', 'kann,kann,kann,kann,kann,kann,kann,kann',
].map((verlauf) => ({ route: `/profile/p1?bereich=leistung&skala=stufen&verlauf=${verlauf}`, card: 'tk-grade-trend-card' }))
  .concat(['sicher,sicher,sicher', 'lernt,kann,sicher', 'lernt,lernt,lernt'].map((verlauf) => ({ route: `/teamanalyse?skala=stufen&verlauf=${verlauf}`, card: 'app-team-analysis' })))
  // Spieleransicht: dieselbe Karte, zugeklappt unter „Ich“ (SCRUM-328).
  .concat(['sicher,lernt,kann', 'lernt,lernt,lernt'].map((verlauf) => ({ route: `/ansicht/ich?as=player&noten=frei&skala=stufen&verlauf=${verlauf}`, card: 'tk-grade-trend-card', open: '[data-testid="fold-trend"] > .toggle' })));

/** Läuft im Browser. */
function measureLabels(card) {
  const svg = document.querySelector(`${card} svg[data-place-labels]`);
  const items = [];
  const add = (kind, el, rect = el.getBoundingClientRect()) => {
    if (getComputedStyle(el).visibility !== 'hidden') items.push({ kind, text: el.textContent.trim(), rect });
  };
  svg.querySelectorAll('text.value').forEach((el) => add('Wert', el));
  svg.querySelectorAll('text.axis').forEach((el) => add(el.classList.contains('small') ? 'Datum' : 'Achse', el));
  svg.querySelectorAll('text.marker-label').forEach((el) => add('Markierung', el));
  svg.querySelectorAll('.dot').forEach((el) => add('Punkt', el));
  // Von der Markierungslinie zählen nur die gezeichneten Striche (sie kann hinter einem Wert unterbrochen sein).
  for (const line of svg.querySelectorAll('line.marker')) {
    const box = line.getBoundingClientRect();
    const length = line.y2.baseVal.value - line.y1.baseVal.value;
    const dashes = line.style.strokeDasharray ? line.style.strokeDasharray.split(/[ ,]+/).map(parseFloat) : [length];
    let at = 0;
    dashes.forEach((dash, index) => {
      if (index % 2 === 0 && dash > 0 && at < length) {
        const top = box.top + (at / length) * box.height;
        add('Linie', line, { left: box.left, right: box.right, top, bottom: box.top + (Math.min(at + dash, length) / length) * box.height });
      }
      at += dash;
    });
  }
  const problems = [];
  const hit = (a, b) => a.left < b.right - 0.5 && b.left < a.right - 0.5 && a.top < b.bottom - 0.5 && b.top < a.bottom - 0.5;
  const fixed = ['Punkt', 'Linie'];
  const host = svg.closest('tk-card').getBoundingClientRect();
  items.forEach((a, i) => {
    for (const b of items.slice(i + 1)) {
      if ((fixed.includes(a.kind) && fixed.includes(b.kind)) || (a.kind === 'Datum' && b.kind === 'Datum')) continue;
      // Die Markierungs-Beschriftung steht an ihrer Linie.
      if (a.kind === 'Markierung' && b.kind === 'Linie') continue;
      if (hit(a.rect, b.rect)) problems.push(`${a.kind} „${a.text}“ über ${b.kind} „${b.text}“`);
      else if (a.kind === 'Wert' && b.kind === 'Achse' && a.rect.top < b.rect.bottom - 0.5 && b.rect.top < a.rect.bottom - 0.5) {
        const gap = a.rect.left - b.rect.right;
        if (gap < 8) problems.push(`nur ${gap.toFixed(1)} px zwischen Achse „${b.text}“ und Wert „${a.text}“`);
      }
    }
    if (a.kind !== 'Punkt' && (a.rect.left < host.left || a.rect.right > host.right)) problems.push(`${a.kind} „${a.text}“ ragt aus der Karte`);
  });
  const values = items.filter((item) => item.kind === 'Wert').length;
  const points = svg.querySelectorAll('.dot').length;
  // Bei bis zu drei Punkten bleibt jeder Wert sichtbar.
  if (points <= 3 && card === 'tk-grade-trend-card' && values < points) problems.push(`nur ${values} von ${points} Werten sichtbar`);
  // Acht dichte Punkte: höchstens ein Wert entfällt, und das nur auf dem schmalsten Handy.
  const dense = innerWidth < 360 ? 7 : 8;
  if (points === 8 && values < dense) problems.push(`nur ${values} von ${points} Werten sichtbar`);
  if (values === 0) problems.push('kein Wert sichtbar');
  return problems.slice(0, 6);
}

/**
 * Läuft im Browser: Eine Live-Aktualisierung ändert nur die Höhe des ersten Punkts (gleiche Stufe, gleicher Text). Die
 * Beschriftungen müssen danach so liegen wie nach einem frischen Anordnen, und das Anordnen darf sich nicht selbst auslösen.
 */
async function measureHeightChange() {
  const svg = document.querySelector('tk-grade-trend-card svg[data-place-labels]');
  const wait = (ms) => new Promise((done) => setTimeout(done, ms));
  const places = () => [...svg.querySelectorAll('text.value')].map((el) => `${el.style.transform} ${el.style.visibility}`).join(' | ');
  const before = places();
  // So weit oben, dass der Wert nicht mehr über den Punkt passt und darunter rücken muss.
  const y = 40;
  svg.querySelector('.dot').setAttribute('cy', y);
  svg.querySelector('text.value').setAttribute('y', y - 14);
  await wait(100);
  let changes = 0;
  const observer = new MutationObserver((records) => { changes += records.length; });
  observer.observe(svg, { subtree: true, attributes: true });
  await wait(200);
  observer.disconnect();
  const after = places();
  svg.setAttribute('viewBox', svg.getAttribute('viewBox'));
  await wait(100);
  const problems = [];
  if (before === places()) problems.push('Höhenänderung: Der Prüffall ändert keine Lage und beweist nichts');
  if (after !== places()) problems.push('Höhenänderung eines Punkts: Beschriftungen wurden nicht neu angeordnet');
  if (changes) problems.push(`Höhenänderung eines Punkts: Das Anordnen löst sich selbst aus (${changes} Änderungen in 200 ms)`);
  return problems;
}

/** Läuft im Browser: „Wachstum, Belastung und Befinden“ – Schrift mindestens 11 px und jede Beschriftung im Bild (SCRUM-478). */
function measureGrowthChart() {
  const svg = document.querySelector('tk-growth-load-card svg.chart');
  const box = svg.getBoundingClientRect();
  const scale = box.width / svg.viewBox.baseVal.width;
  const problems = [];
  const texts = [...svg.querySelectorAll('text')].filter((text) => getComputedStyle(text).visibility !== 'hidden');
  for (const text of texts) {
    const rect = text.getBoundingClientRect();
    const size = parseFloat(getComputedStyle(text).fontSize) * scale;
    const label = text.textContent.trim();
    if (size < 11) problems.push(`„${label}“ nur ${size.toFixed(1)} px groß`);
    const over = Math.max(box.left - rect.left, rect.right - box.right);
    if (over > 0.5) problems.push(`„${label}“ ragt ${over.toFixed(1)} px aus der Zeichnung`);
  }
  if (svg.querySelectorAll('text.panel-title').length !== 3 || !svg.querySelector('text.empty-text')) problems.push('Titel oder Hinweistext fehlen, der Prüffall misst nichts');
  return problems;
}

/** Handybreiten, auch mit vergrößerter Schrift; `befinden-fehler` zeigt den längsten Hinweistext. */
async function checkGrowthChart({ base, browser, cleanup, openPage }) {
  const failures = [];
  for (const [width, font] of [[320, 100], [360, 100], [390, 100], [320, 150], [320, 200], [390, 200]]) {
    const context = await browser.newContext({ viewport: { width, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: 'block' });
    cleanup.add(`Wachstumsdiagramm ${width}px ${font}%`, () => context.close());
    await context.addInitScript((percent) => {
      const sheet = new CSSStyleSheet();
      sheet.replaceSync(`html { font-size: ${percent}% }`);
      document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
    }, font);
    const page = await openPage(context);
    await page.goto(`${base}/profile/p1?bereich=wachstum&last=wachstum,befinden-fehler`);
    await page.locator('tk-growth-load-card svg.chart').waitFor();
    await page.locator('#tk-splash').waitFor({ state: 'detached' });
    await page.evaluate(() => document.fonts.ready);
    await page.waitForTimeout(200);
    const problems = await page.evaluate(measureGrowthChart);
    // Wo Platz ist, bleiben die vollen Titel stehen.
    if (width === 390 && font === 100 && !(await page.locator('tk-growth-load-card tspan.wide-only').first().isVisible())) problems.push('voller Titel fehlt, obwohl er passt');
    failures.push(...problems.map((text) => `${width}px ${font}% Wachstumsdiagramm: ${text}`));
    await context.close();
  }
  return failures;
}

export async function checkChartLabels({ base, browser, cleanup, openPage }) {
  const failures = await checkGrowthChart({ base, browser, cleanup, openPage });
  for (const width of [320, 360, 390, 430]) {
    const context = await browser.newContext({ viewport: { width, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: 'block' });
    cleanup.add(`Diagramm ${width}px`, () => context.close());
    const page = await openPage(context);
    for (const { route, card, open } of CASES) {
      await page.goto(base + route);
      if (open) await page.locator(open).click();
      await page.locator(`${card} svg[data-place-labels]`).waitFor();
      await page.locator('#tk-splash').waitFor({ state: 'detached' });
      await page.evaluate(() => document.fonts.ready);
      await page.waitForTimeout(150);
      failures.push(...(await page.evaluate(measureLabels, card)).map((text) => `${width}px ${route}: ${text}`));
      if (route.endsWith('=lernt,lernt,lernt') && route.startsWith('/profile')) failures.push(...(await page.evaluate(measureHeightChange)).map((text) => `${width}px: ${text}`));
    }
    await context.close();
  }
  return failures;
}

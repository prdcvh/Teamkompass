/**
 * SCRUM-477: Kompetenzstufen im Notenverlauf (Profil) und in der Teamform (Teamanalyse) am Handy. Gemessen werden die
 * Rechtecke im Browser: Werte, Achsen, Datumszeile und Markierung dürfen sich nicht überdecken. Aufgerufen aus
 * responsive.test.mjs; liefert gefundene Probleme als Text.
 */
/* global document, getComputedStyle */

const CASES = [
  // Jede Stufe am ersten, mittleren und letzten Punkt.
  'lernt,lernt,lernt', 'kann,kann,kann', 'sicher,sicher,sicher', 'sicher,lernt,kann',
  // „Skala gewechselt“: dazwischen, zweimal, und kurz vor dem letzten Wert.
  'note,note,sicher,sicher', 'sicher,note,lernt', 'note,note,note,note,note,kann',
  // Dicht aufeinander.
  'lernt,kann,sicher,kann,lernt,sicher,kann,sicher',
].map((verlauf) => ({ route: `/profile/p1?bereich=leistung&skala=stufen&verlauf=${verlauf}`, card: 'tk-grade-trend-card' }))
  .concat(['sicher,sicher,sicher', 'lernt,kann,sicher'].map((verlauf) => ({ route: `/teamanalyse?skala=stufen&verlauf=${verlauf}`, card: 'app-team-analysis' })));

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
    }
    if (a.kind !== 'Punkt' && (a.rect.left < host.left || a.rect.right > host.right)) problems.push(`${a.kind} „${a.text}“ ragt aus der Karte`);
  });
  const values = items.filter((item) => item.kind === 'Wert').length;
  const points = svg.querySelectorAll('.dot').length;
  // Bei bis zu drei Punkten bleibt jeder Wert sichtbar.
  if (points <= 3 && card === 'tk-grade-trend-card' && values < points) problems.push(`nur ${values} von ${points} Werten sichtbar`);
  if (values === 0) problems.push('kein Wert sichtbar');
  return problems.slice(0, 6);
}

export async function checkChartLabels({ base, browser, cleanup, openPage }) {
  const failures = [];
  for (const width of [320, 360, 390, 430]) {
    const context = await browser.newContext({ viewport: { width, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: 'block' });
    cleanup.add(`Diagramm ${width}px`, () => context.close());
    const page = await openPage(context);
    for (const { route, card } of CASES) {
      await page.goto(base + route);
      await page.locator(`${card} svg[data-place-labels]`).waitFor();
      await page.locator('#tk-splash').waitFor({ state: 'detached' });
      await page.evaluate(() => document.fonts.ready);
      await page.waitForTimeout(150);
      failures.push(...(await page.evaluate(measureLabels, card)).map((text) => `${width}px ${route}: ${text}`));
    }
    await context.close();
  }
  return failures;
}

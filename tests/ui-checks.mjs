// Browser-Prüfungen der gemeinsamen Bausteine (SCRUM-314), aufgerufen aus responsive.test.mjs: Tippflächen ab 44 × 44 px,
// Rollen und Namen, Tastatur, Vorlesen der Kurzmeldung. Liefert Klartext-Befunde.

/* global document */
const settle = (page) => page.waitForSelector('#tk-splash', { state: 'detached' });

/** Läuft in der Seite: alle Bedienelemente unter `scope`, die kleiner als 44 × 44 px sind. Eine Zeile (<label>) zählt als Ganzes. */
export function smallTargets(scope) {
  const small = [];
  let count = 0;
  for (const el of document.querySelectorAll(`:is(${scope}) :is(button, a, input, select, textarea, [role="menuitem"])`)) {
    if (!el.checkVisibility({ visibilityProperty: true })) continue;
    count++;
    const { width, height } = el.getBoundingClientRect();
    if (width < 43.9 || height < 43.9) small.push(`„${(el.getAttribute('aria-label') ?? el.textContent ?? el.name).trim()}“ ${el.tagName.toLowerCase()} ${width.toFixed(1)}×${height.toFixed(1)}`);
  }
  return { small, count };
}

async function targets(page, scope, where, problems, atLeast = 1) {
  const { small, count } = await page.evaluate(smallTargets, scope);
  if (count < atLeast) problems.push(`${where}: nur ${count} Bedienelemente gefunden, erwartet mindestens ${atLeast}`);
  problems.push(...small.map((text) => `${where}: Tippfläche unter 44 px: ${text}`));
}

/** Tippflächen im Styleguide (samt offenem Menü und Kurzmeldung) und dort, wo die Bausteine schon im Einsatz sind. */
export async function checkTouchTargets(browser, base, openPage) {
  const problems = [];
  for (const width of [320, 390, 1024]) {
    const context = await browser.newContext({ viewport: { width, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: 'block' });
    const page = await openPage(context);
    await page.goto(`${base}/styleguide`);
    await settle(page);
    await targets(page, 'tk-styleguide-controls, tk-styleguide-lists, tk-styleguide-coach', `Styleguide ${width} px`, problems, 89);
    await page.getByRole('button', { name: 'Weitere Aktionen', exact: true }).click();
    await page.getByRole('menuitem', { name: 'Löschen' }).waitFor();
    await targets(page, '[role="menu"]', `Menü ${width} px`, problems, 4);
    const popup = await page.getByRole('menu').boundingBox();
    if (popup.x < 0 || popup.x + popup.width > width || popup.y < 0 || popup.y + popup.height > 844) problems.push(`Menü ${width} px: ragt aus dem Fenster`);
    await page.getByRole('menuitem', { name: 'Löschen' }).click();
    await page.getByRole('button', { name: 'Rückgängig', exact: true }).waitFor();
    await targets(page, 'tk-toast', `Kurzmeldung ${width} px`, problems);

    await page.goto(`${base}/anmelden?as=none`);
    await page.locator('app-login [role="tab"]').first().waitFor();
    await targets(page, 'app-login tk-segmented', `Anmeldung ${width} px`, problems, 2);
    await page.goto(`${base}/zugaenge`);
    await page.locator('app-access [role="tab"]').first().waitFor();
    await settle(page);
    await targets(page, 'app-access tk-segmented', `Zugänge ${width} px`, problems, 3);
    for (const route of ['/einstellungen', '/anpassung']) {
      await page.goto(base + route);
      await page.locator('main [role="switch"]').first().waitFor();
      await settle(page);
      const switches = await page.locator('main [role="switch"]').evaluateAll((all) => all.map((el) => [el.className, el.getBoundingClientRect().width, el.getBoundingClientRect().height]));
      for (const [name, w, h] of switches) if (!/\btk-switch\b/.test(name) || w < 44 || h < 44) problems.push(`${route} ${width} px: Schalter „${name}“ ${w}×${h}`);
    }
    await page.goto(`${base}/${width < 768 ? 'mehr' : 'start'}`);
    await settle(page);
    await page.locator(width < 768 ? 'app-more' : 'tk-sidebar').getByRole('switch', { name: 'Dunkelmodus' }).waitFor();
    // Suchfeld, 12 Bereiche (als Vereinsadmin mit „Verein“), Einstellungen, Anpassung, Dunkelmodus, Abmelden.
    if (width < 768) await targets(page, 'app-more', `Mehr ${width} px`, problems, 17);
    else await targets(page, 'tk-sidebar label', `Dunkelmodus ${width} px`, problems);
    await context.close();
  }
  // Kurzmeldung bei 200 % Schrift: Text und Knopf bleiben ganze Wörter und passen ins Fenster.
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: 'block' });
  const page = await openPage(context);
  const session = await context.newCDPSession(page);
  await session.send('Page.enable');
  await session.send('Page.setFontSizes', { fontSizes: { standard: 32, fixed: 26 } });
  await page.goto(`${base}/styleguide`);
  await settle(page);
  await page.getByRole('button', { name: '„Gelöscht – Rückgängig“' }).click();
  await page.locator('tk-toast button').waitFor();
  const lines = await page.locator('tk-toast [role="status"] span, tk-toast button').evaluateAll((all) =>
    all.map((el) => {
      const range = document.createRange();
      range.selectNodeContents(el);
      return new Set([...range.getClientRects()].map((r) => Math.round(r.top))).size;
    }));
  if (lines.join() !== '1,1') problems.push(`Kurzmeldung bei 200 % Schrift bricht mitten im Wort um (Zeilen: ${lines})`);
  await context.close();
  return problems;
}

/** Tastatur, Rollen und Namen aus Sicht eines Vorleseprogramms, am Handy und am Desktop. */
export async function checkKeyboard(browser, base, openPage) {
  const problems = [];
  for (const width of [390, 1440]) {
    const context = await browser.newContext({ viewport: { width, height: 900 }, serviceWorkers: 'block' });
    const page = await openPage(context);
    const check = (ok, message) => ok || problems.push(`${width} px: ${message}`);
    const appears = (locator, message) => locator.waitFor({ timeout: 3_000 }).catch(() => problems.push(`${width} px: ${message}`));
    const focused = () => page.evaluate(() => (document.activeElement?.getAttribute('aria-label') ?? document.activeElement?.textContent ?? '').trim());
    await page.goto(`${base}/styleguide`);
    await settle(page);

    // Umschalter: Auswahlgruppe, Pfeil wählt, ein Tab-Stopp.
    const group = page.getByRole('radiogroup', { name: 'Zeitraum', exact: true });
    await group.getByRole('radio', { name: 'Woche', checked: true }).focus();
    await page.keyboard.press('ArrowRight');
    await appears(group.getByRole('radio', { name: 'Monat', checked: true }), 'Pfeil rechts wählt im Umschalter nicht „Monat“');
    check((await focused()) === 'Monat', 'Fokus folgt der Wahl im Umschalter nicht');
    await page.keyboard.press('Tab');
    check(!(await group.evaluate((el) => el.contains(document.activeElement))), 'Umschalter hat mehr als einen Tab-Stopp');
    await appears(page.getByRole('radiogroup', { name: 'Spielort', description: 'Bitte Heim oder Auswärts wählen.' }), 'Umschalter im Feld ohne Namen oder Fehlertext');

    // Filter-Chips und Schalter mit der Leertaste.
    const chip = page.getByRole('group', { name: 'Status', exact: true }).getByRole('button', { name: 'Verletzt 2' });
    await chip.press('Space');
    check(await chip.evaluate((el) => new Promise((done) => setTimeout(() => done(el.getAttribute('aria-pressed') === 'true'), 100))), 'Leertaste schaltet den Filter-Chip nicht');
    const toggle = page.getByRole('switch', { name: 'Erinnerungen' });
    await toggle.press('Space');
    check(!(await toggle.isChecked()), 'Leertaste schaltet den Schalter nicht um');

    // Formularfeld: Name, Hilfe und Fehler gehören zur Eingabe.
    const mail = page.getByRole('textbox', { name: 'E-Mail', exact: true, description: /vollständige E-Mail-Adresse.*Nur für die Anmeldung/ });
    await appears(mail, 'Formularfeld: Fehler oder Hilfetext nicht mit der Eingabe verknüpft');

    // Listenzeile: ein Knopf, der sich als Ganzes vorliest.
    await appears(page.getByRole('button', { name: '8 Spieler A Mittelfeld 2,1' }), 'Listenzeile hat nicht den erwarteten Namen');
    await appears(page.getByRole('progressbar', { name: 'Bewertung' }), 'Fortschrittsbalken ohne Rolle oder Namen');

    // Lade-Zustand: Fokus bleibt, zweiter Druck wirkungslos.
    await page.getByRole('button', { name: 'Laden zeigen' }).press('Enter');
    await appears(page.locator('button[aria-busy="true"]', { hasText: 'Speichert …' }), 'Knopf zeigt den Lade-Zustand nicht');
    check((await focused()) === 'Speichert …', 'Knopf verliert beim Laden den Fokus');

    // Menü: öffnen, Pfeile, Esc, Auswahl; die Kurzmeldung wird vorgelesen und macht rückgängig.
    const trigger = page.getByRole('button', { name: 'Aktionen für Spieler C' });
    await trigger.press('Enter');
    await appears(page.getByRole('menu', { name: 'Aktionen für Spieler C' }), 'Menü öffnet nicht mit Enter');
    await page.waitForFunction(() => document.activeElement?.getAttribute('role') === 'menuitem');
    await page.keyboard.press('Escape');
    await page.getByRole('menu').waitFor({ state: 'detached' });
    check((await focused()) === 'Aktionen für Spieler C', 'Fokus nach Esc nicht am Menü-Knopf');
    await trigger.press('ArrowDown');
    await page.waitForFunction(() => document.activeElement?.getAttribute('role') === 'menuitem');
    await page.keyboard.press('End');
    check((await focused()) === 'Löschen', 'Ende springt nicht auf den letzten Eintrag');
    check(await page.evaluate(() => document.querySelectorAll('tk-toast [role="status"]').length === 1), 'Vorlese-Bereich fehlt vor der Meldung');
    await page.keyboard.press('Enter');
    await appears(page.getByRole('status').filter({ hasText: /^Gelöscht$/ }), 'Kurzmeldung „Gelöscht“ steht nicht im Vorlese-Bereich');
    check((await trigger.count()) === 0, 'Löschen aus dem Menü wirkt nicht');
    await page.getByRole('button', { name: 'Rückgängig', exact: true }).press('Enter');
    await appears(trigger, '„Rückgängig“ stellt die Zeile nicht wieder her');
    await page.getByRole('button', { name: 'Fehler', exact: true }).press('Enter');
    await appears(page.getByRole('alert').filter({ hasText: /^Nicht gespeichert$/ }), 'Fehlermeldung ist kein Alarm');

    // Erster Einsatz: Reiter auf Anmeldung und Zugängen per Pfeiltaste.
    await page.goto(`${base}/anmelden?as=none`);
    await page.getByRole('tablist', { name: 'Anmeldeart' }).getByRole('tab', { name: 'Anmelden', selected: true }).press('ArrowRight');
    await appears(page.getByRole('tabpanel', { name: 'Einladungscode' }), 'Anmeldung: Pfeiltaste wechselt nicht zum Einladungscode');
    check((await focused()) === 'Einladungscode', 'Anmeldung: Fokus folgt dem Reiter nicht');
    await page.goto(`${base}/zugaenge`);
    await settle(page);
    await page.getByRole('tab', { name: /^Spieler/, selected: true }).press('End');
    await appears(page.getByRole('tabpanel', { name: /^Medizin/ }), 'Zugänge: „Ende“ wechselt nicht zu Medizin');
    await context.close();
  }
  return problems;
}

/** Läuft in der Seite: Kader-Zähler, zugleich Filter (SCRUM-533, SCRUM-325) – jeder ganz lesbar, 44 px, ohne Überlappen. */
function measureSquadMetrics() {
  const problems = [];
  const buttons = [...document.querySelectorAll('app-squad .bar-legend button')];
  const card = document.querySelector('app-squad .hero-panel').getBoundingClientRect();
  const boxes = buttons.map((button) => button.getBoundingClientRect());
  buttons.forEach((button, i) => {
    const name = button.textContent.trim();
    const box = boxes[i];
    const pill = button.querySelector('.pill').getBoundingClientRect();
    const range = document.createRange();
    range.selectNodeContents(button.querySelector('.pill > span'));
    const text = [...range.getClientRects()].filter((r) => r.width > 0);
    if (text.length !== 1) problems.push(`„${name}“ bricht um`);
    if (box.width < 43.5 || box.height < 43.5) problems.push(`„${name}“: Tippfläche ${Math.round(box.width)} × ${Math.round(box.height)} px`);
    for (const r of [...text, pill]) {
      if (r.left < box.left - 0.5 || r.right > box.right + 0.5 || r.top < box.top - 0.5 || r.bottom > box.bottom + 0.5) problems.push(`„${name}“ ragt aus seinem Knopf`);
    }
    if (box.left < card.left - 0.5 || box.right > card.right + 0.5) problems.push(`„${name}“ ragt aus der Karte`);
    for (const other of boxes.slice(i + 1)) {
      if (box.left < other.right - 0.5 && other.left < box.right - 0.5 && box.top < other.bottom - 0.5 && other.top < box.bottom - 0.5) problems.push(`„${name}“ überlappt einen anderen Zähler`);
    }
  });
  if (document.documentElement.scrollWidth > document.documentElement.clientWidth) problems.push('Seite scrollt seitlich');
  return { problems, count: buttons.length };
}

/** Kader-Statusübersicht am Handy mit sechs und vier Zählern, zweistelligen Zahlen und bis zu 200 % Schrift (SCRUM-533). */
export async function checkSquadMetrics(browser, base, openPage) {
  const problems = [];
  for (const width of [320, 360, 390, 430]) {
    const context = await browser.newContext({ viewport: { width, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: 'block' });
    const page = await openPage(context);
    for (const [query, expected] of [['', 6], ['?abwesend=aus', 4]]) {
      await page.goto(`${base}/kader${query}`);
      await page.locator('app-squad .bar-legend').waitFor();
      await settle(page);
      for (const percent of [100, 125, 150, 200]) {
        await page.evaluate((size) => {
          document.documentElement.style.fontSize = `${size}%`;
          dispatchEvent(new Event('resize'));
          for (const text of document.querySelectorAll('app-squad .bar-legend .pill > span')) text.textContent = text.textContent.replace(/\d+/, '28');
        }, percent);
        await page.waitForTimeout(150);
        const result = await page.evaluate(measureSquadMetrics);
        const where = `${width} px, ${percent} %, ${expected} Zähler`;
        if (result.count !== expected) problems.push(`${where}: ${result.count} Zähler gefunden`);
        problems.push(...result.problems.map((text) => `${where}: ${text}`));
      }
    }
    await context.close();
  }
  return problems;
}

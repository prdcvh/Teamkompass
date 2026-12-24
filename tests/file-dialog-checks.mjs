// SCRUM-521: Abgebrochene Dateiauswahl in einem Fenster (tk-dialog), aufgerufen aus responsive.test.mjs.
// Ein Betriebssystem-Dateifenster gibt es hier nicht: Ohne Abfangen weist der Testbrowser die Auswahl selbst ab und meldet
// dabei das echte „cancel“ am Dateifeld (reicht es nach oben weiter), so wie beim Antippen von „Abbrechen“.
const CSV = 'Datum;Uhrzeit;Heim/Gast;Gegner;Ort\n24.04.2099;10:30;Heim;FC Probe;Platz 1\n';

export async function checkFileCancel(page, base, check) {
  await page.goto(`${base}/events`);
  await page.waitForSelector('#tk-splash', { state: 'detached' });
  await page.evaluate(() => {
    window.fileCancels = 0;
    document.addEventListener('cancel', (event) => { if (event.target.type === 'file') window.fileCancels++; }, true);
  });
  const dialogs = page.locator('tk-dialog > dialog[open]');
  const rows = page.locator('tk-schedule-import-dialog .row');
  const field = page.locator('tk-schedule-import-dialog input[type="file"]');
  const waitForDialogs = (count) => page.waitForFunction((n) => document.querySelectorAll('tk-dialog > dialog[open]').length === n, count, { timeout: 3000 });
  /** Knopf drücken, Abbrechen abwarten und dem Fenster Zeit geben, (fälschlich) hinauszufahren. */
  const cancelSelection = async (button, when) => {
    const before = await page.evaluate(() => window.fileCancels);
    await page.getByRole('button', { name: button }).click();
    await page.waitForFunction((n) => window.fileCancels > n, before, { timeout: 3000 });
    await page.waitForTimeout(600);
    const open = (await dialogs.count()) === 1;
    check(open, `${when}: Abbrechen der Dateiauswahl schließt das Fenster`);
    return open;
  };

  await page.getByRole('button', { name: 'Spielplan importieren' }).first().click();
  await waitForDialogs(1);
  if (!(await cancelSelection('Datei wählen …', 'ohne Vorschau'))) return;

  await field.setInputFiles({ name: 'plan.csv', mimeType: 'text/csv', buffer: Buffer.from(CSV) });
  await rows.first().waitFor();
  if (!(await cancelSelection('Andere Datei wählen …', 'mit Vorschau'))) return;
  // Manche Browser leeren beim Abbrechen stattdessen das Feld und melden „change“ ohne Datei.
  await field.evaluate((input) => input.dispatchEvent(new Event('change', { bubbles: true })));
  check((await rows.count()) === 1, 'leere Auswahl: Vorschau weg');

  // Zwei Fenster übereinander: Esc schließt nur das obere, erst das nächste Esc den Import.
  await page.getByRole('button', { name: 'Erklärung: Wie muss die Datei aussehen?' }).click();
  await waitForDialogs(2);
  await page.keyboard.press('Escape');
  await waitForDialogs(1);
  check((await rows.count()) === 1, 'Esc in der Erklärung: Vorschau darunter weg');
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => !document.querySelector('tk-dialog > dialog[open], tk-dialog > dialog[popover]'), undefined, { timeout: 3000 });
}

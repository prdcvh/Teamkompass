/**
 * „Einstellungen“ unter „Ich“ für Spieler und Eltern im echten Browser (SCRUM-572): ein Tipp entfernt, Dunkelmodus per Tipp
 * und Tastatur, gilt nach dem Neuladen in jedem Tab, Zurück führt nach „Ich“, nichts ragt über den Rand, alles antippbar.
 * Aufgerufen aus responsive.test.mjs; liefert gefundene Probleme als Text.
 */
/* global document, localStorage, matchMedia, requestAnimationFrame */

import { openContext, settle, smallTargets } from './member-tab-checks.mjs';

const PAGE = '/ansicht/ich/einstellungen';

export async function checkMemberSettings(env, measure, design) {
  const problems = [];
  const sizes = [{ width: 390 }, { width: 390, dark: true }, { width: 320 }, { width: 390, font: 32 }, { width: 320, font: 32, dark: true }, { width: 1280, height: 900 }];
  await Promise.all(sizes.flatMap((size) => ['as=player', 'as=parent'].map(async (person) => {
    const { context, page } = await openContext(env, size);
    const mobile = size.width < 720;
    const where = `${size.width}px${size.font ? ' Schrift 200 %' : ''}${size.dark ? ' dunkel' : ''} ${person}`;
    const check = (ok, what) => { if (!ok) problems.push(`${where}: ${what}`); };
    const path = () => page.evaluate(() => location.pathname);
    const theme = () => page.evaluate(() => document.documentElement.dataset.theme ?? (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'));
    const look = async (state) => {
      await still(page);
      problems.push(...(await page.evaluate(measure)).map((text) => `${where} ${state}: ${text}`));
      problems.push(...(await design(page, size.font ? ['schrift', 'text'] : ['schrift', 'kontrast', 'flaechen', 'text'])).map((text) => `${where} ${state}: ${text}`));
      if (!mobile) return;
      const { small } = await page.evaluate(smallTargets, 'app-member-view, tk-tab-bar');
      problems.push(...small.map((text) => `${where} ${state}: Tippfläche unter 44 px: ${text}`));
    };
    const waitFor = (want) => page.waitForFunction((value) => location.pathname === value, want).catch(() => undefined);
    /** Der Seitenwechsel läuft mit Übergang: erst abwarten, dann urteilen. */
    const shows = (locator) => locator.waitFor({ timeout: 5000 }).then(() => true, () => false);

    await page.goto(`${env.base}/ansicht/ich?${person}`);
    await settle(page);
    const entry = page.locator(`app-member-view a[href="${PAGE}"]`);
    const box = await entry.boundingBox();
    check(box && box.height >= 43.9, 'Eintrag „Einstellungen“ unter 44 px');
    // Seit SCRUM-558 beginnt „Ich“ mit dem Profilkopf; die Einstellungen stehen direkt über „Zugang“.
    const hero = await page.locator('tk-member-hero').boundingBox();
    const access = await page.locator('tk-member-access').boundingBox();
    check(box && hero && access && hero.y < box.y && box.y + box.height <= access.y, 'Eintrag „Einstellungen“ nicht zwischen Profilkopf und „Zugang“');
    await look('Ich');
    await entry.click();
    await waitFor(PAGE);
    check(await path() === PAGE, `Eintrag führt nach ${await path()}`);
    const view = page.locator('tk-member-settings');
    await view.locator('h1').waitFor();
    await page.waitForTimeout(400);
    check((await view.locator('tk-card h2').allTextContents()).join() === 'Darstellung,Daten auf diesem Gerät', 'andere Karten als Darstellung und Gerätedaten');
    check(!(await page.locator('[data-tab="ich"]').isVisible()), '„Ich“ liegt sichtbar unter den Einstellungen');
    const active = await page.locator('tk-tab-bar a[aria-current], tk-sidebar ul.main a[aria-current]').allTextContents();
    check(active.map((text) => text.trim()).join() === 'Ich', `markiert ist „${active.join()}“ statt „Ich“`);
    await look('Einstellungen');

    // Tastatur: Schalter ansteuern und mit der Leertaste umlegen.
    const dark = view.getByRole('switch', { name: 'Dunkelmodus' });
    const before = await theme();
    check(await dark.isChecked() === (before === 'dark'), 'Schalterzustand passt nicht zum Modus');
    await dark.focus();
    await page.keyboard.press('Space');
    const after = before === 'dark' ? 'light' : 'dark';
    await page.waitForTimeout(400);
    check(await theme() === after && await dark.isChecked() === (after === 'dark'), 'Leertaste schaltet den Dunkelmodus nicht um');
    check(await page.evaluate(() => localStorage.getItem('teamkompass-theme')) === after, 'Wahl nicht gespeichert');
    await look('umgeschaltet');

    await page.getByRole('button', { name: 'Daten auf diesem Gerät löschen' }).click();
    await page.locator('dialog[open]').waitFor();
    await look('Rückfrage');
    await page.getByRole('button', { name: 'Abbrechen' }).click();

    // „‹ Ich“ am Kopf und Zurück/Vor im Browser.
    await view.locator('a.back').click();
    await waitFor('/ansicht/ich');
    check(await path() === '/ansicht/ich' && await shows(page.locator('[data-tab="ich"]')), '„‹ Ich“ führt nicht nach „Ich“');
    await page.goForward();
    await waitFor(PAGE);
    check(await shows(view.locator('h1')), 'Vor zeigt die Einstellungen nicht wieder');
    await page.goBack();
    await waitFor('/ansicht/ich');
    check(await path() === '/ansicht/ich', 'Browser-Zurück führt nicht nach „Ich“');

    // Neuladen: auf den Einstellungen selbst und in einem Tab ohne Schalter.
    // Nicht `settle`: Der erste Seitenkopf gehört zu den verdeckten Tabs.
    const settleSettings = async () => {
      await view.locator('h1').waitFor();
      await page.locator('#tk-splash').waitFor({ state: 'detached' });
      await page.waitForTimeout(400);
    };
    await page.goto(`${env.base}${PAGE}?${person}`);
    await settleSettings();
    await page.reload();
    await settleSettings();
    check(await path() === PAGE && await view.isVisible(), 'Neuladen verlässt die Einstellungen');
    check(await theme() === after && await view.getByRole('switch', { name: 'Dunkelmodus' }).isChecked() === (after === 'dark'), 'Wahl nach dem Neuladen weg');
    await view.locator('a.back').click();
    await waitFor('/ansicht/ich');
    check(await path() === '/ansicht/ich', '„‹ Ich“ führt nach dem Neuladen nicht nach „Ich“');
    await page.goto(`${env.base}/ansicht?${person}`);
    await settle(page);
    check(await page.evaluate(() => document.documentElement.dataset.theme) === after, 'Wahl gilt unter „Heute“ nach dem Neuladen nicht');
    problems.push(...(await checkDeviceData(page, `${env.base}${PAGE}?${person}`, look)).map((text) => `${where}: ${text}`));
    await context.close();
  })));
  // Dieselbe Karte in den Trainer-Einstellungen.
  await Promise.all([{ width: 390 }, { width: 1280, height: 900, dark: true }].map(async (size) => {
    const { context, page } = await openContext(env, size);
    problems.push(...(await checkDeviceData(page, `${env.base}/einstellungen?as=trainer`, async () => undefined)).map((text) => `${size.width}px Trainer: ${text}`));
    await context.close();
  }));
  return problems;
}

/**
 * Wartet, bis der offene Dialog steht: Am Desktop blendet er 180 ms lang ein, am Handy fährt er herein. Mitten im Einblenden
 * ist jeder Text blasser, als ihn jemand liest; gemessen wird der Zustand danach. Endlose Bewegungen (Ladekreis) zählen nicht.
 */
async function still(page) {
  await page.evaluate(async () => {
    const dialog = document.querySelector('dialog[open]');
    const finite = (animation) => Number.isFinite(Number(animation.effect?.getComputedTiming().endTime));
    await Promise.all((dialog?.getAnimations({ subtree: true }) ?? []).filter(finite).map((animation) => animation.finished.catch(() => undefined)));
    // Das Blatt am Handy bewegt core/motion ohne Animations-API: warten, bis es zwei Bilder lang an derselben Stelle steht.
    const top = () => dialog?.getBoundingClientRect().top;
    for (let last, same = 0, frames = 0; same < 2 && frames < 300; frames++) {
      await new Promise((next) => requestAnimationFrame(next));
      same = top() === last ? same + 1 : 0;
      last = top();
    }
  });
}

/** „Daten auf diesem Gerät löschen“ (SCRUM-573): Warnung, Löschen mit Neuladen und Meldung, ehrlicher Fehlschlag. */
async function checkDeviceData(page, url, look) {
  const problems = [];
  const card = page.locator('tk-device-data-card');
  const dialog = card.locator('dialog[open]');
  const open = async (state) => {
    await page.goto(url + state);
    await card.locator('h2').first().waitFor();
    await page.locator('#tk-splash').waitFor({ state: 'detached' });
    await card.getByRole('button', { name: 'Daten auf diesem Gerät löschen' }).click();
  };
  const shows = (text) => card.getByText(text).first().waitFor({ timeout: 8000 }).catch(() => problems.push(`„${text}“ erscheint nicht`));

  await open('&geraet=offen');
  await shows('Einige Änderungen sind noch nicht gespeichert');
  await look('Warnung vor dem Löschen');
  await dialog.getByRole('button', { name: 'Warten' }).click();
  await dialog.waitFor({ state: 'detached' });
  if (await card.locator('select').count()) problems.push('Aufbewahrungsdauer noch da');

  await open('&geraet=fehler');
  await dialog.getByRole('button', { name: 'Daten löschen' }).click();
  await shows('konnten nicht vollständig gelöscht werden');
  await look('Löschen fehlgeschlagen');

  await open('');
  const loaded = page.waitForEvent('load');
  await dialog.getByRole('button', { name: 'Daten löschen' }).click();
  await loaded;
  await shows('Die Daten auf diesem Gerät wurden gelöscht.');
  await look('gelöscht');
  return problems;
}

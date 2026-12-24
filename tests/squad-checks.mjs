/**
 * Kaderliste am Handy im echten Browser (SCRUM-325): Platz, Wischen mit echten Berührungen, Filter bleiben erhalten.
 * Erwartet die geöffnete Seite `/kader?kader=25`; liefert gefundene Probleme als Text.
 */
export async function checkSquadList(page, width) {
  const problems = [];
  const check = (ok, what) => { if (!ok) problems.push(what); };
  await page.waitForSelector('#tk-splash', { state: 'detached' });
  await page.setViewportSize({ width, height: 844 });
  await page.waitForTimeout(200);

  // Platz: Liste beginnt ohne Scrollen, mitten in der Liste stehen mindestens 10 ganze Zeilen zwischen den Leisten.
  const tabTop = await page.evaluate(() => document.querySelector('tk-tab-bar').getBoundingClientRect().top);
  const first = await page.locator('.cards li').first().boundingBox();
  check(first.y + first.height <= tabTop, `erste Zeile endet bei ${first.y + first.height}, Tab-Leiste ab ${tabTop}`);
  await page.evaluate(() => scrollTo(0, 700));
  await page.waitForTimeout(250);
  const whole = await page.evaluate(() => {
    const top = document.querySelector('.head-bar').getBoundingClientRect().bottom;
    const bottom = document.querySelector('tk-tab-bar').getBoundingClientRect().top;
    return [...document.querySelectorAll('.cards li')].filter((row) => row.getBoundingClientRect().top >= top - 0.5 && row.getBoundingClientRect().bottom <= bottom + 0.5).length;
  });
  check(whole >= 10, `nur ${whole} ganze Zeilen mitten in der Liste`);
  await page.evaluate(() => scrollTo(0, 0));
  await page.waitForTimeout(250);

  // Wischen.
  const cdp = await page.context().newCDPSession(page);
  const row = page.locator('tk-swipe-row').nth(1);
  const { y } = await row.boundingBox();
  const swipe = async (from, to, dy = 0) => {
    const at = (x, dyNow) => [{ x, y: y + 30 + dyNow }];
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: at(from, 0) });
    for (let i = 1; i <= 10; i++) {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: at(from + ((to - from) * i) / 10, (dy * i) / 10) });
      await page.waitForTimeout(20);
    }
    await page.waitForTimeout(120); // ohne Schwung loslassen
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await page.waitForTimeout(700);
  };
  const shift = () => row.locator('.swipe-content').evaluate((el) => Math.round(new DOMMatrix(getComputedStyle(el).transform).m41));
  await swipe(width - 40, width - 90);
  check(await shift() === 0, 'kurzes Wischen federt nicht zurück');
  await swipe(width - 40, width - 200);
  const tray = Math.round((await row.locator('.swipe-actions').boundingBox()).width);
  check(await shift() === -tray, `langes Wischen rastet nicht ein (${await shift()} statt ${-tray})`);
  for (const label of ['Bearbeiten', 'Status ändern']) {
    const seen = await row.locator('.swipe-actions button').filter({ hasText: label }).evaluate((el) => {
      const r = el.getBoundingClientRect();
      return { hit: el.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)), big: r.width >= 44 && r.height >= 44 };
    });
    check(seen.hit && seen.big, `„${label}“ nach dem Wischen nicht antippbar: ${JSON.stringify(seen)}`);
  }
  await swipe(60, 200);
  check(await shift() === 0, 'nach rechts wischen schließt nicht');
  await swipe(200, 195, -120);
  check(await shift() === 0 && await page.evaluate(() => scrollY) > 50, 'senkrecht wischen scrollt nicht');
  check(page.url().includes('/kader'), 'Wischen hat das Profil geöffnet');
  await page.evaluate(() => scrollTo(0, 0));

  // Filter und Sortierung überstehen den Weg ins Profil und zurück.
  await page.locator('.bar-legend button').first().tap();
  await page.getByRole('button', { name: /^Filtern und sortieren/ }).tap();
  await page.getByRole('button', { name: 'Name (A–Z)' }).tap();
  await page.getByRole('button', { name: 'Fertig' }).tap();
  await page.waitForFunction(() => !document.querySelector('tk-dialog > dialog[open], tk-dialog > dialog[popover]'));
  const state = () => page.evaluate(() => [...document.querySelectorAll('.active button, .cards .label')].map((el) => el.textContent.trim()).join('|'));
  const before = await state();
  await page.locator('.player-row').first().tap();
  await page.waitForURL('**/profile/**');
  await page.locator('.back').tap();
  await page.waitForURL('**/kader**');
  await page.waitForSelector('.cards li');
  check(before.startsWith('Fit|Sortiert: Name (A–Z)|') && await state() === before, `Filter nach dem Profil anders: „${before}“ / „${await state()}“`);
  await cdp.detach();
  return problems;
}

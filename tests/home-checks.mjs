// SCRUM-319 / SCRUM-527: Seite „Heute“ im Browser, bei fester Uhrzeit. Aufgerufen aus responsive.test.mjs, das Build, Server
// und Browser stellt. Liefert eine Liste von Problemen in Klartext.

/* global document, innerHeight, innerWidth */

/** Heute um `hour` Uhr nach der Uhr dieses Rechners – die Beispieldaten legen „heute“ genauso fest. */
export function atHour(hour) {
  const time = new Date();
  time.setHours(hour, 0, 0, 0);
  return time;
}
export const noon = () => atHour(12);

const SCENES = [
  { name: 'Training heute', url: '/start', hour: 12, action: 'Live-Modus starten' },
  { name: 'Spiel heute', url: '/start?heute=spiel', hour: 12, action: 'Anwesenheit eintragen' },
  { name: 'Training vorbei', url: '/start', hour: 21, action: 'Bewerten (14 offen)' },
  { name: 'kein Termin', url: '/start?termine=keine', hour: 12, action: 'Termin anlegen' },
  { name: 'leeres Team', url: '/start?as=fresh', hour: 12, action: 'Termin anlegen' },
];
const SIZES = [{ width: 390, height: 844, first: true }, { width: 320, height: 568, first: false }, { width: 1363, height: 936, first: true }];
const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';

async function open({ browser, cleanup, openPage }, { width, height, hour, userAgent }) {
  const mobile = width < 768;
  const context = await browser.newContext({ viewport: { width, height }, isMobile: mobile, hasTouch: mobile, serviceWorkers: 'block', userAgent });
  cleanup.add(`Heute ${width}`, () => context.close());
  const page = await openPage(context);
  await page.clock.setFixedTime(atHour(hour));
  return page;
}

async function load(page, url) {
  await page.goto(url);
  await page.waitForSelector('#tk-splash', { state: 'detached' });
  await page.waitForSelector('.next-action');
  await page.waitForSelector('app-home .tasks-card:not(:has(tk-skeleton))');
  await page.waitForSelector('.glance:not(:has(tk-skeleton))');
  await page.waitForTimeout(150);
}

/** Läuft im Browser: Was gehört auf den ersten Bildschirm, wie lang ist die Seite, passt alles in die Breite? */
function measureHome({ first }) {
  const problems = [];
  const end = document.querySelector('tk-tab-bar')?.getBoundingClientRect().top ?? innerHeight;
  for (const [name, selector] of [['Hauptaktion', '.next-action'], ['Aufgaben', '.tasks-card'], ['Kennzahlen', '.glance']]) {
    const bottom = document.querySelector(selector).getBoundingClientRect().bottom;
    if (first && bottom > end) problems.push(`${name} enden bei ${Math.round(bottom)} px, sichtbar sind ${Math.round(end)} px`);
  }
  if (first && document.documentElement.scrollHeight > innerHeight * 2) problems.push(`Seite ${document.documentElement.scrollHeight} px hoch, mehr als zwei Bildschirme`);
  if (document.documentElement.scrollWidth > innerWidth) problems.push('scrollt seitlich');
  if (document.querySelectorAll('.next-action').length !== 1) problems.push('nicht genau eine Hauptaktion');
  if (document.querySelectorAll('.glance > tk-stat').length > 4) problems.push('mehr als vier Kennzahlen');
  for (const link of document.querySelectorAll('app-home :is(.quick > a, .next-action, .next-details, .fold, .task, .all, .more)')) {
    const { width, height } = link.getBoundingClientRect();
    if (width && (height < 44 || width < 44)) problems.push(`Tippfläche „${link.textContent.trim()}“ nur ${Math.round(width)}×${Math.round(height)}`);
  }
  return problems;
}

export async function checkHome(env) {
  const failures = [];
  await Promise.all(SIZES.map(async (size) => {
    for (const scene of SCENES) {
      const page = await open(env, { ...size, hour: scene.hour });
      await load(page, env.base + scene.url);
      const where = `${size.width}×${size.height}, ${scene.name}`;
      const action = (await page.locator('.next-action').innerText()).trim();
      if (action !== scene.action) failures.push(`${where}: Hauptaktion „${action}“ statt „${scene.action}“`);
      failures.push(...(await page.evaluate(measureHome, size)).map((problem) => `${where}: ${problem}`));
      await page.context().close();
    }
  }));

  // Wege: Schnellzugriff und „Alle“ → Aufgaben → Spieler → zurück; Wetterzeile klappt auf; „Bewerten“ öffnet die Bewertung.
  const page = await open(env, { width: 390, height: 844, hour: 12 });
  const expect = (ok, what) => { if (!ok) failures.push(what); };
  for (const way of ['.quick a[href="/aufgaben"]', 'app-home-tasks .all']) {
    await load(page, `${env.base}/start`);
    await page.locator(way).tap();
    await page.waitForURL('**/aufgaben');
    const hint = page.locator('[data-testid="alert-hint"]').first();
    await hint.waitFor();
    expect((await page.locator('.back').innerText()).trim() === 'Heute', `${way}: „Zurück“ heißt nicht „Heute“`);
    // Der ganze Hinweis ist antippbar, nicht nur der Name.
    const box = await hint.boundingBox();
    await page.touchscreen.tap(box.x + box.width - 12, box.y + box.height - 12);
    await page.waitForURL(/\/profile\/p\d+/);
    await page.goBack();
    await page.waitForURL('**/aufgaben');
    await page.locator('.back').tap();
    await page.waitForURL('**/start');
  }
  await load(page, `${env.base}/start`);
  const clothing = page.locator('app-home-next tk-clothing');
  await page.locator('app-home-next .fold').waitFor();
  expect(!(await clothing.isVisible()), 'Kleidungsempfehlung nicht zugeklappt');
  await page.locator('app-home-next .fold').tap();
  await clothing.waitFor({ state: 'visible' });
  await page.locator('app-home-tasks .task').first().tap();
  await page.waitForURL(/\/(profile|events)\//);

  const evening = await open(env, { width: 390, height: 844, hour: 21 });
  await load(evening, `${env.base}/start`);
  await evening.locator('.next-action').tap();
  await evening.waitForURL('**/events/e5');
  await evening.getByRole('tab', { name: 'Bewertung', selected: true }).waitFor().catch(() => failures.push('„Bewerten“ öffnet nicht den Bereich „Bewertung“'));

  // iPhone: Der Startbildschirm-Hinweis ist eine schmale Zeile hinter dem Wichtigen und lässt sich schließen.
  const phone = await open(env, { width: 390, height: 844, hour: 12, userAgent: IPHONE });
  await load(phone, `${env.base}/start`);
  const row = phone.locator('tk-install-hint .hint');
  const [hint, glance] = [await row.boundingBox(), await phone.locator('.glance').boundingBox()];
  expect(hint.height <= 56 && hint.y > glance.y + glance.height, `Startbildschirm-Hinweis ${Math.round(hint.height)} px hoch bei ${Math.round(hint.y)} px`);
  await row.locator('.later').tap();
  await row.waitFor({ state: 'detached' });
  return failures;
}

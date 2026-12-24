// SCRUM-315: gedrückter Zustand, Seitenwechsel und Geräte-Vorgaben im Browser geprüft.
// Aufgerufen aus responsive.test.mjs, das Build, Server und Browser stellt. Jede Prüfung liefert eine Liste von Problemen.

const PHONE = { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: 'block' };

async function openAs(env, name, options, features = []) {
  const context = await env.browser.newContext(options);
  env.cleanup.add(name, () => context.close());
  const page = await env.openPage(context);
  const session = await context.newCDPSession(page);
  if (features.length) await session.send('Emulation.setEmulatedMedia', { features });
  const touch = (type, x, y) => session.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
  return { page, touch };
}

async function visit(page, url) {
  await page.goto(url);
  await page.waitForSelector('main, form, h1');
  await page.waitForSelector('#tk-splash', { state: 'detached' });
  await page.waitForTimeout(200);
}

const middle = (locator) => locator.boundingBox().then((box) => ({ x: box.x + box.width / 2, y: box.y + box.height / 2 }));

/** Läuft im Browser: Welche bedienbaren Elemente sehen mit `data-pressed` genauso aus wie ohne? */
function unmarked() {
  const look = (el) => [el, ...el.querySelectorAll('*'), ...(el.matches('input') && el.nextElementSibling ? [el.nextElementSibling] : [])].slice(0, 12).map((part) => {
    const [style, after] = [getComputedStyle(part), getComputedStyle(part, '::after')];
    return [style.backgroundImage, style.backgroundColor, style.boxShadow, style.scale, style.transform, style.textDecorationThickness, after.backgroundColor].join();
  }).join('|');
  const same = new Set();
  for (const el of document.querySelectorAll('button:not(:disabled), a[href], summary, label, [role="button"]')) {
    // data-show: Beispiele im Styleguide, die ohnehin dauerhaft gedrückt aussehen.
    if (el.matches('[aria-disabled="true"], [data-show="pressed"]') || !el.checkVisibility({ checkVisibilityCSS: true })) continue;
    if (el.tagName === 'LABEL' && !['checkbox', 'radio', 'file'].includes(el.control?.type)) continue;
    const parts = [el, el.control].filter(Boolean);
    const before = look(el);
    const size = [el.offsetWidth, el.offsetHeight].join();
    parts.forEach((part) => part.setAttribute('data-pressed', ''));
    if (look(el) === before) same.add(`${el.tagName.toLowerCase()}.${el.className} ohne gedrückten Zustand`);
    if ([el.offsetWidth, el.offsetHeight].join() !== size) same.add(`${el.tagName.toLowerCase()}.${el.className} ändert gedrückt seine Größe`);
    parts.forEach((part) => part.removeAttribute('data-pressed'));
  }
  return [...same];
}

/** Kriterien 1 und 2: sofort beim Aufsetzen, wegziehen löst nichts aus, und zwar überall. */
export async function checkPressed(env, routes) {
  const failures = [];
  const expect = (ok, what) => { if (!ok) failures.push(what); };
  const queue = [...routes];
  const everywhere = [1, 2].map(async (worker) => {
    const { page } = await openAs(env, `Gedrückt ${worker}`, PHONE);
    for (let route = queue.shift(); route; route = queue.shift()) {
      await visit(page, env.base + route);
      await page.addStyleTag({ content: '* { transition: none !important }' });
      failures.push(...(await page.evaluate(unmarked)).map((problem) => `${route}: ${problem}`));
    }
  });
  const { page, touch } = await openAs(env, 'Finger', PHONE);
  await visit(page, `${env.base}/kader`);
  const marked = () => page.evaluate(() => document.querySelectorAll('[data-pressed]').length);
  for (const [name, locator] of [
    ['Zeile', page.locator('app-squad .player-row').nth(1)],
    ['Tab', page.locator('tk-tab-bar a').nth(1)],
    ['Knopf', page.getByRole('button', { name: /^Filtern und sortieren/ })],
  ]) {
    const { x, y } = await middle(locator);
    await touch('touchStart', x, y);
    expect(await marked() > 0, `${name}: beim Berühren nicht gedrückt`);
    await touch('touchMove', x, y - 60);
    await page.waitForTimeout(30);
    expect(await marked() === 0, `${name}: nach dem Wegziehen noch gedrückt`);
    await touch('touchEnd');
    await page.waitForTimeout(250);
    expect(page.url().endsWith('/kader') && !(await page.locator('dialog[open]').count()), `${name}: Wegziehen und Loslassen löst etwas aus`);
    await page.evaluate(() => scrollTo(0, 0));
    await page.waitForTimeout(100);
  }
  // Maus: Taste auf dem Knopf gedrückt, daneben losgelassen.
  const mouse = await openAs(env, 'Maus', { viewport: { width: 1365, height: 900 }, serviceWorkers: 'block' });
  await visit(mouse.page, `${env.base}/kader`);
  const add = await middle(mouse.page.getByRole('button', { name: 'Spieler anlegen' }).first());
  await mouse.page.mouse.move(add.x, add.y);
  await mouse.page.mouse.down();
  expect(await mouse.page.locator('[data-pressed]').count() === 1, 'Maus: Knopf nicht gedrückt');
  await mouse.page.mouse.move(add.x, add.y + 200, { steps: 3 });
  expect(await mouse.page.locator('[data-pressed]').count() === 0, 'Maus: nach dem Wegziehen noch gedrückt');
  await mouse.page.mouse.up();
  expect(await mouse.page.locator('dialog[open]').count() === 0, 'Maus: Wegziehen öffnet den Dialog');
  await Promise.all(everywhere);
  return failures;
}

/** Schreibt je Seitenwechsel auf, was sich bewegt; `slow` verlängert ihn, damit man mitten hinein tippen kann. */
async function record(page, slow = false) {
  await page.evaluate(() => {
    window.__moves = [];
    window.__transitions = 0;
    const start = document.startViewTransition.bind(document);
    document.startViewTransition = (update) => {
      const transition = start(update);
      window.__transitions++;
      transition.ready.then(() => window.__moves.push({
        move: document.documentElement.dataset.pageMove,
        names: document.getAnimations().filter((a) => a.effect.pseudoElement?.includes('(root)')).map((a) => a.animationName).sort().join(' '),
        transforms: document.getAnimations().some((a) => a.effect.pseudoElement && a.effect.getKeyframes().some((k) => 'transform' in k)),
        ms: Math.max(...document.getAnimations().filter((a) => a.effect.pseudoElement?.startsWith('::view-transition')).map((a) => a.effect.getComputedTiming().endTime)),
      }), () => undefined);
      return transition;
    };
  });
  if (slow) await page.addStyleTag({ content: ':root { --tk-page-time: 3s !important; --tk-fade-time: 3s !important }' });
}

const moves = (page) => page.evaluate(() => window.__moves.splice(0));
const calm = (page) => page.waitForFunction(() => !document.documentElement.dataset.pageMove && document.querySelector('main'));

/** Kriterien 3, 5 und 7, soweit ohne iPhone prüfbar. */
export async function checkMoves(env) {
  const failures = [];
  const expect = (ok, what) => { if (!ok) failures.push(what); };
  const SLIDE = { forward: 'tk-page--behind tk-page--from-right', back: 'tk-page--from-behind tk-page--to-right' };

  const { page } = await openAs(env, 'Wechsel', PHONE);
  await visit(page, `${env.base}/kader`);
  await record(page);
  const step = async (what, action, url, move) => {
    await action();
    await page.waitForURL(url);
    await page.waitForFunction(() => window.__moves.length > 0, null, { timeout: 3000 }).catch(() => undefined);
    const [seen] = await moves(page);
    expect(seen?.move === move && seen.ms <= 350 && (SLIDE[move] ? seen.names === SLIDE[move] : !seen.transforms), `${what}: ${JSON.stringify(seen)}`);
    await calm(page);
  };
  await step('Kader → Profil', () => page.locator('app-squad .player-row').nth(1).tap(), '**/profile/**', 'forward');
  await step('„‹ Kader“', () => page.locator('.back').tap(), '**/kader', 'back');
  await step('Tab Termine', () => page.locator('tk-tab-bar a').nth(1).tap(), '**/events', 'fade');
  await step('Zurück am Gerät (Tabwechsel)', () => page.goBack(), '**/kader', 'fade');
  // Meldet der Browser eine eigene Bewegung (Zurück-Wischgeste), kommt keine zweite dazu.
  await step('Kader → Profil', () => page.locator('app-squad .player-row').nth(1).tap(), '**/profile/**', 'forward');
  await page.evaluate(() => {
    window.__transitions = 0;
    Object.defineProperty(PopStateEvent.prototype, 'hasUAVisualTransition', { configurable: true, get: () => true });
  });
  await page.goBack();
  await page.waitForURL('**/kader');
  await page.waitForSelector('app-squad .player-row');
  expect(await page.evaluate(() => window.__transitions) === 0, 'Wischgeste des Browsers: zusätzlicher Übergang der App');

  // Mitten im Wechsel bedienbar: Der Tipp auf „‹“ zählt sofort, mit Finger und Maus.
  for (const [name, options] of [['Finger', PHONE], ['Maus', { viewport: PHONE.viewport, serviceWorkers: 'block' }]]) {
    const { page: slow, touch } = await openAs(env, `Mitten im Wechsel ${name}`, options);
    await visit(slow, `${env.base}/kader`);
    await record(slow, true);
    await slow.locator('app-squad .player-row').nth(1).click();
    await slow.waitForURL('**/profile/**');
    await slow.waitForFunction(() => window.__moves.length > 0);
    const { x, y } = await middle(slow.locator('.back'));
    const began = Date.now();
    if (name === 'Finger') { await touch('touchStart', x, y); await touch('touchEnd'); } else await slow.mouse.click(x, y);
    await slow.waitForURL('**/kader', { timeout: 2000 }).catch(() => failures.push(`${name}: Tipp während des Wechsels geht verloren`));
    expect(Date.now() - began < 2000, `${name}: Tipp wartet auf das Ende des Wechsels`);
  }

  const { page: reduced } = await openAs(env, 'Bewegung reduziert', { ...PHONE, reducedMotion: 'reduce' });
  await visit(reduced, `${env.base}/kader`);
  await record(reduced);
  await reduced.locator('app-squad .player-row').nth(1).tap();
  await reduced.waitForURL('**/profile/**');
  await reduced.waitForFunction(() => window.__moves.length > 0);
  const [seen] = await moves(reduced);
  expect(!seen.transforms && seen.ms <= 200 && seen.names.includes('fade'), `Bewegung reduzieren: ${JSON.stringify(seen)}`);

  for (const colorScheme of ['light', 'dark']) {
    const { page: contrast } = await openAs(env, `Kontrast ${colorScheme}`, { ...PHONE, colorScheme }, [{ name: 'prefers-contrast', value: 'more' }, { name: 'prefers-color-scheme', value: colorScheme }]);
    await visit(contrast, `${env.base}/kader`);
    const lines = await contrast.evaluate(() => {
      const style = getComputedStyle(document.documentElement);
      return { ink: style.getPropertyValue('--tk-ink'), strong: style.getPropertyValue('--tk-line-strong'), tabs: getComputedStyle(document.querySelector('tk-tab-bar')).borderTopWidth };
    });
    expect(lines.ink === lines.strong && lines.tabs === '1px', `Kontrast erhöhen (${colorScheme}): ${JSON.stringify(lines)}`);
  }
  const { page: solid } = await openAs(env, 'Transparenz', PHONE, [{ name: 'prefers-reduced-transparency', value: 'reduce' }]);
  await visit(solid, `${env.base}/kader`);
  await solid.getByRole('button', { name: /^Filtern und sortieren/ }).tap();
  await solid.waitForSelector('dialog[open]');
  const back = await solid.evaluate(() => getComputedStyle(document.querySelector('dialog[open]'), '::backdrop').backdropFilter);
  expect(back === 'none', `Transparenz reduzieren: Dialog-Hintergrund ${back}`);
  return failures;
}

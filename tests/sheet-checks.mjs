// SCRUM-316: Prüfungen für das Blatt von unten (tk-dialog) im echten Browser mit nachgestelltem Finger.
// Aufgerufen aus responsive.test.mjs (dort wird der e2e-Build einmal gebaut).
const pause = (ms) => new Promise((done) => setTimeout(done, ms));

/** Finger über das DevTools-Protokoll: erzeugt wie ein echter Finger Pointer- und Touch-Events samt Scrollen. */
export async function finger(page) {
  const session = await page.context().newCDPSession(page);
  const send = (type, points) => session.send('Input.dispatchTouchEvent', { type, touchPoints: points });
  const hand = {
    down: (x, y) => send('touchStart', [{ x, y }]),
    move: (x, y) => send('touchMove', [{ x, y }]),
    up: () => send('touchEnd', []),
    /** Gleichmäßiger Zug; `hold` hält vor dem Loslassen still (kein Schwung mehr). */
    async drag(x, from, to, { ms = 200, steps = 12, hold = 0, release = true } = {}) {
      await hand.down(x, from);
      for (let i = 1; i <= steps; i++) {
        await pause(ms / steps);
        await hand.move(x, from + ((to - from) * i) / steps);
      }
      if (hold) await pause(hold);
      if (release) await hand.up();
    },
  };
  return hand;
}

/** Oberster offener Dialog: Lage des Blatts, Aktionsleiste, Scrollstand, Fokus. */
const readSheet = (page) => page.evaluate(() => {
  const dialog = [...document.querySelectorAll('tk-dialog > dialog[open]')].at(-1);
  if (!dialog) return null;
  const panel = dialog.querySelector(':scope > .panel');
  const bar = [...panel.querySelectorAll('menu, .actions, .confirm-actions')].at(-1);
  const box = (el) => { const { top, bottom, left, width, height } = el.getBoundingClientRect(); return { top, bottom, left, width, height }; };
  return {
    sheet: box(dialog), bar: bar && box(bar), close: box(panel.querySelector(':scope > header .close')), scroll: panel.scrollTop, height: dialog.dataset.height,
    focusInside: !!document.activeElement?.closest('dialog'),
  };
});

/** Wartet, bis das Blatt ruht (Lage über mehrere Bilder gleich), und liefert seine Werte. */
async function settled(page) {
  await page.evaluate(() => new Promise((done, fail) => {
    const top = () => [...document.querySelectorAll('tk-dialog > dialog')].filter((el) => el.open || el.matches('[popover]')).map((el) => el.getBoundingClientRect().top).join();
    const started = performance.now();
    let before = top();
    let frames = 0;
    const step = () => {
      const now = top();
      frames = now === before ? frames + 1 : 0;
      before = now;
      if (frames > 8) done();
      else if (performance.now() - started > 5000) fail(new Error('Blatt kommt nicht zur Ruhe'));
      else requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }));
  return readSheet(page);
}

async function openSheet(page, name) {
  const trigger = page.getByRole('button', { name }).first();
  await trigger.tap();
  await page.waitForFunction(() => document.querySelector('tk-dialog > dialog[open]'));
  return trigger;
}

const isFocused = (locator) => locator.evaluate((el) => el === document.activeElement);
const prompt = (page) => page.getByRole('alertdialog', { name: 'Änderungen verwerfen?' });

/** Handy (390 × 844, Touch). `check(ok, message)` sammelt Fehler. */
export async function checkPhoneSheet(page, base, check) {
  const hand = await finger(page);
  const near = (a, b, tolerance = 2) => Math.abs(a - b) <= tolerance;
  const visit = async (path) => {
    await page.goto(base + path);
    await page.waitForSelector('#tk-splash', { state: 'detached' });
  };

  // Kurzer Dialog: fährt ein, halbe Höhe, Leiste unten, × 44 px, Fokus im Blatt.
  await visit('/gegneranalyse');
  await page.evaluate(() => {
    window.tops = [];
    const watch = () => {
      const dialog = document.querySelector('tk-dialog > dialog[open]');
      if (dialog) window.tops.push([dialog.getBoundingClientRect().top, Number(getComputedStyle(dialog, '::backdrop').opacity)]);
      requestAnimationFrame(watch);
    };
    watch();
  });
  let trigger = await openSheet(page, /löschen/i);
  let now = await settled(page);
  const tops = await page.evaluate(() => window.tops);
  check(tops[0][0] > 700 && tops[0][1] < 0.3, `Blatt startet nicht unten bzw. Hintergrund nicht hell (${tops[0]})`);
  check(tops.some(([top]) => top > 480 && top < 780), 'keine Zwischenbilder beim Einfahren');
  check(tops.at(-1)[1] === 1, 'Hintergrund am Ende nicht abgedunkelt');
  check(now.height === 'half' && near(now.sheet.height, 422), `kurzer Dialog nicht halbhoch (${now.sheet.height})`);
  check(near(now.bar.bottom, 844), `Aktionsleiste nicht unten (${now.bar.bottom})`);
  check(now.close.width >= 44 && now.close.height >= 44, `× kleiner als 44 px (${now.close.width}×${now.close.height})`);
  check(now.focusInside, 'Fokus nicht im Blatt');

  // Am Griff ziehen: 1:1 ab der gegriffenen Stelle; langsam losgelassen federt es zurück.
  const grip = now.sheet.top + 12;
  await hand.drag(195, grip, grip + 90, { hold: 200, release: false });
  now = await readSheet(page);
  check(near(now.sheet.top, 422 + 90), `folgt dem Finger nicht 1:1 (${now.sheet.top - 422} statt 90)`);
  await hand.up();
  now = await settled(page);
  check(now && near(now.sheet.top, 422), 'federt nach kurzem, langsamem Zug nicht zurück');

  // Gummiband nach oben: gibt nach, aber deutlich weniger als der Finger.
  await hand.drag(195, grip, grip - 200, { hold: 150, release: false });
  now = await readSheet(page);
  check(now.sheet.top < 422 - 30 && now.sheet.top > 422 - 120, `kein Gummiband nach oben (${422 - now.sheet.top} px bei 200 px Zug)`);
  await hand.up();
  now = await settled(page);
  check(now && near(now.sheet.top, 422), 'federt nach dem Gummiband nicht zurück');

  // Weit unten, aber Wisch nach oben: bleibt offen. Danach kurzer kräftiger Wisch nach unten: schließt, Fokus zurück.
  await hand.down(195, grip);
  for (const y of [100, 200, 300]) { await pause(30); await hand.move(195, grip + y); }
  for (const y of [285, 265, 240, 215]) { await pause(16); await hand.move(195, grip + y); }
  await hand.up();
  check(await settled(page), 'schließt trotz Wisch nach oben');
  await hand.drag(195, grip, grip + 70, { ms: 50, steps: 5 });
  check((await settled(page)) === null, 'schließt nach kräftigem Wisch nicht');
  check(await isFocused(trigger), 'Fokus nach dem Wegziehen nicht am auslösenden Knopf');

  // Während es hinausfährt wieder greifen und umkehren.
  await openSheet(page, /löschen/i);
  await settled(page);
  await page.getByRole('button', { name: 'Schließen' }).tap();
  await page.waitForFunction(() => document.querySelector('tk-dialog > dialog[open]').getBoundingClientRect().top > 470);
  await hand.down(195, 760);
  const caught = await readSheet(page);
  check(caught && caught.sheet.top < 840, 'Blatt ließ sich beim Hinausfahren nicht greifen');
  await pause(120);
  check(near((await readSheet(page))?.sheet.top ?? 0, caught?.sheet.top ?? -1, 1), 'gegriffenes Blatt bewegt sich weiter');
  for (let i = 1; i <= 6; i++) { await pause(16); await hand.move(195, 760 - i * 20); }
  await hand.up();
  now = await settled(page);
  check(now && near(now.sheet.top, 422), 'Blatt kehrt nach dem Greifen nicht um');

  // Tipp daneben und Esc.
  await page.touchscreen.tap(195, 60);
  check((await settled(page)) === null, 'Tipp daneben schließt nicht');
  trigger = await openSheet(page, /löschen/i);
  await settled(page);
  await page.keyboard.press('Escape');
  check((await settled(page)) === null, 'Esc schließt nicht');
  check(await isFocused(trigger), 'Fokus nach Esc nicht am auslösenden Knopf');

  // Langes Blatt: Inhalt scrollt zuerst; am Anfang angekommen, folgt das Blatt im selben Zug.
  await visit('/styleguide');
  await openSheet(page, 'Langes Blatt öffnen');
  now = await settled(page);
  check(now.height === 'tall', 'langes Blatt nicht hoch');
  const top = now.sheet.top;
  await hand.drag(195, 700, 450, { hold: 200 });
  now = await settled(page);
  check(now.scroll > 100 && near(now.sheet.top, top), `Wisch nach oben scrollt nicht den Inhalt (${now.scroll})`);
  const scrolled = now.scroll;
  await hand.drag(195, 300, 360, { hold: 200 });
  now = await settled(page);
  check(now && now.scroll < scrolled && near(now.sheet.top, top), 'gescrollter Inhalt: Ziehen bewegt das Blatt statt des Inhalts');
  await hand.drag(195, 250, 800, { ms: 900, steps: 50, hold: 200, release: false });
  now = await readSheet(page);
  check(now.scroll === 0 && now.sheet.top > top + 60, `am oberen Ende übernimmt das Blatt nicht (Scroll ${now.scroll}, Blatt +${now.sheet.top - top})`);
  await hand.up();
  await settled(page);
  if (!(await readSheet(page))) await openSheet(page, 'Langes Blatt öffnen');
  await settled(page);
  // Schalter wirken sofort und sind keine ungespeicherte Eingabe; Link schließt und wechselt die Seite.
  const toggle = page.getByRole('switch', { name: 'Sofort wirkender Schalter' });
  await toggle.tap();
  await toggle.tap();
  await toggle.tap();
  await hand.drag(195, top + 12, top + 160, { ms: 60, steps: 5 });
  check((await settled(page)) === null, 'langes Blatt schließt nach Umschalten eines Schalters nicht durch Wegziehen');
  await openSheet(page, 'Langes Blatt öffnen');
  await settled(page);
  await page.getByRole('link', { name: 'Wissen öffnen' }).tap();
  await page.waitForURL('**/wissen');
  check((await settled(page)) === null, 'langes Blatt bleibt nach der Auswahl offen');

  // Formular: hoch, Rückfrage nur bei geänderten Eingaben, keine Rückfrage nach dem Speichern.
  await visit('/kader');
  trigger = await openSheet(page, 'Spieler anlegen');
  now = await settled(page);
  const formTop = now.sheet.top + 12;
  check(now.height === 'tall' && near(now.bar.bottom, 844), 'Formular nicht hoch bzw. Leiste nicht unten');
  await hand.drag(195, formTop, formTop + 160, { ms: 60, steps: 5 });
  check((await settled(page)) === null, 'unverändertes Formular fragt nach oder schließt nicht');
  await openSheet(page, 'Spieler anlegen');
  await settled(page);
  const name = page.locator('tk-player-dialog input').first();
  await name.fill('Test Person');
  await hand.drag(195, formTop, formTop + 160, { ms: 60, steps: 5 });
  await prompt(page).waitFor();
  now = await settled(page);
  check(now && near(now.sheet.top + 12, formTop), 'Blatt steht während der Rückfrage nicht offen');
  await prompt(page).getByRole('button', { name: 'Weiter bearbeiten' }).tap();
  check((await name.inputValue()) === 'Test Person', 'Eingabe nach „Weiter bearbeiten“ weg');
  check((await prompt(page).count()) === 0, 'Rückfrage bleibt stehen');

  // Bildschirmtastatur nachgestellt: sichtbarer Bereich 844 → 500 px.
  await page.evaluate(() => {
    Object.defineProperty(window.visualViewport, 'height', { configurable: true, get: () => 500 });
    [...document.querySelectorAll('tk-player-dialog input:not([type="checkbox"])')].at(-1).focus();
    window.visualViewport.dispatchEvent(new Event('resize'));
  });
  now = await settled(page);
  const field = await page.evaluate(() => { const { top: a, bottom: b } = document.activeElement.getBoundingClientRect(); return { top: a, bottom: b }; });
  check(near(now.bar.bottom, 500) && now.sheet.top >= 0, `Aktionsleiste nicht über der Tastatur (${now.bar.bottom})`);
  check(field.top >= now.close.bottom && field.bottom <= now.bar.top, `aktives Feld verdeckt (${field.top}–${field.bottom}, Leiste ab ${now.bar.top})`);
  await page.evaluate(() => { delete window.visualViewport.height; window.visualViewport.dispatchEvent(new Event('resize')); });
  now = await settled(page);
  check(near(now.bar.bottom, 844), 'Blatt kehrt nach dem Schließen der Tastatur nicht zurück');

  await hand.drag(195, formTop, formTop + 160, { ms: 60, steps: 5 });
  await prompt(page).getByRole('button', { name: 'Verwerfen' }).tap();
  check((await settled(page)) === null, '„Verwerfen“ schließt nicht');
  check(await isFocused(trigger), 'Fokus nach „Verwerfen“ nicht am auslösenden Knopf');
  // Über das Menü „…“ der Zeile, das am Handy nur per Tastatur, Vorleseprogramm oder langem Drücken erscheint (SCRUM-325).
  await page.getByRole('button', { name: /^Aktionen für/ }).first().press('Enter');
  await page.getByRole('menuitem', { name: 'Bearbeiten' }).tap();
  await settled(page);
  await name.fill('Test Person');
  await page.locator('tk-player-dialog').getByRole('button', { name: 'Speichern' }).tap();
  await page.waitForFunction(() => !document.querySelector('tk-dialog > dialog[open]'));
  check((await prompt(page).count()) === 0, 'Rückfrage nach dem Speichern');
  await page.waitForFunction(() => !document.querySelector('tk-dialog > dialog[popover]'), undefined, { timeout: 3000 });

  // Dialog aus einem Dialog heraus (Bearbeiten → Löschen): Fokus landet am Ende beim ersten Auslöser.
  await visit('/events/e1');
  trigger = await openSheet(page, 'Event bearbeiten');
  await settled(page);
  await page.getByRole('button', { name: 'Event löschen' }).tap();
  await page.locator('tk-event-delete-dialog dialog[open]').waitFor();
  await settled(page);
  await page.locator('tk-event-delete-dialog').getByRole('button', { name: 'Abbrechen' }).tap();
  check((await settled(page)) === null, 'Löschen-Rückfrage bleibt offen');
  check(await isFocused(trigger), 'Fokus nach Bearbeiten → Löschen → Abbrechen nicht am Auslöser');

  // Hilfe („?“) im Formular: Ziehen und Esc betreffen nur das obere Blatt.
  await page.waitForFunction(() => !document.querySelector('tk-dialog > dialog[popover]'));
  await openSheet(page, 'Event bearbeiten');
  const outer = await settled(page);
  await page.getByRole('button', { name: 'Erklärung: Wohin mit Gesundheitsangaben?' }).tap();
  now = await settled(page);
  check(now.height === 'half', 'Hilfe im Formular nicht als halbes Blatt');
  await hand.drag(195, now.sheet.top + 12, now.sheet.top + 90, { ms: 50, steps: 5 });
  now = await settled(page);
  check(now && near(now.sheet.top, outer.sheet.top), 'Wegziehen der Hilfe schließt oder verschiebt das Formular darunter');
}

/** „Bewegung reduzieren“ am Handy: kein Fahren, nur Überblenden; Ziehen und Schließen gehen weiter. */
export async function checkReducedMotion(page, base, check) {
  const hand = await finger(page);
  await page.goto(`${base}/gegneranalyse`);
  await page.waitForSelector('#tk-splash', { state: 'detached' });
  await openSheet(page, /löschen/i);
  const { sheet } = await readSheet(page);
  check(Math.abs(sheet.top - 422) <= 2, `fährt trotz „Bewegung reduzieren“ ein (${sheet.top})`);
  check(await page.evaluate(() => document.getAnimations().some((a) => a.effect?.getKeyframes().some((k) => 'opacity' in k))), 'kein Überblenden');
  await settled(page);
  await hand.drag(195, sheet.top + 12, sheet.top + 82, { ms: 50, steps: 5 });
  await page.waitForFunction(() => !document.querySelector('tk-dialog > dialog[open]'), undefined, { timeout: 3000 });
  await page.waitForFunction(() => !document.querySelector('tk-dialog > dialog[popover]'), undefined, { timeout: 3000 });
}

/** Desktop: Fenster in der Mitte, kein Griff, blendet kurz ein; Esc und Klick daneben schließen. */
export async function checkDesktopDialog(page, base, check) {
  await page.goto(`${base}/kader`);
  await page.waitForSelector('#tk-splash', { state: 'detached' });
  const trigger = page.getByRole('button', { name: 'Spieler anlegen' }).first();
  for (const close of [() => page.keyboard.press('Escape'), () => page.mouse.click(20, 20), () => page.getByRole('button', { name: 'Schließen' }).click()]) {
    await trigger.click();
    await page.waitForFunction(() => document.querySelector('tk-dialog > dialog[open]'));
    check(await page.evaluate(() => document.getAnimations().length > 0), 'Desktop: kein Einblenden');
    await pause(250);
    const view = await page.evaluate(() => {
      const dialog = document.querySelector('tk-dialog > dialog[open]');
      const box = dialog.getBoundingClientRect();
      return { dx: box.left - (innerWidth - box.right), dy: box.top - (innerHeight - box.bottom), grip: getComputedStyle(dialog.querySelector('header'), '::before').content, inside: !!document.activeElement.closest('dialog') };
    });
    check(Math.abs(view.dx) < 2 && Math.abs(view.dy) < 2, `Desktop: Fenster nicht in der Mitte (${view.dx}, ${view.dy})`);
    check(view.grip === 'none' && view.inside, 'Desktop: Griff sichtbar oder Fokus nicht im Fenster');
    await close();
    await page.waitForFunction(() => !document.querySelector('tk-dialog > dialog[open], tk-dialog > dialog[popover]'), undefined, { timeout: 3000 });
    check(await isFocused(trigger), 'Desktop: Fokus nicht zurück am Knopf');
  }
  await checkDragAcrossEdge(page, base, check);
}

/** SCRUM-529: Markieren über den Fensterrand hinaus (oder von außen hinein) schließt nichts, auch bei zwei Fenstern übereinander. */
async function checkDragAcrossEdge(page, base, check) {
  const openCount = () => page.locator('tk-dialog > dialog[open]').count();
  const center = async (locator) => {
    const { x, y, width, height } = await locator.boundingBox();
    return { x: x + width / 2, y: y + height / 2 };
  };
  const drag = async (from, to) => {
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(to.x, to.y, { steps: 8 });
    await page.mouse.up();
    await pause(250);
  };
  const outside = { x: 20, y: 450 };

  await page.getByRole('button', { name: 'Spieler anlegen' }).first().click();
  await pause(250);
  const name = page.locator('tk-player-dialog input').first();
  await name.fill('Test Person');
  const field = await center(name);
  await drag(field, outside);
  check((await openCount()) === 1, 'Desktop: im Feld gedrückt, außen losgelassen schließt das Fenster');
  check((await name.inputValue()) === 'Test Person', 'Desktop: Eingabe nach dem Markieren weg');
  await drag(outside, field);
  check((await openCount()) === 1, 'Desktop: außen gedrückt, im Fenster losgelassen schließt das Fenster');
  await page.mouse.click(outside.x, outside.y);
  await page.waitForFunction(() => !document.querySelector('tk-dialog > dialog[open], tk-dialog > dialog[popover]'), undefined, { timeout: 3000 });

  // Hilfe („?“) über dem Formular.
  await page.goto(`${base}/events/e1`);
  await page.waitForSelector('#tk-splash', { state: 'detached' });
  await page.getByRole('button', { name: 'Event bearbeiten' }).first().click();
  await page.getByRole('button', { name: 'Erklärung: Wohin mit Gesundheitsangaben?' }).click();
  await pause(250);
  const help = await center(page.locator('tk-dialog > dialog[open]').last().locator(':scope > .panel > header > h2'));
  await drag(help, outside);
  await drag(outside, help);
  check((await openCount()) === 2, 'Desktop: Ziehen über den Rand der Hilfe schließt ein Fenster');
  await page.mouse.click(outside.x, outside.y);
  await page.waitForFunction(() => document.querySelectorAll('tk-dialog > dialog[open]').length === 1, undefined, { timeout: 3000 });
}

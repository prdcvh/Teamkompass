import { TestBed } from '@angular/core/testing';
import { SessionService } from '../../core/auth/session.service';
import type { FakeFirebase } from '../../core/testing/fake-firebase';
import { q, qa, renderProfile, settle, showView, text, typeInto } from './testing/profile-fixture';

/** Beobachtungen mit Verhaltensankern im Trainerprofil (SCRUM-268). */
describe('Profil: Beobachtungen mit Verhaltensankern', () => {
  beforeEach(() => vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-11-24T12:00:00') }));
  afterEach(() => vi.useRealTimers());

  const doc = (change: Record<string, unknown> = {}) => ({
    playerId: 'p1', framework: 'anker-1', criterionId: 'afterMistake', value: 4, date: '2026-11-20', periodFrom: '2026-10-24', periodTo: '2026-11-20',
    opportunities: 4, eventId: null, evidence: '', source: 'trainer', by: 'Trainer A', byUid: 'a', createdAt: '2026-11-20T19:00:00.000Z', ...change,
  });
  const seed = (entries: Record<string, Record<string, unknown>>) => (firebase: FakeFirebase) => {
    firebase.records.playerRecords.set('p1/behaviorObservations', new Map(Object.entries(entries)));
  };
  /** Nur ein Eintrag aus dem alten Modell: Alle Kriterien stehen ausführlich da. Ganz ohne Eintrag gibt es nur die Statuszeile (SCRUM-482). */
  const legacyOnly = (firebase: FakeFirebase) => {
    firebase.records.playerRecords.set('p1/behaviorObservations', new Map([['alt', { criterionId: 'learning', value: 2, date: '2025-04-01', by: 'Früherer Trainer' }]]));
  };
  const newEntries = (firebase: FakeFirebase) => [...(firebase.records.playerRecords.get('p1/behaviorObservations') ?? new Map()).entries()].filter(([id]) => id !== 'alt').map(([, data]) => data);
  const card = async (fixture: Awaited<ReturnType<typeof renderProfile>>['fixture']) => {
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(q(fixture, '[data-testid="criterion-afterMistake"]')).not.toBeNull();
    });
    return q(fixture, '[data-testid="behavior-observations"]')!;
  };

  it('zeigt alle Kriterien; ohne Beobachtung „noch nicht beobachtet“; Eventnoten als historisch/unkalibriert gekennzeichnet', async () => {
    const { fixture } = await renderProfile({ view: 'beobachtungen', setup: legacyOnly });
    const panel = await card(fixture);
    expect(qa(fixture, '[data-testid^="criterion-"]')).toHaveLength(4);
    expect(text(panel)).toContain('Noch nicht beobachtet');
    expect(text(panel)).toContain('keine feste Eigenschaft, keine Diagnose');
    await showView(fixture, 'entwicklung');
    expect(text(q(fixture, '[data-testid="grades-uncalibrated"]'))).toContain('historisch/unkalibriert');
  });

  it('zwei widersprüchliche Trainerurteile bleiben nebeneinander sichtbar, ohne eindeutige Zahl', async () => {
    const { fixture } = await renderProfile({ view: 'beobachtungen', setup: seed({ a: doc({ value: 1 }), b: doc({ value: 4, by: 'Trainer B', byUid: 'b' }) }) });
    await card(fixture);
    const row = q(fixture, '[data-testid="criterion-afterMistake"]')!;
    expect(row.getAttribute('data-quality')).toBe('conflicting');
    expect(text(row)).toContain('Widersprüchliche Einschätzung');
    expect(text(row)).toContain('Trainer A: Stufe 1');
    expect(text(row)).toContain('Trainer B: Stufe 4');
    expect(text(row)).toContain('keinen Mittelwert');
    expect(row.querySelector('.level')).toBeNull();
    expect(text(row)).not.toMatch(/2,5|Stufe 1–4/);
  });

  it('wenige Gelegenheiten erscheinen ausdrücklich als unsicher, mit Zeitraum, Quelle und Beleg', async () => {
    const { fixture } = await renderProfile({ view: 'beobachtungen', setup: seed({ a: doc({ opportunities: 2, eventId: 'e2', evidence: 'Nach dem 0:1 sofort angetrieben', periodFrom: '2026-09-01' }) }) });
    await card(fixture);
    const row = text(q(fixture, '[data-testid="criterion-afterMistake"]'));
    expect(row).toContain('Begrenzte Daten – unsicher');
    expect(row).toContain('Erst 2 Beobachtungsgelegenheiten');
    expect(row).toContain('01.09.2026–20.11.2026');
    expect(row).toContain('Trainereinschätzung vom 20.11.2026');
    expect(row).toContain('Beleg: „Nach dem 0:1 sofort angetrieben“');
    expect(row).toContain('Termin: <img src=x onerror=alert(1)> (08.09.2026)');
    expect(q(fixture, '[data-testid="criterion-afterMistake"] img')).toBeNull();
  });

  it('aus einer Sicherung wiederhergestellter Eintrag ist am Namen gekennzeichnet (SCRUM-493)', async () => {
    const { fixture } = await renderProfile({ view: 'beobachtungen', setup: seed({ a: doc({ originalCreatedAt: '2026-11-20T19:00:00.000Z', createdAt: { toDate: () => new Date() } }) }) });
    await card(fixture);
    expect(text(q(fixture, '[data-testid="behavior-history"]'))).toContain('Trainer A (aus einer Sicherung)');
  });

  it('Altdaten ohne Beleg bleiben lesbar und sind als historisch/unkalibriert gekennzeichnet', async () => {
    const { fixture } = await renderProfile({ view: 'beobachtungen', setup: seed({ alt: { criterionId: 'learning', value: 2, date: '2025-04-01', by: 'Früherer Trainer' } }) });
    await card(fixture);
    const legacy = q(fixture, '[data-testid="behavior-legacy"]')!;
    expect(text(legacy.querySelector('button.toggle'))).toBe('Historisch / unkalibriert 1');
    expect(text(legacy)).toContain('Lernverhalten · Wert 2 · Früherer Trainer · 01.04.2025');
    expect(text(legacy)).toContain('ohne Ankerversion');
    expect(q(fixture, '[data-testid="criterion-learning"]')!.getAttribute('data-quality')).toBe('none');
  });

  it('Beobachtung eintragen: Anker wählen, Zeitraum und Gelegenheiten; gespeichert mit Datum, Quelle und eigenem Konto', async () => {
    const { fixture, firebase } = await renderProfile({ view: 'beobachtungen', setup: legacyOnly });
    TestBed.inject(SessionService).displayName.set('Pascal Trainer');
    await card(fixture);
    const add = qa<HTMLButtonElement>(fixture, '[data-testid="criterion-communication"] button').find((button) => text(button).startsWith('Eintragen'))!;
    add.click();
    await settle(fixture);
    const dialog = q(fixture, 'tk-behavior-observation-dialog')!;
    expect(dialog.querySelector<HTMLSelectElement>('select[name="criterionId"]')!.value).toBe('communication');
    const anchors = dialog.querySelectorAll<HTMLInputElement>('input[name="value"]');
    expect(anchors).toHaveLength(5);
    expect(text(dialog)).toContain('Beispiel:');
    // Ohne Stufe und Gelegenheiten wird nichts gespeichert.
    dialog.querySelector<HTMLFormElement>('form')!.dispatchEvent(new Event('submit'));
    await settle(fixture);
    expect(text(dialog)).toContain('Bitte die Beschreibung wählen');
    expect(newEntries(firebase)).toHaveLength(0);
    anchors[3].dispatchEvent(new Event('change'));
    typeInto(dialog.querySelector<HTMLInputElement>('input[name="opportunities"]')!, '7');
    typeInto(dialog.querySelector<HTMLTextAreaElement>('textarea[name="evidence"]')!, 'Spricht Standards ab');
    dialog.querySelector<HTMLFormElement>('form')!.dispatchEvent(new Event('submit'));
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(newEntries(firebase)).toHaveLength(1);
    });
    const saved = newEntries(firebase)[0];
    expect(saved).toMatchObject({
      playerId: 'p1', framework: 'anker-1', criterionId: 'communication', value: 4, date: '2026-11-24', periodFrom: '2026-10-28', periodTo: '2026-11-24',
      opportunities: 7, eventId: null, evidence: 'Spricht Standards ab', source: 'trainer', by: 'trainer', byUid: 'uid-trainer',
    });
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(q(fixture, '[data-testid="criterion-communication"]')!.getAttribute('data-quality')).toBe('sufficient');
    });
  });

  // SCRUM-491 (Vorgänger SCRUM-408): Passt der gewählte Termin nicht mehr zum Zeitraum, muss die Anzeige zum gespeicherten Wert passen.
  const chooseEventInDialog = async () => {
    const rendered = await renderProfile({ view: 'beobachtungen', setup: legacyOnly });
    const { fixture } = rendered;
    await card(fixture);
    const open = async () => {
      qa<HTMLButtonElement>(fixture, '[data-testid="behavior-observations"] button').find((button) => text(button).startsWith('Beobachtung eintragen'))!.click();
      await settle(fixture);
    };
    await open();
    const dialog = q(fixture, 'tk-behavior-observation-dialog')!;
    const field = (name: string) => dialog.querySelector<HTMLInputElement>(`input[name="${name}"]`)!;
    const select = () => dialog.querySelector<HTMLSelectElement>('select[name="eventId"]')!;
    const notice = () => text(dialog.querySelector('[data-testid="event-removed"]'));
    const type = async (name: string, value: string) => {
      typeInto(field(name), value);
      await settle(fixture);
    };
    const choose = async (id: string) => {
      select().value = id;
      select().dispatchEvent(new Event('change'));
      await settle(fixture);
    };
    const save = async () => {
      dialog.querySelectorAll<HTMLInputElement>('input[name="value"]')[2].dispatchEvent(new Event('change'));
      await type('opportunities', '3');
      dialog.querySelector<HTMLFormElement>('form')!.dispatchEvent(new Event('submit'));
      await settle(fixture);
    };
    const saved = () => newEntries(rendered.firebase);
    await type('periodFrom', '2026-09-01');
    await choose('e2');
    return { ...rendered, dialog, open, type, choose, select, notice, save, saved };
  };

  it('Zeitraum nach der Terminwahl geändert: Auswahl und Wert sind leer, ein Hinweis sagt es, Speichern klappt', async () => {
    const d = await chooseEventInDialog();
    expect(d.notice()).toBe('');
    await d.type('periodFrom', '2026-10-01');
    expect(d.select().value).toBe('');
    expect(d.notice()).toContain('08.09.2026');
    expect(d.notice()).toContain('liegt nicht im Beobachtungszeitraum und ist abgewählt');
    expect(d.dialog.querySelector('[data-testid="event-removed"]')!.closest('[role="status"]')).not.toBeNull();
    // Direkt nach den Datumsfeldern, damit er auf dem Handy beim Ändern des Zeitraums sichtbar ist.
    expect(d.dialog.querySelector('input[name="periodTo"]')!.closest('.grid')!.nextElementSibling!.contains(d.dialog.querySelector('[data-testid="event-removed"]'))).toBe(true);
    await d.save();
    expect(d.saved()).toHaveLength(1);
    expect(d.saved()[0]).toMatchObject({ eventId: null, periodFrom: '2026-10-01' });
  });

  it('unfertige Datumseingaben verwerfen den Termin nicht; passt der Zeitraum wieder, ist er wieder ausgewählt', async () => {
    const d = await chooseEventInDialog();
    // Zwischenstände beim Tippen: leeres Feld und halb getipptes Jahr (Beginn liegt dann nach dem Ende).
    for (const [name, value] of [['periodFrom', ''], ['periodTo', ''], ['periodTo', '0002-11-24'], ['periodTo', '0202-11-24']]) {
      await d.type(name, value);
      expect(d.select().value).toBe('e2');
      expect(d.notice()).toBe('');
    }
    await d.type('periodTo', '2026-11-24');
    await d.type('periodFrom', '2026-10-01');
    expect(d.select().value).toBe('');
    await d.type('periodFrom', '2026-09-01');
    expect(d.select().value).toBe('e2');
    expect(d.notice()).toBe('');
    await d.save();
    expect(d.saved()[0]).toMatchObject({ eventId: 'e2' });
  });

  it('der Hinweis verschwindet nach einer neuen Wahl und nach Schließen und erneutem Öffnen', async () => {
    const d = await chooseEventInDialog();
    await d.type('periodTo', '2026-09-05');
    expect(d.notice()).not.toBe('');
    await d.choose('e1');
    expect(d.notice()).toBe('');
    expect(d.select().value).toBe('e1');
    await d.type('periodFrom', '2026-11-24');
    await d.type('periodTo', '2026-11-24');
    expect(d.notice()).not.toBe('');
    [...d.dialog.querySelectorAll<HTMLButtonElement>('button')].find((button) => text(button) === 'Abbrechen')!.click();
    await settle(d.fixture);
    await d.open();
    expect(d.notice()).toBe('');
    expect(d.select().value).toBe('');
  });

  it('Einträge lassen sich nach Rückfrage löschen', async () => {
    const { fixture, firebase } = await renderProfile({ view: 'beobachtungen', setup: seed({ a: doc() }) });
    await card(fixture);
    const fold = q(fixture, '[data-testid="behavior-history"]')!;
    const ask = [...fold.querySelectorAll<HTMLButtonElement>('button')].find((button) => text(button) === 'Löschen')!;
    ask.click();
    await settle(fixture);
    [...fold.querySelectorAll<HTMLButtonElement>('button')].find((button) => text(button) === 'Wirklich löschen')!.click();
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(firebase.records.playerRecords.get('p1/behaviorObservations')?.size).toBe(0);
    });
  });

  it('bei widerrufener Einwilligung keine neuen Beobachtungen', async () => {
    const { fixture } = await renderProfile({ view: 'beobachtungen',
      id: 'p2', consent: 'revoked',
      setup: (firebase) => firebase.records.playerRecords.set('p2/behaviorObservations', new Map([['alt', { criterionId: 'learning', value: 2, date: '2025-04-01', by: 'Früherer Trainer' }]])),
    });
    await card(fixture);
    const panel = text(q(fixture, '[data-testid="behavior-observations"]'));
    expect(panel).toContain('keine neuen Beobachtungen');
    expect(qa<HTMLButtonElement>(fixture, '[data-testid="behavior-observations"] button').some((button) => text(button).startsWith('+'))).toBe(false);
  });

  it('ohne Trainerrolle wird nichts geladen und nichts gezeigt', async () => {
    const { fixture, firebase } = await renderProfile({ view: 'beobachtungen', setup: legacyOnly });
    TestBed.inject(SessionService).role.set('physio');
    await settle(fixture);
    expect(q(fixture, '[data-testid="behavior-observations"]')).toBeNull();
    firebase.calls.length = 0;
    await settle(fixture);
    expect(firebase.calls.some((call) => call.includes('behaviorObservations'))).toBe(false);
  });
});

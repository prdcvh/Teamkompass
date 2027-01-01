import type { FakeFirebase } from '../../core/testing/fake-firebase';
import { clickByText, q, qa, renderProfile, settle, text } from './testing/profile-fixture';

/** Die Lösch-Aufgabe nach einem Widerruf nennt auch die Beobachtungen zu Verhalten und Kompetenzen (SCRUM-579). */
describe('Profil: Beobachtungen in der Aufgabe „prüfen und löschen“', () => {
  const nothing = 'Keine Gesundheitsdaten mehr gespeichert';
  const task = (fixture: Parameters<typeof q>[0]) => text(q(fixture, '.task'));
  const many = (prefix: string, count: number) => new Map(Array.from({ length: count }, (_, index) => [`${prefix}${index}`, { playerId: 'p2' }]));
  const render = (setup: (fb: FakeFirebase) => void) => renderProfile({ view: 'verwaltung', id: 'p2', consent: 'revoked', withData: false, setup });
  const until = (fixture: Awaited<ReturnType<typeof render>>['fixture'], assertion: () => void) =>
    vi.waitFor(() => {
      fixture.detectChanges();
      assertion();
    });

  it('nennt beide mit Anzahl und löscht je Art erst nach Bestätigung, auch mehr als 500', async () => {
    const { fixture, firebase } = await render((fb) => {
      // Auch nicht lesbare (ältere) Einträge zählen und werden gelöscht.
      fb.records.playerRecords.set('p2/behaviorObservations', many('bo', 2));
      fb.records.playerRecords.set('p2/competenceObservations', many('co', 501));
      fb.records.playerRecords.set('p1/behaviorObservations', many('other', 1));
    });
    await until(fixture, () => expect(task(fixture)).toContain('2 Verhaltensbeobachtung(en)'));
    expect(task(fixture)).toContain('501 Kompetenzbeobachtung(en)');
    expect(task(fixture)).not.toContain(nothing);
    const size = (kind: string) => firebase.records.playerRecords.get(`p2/${kind}`)?.size;

    clickByText(fixture, '[data-test="consent-task-behavior"] button', 'Alle löschen');
    await settle(fixture);
    expect(text(q(fixture, 'tk-consent-panel > tk-dialog'))).toContain('Beobachtungen löschen?');
    expect(text(q(fixture, 'tk-consent-panel > tk-dialog'))).toContain('Alle 2 Verhaltensbeobachtungen');
    // Nichts gelöscht, solange nicht bestätigt.
    expect(size('behaviorObservations')).toBe(2);
    clickByText(fixture, 'tk-consent-panel > tk-dialog button', 'Abbrechen');
    await settle(fixture);
    expect(size('behaviorObservations')).toBe(2);

    clickByText(fixture, '[data-test="consent-task-behavior"] button', 'Alle löschen');
    await settle(fixture);
    expect(qa(fixture, 'tk-consent-panel > tk-dialog button').find((button) => text(button) === 'Endgültig löschen')?.getAttribute('data-variant')).toBe('danger');
    clickByText(fixture, 'tk-consent-panel > tk-dialog button', 'Endgültig löschen');
    await until(fixture, () => expect(q(fixture, '[data-test="consent-task-behavior"]')).toBeNull());
    expect(size('behaviorObservations')).toBe(0);
    expect(size('competenceObservations')).toBe(501);
    // Die Aufgabe bleibt, bis auch die zweite Art gelöscht ist.
    expect(task(fixture)).not.toContain(nothing);
    await until(fixture, () => expect(qa(fixture, 'tk-consent-panel > tk-dialog button').map(text)).not.toContain('Bitte warten …'));

    clickByText(fixture, '[data-test="consent-task-competence"] button', 'Alle löschen');
    await settle(fixture);
    clickByText(fixture, 'tk-consent-panel > tk-dialog button', 'Endgültig löschen');
    await until(fixture, () => expect(task(fixture)).toContain(nothing));
    expect(size('competenceObservations')).toBe(0);
    expect(firebase.records.playerRecords.get('p1/behaviorObservations')?.size).toBe(1);
  });

  it('scheitert das Löschen, sagt der Dialog das und die Aufgabe bleibt', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const { fixture, firebase } = await render((fb) => {
      fb.records.playerRecords.set('p2/competenceObservations', many('co', 1));
      fb.records.deletePlayerRecordError = new Error('offline');
    });
    await until(fixture, () => expect(q(fixture, '[data-test="consent-task-competence"]')).not.toBeNull());
    clickByText(fixture, '[data-test="consent-task-competence"] button', 'Alle löschen');
    await settle(fixture);
    clickByText(fixture, 'tk-consent-panel > tk-dialog button', 'Endgültig löschen');
    await until(fixture, () => expect(text(q(fixture, 'tk-consent-panel > tk-dialog [role="alert"]'))).toContain('Das hat nicht geklappt'));
    expect(firebase.records.playerRecords.get('p2/competenceObservations')?.size).toBe(1);
  });

  it.each([
    ['nicht lesbar', 'error'],
    ['leer nur aus dem Zwischenspeicher', 'cache'],
  ])('%s ist keine Entwarnung', async (_name, mode) => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const { fixture } = await render((fb) => {
      const original = fb.records.watchPlayerRecords.bind(fb.records);
      vi.spyOn(fb.records, 'watchPlayerRecords').mockImplementation(async (id, name, onData, onError, options) => {
        if (name !== 'behaviorObservations') return original(id, name, onData, onError, options);
        if (mode === 'error') onError(new Error('permission-denied'));
        else onData([], { fromCache: true, hasPendingWrites: false });
        return () => undefined;
      });
    });
    await until(fixture, () => expect(task(fixture)).toContain('Nicht geprüft: Verhaltensbeobachtungen.'));
    expect(task(fixture)).not.toContain(nothing);
    expect(task(fixture)).not.toContain('Daten werden geladen');
  });
});

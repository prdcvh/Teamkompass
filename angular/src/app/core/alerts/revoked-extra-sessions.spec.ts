import { TestBed } from '@angular/core/testing';
import { SessionService } from '../auth/session.service';
import { addDays, todayIso } from '../shared/dates';
import { FakeFirebase, provideFakeFirebase } from '../testing/fake-firebase';
import { AlertsService } from './alerts.service';

/** Hinweis „Einwilligung widerrufen“ und die Einheiten außerhalb des Teams (SCRUM-464). */
describe('Hinweis nach Widerruf: zusätzliche Einheiten', () => {
  const old = addDays(todayIso(), -400);
  const stored = (date = old) => ({ playerId: 'p1', date, kind: 'training', minutes: 90, exertion: 7, setting: 'selection', originTeamId: null, originEventId: null, by: 'trainer', byUid: 'u' });

  async function setup(mutate: (firebase: FakeFirebase) => void = () => undefined, consentStatus = 'revoked') {
    const firebase = new FakeFirebase();
    firebase.players.players.set('p1', { name: 'Ali Adler', positions: ['ST'], number: 9, birthdate: '2012-05-05', status: 'Fit', consentStatus });
    mutate(firebase);
    TestBed.configureTestingModule({ providers: [...provideFakeFirebase(firebase)] });
    TestBed.inject(SessionService).role.set('trainer');
    const service = TestBed.inject(AlertsService);
    service.start();
    await vi.waitFor(() => expect(service.ready()).toBe(true));
    const hints = () => service.result().hints.filter((hint) => hint.ruleId === 'consentRevoked');
    return { firebase, service, hints };
  }

  it('nennt nur noch gespeicherte, auch alte Einheiten mit Anzahl – ohne Inhalt – und verschwindet nach dem Löschen', async () => {
    const { firebase, hints } = await setup((fb) => fb.extraSessions.set('p1', 'a1', stored()));
    await vi.waitFor(() => expect(hints().map((hint) => hint.detail)).toEqual(['Gesundheitsdaten prüfen und löschen · 1 Einheit außerhalb des Teams gespeichert']));
    // Alle Einheiten, nicht nur das Fenster der Teamauswertung.
    expect(firebase.extraSessions.calls).toContain('watch:p1');
    await firebase.extraSessions.deleteExtraSession('p1', 'a1');
    await vi.waitFor(() => expect(hints()).toEqual([]));
  });

  it('nicht lesbar sieht nicht wie „nichts gespeichert“ aus', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const { hints } = await setup((fb) => fb.extraSessions.watchErrors.set('p1', new Error('permission-denied')));
    expect(hints().map((hint) => hint.detail)).toEqual(['Gesundheitsdaten prüfen und löschen · Einheiten außerhalb des Teams konnten nicht geprüft werden']);
  });

  it('lädt mit Einwilligung nichts zusätzlich und verwirft beim Abmelden', async () => {
    const granted = await setup((fb) => fb.extraSessions.set('p1', 'a1', stored()), 'granted');
    expect(granted.firebase.extraSessions.calls).not.toContain('watch:p1');
    expect(granted.hints()).toEqual([]);
    TestBed.inject(SessionService).role.set(null);
    TestBed.tick();
    expect(granted.service.result().hints).toEqual([]);
  });
});

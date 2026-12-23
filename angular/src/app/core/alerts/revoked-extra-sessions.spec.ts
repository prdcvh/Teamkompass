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

/** Nicht lesbare Angaben dürfen nach einem Widerruf nicht wie „nichts gespeichert“ aussehen (SCRUM-500). */
describe('Hinweis nach Widerruf: nicht prüfbare Angaben', () => {
  const denied = new Error('permission-denied');

  async function setup(mutate: (firebase: FakeFirebase) => void, consentStatus = 'revoked') {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const firebase = new FakeFirebase();
    firebase.players.players.set('p1', { name: 'Ali Adler', positions: ['ST'], number: 9, birthdate: '2012-05-05', status: 'Fit', consentStatus });
    mutate(firebase);
    TestBed.configureTestingModule({ providers: [...provideFakeFirebase(firebase)] });
    TestBed.inject(SessionService).role.set('trainer');
    const service = TestBed.inject(AlertsService);
    service.start();
    await vi.waitFor(() => expect(service.ready()).toBe(true));
    const details = () => service.result().hints.filter((hint) => hint.ruleId === 'consentRevoked').map((hint) => hint.detail);
    return { firebase, service, details };
  }

  const unchecked = (what: string) => [`Gesundheitsdaten prüfen und löschen · ${what} konnten nicht geprüft werden`];

  it('Reife-Kompass-Angaben nicht lesbar', async () => {
    const { details } = await setup((fb) => (fb.maturity.watchError = denied));
    expect(details()).toEqual(unchecked('Angaben für den Reife-Kompass'));
  });

  it('Prüfungen „Wachstum und Belastung“ nicht lesbar', async () => {
    const { details } = await setup((fb) => vi.spyOn(fb.records, 'watchPlayerRecords').mockRejectedValue(denied));
    await vi.waitFor(() => expect(details()).toEqual(unchecked('Prüfungen „Wachstum und Belastung“')));
  });

  it('Befinden nicht lesbar', async () => {
    const { details } = await setup((fb) => fb.selfReports.watchErrors.set('wellness', denied));
    expect(details()).toEqual(unchecked('Befinden-Angaben'));
  });

  it('nennt alles Nicht-Prüfbare zusammen', async () => {
    const { details } = await setup((fb) => {
      fb.maturity.watchError = denied;
      fb.extraSessions.watchErrors.set('p1', denied);
    });
    expect(details()).toEqual(unchecked('Angaben für den Reife-Kompass und Einheiten außerhalb des Teams'));
  });

  it('leer nur aus dem Zwischenspeicher zählt als nicht geprüft, bis der Server antwortet', async () => {
    let answer = (): void => undefined;
    const { details } = await setup((fb) =>
      vi.spyOn(fb.maturity, 'watchMaturity').mockImplementation(async (_id, onData) => {
        onData(null, { fromCache: true, hasPendingWrites: false });
        answer = () => onData(null, { fromCache: false, hasPendingWrites: false });
        return () => undefined;
      }),
    );
    expect(details()).toEqual(unchecked('Angaben für den Reife-Kompass'));
    answer();
    await vi.waitFor(() => expect(details()).toEqual([]));
  });

  it('alles lesbar und leer: kein Hinweis; mit Einwilligung auch bei Lesefehlern keiner', async () => {
    expect((await setup(() => undefined)).details()).toEqual([]);
    TestBed.resetTestingModule();
    const granted = await setup((fb) => {
      fb.maturity.watchError = denied;
      fb.selfReports.watchErrors.set('wellness', denied);
    }, 'granted');
    expect(granted.details()).toEqual([]);
  });
});

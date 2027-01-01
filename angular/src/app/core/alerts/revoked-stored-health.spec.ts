import { TestBed } from '@angular/core/testing';
import { SessionService } from '../auth/session.service';
import type { RawDoc, SnapshotMeta } from '../firebase/types';
import { addDays, todayIso } from '../shared/dates';
import { FakeFirebase, provideFakeFirebase } from '../testing/fake-firebase';
import { AlertsService } from './alerts.service';
import { RevokedStoredHealth } from './revoked-stored-health';

/** Auch alte Einträge zählen nach einem Widerruf, und „nicht geprüft“ ist nicht „nichts gespeichert“ (SCRUM-509). */
describe('Hinweis nach Widerruf: ältere Einträge', () => {
  const old = addDays(todayIso(), -800);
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
    return { firebase, details };
  }

  const record = (name: string, data: Record<string, unknown>) => (fb: FakeFirebase) => void fb.records.playerRecords.set(`p1/${name}`, new Map([['x1', data]]));

  it.each([
    ['Abwesenheit', record('absences', { kind: 'injury', label: 'Verletzung', from: old, to: old })],
    ['Messwert', record('measurements', { date: old, height: '150', weight: '40' })],
    ['Befinden', (fb: FakeFirebase) => fb.selfReports.set('p1', 'wellness', 'e1', { playerId: 'p1', eventId: 'e1', date: old, fatigue: 3, by: 'player' })],
    // Beobachtungen zu Verhalten und Kompetenzen (SCRUM-579): auch allein halten sie die Aufgabe offen.
    ['Verhaltensbeobachtung', record('behaviorObservations', { date: old })],
    ['Kompetenzbeobachtung', record('competenceObservations', { date: old })],
    ['Selbsteinschätzung', (fb: FakeFirebase) => void fb.selfAssessments.docs.set('p1', new Map([['learning', { answer: 'often' }]]))],
  ])('nur noch alt gespeichert (%s): der Hinweis erscheint', async (_name, mutate) => {
    const { details } = await setup(mutate);
    expect(details()).toEqual(['Gesundheitsdaten prüfen und löschen']);
  });

  it('verschwindet nach dem Löschen und fragt mit Einwilligung nichts zusätzlich ab', async () => {
    const stored = record('absences', { kind: 'injury', label: 'Verletzung', from: old, to: old });
    const revoked = await setup(stored);
    await revoked.firebase.records.deletePlayerRecord('p1', 'absences', 'x1');
    await vi.waitFor(() => expect(revoked.details()).toEqual([]));

    TestBed.resetTestingModule();
    const granted = await setup(stored, 'granted');
    expect(granted.details()).toEqual([]);
    expect(granted.firebase.records.calls.filter((call) => call.startsWith('watchAny'))).toEqual([]);
    expect(granted.firebase.selfReports.calls.filter((call) => call.startsWith('watchAny'))).toEqual([]);
    expect(granted.firebase.selfAssessments.calls).toEqual([]);
  });

  it('Antworten der Selbsteinschätzung halten den Hinweis, bis sie gelöscht sind; nicht lesbar ist keine Entwarnung (SCRUM-586)', async () => {
    const stored = await setup((fb) => void fb.selfAssessments.docs.set('p1', new Map([['learning', { answer: 'often' }]])));
    expect(stored.details()).toEqual(['Gesundheitsdaten prüfen und löschen']);
    await stored.firebase.selfAssessments.writeSelfAssessments('p1', new Map([['learning', null]]));
    await vi.waitFor(() => expect(stored.details()).toEqual([]));

    TestBed.resetTestingModule();
    const unreadable = await setup((fb) => void (fb.selfAssessments.readError = denied));
    expect(unreadable.details()).toEqual(['Gesundheitsdaten prüfen und löschen · Antworten der Selbsteinschätzung konnten nicht geprüft werden']);
  });

  it('leer nur aus dem Zwischenspeicher oder abgelehnt ist keine Entwarnung', async () => {
    let answer = (): void => undefined;
    const { details } = await setup((fb) => {
      fb.selfReports.watchErrors.set('wellness', denied);
      vi.spyOn(fb.records, 'watchAnyRecord').mockImplementation(async (_id, name, onData) => {
        onData([], { fromCache: true, hasPendingWrites: false });
        if (name === 'absences') answer = () => onData([], { fromCache: false, hasPendingWrites: false });
        return () => undefined;
      });
    });
    const rest = 'Verhaltensbeobachtungen und Kompetenzbeobachtungen konnten nicht geprüft werden';
    expect(details()).toEqual([`Gesundheitsdaten prüfen und löschen · Abwesenheiten, Messwerte, Befinden-Angaben, ${rest}`]);
    answer();
    await vi.waitFor(() => expect(details()).toEqual([`Gesundheitsdaten prüfen und löschen · Messwerte, Befinden-Angaben, ${rest}`]));
  });

  it('verspätete Antworten nach Abmelden oder Teamwechsel landen nicht in der Anzeige', async () => {
    const firebase = new FakeFirebase();
    let late = (): void => undefined;
    let stopped = 0;
    vi.spyOn(firebase.records, 'watchAnyRecord').mockImplementation(async (_id, _name, onData: (docs: RawDoc[], meta: SnapshotMeta) => void) => {
      late = () => onData([{ id: 'x1', data: {} }], { fromCache: false, hasPendingWrites: false });
      return () => void (stopped += 1);
    });
    TestBed.configureTestingModule({ providers: [...provideFakeFirebase(firebase)] });
    const stored = TestBed.inject(RevokedStoredHealth);
    stored.reconcile(['p1'], ['absences']);
    await Promise.resolve();
    TestBed.inject(SessionService).clear();
    late();
    expect(stored.answer('p1', 'absences')).toBeUndefined();
    stored.reconcile([], []);
    expect(stopped).toBe(1);
  });
});

import { TestBed } from '@angular/core/testing';
import { SessionService } from '../auth/session.service';
import { LiveOutboxService } from '../live/live-outbox.service';
import { RatingsService } from '../ratings/ratings.service';
import { AbsenceSyncService } from '../records/absence-sync.service';
import { SyncService } from '../shell/sync.service';
import { FakeFirebase, provideFakeFirebase } from '../testing/fake-firebase';
import { type TeamEvent, draftFromEvent, eventFromDoc } from './event';
import { EventsService } from './events.service';
import { playerFromDoc } from '../player/player';

const DENIED = { code: 'permission-denied' };

/** Ein anderer Trainer löscht den Termin, während hier noch jemand speichert (SCRUM-513). */
describe('Eingaben an gelöschten Terminen', () => {
  let firebase: FakeFirebase;

  async function setup() {
    firebase = new FakeFirebase();
    firebase.events.events.set('e1', { type: 'Training', title: 'Training Mo', date: '2026-10-10' });
    TestBed.configureTestingModule({ providers: [...provideFakeFirebase(firebase)] });
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    TestBed.inject(SessionService).role.set('trainer');
    TestBed.inject(SessionService).uid.set('uid-trainer');
    const events = TestBed.inject(EventsService);
    const ratings = TestBed.inject(RatingsService);
    events.start();
    ratings.start('e1');
    await vi.waitFor(() => expect([events.load(), ratings.load()]).toEqual(['ready', 'ready']));
    return { events, ratings, sync: TestBed.inject(SyncService) };
  }
  const detail = (sync: SyncService, text: string) => vi.waitFor(() => expect(sync.detail()).toContain(text));

  it('sagt bei Bewertung, Notiz und Punkten, dass der Termin gelöscht wurde', async () => {
    const { ratings, sync } = await setup();
    firebase.ratings.saveRatingError = firebase.ratings.savePrivateNoteError = firebase.ratings.savePointsError = DENIED;
    firebase.events.events.delete('e1'); // auf dem Server weg, die eigene Liste weiß es noch nicht
    ratings.setField('p1', 'attendance', 'present');
    await detail(sync, 'Bewertung konnte nicht gespeichert werden. Der Termin wurde inzwischen gelöscht.');
    ratings.setPrivateNote('p1', 'x');
    await detail(sync, 'Interne Notiz konnte nicht gespeichert werden. Der Termin wurde inzwischen gelöscht.');
    ratings.setPoints('p1', '3');
    await detail(sync, 'Punkte konnten nicht gespeichert werden. Der Termin wurde inzwischen gelöscht.');
    firebase.events.events.set('e1', { title: 'x', date: '2026-10-10', deleting: 'lauf' });
    ratings.setField('p1', 'attendance', 'absent');
    await detail(sync, 'Der Termin wird gerade gelöscht und nimmt keine Eingaben mehr an.');
  });

  it('verwirft wartende Live-Punkte zu einem gelöschten Termin mit verständlicher Meldung', async () => {
    const { sync } = await setup();
    firebase.ratings.addPointsError = DENIED;
    firebase.events.events.delete('e1');
    const outbox = TestBed.inject(LiveOutboxService);
    expect(await outbox.record('e1', 'p1', 1)?.sent).toBe(false);
    expect(sync.detail()).toBe('Punkte konnten nicht gespeichert werden. Der Termin wurde inzwischen gelöscht.');
    expect(outbox.pending()).toEqual([]);
  });

  it('zeigt bei einem vorhandenen Termin weiter die allgemeine Meldung', async () => {
    const { ratings, sync } = await setup();
    firebase.ratings.saveRatingError = DENIED;
    ratings.setField('p1', 'attendance', 'present');
    await detail(sync, 'Zugriff verweigert');
  });

  it('nimmt an einem Termin, der gerade gelöscht wird, nichts mehr an; „Termin behalten“ gibt ihn wieder frei', async () => {
    const { events, ratings } = await setup();
    firebase.events.events.set('e1', { ...firebase.events.events.get('e1'), deleting: 'lauf' });
    firebase.events.emitEvents();
    expect(events.events()[0].deleting).toBe(true);
    expect(ratings.setField('p1', 'attendance', 'present')).toBe(false);
    expect(ratings.setPrivateNote('p1', 'x')).toBe(false);
    expect(ratings.setPoints('p1', '2')).toBe(false);
    expect(ratings.addPoints('p1', 1)).toBe(false);
    expect(events.setWarmup('e1', '11+ Kids')).toBe(false);
    expect(events.save(draftFromEvent(events.events()[0])).title).toContain('gerade gelöscht');
    expect(await events.keep('e1')).toBe(true);
    expect(ratings.setField('p1', 'attendance', 'present')).toBe(true);
  });

  it('legt einen gelöschten Termin beim Bearbeiten nicht neu an und meldet es', async () => {
    const { events, sync } = await setup();
    const event = events.events()[0];
    firebase.events.events.delete('e1');
    events.save({ ...draftFromEvent(event), title: 'Neuer Titel' });
    await detail(sync, '„Neuer Titel“ konnte nicht gespeichert werden. Der Termin wurde inzwischen gelöscht.');
    expect(firebase.events.events.size).toBe(0);
  });

  it('belegt „Fehlt“ an gelöschten Terminen still nicht vor, an anderen meldet es den Fehler', async () => {
    const { sync } = await setup();
    firebase.records.playerRecords.set('p1/absences', new Map([['a1', { kind: 'absence', label: 'Urlaub', from: '2026-10-01', to: '2026-10-20' }]]));
    firebase.ratings.saveRatingError = DENIED;
    const player = playerFromDoc('p1', { name: 'Ali', status: 'Fit' });
    const absences = TestBed.inject(AbsenceSyncService);
    const event = (id: string, extra = {}): TeamEvent => eventFromDoc(id, { type: 'Training', title: 'x', date: '2026-10-10', ...extra });
    expect(await absences.reconcileEvent(event('weg'), [player])).toBe(0);
    expect(await absences.reconcileEvent(event('e1', { deleting: 'lauf' }), [player])).toBe(0);
    expect(sync.isFailed()).toBe(false);
    expect(await absences.reconcileEvent(event('e1'), [player])).toBe(0);
    expect(sync.isFailed()).toBe(true);
  });
});

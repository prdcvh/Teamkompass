import { TestBed } from '@angular/core/testing';
import { EventsService } from '../events/events.service';
import { RatingsService } from './ratings.service';
import { SessionService } from '../auth/session.service';
import { SyncService } from '../shell/sync.service';
import { FakeFirebase, provideFakeFirebase } from '../testing/fake-firebase';
import { pointsFromDoc } from '../points/points';

describe('RatingsService', () => {
  let firebase: FakeFirebase;

  async function setup(role: 'trainer' | 'physio' | 'player' | null = 'trainer') {
    firebase = new FakeFirebase();
    firebase.events.events.set('e1', { type: 'Spiel', title: 'Heimspiel', date: '2026-10-10', matchDuration: 70 });
    firebase.ratings.ratings.set('e1', new Map([['p1', { attendance: 'present', effort: 2, technique: 2, tactics: 2, comprehension: 2, grade: 2, minutes: 70, goals: '', assists: '', note: 'Gut', playerId: 'p1' }]]));
    firebase.ratings.privateNotes.set('e1', new Map([['p1', { playerId: 'p1', note: 'Nur für uns' }]]));
    TestBed.configureTestingModule({ providers: [...provideFakeFirebase(firebase)] });
    TestBed.inject(SessionService).role.set(role);
    if (role) TestBed.inject(SessionService).uid.set('uid-trainer');
    const events = TestBed.inject(EventsService);
    events.start();
    await vi.waitFor(() => expect(events.load()).toBe('ready'));
    return TestBed.inject(RatingsService);
  }

  it('lädt Bewertungen und interne Notizen des Events in Echtzeit', async () => {
    const ratings = await setup();
    ratings.start('e1');
    await vi.waitFor(() => expect(ratings.load()).toBe('ready'));
    expect(ratings.event()?.title).toBe('Heimspiel');
    expect(ratings.matchDuration()).toBe(70);
    expect(ratings.ratingFor('p1')).toMatchObject({ attendance: 'present', effort: 2, minutes: 70, note: 'Gut' });
    expect(ratings.ratingFor('unbekannt').attendance).toBe('open');
    expect(ratings.noteFor('p1')).toBe('Nur für uns');
    expect(TestBed.inject(SyncService).state()).toBe('saved');
  });

  it('startet bei erneutem Aufruf für dasselbe Event nicht doppelt, bei einem anderen Event neu', async () => {
    const ratings = await setup();
    ratings.start('e1');
    ratings.start('e1');
    await vi.waitFor(() => expect(ratings.load()).toBe('ready'));
    expect(firebase.ratings.ratingWatchers).toBe(2); // Bewertungen + interne Notizen, je ein Abo
    ratings.start('e2');
    await vi.waitFor(() => expect(ratings.load()).toBe('ready'));
    expect(firebase.ratings.ratingWatchers).toBe(2);
    expect(firebase.calls).toContain('watchRatings:e2');
    expect(ratings.ratingFor('p1').attendance).toBe('open');
  });

  it('fragt interne Notizen für Nicht-Trainer gar nicht erst ab', async () => {
    const ratings = await setup('physio');
    ratings.start('e1');
    await vi.waitFor(() => expect(ratings.load()).toBe('ready'));
    expect(firebase.calls.some((call) => call.startsWith('watchPrivateNotes'))).toBe(false);
    expect(ratings.noteFor('p1')).toBe('');
    expect(ratings.setField('p1', 'effort', '1')).toBe(false);
    expect(ratings.setPrivateNote('p1', 'x')).toBe(false);
    expect(firebase.calls.some((call) => call.startsWith('saveRating') || call.startsWith('savePrivateNote'))).toBe(false);
  });

  it('speichert eine Änderung sofort lokal und mit berechneter Gesamtnote', async () => {
    const ratings = await setup();
    ratings.start('e1');
    await vi.waitFor(() => expect(ratings.load()).toBe('ready'));
    expect(ratings.setField('p2', 'attendance', 'present')).toBe(true);
    expect(ratings.ratingFor('p2').attendance).toBe('present');
    for (const [field, value] of [['effort', '1'], ['technique', '2'], ['tactics', '3'], ['comprehension', '4']] as const) ratings.setField('p2', field, value);
    await vi.waitFor(() => expect(firebase.ratings.ratings.get('e1')?.get('p2')?.['grade']).toBe(2.3));
    expect(firebase.ratings.ratings.get('e1')?.get('p2')).toMatchObject({ playerId: 'p2', attendance: 'present', effort: 1, technique: 2, tactics: 3, comprehension: 4 });
  });

  it('schnelle aufeinanderfolgende Änderungen am selben Spieler überschreiben sich nicht', async () => {
    const ratings = await setup();
    ratings.start('e1');
    await vi.waitFor(() => expect(ratings.load()).toBe('ready'));
    ratings.setField('p3', 'effort', '1');
    ratings.setField('p3', 'technique', '2');
    ratings.setField('p3', 'goals', '1');
    expect(ratings.ratingFor('p3')).toMatchObject({ effort: 1, technique: 2, goals: 1 });
  });

  it('übernimmt Minuten nur bis zur Spieldauer des Events, ein größerer Wert ändert nichts (SCRUM-271)', async () => {
    const ratings = await setup();
    ratings.start('e1');
    await vi.waitFor(() => expect(ratings.load()).toBe('ready'));
    const before = ratings.ratingFor('p1').minutes;
    expect(ratings.setField('p1', 'minutes', '120')).toBe(false);
    expect(ratings.ratingFor('p1').minutes).toBe(before);
    expect(ratings.setField('p1', 'minutes', '60')).toBe(true);
    expect(ratings.ratingFor('p1').minutes).toBe(60);
  });

  it('schreibt interne Notizen nur in den privaten Pfad, nie in die Bewertung', async () => {
    const ratings = await setup();
    ratings.start('e1');
    await vi.waitFor(() => expect(ratings.load()).toBe('ready'));
    expect(ratings.setPrivateNote('p1', 'Vertraulich')).toBe(true);
    await vi.waitFor(() => expect(firebase.ratings.privateNotes.get('e1')?.get('p1')?.['note']).toBe('Vertraulich'));
    expect(JSON.stringify([...(firebase.ratings.ratings.get('e1')?.values() ?? [])])).not.toContain('Vertraulich');
    expect(ratings.setPrivateNote('p1', 'Vertraulich')).toBe(false);
  });

  it('nimmt bei einer Handänderung die Abwesenheits-Markierung zurück', async () => {
    const ratings = await setup();
    firebase.ratings.ratings.get('e1')?.set('p9', { attendance: 'absent', note: 'Verletzt', autoAbsence: true, playerId: 'p9' });
    ratings.start('e1');
    await vi.waitFor(() => expect(ratings.load()).toBe('ready'));
    ratings.setField('p9', 'note', 'Doch krank');
    await vi.waitFor(() => expect(firebase.ratings.ratings.get('e1')?.get('p9')?.['autoAbsence']).toBe(false));
  });

  it('meldet Lade- und Speicherfehler', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const ratings = await setup();
    firebase.ratings.watchRatingsError = { code: 'permission-denied' };
    ratings.start('e1');
    await vi.waitFor(() => expect(ratings.load()).toBe('error'));
    expect(ratings.error()).toContain('Die Bewertungen konnten nicht geladen werden');
    firebase.ratings.watchRatingsError = null;
    ratings.stop();
    ratings.start('e1');
    await vi.waitFor(() => expect(ratings.load()).toBe('ready'));
    TestBed.inject(SyncService).clearError();

    firebase.ratings.saveRatingError = { code: 'unavailable' };
    ratings.setField('p1', 'effort', '3');
    await vi.waitFor(() => expect(TestBed.inject(SyncService).state()).toBe('error'));
    expect(TestBed.inject(SyncService).detail()).toContain('Bewertung konnte nicht gespeichert werden');
  });

  it('verwirft Daten und Abos beim Abmelden', async () => {
    const ratings = await setup();
    ratings.start('e1');
    await vi.waitFor(() => expect(ratings.load()).toBe('ready'));
    TestBed.inject(SessionService).role.set(null);
    TestBed.tick();
    expect(ratings.load()).toBe('idle');
    expect(ratings.ratingFor('p1').attendance).toBe('open');
    expect(firebase.ratings.ratingWatchers).toBe(0);
  });

  describe('Trainingspunkte (SCRUM-104)', () => {
    it('Spiel ohne „Punkte vergeben“: setPoints schreibt nichts', async () => {
      const ratings = await setup();
      ratings.start('e1');
      await vi.waitFor(() => expect(ratings.load()).toBe('ready'));
      expect(ratings.pointsActive()).toBe(false);
      expect(ratings.setPoints('p1', '5')).toBe(false);
      expect(firebase.calls.some((call) => call.startsWith('savePoints'))).toBe(false);
    });

    it('Spiel mit „ja“: speichert Punkte, behält die Notiz, lädt gespeicherte Punkte', async () => {
      const ratings = await setup();
      firebase.events.events.set('e1', { type: 'Spiel', title: 'Heimspiel', date: '2026-10-10', matchDuration: 70, pointsEnabled: true });
      firebase.events.emitEvents();
      firebase.ratings.privateNotes.get('e1')!.set('p2', { playerId: 'p2', note: '', points: 4 });
      ratings.start('e1');
      await vi.waitFor(() => expect(ratings.load()).toBe('ready'));
      await vi.waitFor(() => expect(ratings.pointsActive()).toBe(true));
      expect(ratings.pointsFor('p2')).toBe(4);
      expect(ratings.setPoints('p1', '8')).toBe(true);
      expect(ratings.pointsFor('p1')).toBe(8);
      await vi.waitFor(() => expect(firebase.calls).toContain('savePoints:e1:p1:8'));
      expect(firebase.ratings.privateNotes.get('e1')?.get('p1')).toMatchObject({ note: 'Nur für uns', points: 8 });
      expect(ratings.setPoints('p1', '8')).toBe(false); // unverändert
      expect(ratings.setPoints('p1', '-2')).toBe(true); // negativ ist erlaubt (SCRUM-213)
      expect(ratings.pointsFor('p1')).toBe(-2);
      ratings.setPrivateNote('p2', 'neu');
      await vi.waitFor(() => expect(firebase.ratings.privateNotes.get('e1')?.get('p2')).toMatchObject({ note: 'neu', points: 4 }));
    });

    it('addPoints (Live-Modus): addiert die Änderung, auch unter 0, und schreibt die Änderung statt des Endwerts', async () => {
      const ratings = await setup();
      firebase.events.events.set('e1', { type: 'Training', title: 'Training', date: '2026-10-10' });
      firebase.events.emitEvents();
      firebase.ratings.privateNotes.get('e1')!.set('p2', { playerId: 'p2', note: '', points: 1 });
      ratings.start('e1');
      await vi.waitFor(() => expect(ratings.load()).toBe('ready'));
      await vi.waitFor(() => expect(ratings.pointsActive()).toBe(true));
      expect(ratings.addPoints('p2', -1)).toBe(true);
      expect(ratings.addPoints('p2', -2)).toBe(true);
      expect(ratings.pointsFor('p2')).toBe(-2);
      expect(ratings.addPoints('p2', 0)).toBe(false);
      await vi.waitFor(() => expect(firebase.calls).toContain('addPoints:e1:p2:-2'));
      expect(firebase.calls).toContain('addPoints:e1:p2:-1');
      await vi.waitFor(() => expect(pointsFromDoc(firebase.ratings.privateNotes.get('e1')?.get('p2'))).toBe(-2));
      // Ein zweiter Trainer erhöht gleichzeitig: nichts geht verloren.
      await firebase.ratings.addPoints('e1', 'p2', 'andererTrainer01', 5);
      await vi.waitFor(() => expect(ratings.pointsFor('p2')).toBe(3));
    });

    it('addPoints schreibt bei Spiel ohne Punkte und für Nicht-Trainer nichts', async () => {
      const ratings = await setup();
      ratings.start('e1');
      await vi.waitFor(() => expect(ratings.load()).toBe('ready'));
      expect(ratings.addPoints('p1', 1)).toBe(false);
      expect(firebase.calls.some((call) => call.startsWith('addPoints'))).toBe(false);
    });

    it('Nicht-Trainer: keine Punkte, kein Schreiben', async () => {
      const ratings = await setup('physio');
      ratings.start('e1');
      await vi.waitFor(() => expect(ratings.load()).toBe('ready'));
      expect(ratings.pointsFor('p1')).toBe(0);
      expect(ratings.setPoints('p1', '3')).toBe(false);
    });
  });

  // SCRUM-115: Die Noten-Kopie für Spieler bekommt nur bei geänderten Noten einen neuen Zeitpunkt – sonst würden
  // veröffentlichte Noten nach einer Korrektur der Minuten wieder verschwinden.
  it('schreibt die Noten für die Spieleransicht nur neu, wenn sich Noten ändern', async () => {
    const ratings = await setup();
    ratings.start('e1');
    await vi.waitFor(() => expect(ratings.load()).toBe('ready'));
    ratings.setField('p1', 'minutes', '60');
    await vi.waitFor(() => expect(firebase.calls).toContain('saveRating:e1:p1'));
    expect(firebase.calls).not.toContain('saveGrades:e1:p1');
    expect(firebase.ratings.values.get('e1')?.get('p1')).toMatchObject({ minutes: 60, attendance: 'present' });
    ratings.setField('p1', 'note', 'Neuer Kommentar');
    await vi.waitFor(() => expect(firebase.calls.filter((call) => call === 'saveRating:e1:p1')).toHaveLength(2));
    expect(firebase.calls).not.toContain('saveGrades:e1:p1');
    ratings.setField('p1', 'effort', '1');
    await vi.waitFor(() => expect(firebase.calls).toContain('saveGrades:e1:p1'));
    expect(firebase.ratings.grades.get('e1')?.get('p1')).toMatchObject({ effort: 1, playerId: 'p1' });
    expect(firebase.ratings.grades.get('e1')?.get('p1')?.['note']).toBeUndefined();
    expect(firebase.ratings.values.get('e1')?.get('p1')?.['note']).toBeUndefined();
  });
});

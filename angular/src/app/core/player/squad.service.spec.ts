import { TestBed } from '@angular/core/testing';
import { emptyDraft } from './player';
import { EventsService } from '../events/events.service';
import { SessionService } from '../auth/session.service';
import { SquadService } from './squad.service';
import { SyncService } from '../shell/sync.service';
import { FakeFirebase, provideFakeFirebase } from '../testing/fake-firebase';

describe('SquadService', () => {
  let firebase: FakeFirebase;

  function setup(role: 'trainer' | 'physio' | 'player' | 'parent' | null = 'trainer') {
    firebase = new FakeFirebase();
    firebase.players.players.set('p1', { name: 'Ali Adler', positions: ['ST'], number: 9, birthdate: '2012-05-05', status: 'Fit' });
    TestBed.configureTestingModule({ providers: [...provideFakeFirebase(firebase)] });
    TestBed.inject(SessionService).role.set(role);
    if (role === 'player' || role === 'parent') TestBed.inject(SessionService).playerId.set('p1');
    return TestBed.inject(SquadService);
  }

  const draft = (overrides = {}) => ({ ...emptyDraft([]), name: 'Neu Neumann', positions: ['IV'], birthdate: '2012-01-01', number: '4', ...overrides });

  it('lädt den Kader in Echtzeit und meldet den Sync-Status', async () => {
    const squad = setup();
    squad.start();
    await vi.waitFor(() => expect(squad.load()).toBe('ready'));
    expect(squad.players().map((p) => p.name)).toEqual(['Ali Adler']);
    expect(TestBed.inject(SyncService).state()).toBe('saved');

    firebase.players.players.set('p2', { name: 'Zoe Zander', positions: ['TW'], number: 1, birthdate: '2013-01-01' });
    firebase.players.emitPlayers();
    expect(squad.players()).toHaveLength(2);
  });

  it('startet nur ein Abo, auch bei mehrfachem Aufruf', async () => {
    const squad = setup();
    squad.start();
    squad.start();
    await vi.waitFor(() => expect(squad.load()).toBe('ready'));
    squad.start();
    expect(firebase.players.playerWatchers).toBe(1);
  });

  it('zeigt Offline- und Wartezustand aus dem Snapshot', async () => {
    const squad = setup();
    squad.start();
    await vi.waitFor(() => expect(squad.load()).toBe('ready'));
    const sync = TestBed.inject(SyncService);
    firebase.players.emitPlayers({ fromCache: true, hasPendingWrites: false });
    expect(sync.state()).toBe('offline');
    firebase.players.emitPlayers({ fromCache: false, hasPendingWrites: true });
    expect(sync.state()).toBe('syncing');
    firebase.players.emitPlayers({ fromCache: false, hasPendingWrites: false });
    expect(sync.state()).toBe('saved');
  });

  it('meldet Ladefehler verständlich und erlaubt einen neuen Versuch', async () => {
    const squad = setup();
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    squad.start();
    await vi.waitFor(() => expect(squad.load()).toBe('ready'));
    firebase.players.failPlayers({ code: 'permission-denied' });
    expect(squad.load()).toBe('error');
    expect(squad.error()).toContain('permission-denied');
    expect(TestBed.inject(SyncService).state()).toBe('error');
    squad.start();
    await vi.waitFor(() => expect(squad.load()).toBe('ready'));
    expect(firebase.players.playerWatchers).toBe(1);
  });

  it('meldet einen Fehler beim Starten des Abos', async () => {
    const squad = setup();
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    firebase.players.watchPlayersError = { code: 'unavailable' };
    squad.start();
    await vi.waitFor(() => expect(squad.load()).toBe('error'));
  });

  it('speichert einen neuen Spieler mit allen Feldern der bisherigen App', async () => {
    const squad = setup();
    squad.start();
    await vi.waitFor(() => expect(squad.load()).toBe('ready'));
    expect(squad.save(draft())).toEqual({});
    await vi.waitFor(() => expect(squad.players()).toHaveLength(2));
    const saved = squad.players().find((p) => p.name === 'Neu Neumann');
    expect(saved).toMatchObject({ number: 4, positions: ['IV'], status: 'Fit', consentStatus: 'pending' });
    expect(saved?.id).toMatch(/^p/);
  });

  it('bearbeitet einen vorhandenen Spieler unter seiner ID', async () => {
    const squad = setup();
    squad.start();
    await vi.waitFor(() => expect(squad.load()).toBe('ready'));
    expect(squad.save(draft({ id: 'p1', name: 'Ali Adler', number: '9', positions: ['ST'], status: 'Verletzt', injuryUntil: '2026-12-01' }))).toEqual({});
    await vi.waitFor(() => expect(squad.players()[0].status).toBe('Verletzt'));
    expect(squad.players()).toHaveLength(1);
    expect(squad.players()[0].injuryUntil).toBe('2026-12-01');
  });

  it('schreibt bei ungültigen Eingaben nichts (z. B. doppelte Rückennummer)', async () => {
    const squad = setup();
    squad.start();
    await vi.waitFor(() => expect(squad.load()).toBe('ready'));
    const errors = squad.save(draft({ number: '9' }));
    expect(errors.number).toContain('bereits vergeben');
    expect(firebase.calls.some((call) => call.startsWith('savePlayer'))).toBe(false);
  });

  it('zeigt einen fehlgeschlagenen Schreibvorgang im Sync-Status', async () => {
    const squad = setup();
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    squad.start();
    await vi.waitFor(() => expect(squad.load()).toBe('ready'));
    firebase.players.savePlayerError = { code: 'permission-denied' };
    squad.save(draft());
    const sync = TestBed.inject(SyncService);
    await vi.waitFor(() => expect(sync.state()).toBe('error'));
    expect(sync.detail()).toContain('konnte nicht gespeichert werden');
  });

  it('löscht einen Spieler und meldet Fehler', async () => {
    const squad = setup();
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    squad.start();
    await vi.waitFor(() => expect(squad.load()).toBe('ready'));
    firebase.players.deletePlayerError = { code: 'unavailable' };
    expect(await squad.remove('p1')).toBe(false);
    expect(squad.players()).toHaveLength(1);
    firebase.players.deletePlayerError = null;
    expect(await squad.remove('p1')).toBe(true);
    expect(squad.players()).toHaveLength(0);
  });

  it.each(['physio', 'player'] as const)('Rolle %s darf nichts schreiben', async (role) => {
    const squad = setup(role);
    squad.start();
    await vi.waitFor(() => expect(squad.load()).toBe('ready'));
    expect(squad.canWrite()).toBe(false);
    expect(Object.keys(squad.save(draft()))).not.toHaveLength(0);
    expect(await squad.remove('p1')).toBe(false);
    expect(firebase.calls.some((call) => call.startsWith('savePlayer') || call.startsWith('deletePlayer'))).toBe(false);
  });

  it('verwirft Daten und Abo beim Abmelden', async () => {
    const squad = setup();
    squad.start();
    await vi.waitFor(() => expect(squad.load()).toBe('ready'));
    TestBed.inject(SessionService).clear();
    TestBed.tick();
    expect(squad.players()).toEqual([]);
    expect(squad.load()).toBe('idle');
    expect(firebase.players.playerWatchers).toBe(0);
  });

  it('verwirft ein Abo, das erst nach dem Stoppen fertig wird', async () => {
    const squad = setup();
    squad.start();
    squad.stop();
    await Promise.resolve();
    await Promise.resolve();
    expect(firebase.players.playerWatchers).toBe(0);
    expect(squad.players()).toEqual([]);
  });

  it('lässt vor dem vollständigen Laden nichts speichern (Rückennummern-Prüfung wäre sonst wirkungslos)', () => {
    const squad = setup();
    expect(squad.canEdit()).toBe(false);
    expect(squad.save(draft({ number: '9' })).name).toContain('noch nicht geladen');
    expect(firebase.calls.some((call) => call.startsWith('savePlayer'))).toBe(false);
  });

  it('lässt einen Schreibfehler sichtbar, auch wenn danach der zurückgerollte Snapshot eintrifft', async () => {
    const squad = setup();
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    squad.start();
    await vi.waitFor(() => expect(squad.load()).toBe('ready'));
    firebase.players.savePlayerError = { code: 'permission-denied' };
    squad.save(draft());
    const sync = TestBed.inject(SyncService);
    await vi.waitFor(() => expect(sync.state()).toBe('error'));
    firebase.players.emitPlayers({ fromCache: false, hasPendingWrites: false }); // Firestore rollt zurück und meldet neu
    expect(sync.state()).toBe('error');
    expect(sync.detail()).toContain('„Neu Neumann“');
    // Erst ein erfolgreicher Schreibvorgang nimmt den Fehler zurück.
    firebase.players.savePlayerError = null;
    squad.save(draft());
    await vi.waitFor(() => expect(sync.state()).toBe('saved'));
    expect(sync.detail()).toBe('');
  });

  describe('Abwesenheit vorbelegen (SCRUM-80)', () => {
    const saved = () => firebase.calls.filter((call) => call.startsWith('saveRating:'));
    const edit = (squad: ReturnType<typeof setup>, overrides = {}) =>
      squad.save({ ...emptyDraft([]), id: 'p1', name: 'Ali Adler', positions: ['ST'], number: '9', birthdate: '2012-05-05', ...overrides });

    async function ready() {
      const squad = setup();
      firebase.events.events.set('e1', { type: 'Training', title: 'Training Mo', date: '2026-10-05' });
      firebase.events.events.set('e2', { type: 'Spiel', title: 'Spiel', date: '2026-11-30' });
      squad.start();
      await vi.waitFor(() => expect(squad.load()).toBe('ready'));
      return squad;
    }

    it('Widerruf im eigenen Team (SCRUM-578): keine neue oder geänderte Angabe, anderes und „Fit“ gehen', async () => {
      const squad = await ready();
      const doc = { name: 'Ali Adler', positions: ['ST'], number: 9, birthdate: '2012-05-05', status: 'Verletzt', injuryUntil: '2026-12-01', consentStatus: 'revoked' };
      firebase.players.players.set('p1', doc);
      firebase.players.emitPlayers();
      const revoked = { consentStatus: 'revoked' as const, status: 'Verletzt' as const, injuryUntil: '2026-12-01' };
      expect(edit(squad, { ...revoked, injuryUntil: '2026-12-24' }).status).toContain('widerrufen');
      expect(edit(squad, { ...revoked, status: 'Angeschlagen' }).status).toContain('widerrufen');
      expect(squad.save({ ...emptyDraft([]), name: 'Neu', positions: ['IV'], birthdate: '2012-01-01', number: '4', ...revoked }).status).toContain('widerrufen');
      expect(firebase.players.players.get('p1')).toEqual(doc);
      // Name ändern: die alten Angaben bleiben, es entsteht kein neues „verletzt seit“.
      expect(edit(squad, { ...revoked, name: 'Ali Anders' })).toEqual({});
      await vi.waitFor(() => expect(firebase.players.players.get('p1')).toMatchObject({ name: 'Ali Anders', status: 'Verletzt' }));
      expect(firebase.players.players.get('p1')?.['injuredSince'] ?? '').toBe('');
      expect(edit(squad, { consentStatus: 'revoked', status: 'Fit' })).toEqual({});
      await vi.waitFor(() => expect(firebase.players.players.get('p1')).toMatchObject({ status: 'Fit', injuryUntil: '' }));
    });

    it('belegt bei „Verletzt“ mit Datum die Events im Zeitraum mit „Fehlt“ vor', async () => {
      const squad = await ready();
      expect(edit(squad, { status: 'Verletzt', injuryUntil: '2026-10-31' })).toEqual({});
      await vi.waitFor(() => expect(saved()).toEqual(['saveRating:e1:p1']));
      expect(firebase.ratings.ratings.get('e1')?.get('p1')?.['autoAbsence']).toBe(true);
      expect(firebase.ratings.ratings.get('e2')?.has('p1') ?? false).toBe(false); // nach „verletzt bis“
    });

    it('nimmt automatisch gesetztes „Fehlt“ zurück, wenn der Spieler wieder fit ist', async () => {
      const squad = await ready();
      firebase.players.players.set('p1', { name: 'Ali Adler', positions: ['ST'], number: 9, birthdate: '2012-05-05', status: 'Verletzt', injuryUntil: '2026-10-31' });
      firebase.players.emitPlayers();
      firebase.ratings.ratings.set('e1', new Map([['p1', { attendance: 'absent', autoAbsence: true, note: 'Verletzt (ca. bis 31.10.2026)' }]]));
      edit(squad, { status: 'Fit', injuryUntil: '' });
      await vi.waitFor(() => expect(saved()).toEqual(['saveRating:e1:p1']));
      expect(firebase.ratings.ratings.get('e1')?.get('p1')?.['attendance']).toBe('open');
    });

    describe('Status „Verletzt“ ohne Datum (SCRUM-164)', () => {
      beforeEach(() => {
        vi.useFakeTimers({ toFake: ['Date'] });
        vi.setSystemTime(new Date('2026-10-17T10:00:00'));
      });
      afterEach(() => vi.useRealTimers());

      it('belegt alle künftigen Termine ab heute vor, vergangene bleiben unberührt', async () => {
        const squad = await ready();
        expect(edit(squad, { status: 'Verletzt', injuryUntil: '' })).toEqual({});
        await vi.waitFor(() => expect(saved()).toEqual(['saveRating:e2:p1']));
        expect(firebase.ratings.ratings.get('e2')?.get('p1')).toMatchObject({ attendance: 'absent', autoAbsence: true, note: 'Verletzt (bis auf Weiteres)' });
        expect(firebase.ratings.ratings.get('e1')?.has('p1') ?? false).toBe(false); // 05.10. liegt vor heute
        expect(firebase.players.players.get('p1')?.['injuredSince']).toBe('2026-10-17');
      });

      it('lässt von Hand gesetzte Anwesenheit stehen (SCRUM-18)', async () => {
        const squad = await ready();
        firebase.ratings.ratings.set('e2', new Map([['p1', { attendance: 'present' }]]));
        edit(squad, { status: 'Verletzt', injuryUntil: '' });
        await vi.waitFor(() => expect(firebase.calls).toContain('readRatingDoc:e2:p1'));
        await new Promise((resolve) => setTimeout(resolve, 20));
        expect(saved()).toEqual([]);
        expect(firebase.ratings.ratings.get('e2')?.get('p1')?.['attendance']).toBe('present');
      });

      it('zurück auf „Fit“: künftiges automatisches „Fehlt“ wird zurückgenommen, vergangenes bleibt dauerhaft', async () => {
        const squad = await ready();
        firebase.players.players.set('p1', { name: 'Ali Adler', positions: ['ST'], number: 9, birthdate: '2012-05-05', status: 'Verletzt', injuryUntil: '', injuredSince: '2026-10-01' });
        firebase.players.emitPlayers();
        const auto = { attendance: 'absent', autoAbsence: true, note: 'Verletzt (bis auf Weiteres)' };
        firebase.ratings.ratings.set('e1', new Map([['p1', { ...auto }]]));
        firebase.ratings.ratings.set('e2', new Map([['p1', { ...auto }]]));
        edit(squad, { status: 'Fit', injuryUntil: '' });
        await vi.waitFor(() => expect(saved().sort()).toEqual(['saveRating:e1:p1', 'saveRating:e2:p1']));
        expect(firebase.ratings.ratings.get('e2')?.get('p1')).toMatchObject({ attendance: 'open', autoAbsence: false, note: '' });
        expect(firebase.ratings.ratings.get('e1')?.get('p1')).toMatchObject({ attendance: 'absent', autoAbsence: false, note: 'Verletzt (bis auf Weiteres)' });
        expect(firebase.players.players.get('p1')?.['injuredSince']).toBe('');
      });

      it('ein neuer Spieler mit „Verletzt“ ohne Datum wird gleich vorbelegt', async () => {
        const squad = await ready();
        squad.save({ ...emptyDraft([]), name: 'Neu Neumann', positions: ['IV'], number: '4', birthdate: '2012-01-01', status: 'Verletzt' });
        await vi.waitFor(() => expect(saved()).toHaveLength(1));
        expect(saved()[0]).toMatch(/^saveRating:e2:p/);
      });
    });

    it('fasst Events nicht an, wenn sich Status und „verletzt bis“ nicht ändern', async () => {
      const squad = await ready();
      edit(squad, { name: 'Ali Neu' });
      await new Promise((resolve) => setTimeout(resolve, 20));
      expect(firebase.calls.some((call) => call.startsWith('readRatingDoc'))).toBe(false);
    });

    it('prüft einen neuen, gesunden Spieler nicht', async () => {
      const squad = await ready();
      squad.save({ ...emptyDraft([]), name: 'Neu Neumann', positions: ['IV'], number: '4', birthdate: '2012-01-01' });
      await new Promise((resolve) => setTimeout(resolve, 20));
      expect(firebase.calls.some((call) => call.startsWith('readRatingDoc'))).toBe(false);
    });

    it('liefert die Events über whenLoaded auch ohne laufendes Abo', async () => {
      await ready();
      const events = TestBed.inject(EventsService);
      expect((await events.whenLoaded()).map((event) => event.id).sort()).toEqual(['e1', 'e2']);
    });
  });

  it('Spieler und Eltern laden nur das eigene Spielerdokument, nie die Spielerliste', async () => {
    const squad = setup('player');
    firebase.players.players.set('p2', { name: 'Zoe Zander', positions: ['TW'], number: 1, birthdate: '2013-01-01' });
    TestBed.inject(SessionService).playerId.set('p1');
    squad.start();
    await vi.waitFor(() => expect(squad.load()).toBe('ready'));
    expect(squad.players().map((p) => p.name)).toEqual(['Ali Adler']);
    expect(firebase.calls).toContain('watchPlayerDoc:p1');
    expect(firebase.calls).not.toContain('watchPlayers');
  });

  it('Spieler ohne verknüpftes Profil bekommen einen Fehler statt der Spielerliste', async () => {
    const squad = setup('parent');
    TestBed.inject(SessionService).playerId.set(null);
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    squad.start();
    await vi.waitFor(() => expect(squad.load()).toBe('error'));
    expect(firebase.calls).not.toContain('watchPlayers');
  });
});

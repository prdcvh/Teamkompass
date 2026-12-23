import { TestBed } from '@angular/core/testing';
import { AuthService } from '../auth/auth.service';
import { TeamSwitch } from '../auth/team-switch.service';
import { eventFromDoc } from '../events/event';
import { EventsService } from '../events/events.service';
import { EventsApi } from '../firebase/events.api';
import { PlayerRecordsApi } from '../firebase/player-records.api';
import { PlayersApi } from '../firebase/players.api';
import { RatingsApi } from '../firebase/ratings.api';
import { type Player, draftFromPlayer, playerFromDoc } from '../player/player';
import { SquadService } from '../player/squad.service';
import { ProfileService } from '../profile/profile.service';
import { RsvpService } from '../rsvp/rsvp.service';
import { SyncService } from '../shell/sync.service';
import { CurrentTeam, LAST_TEAM_KEY } from '../team/current-team.service';
import { FakeFirebase, provideFakeFirebase } from '../testing/fake-firebase';
import { absenceFromDoc } from './absence';
import { AbsenceSyncService } from './absence-sync.service';
import { AbsencesService } from './absences.service';
import { RecordsStateService } from './records-state.service';

/** SCRUM-520: Ein vor Abmelden oder Teamwechsel begonnener Abgleich liest, schreibt und meldet danach nichts mehr. */
describe('„Fehlt“-Abgleich bricht nach Abmelden und Teamwechsel ab', () => {
  let sync: AbsenceSyncService;
  const player: Player = playerFromDoc('p1', { name: 'Gast Spieler', number: 7, birthdate: '2012-05-01', positions: ['ZM'], consentStatus: 'granted' });
  const event = eventFromDoc('e1', { type: 'Training', title: 'Training', date: '2026-10-05', intensity: 2 });
  const absenceDocs = [{ id: 'a1', data: { label: 'Urlaub', from: '2026-10-01', to: '2026-10-10' } }];
  const absence = absenceFromDoc('a1', absenceDocs[0].data);
  const denied = () => Object.assign(new Error('Missing or insufficient permissions.'), { code: 'permission-denied' });

  beforeEach(async () => {
    localStorage.clear();
    localStorage.setItem(LAST_TEAM_KEY, 'gast-a');
    const firebase = new FakeFirebase();
    firebase.teams.memberships.set('uid-1', ['gast-a', 'gast-b'].map((teamId) => ({ teamId, role: 'trainer', playerId: null, expiresAt: null })));
    TestBed.configureTestingModule({ providers: [...provideFakeFirebase(firebase)] });
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const auth = TestBed.inject(AuthService);
    auth.start(0);
    await auth.signInTrainer('coach@verein.de', 'x');
    await vi.waitFor(() => expect(auth.status()).toBe('ready'));
    sync = TestBed.inject(AbsenceSyncService);
    TestBed.tick();
  });
  afterEach(() => {
    vi.restoreAllMocks();
    localStorage.clear();
  });

  const switchTo = async (teamId: string) => expect(await TestBed.inject(TeamSwitch).switchTo(teamId)).toBe(true);
  const leave = {
    Teamwechsel: () => switchTo('gast-b'),
    'Wechsel hin und zurück': async () => {
      await switchTo('gast-b');
      await switchTo('gast-a');
    },
    // Wie TeamSwitch, aber ohne den Durchlauf der Oberfläche: Die Effekte sind noch nicht gelaufen.
    'Teamwechsel ohne Effektlauf': async () => {
      TestBed.inject(AuthService).leaveTeam();
      TestBed.inject(CurrentTeam).select('gast-b');
    },
    Abmelden: async () => {
      await TestBed.inject(AuthService).signOut();
      TestBed.tick();
    },
    'Abmelden ohne Effektlauf': () => TestBed.inject(AuthService).signOut(),
  };
  type How = keyof typeof leave;
  const hows = Object.keys(leave) as How[];

  /** Antwort, die erst nach `release` kommt; mit `error` wird sie dann abgelehnt. */
  function late<T>(value: T, error?: unknown) {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    return {
      release,
      answer: () =>
        gate.then(() => {
          if (error) throw error;
          return value;
        }),
    };
  }

  function spies() {
    const records = TestBed.inject(PlayerRecordsApi);
    const ratings = TestBed.inject(RatingsApi);
    return {
      readRecords: vi.spyOn(records, 'readPlayerRecords').mockResolvedValue(absenceDocs),
      readRating: vi.spyOn(ratings, 'readRatingDoc').mockResolvedValue(null),
      save: vi.spyOn(ratings, 'saveRating').mockResolvedValue(undefined),
      eventState: vi.spyOn(TestBed.inject(EventsApi), 'readEventState').mockResolvedValue('active'),
      fail: vi.spyOn(TestBed.inject(SyncService), 'fail'),
    };
  }

  const runs = {
    Termin: () => sync.reconcileEvent(event, [player]),
    Spieler: () => sync.reconcilePlayer(player, [event]),
  };
  const cases = hows.flatMap((how) => (Object.keys(runs) as (keyof typeof runs)[]).map((run) => [how, run] as const));

  it.each(Object.keys(runs) as (keyof typeof runs)[])('ohne Wechsel schreibt der Abgleich (%s) wie bisher', async (run) => {
    const api = spies();
    expect(await runs[run]()).toBe(1);
    expect(api.save).toHaveBeenCalledOnce();
  });

  it.each(cases)('%s, verspätete Abwesenheiten (%s): keine Bewertung gelesen oder geschrieben', async (how, run) => {
    const api = spies();
    const records = late(absenceDocs);
    api.readRecords.mockImplementation(records.answer);
    const pending = runs[run]();
    expect(api.readRecords).toHaveBeenCalledOnce();
    await leave[how]();
    records.release();
    expect(await pending).toBe(0);
    expect(api.readRating).not.toHaveBeenCalled();
    expect(api.save).not.toHaveBeenCalled();
  });

  it.each(cases)('%s, verspätete Bewertung (%s): nichts geschrieben', async (how, run) => {
    const api = spies();
    const rating = late(null);
    api.readRating.mockImplementation(rating.answer);
    const pending = runs[run]();
    await vi.waitFor(() => expect(api.readRating).toHaveBeenCalledOnce());
    await leave[how]();
    rating.release();
    expect(await pending).toBe(0);
    expect(api.save).not.toHaveBeenCalled();
  });

  it.each(['readRecords', 'readRating', 'save'] as const)('eine verspätet abgelehnte Antwort (%s) wird nicht gemeldet', async (which) => {
    const api = spies();
    const answer = late(null, denied());
    api[which].mockImplementation(answer.answer as never);
    const pending = sync.reconcilePlayer(player, [event]);
    await vi.waitFor(() => expect(api[which]).toHaveBeenCalledOnce());
    await leave.Teamwechsel();
    answer.release();
    expect(await pending).toBe(0);
    expect(api.fail).not.toHaveBeenCalled();
    expect(api.eventState).not.toHaveBeenCalled();
  });

  it('ohne Wechsel wird eine abgelehnte Antwort weiter gemeldet', async () => {
    const api = spies();
    api.save.mockRejectedValue(denied());
    await sync.reconcilePlayer(player, [event]);
    expect(api.fail).toHaveBeenCalledOnce();
  });

  /** Speichern eines Spielers, dessen Status sich ändert; die Datenbank antwortet erst nach `release`. */
  async function saveLate(how: How | null) {
    const squad = TestBed.inject(SquadService);
    await squad.whenLoaded();
    squad.players.set([player]);
    const written = late(undefined);
    vi.spyOn(TestBed.inject(PlayersApi), 'savePlayer').mockImplementation(written.answer);
    const events = vi.spyOn(TestBed.inject(EventsService), 'whenLoaded').mockResolvedValue([event]);
    const api = spies();
    expect(squad.save({ ...draftFromPlayer(player), status: 'Verletzt', injuryUntil: '2027-01-01' })).toEqual({});
    if (how) await leave[how]();
    written.release();
    await new Promise((resolve) => setTimeout(resolve));
    return { events, api };
  }

  it('Speichern eines Spielers ohne Wechsel: Abgleich wie bisher', async () => {
    const { events, api } = await saveLate(null);
    expect(events).toHaveBeenCalledOnce();
    expect(api.readRecords).toHaveBeenCalledOnce();
    expect(api.save).toHaveBeenCalledOnce();
  });

  it.each(hows)('Speichern eines Spielers, %s: keine Termine geholt, nichts gelesen oder geschrieben', async (how) => {
    const { events, api } = await saveLate(how);
    expect(events).not.toHaveBeenCalled();
    expect(api.readRecords).not.toHaveBeenCalled();
    expect(api.readRating).not.toHaveBeenCalled();
    expect(api.save).not.toHaveBeenCalled();
  });

  it.each(['Teamwechsel ohne Effektlauf', 'Abmelden'] as const)('Zu-/Absage übertragen, %s: nichts geschrieben oder gemeldet', async (how) => {
    const rsvp = TestBed.inject(RsvpService);
    const squad = TestBed.inject(SquadService);
    const events = TestBed.inject(EventsService);
    TestBed.tick();
    await squad.whenLoaded();
    await events.whenLoaded();
    const api = spies();
    const rating = late(null);
    api.readRating.mockImplementation(rating.answer);
    squad.players.set([player]);
    events.events.set([event]);
    rsvp.responses.set(new Map([['e1', new Map([['p1', { status: 'no', reason: 'Urlaub', by: 'player' }]])]]));
    const pending = rsvp.reconcile();
    await vi.waitFor(() => expect(api.readRating).toHaveBeenCalledOnce());
    await leave[how]();
    rating.release();
    expect(await pending).toBe(0);
    expect(api.save).not.toHaveBeenCalled();
    expect(api.fail).not.toHaveBeenCalled();
  });

  it.each(hows)('Abwesenheit speichern, %s während des Kader-Ladens: nichts gelesen oder geschrieben', async (how) => {
    const squad = TestBed.inject(SquadService);
    const players = late<readonly Player[]>([player]);
    vi.spyOn(squad, 'whenLoaded').mockImplementation(players.answer);
    const events = vi.spyOn(TestBed.inject(EventsService), 'whenLoaded').mockResolvedValue([event]);
    const api = spies();
    const pending = TestBed.inject(AbsencesService).reconcileAbsences('p1', [absence]);
    await leave[how]();
    players.release();
    expect(await pending).toBe(0);
    expect(events).not.toHaveBeenCalled();
    expect(api.readRating).not.toHaveBeenCalled();
    expect(api.save).not.toHaveBeenCalled();
  });

  it.each(['Teamwechsel', 'Abmelden'] as const)('Abwesenheit löschen, %s während des Löschens: kein Abgleich danach', async (how) => {
    const state = TestBed.inject(RecordsStateService);
    vi.spyOn(state, 'writablePlayer').mockReturnValue('p1');
    const removed = late(true);
    vi.spyOn(state, 'remove').mockImplementation(removed.answer);
    const load = vi.spyOn(TestBed.inject(SquadService), 'whenLoaded');
    const pending = TestBed.inject(AbsencesService).deleteAbsence('a1');
    await leave[how]();
    removed.release();
    await pending;
    expect(load).not.toHaveBeenCalled();
  });

  it.each(['ohne Wechsel', 'Teamwechsel'] as const)('Abgleich im geladenen Profil (%s): abgelehntes Schreiben nur ohne Wechsel gemeldet', async (how) => {
    const profile = TestBed.inject(ProfileService);
    vi.spyOn(profile, 'playerId').mockReturnValue('p1');
    vi.spyOn(profile, 'loading').mockReturnValue(false);
    vi.spyOn(profile, 'error').mockReturnValue('');
    vi.spyOn(profile, 'items').mockReturnValue([{ event, rating: null }] as unknown as ReturnType<ProfileService['items']>);
    vi.spyOn(TestBed.inject(SquadService), 'whenLoaded').mockResolvedValue([player]);
    const api = spies();
    const written = late(undefined, denied());
    api.save.mockImplementation(written.answer);
    expect(await TestBed.inject(AbsencesService).reconcileAbsences('p1', [absence])).toBe(1);
    const current = api.save.mock.calls[0][4]!;
    expect(current()).toBe(true);
    if (how === 'Teamwechsel') await leave.Teamwechsel();
    expect(current()).toBe(how === 'ohne Wechsel');
    written.release();
    await new Promise((resolve) => setTimeout(resolve));
    expect(api.fail).toHaveBeenCalledTimes(how === 'ohne Wechsel' ? 1 : 0);
  });
});

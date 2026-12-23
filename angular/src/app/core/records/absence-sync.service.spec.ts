import { TestBed } from '@angular/core/testing';
import { AuthService } from '../auth/auth.service';
import { TeamSwitch } from '../auth/team-switch.service';
import { eventFromDoc } from '../events/event';
import { PlayerRecordsApi } from '../firebase/player-records.api';
import { type Player, playerFromDoc } from '../player/player';
import { CurrentTeam, LAST_TEAM_KEY } from '../team/current-team.service';
import { FakeFirebase, provideFakeFirebase } from '../testing/fake-firebase';
import { AbsenceSyncService } from './absence-sync.service';

/** SCRUM-519: Die Namen übersprungener Spieler gehören nur zu dem Team und Konto, in dem sie angefallen sind. */
describe('AbsenceSyncService – Hinweisliste bei Teamwechsel und Abmelden', () => {
  let sync: AbsenceSyncService;
  const player: Player = playerFromDoc('p1', { name: 'Gast Spieler', number: 7, status: 'Krank', consentStatus: 'pending' });
  const event = eventFromDoc('e1', { type: 'Training', title: 'Training', date: '2026-10-05', intensity: 2 });

  beforeEach(async () => {
    localStorage.clear();
    localStorage.setItem(LAST_TEAM_KEY, 'gast-a');
    const firebase = new FakeFirebase();
    firebase.teams.memberships.set('uid-1', ['gast-a', 'gast-b'].map((teamId) => ({ teamId, role: 'trainer', playerId: null, expiresAt: null })));
    TestBed.configureTestingModule({ providers: [...provideFakeFirebase(firebase)] });
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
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

  const leave = {
    Teamwechsel: async () => {
      expect(await TestBed.inject(TeamSwitch).switchTo('gast-b')).toBe(true);
      expect(TestBed.inject(CurrentTeam).id()).toBe('gast-b');
    },
    Abmelden: async () => {
      await TestBed.inject(AuthService).signOut();
      TestBed.tick();
    },
  };

  it.each(['Teamwechsel', 'Abmelden'] as const)('leert die Liste beim %s', async (how) => {
    expect(sync.allowedReason(player, 'Krank')).toBe('skip');
    expect(sync.lockedSkips()).toEqual([{ id: 'p1', name: 'Gast Spieler' }]);
    await leave[how]();
    expect(sync.lockedSkips()).toEqual([]);
  });

  const runs = {
    'Abgleich eines Termins': () => sync.reconcileEvent(event, [player]),
    'Abgleich eines Spielers': () => sync.reconcilePlayer(player, [event]),
  };

  it.each([
    ['Teamwechsel', 'Abgleich eines Termins'],
    ['Teamwechsel', 'Abgleich eines Spielers'],
    ['Abmelden', 'Abgleich eines Termins'],
    ['Abmelden', 'Abgleich eines Spielers'],
  ] as const)('ein vor dem %s begonnener %s trägt danach keine Namen mehr ein', async (how, run) => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    const records = vi.spyOn(TestBed.inject(PlayerRecordsApi), 'readPlayerRecords').mockReturnValue(gate.then(() => [{ id: 'a1', data: { label: 'Urlaub', from: '2026-10-01', to: '2026-10-10' } }]));
    const pending = runs[run]();
    expect(records).toHaveBeenCalledOnce();
    await leave[how]();
    release();
    await pending;
    expect(sync.lockedSkips()).toEqual([]);
  });
});

import { TestBed } from '@angular/core/testing';
import { AuthService } from '../auth/auth.service';
import { TeamSwitch } from '../auth/team-switch.service';
import { CurrentTeam, LAST_TEAM_KEY } from '../team/current-team.service';
import { FakeFirebase, provideFakeFirebase } from './fake-firebase';

/** Angemeldeter Trainer mit Zugang zu zwei Teams; geöffnet ist `gast-a` (SCRUM-523). */
export async function signInTwoTeams(): Promise<FakeFirebase> {
  localStorage.clear();
  localStorage.setItem(LAST_TEAM_KEY, 'gast-a');
  const firebase = new FakeFirebase();
  firebase.teams.memberships.set('uid-1', ['gast-a', 'gast-b'].map((teamId) => ({ teamId, role: 'trainer', playerId: null, expiresAt: null })));
  TestBed.configureTestingModule({ providers: [...provideFakeFirebase(firebase)] });
  const auth = TestBed.inject(AuthService);
  auth.start(0);
  await auth.signInTrainer('coach@verein.de', 'x');
  await vi.waitFor(() => expect(auth.status()).toBe('ready'));
  TestBed.tick();
  return firebase;
}

const switchTo = async (teamId: string) => expect(await TestBed.inject(TeamSwitch).switchTo(teamId)).toBe(true);

/** Alle Wege, das offene Team zu verlassen. */
export const leave = {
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
};
export type How = keyof typeof leave;
export const hows = Object.keys(leave) as How[];

/** Wartet, bis alle schon ausgelösten Schritte durch sind. */
export const settled = () => new Promise<void>((resolve) => setTimeout(resolve));

/**
 * Hält den `call`-ten Aufruf (ab 1) einer Methode an, bis `release` kommt; dann läuft die echte Attrappe weiter bzw. mit
 * `error` wird abgelehnt. `reached` = der Aufruf ist da.
 */
export function hold<T extends object>(target: T, method: keyof T & string, options: { readonly call?: number; readonly error?: unknown } = {}) {
  let release!: () => void;
  const gate = new Promise<void>((resolve) => (release = resolve));
  const original = (target[method] as (...args: unknown[]) => Promise<unknown>).bind(target);
  let calls = 0;
  let held = false;
  vi.spyOn(target as Record<string, () => unknown>, method).mockImplementation(async (...args: unknown[]) => {
    calls += 1;
    if (calls !== (options.call ?? 1)) return original(...args);
    held = true;
    const result = options.error ? undefined : await original(...args);
    await gate;
    if (options.error) throw options.error;
    return result;
  });
  return { release, reached: () => vi.waitFor(() => expect(held).toBe(true)) };
}

import { TestBed } from '@angular/core/testing';
import { ExtraSessionsService } from '../../../core/analysis/extra-sessions.service';
import type { Role } from '../../../core/auth/role';
import { SessionService } from '../../../core/auth/session.service';
import { type Player, playerFromDoc } from '../../../core/player/player';
import { CurrentTeam } from '../../../core/team/current-team.service';
import { FakeFirebase, provideFakeFirebase } from '../../../core/testing/fake-firebase';
import { ExtraSessionsCard } from '../extra-sessions-card';

/** Gemeinsame Testhilfen der Karte „Einheiten außerhalb des Teams“. Die Tests stellen „heute“ auf den 16.12.2026. */

export const text = (element: Element | null | undefined) => element?.textContent?.replace(/\s+/g, ' ').trim() ?? '';
export const stored = (extra: Record<string, unknown> = {}) => ({
  playerId: 'p1', date: '2026-12-14', kind: 'match', minutes: 60, exertion: 8, setting: 'selection',
  originTeamId: null, originEventId: null, by: 'trainer', byUid: 'coach', createdAt: new Date('2026-12-14T20:00:00Z'), updatedAt: new Date('2026-12-14T20:00:00Z'), ...extra,
});

export async function render(role: Role, options: { player?: Partial<Record<string, unknown>>; mutate?: (firebase: FakeFirebase) => void } = {}) {
  const firebase = new FakeFirebase();
  options.mutate?.(firebase);
  TestBed.configureTestingModule({ providers: [...provideFakeFirebase(firebase)] });
  const session = TestBed.inject(SessionService);
  session.role.set(role);
  session.uid.set(role === 'trainer' ? 'coach' : 'u1');
  session.playerId.set(role === 'player' || role === 'parent' ? 'p1' : null);
  TestBed.inject(CurrentTeam).id.set('U14');
  const player: Player = playerFromDoc('p1', { name: 'Mila', number: 7, birthdate: '2012-03-01', consentStatus: 'granted', ...options.player });
  const service = TestBed.inject(ExtraSessionsService);
  service.start('p1');
  const fixture = TestBed.createComponent(ExtraSessionsCard);
  fixture.componentRef.setInput('player', player);
  const root = fixture.nativeElement as HTMLElement;
  const settle = async (check: () => void) =>
    vi.waitFor(() => {
      TestBed.tick();
      fixture.detectChanges();
      check();
    });
  await settle(() => expect(root.querySelector('[data-testid="extra-sessions"]')).not.toBeNull());
  return { firebase, fixture, root, settle, service };
}

export function fill(root: HTMLElement, values: { date?: string; kind?: string; setting?: string; minutes?: string; exertion?: number }) {
  const form = root.querySelector<HTMLFormElement>('[data-testid="xs-form"]')!;
  const set = (name: string, value: string) => {
    const field = form.elements.namedItem(name) as HTMLInputElement | HTMLSelectElement | null;
    if (field) field.value = value;
  };
  if (values.date !== undefined) set('date', values.date);
  if (values.kind !== undefined) set('kind', values.kind);
  if (values.setting !== undefined) set('setting', values.setting);
  if (values.minutes !== undefined) set('minutes', values.minutes);
  if (values.exertion !== undefined) form.querySelector<HTMLInputElement>(`input[name="exertion"][value="${values.exertion}"]`)!.click();
  form.dispatchEvent(new Event('submit', { cancelable: true }));
}

/** Zweites Team U19 (mit einem Spiel vorgestern) und ein abgelaufener Zugang, der nie gelesen wird. */
export const secondTeam = (f: FakeFirebase) => {
  f.teams.memberships.set('u1', [
    { teamId: 'U14', role: 'player', playerId: 'p1', expiresAt: null },
    { teamId: 'U19', role: 'player', playerId: 'q1', expiresAt: null },
    { teamId: 'ALT', role: 'player', playerId: 'q2', expiresAt: new Date('2026-01-01') },
  ]);
  f.extraSessions.otherTeams.set('U19', {
    events: [{ id: 'g1', data: { type: 'Spiel', title: 'Spiel', date: '2026-12-14', exertion: 6, matchDuration: 80 } }],
    values: new Map([['g1', { attendance: 'present', minutes: 60 }]]),
    selfReports: new Map([['g1', { exertion: 8, date: '2026-12-14' }]]),
  });
};
export const toggle = (root: HTMLElement) => root.querySelector<HTMLButtonElement>('[data-testid="xs-import"] > .toggle')!;
export const otherReads = (firebase: FakeFirebase) => firebase.extraSessions.calls.filter((call) => call.startsWith('other:'));

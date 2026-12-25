import type { FakeFirebase } from '../app/core/testing/fake-firebase';

/** `?as=parent`: Eltern mit zwei Kindern (SCRUM-328), je Kind ein Team; gewechselt wird über „Team wechseln“ im Kopf der Seite. */
export function seedParent(fake: FakeFirebase): void {
  fake.access.members.set('e2e-parent', { role: 'parent', playerId: 'p1' });
  fake.teams.memberships.set('e2e-parent', [
    { teamId: 'U14', role: 'parent', playerId: 'p1', expiresAt: null },
    { teamId: 'Team0000000000000002', role: 'parent', playerId: 'p2', expiresAt: null },
  ]);
}

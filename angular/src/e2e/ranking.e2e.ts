import { monthPeriod, weekPeriod } from '../app/core/points/ranking';
import type { FakeFirebase } from '../app/core/testing/fake-firebase';

/**
 * Rangliste (SCRUM-559), so wie Spieler sie lesen: diese Woche ein MVP, im Monat teilen sich sieben Spieler den ersten
 * Platz (mit p1 und dem langen Namen). Trainer rechnen ihre Liste selbst.
 */
export function seedRanking(fake: FakeFirebase, names: readonly string[], today: string): void {
  const entry = ([rank, player, points]: readonly number[]) => ({ rank, name: names[player - 1], points });
  fake.ranking.doc = {
    week: { ...weekPeriod(today), entries: [[1, 2, 9], [2, 3, 7], [3, 1, 5], [3, 4, 5], [5, 5, 3]].map(entry) },
    month: { ...monthPeriod(today), entries: [1, 2, 3, 4, 5, 6, 7].map((player) => entry([1, player, 22])) },
    updatedAt: '',
  };
}

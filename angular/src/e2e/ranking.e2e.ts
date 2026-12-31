import { monthPeriod, rankPlayers, weekPeriod } from '../app/core/points/ranking';
import type { FakeFirebase } from '../app/core/testing/fake-firebase';

/**
 * Rangliste (SCRUM-559, SCRUM-571), so wie Spieler sie lesen: die ganze Mannschaft. Diese Woche ein MVP, dahinter Silber
 * und zwei Bronzepokale, viele mit 0 und einer mit Minuspunkten; im Monat teilen sich sieben Spieler den ersten Platz (mit
 * p1 und dem langen Namen). Trainer rechnen ihre Liste selbst. `?rangliste=neu` = die Woche ist noch nicht berechnet,
 * `?rangliste=null` = niemand hat Punkte; `?punkte=ja` gibt dem Trainer Punkte zum Rechnen.
 */
export function seedRanking(fake: FakeFirebase, names: readonly string[], today: string): void {
  const query = new URLSearchParams(location.search);
  const variant = query.get('rangliste');
  const list = (points: Readonly<Record<number, number>>) =>
    rankPlayers(names.map((name, index) => ({ name, points: variant === 'null' ? 0 : (points[index + 1] ?? 0) })));
  const week = variant === 'neu' ? weekPeriod('2020-01-06') : weekPeriod(today);
  fake.ranking.doc = {
    week: { ...week, entries: list({ 2: 9, 3: 7, 1: 5, 4: 5, 5: 3, 14: -2 }), complete: true },
    month: { ...monthPeriod(today), entries: list({ 1: 22, 2: 22, 3: 22, 4: 22, 5: 22, 6: 22, 7: 22, 8: 15, 14: -2 }), complete: true },
    updatedAt: '',
  };
  if (query.get('punkte') === 'ja') {
    const notes = (points: Readonly<Record<string, number>>) => new Map(Object.entries(points).map(([id, value]) => [id, { playerId: id, points: value }]));
    fake.ratings.privateNotes.set('e5', notes({ p2: 9, p3: 7, p1: 5, p4: 5, p5: 3, p14: -2 }));
  }
}

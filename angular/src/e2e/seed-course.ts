import { addDays, daysBetween, todayIso } from '../app/core/shared/dates';
import { seasonStartIso } from '../app/core/shared/season';
import type { FakeFirebase } from '../app/core/testing/fake-firebase';

/**
 * Notenverlauf (SCRUM-477): `?verlauf=sicher,note,kann` ersetzt die Bewertungen von p1 durch genau diese Folge,
 * gleichmäßig vom Saisonbeginn bis gestern verteilt (lernt/kann/sicher = Kompetenzstufe, note = Schulnote).
 */
export function seedCourse(fake: FakeFirebase, course: string | null): void {
  if (!course) return;
  const tokens = course.split(',');
  for (const byPlayer of fake.ratings.ratings.values()) byPlayer.delete('p1');
  const today = todayIso();
  const start = seasonStartIso(new Date());
  const step = Math.max(daysBetween(start, today) - 1, 0) / Math.max(tokens.length - 1, 1);
  tokens.forEach((token, index) => {
    const value = { lernt: 4.5, kann: 3, sicher: 1.5 }[token] ?? 2;
    const id = `verlauf-${index}`;
    fake.events.events.set(id, { type: 'Training', title: `Verlauf ${index + 1}`, date: addDays(start, Math.round(index * step)), intensity: 2 });
    const rating = { attendance: 'present', effort: 3, technique: value, tactics: value, comprehension: value, grade: value, playerId: 'p1' };
    fake.ratings.ratings.set(id, new Map([['p1', token === 'note' ? rating : { ...rating, scale: 'levels' }]]));
  });
}

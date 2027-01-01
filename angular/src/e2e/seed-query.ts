import type { FakeFirebase } from '../app/core/testing/fake-firebase';
import { seedCourse } from './seed-course';
import { seedLoad } from './seed-load';

/** Beispielfälle aus der Adresse: `?verlauf=` (Notenverlauf, seed-course.ts) und `?last=` (Belastung, seed-load.ts). `?geraet=offen | fehler`: ungesendete Änderungen bzw. nicht löschbarer Speicher (SCRUM-573). */
export function seedFromQuery(fake: FakeFirebase): void {
  const query = new URLSearchParams(location.search);
  seedCourse(fake, query.get('verlauf'));
  seedLoad(fake, query.get('last'));
  fake.auth.pendingWrites = query.get('geraet') === 'offen';
  fake.auth.clearCacheResult = query.get('geraet') !== 'fehler';
}

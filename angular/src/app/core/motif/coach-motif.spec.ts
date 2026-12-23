import { EVENT_TYPES } from '../events/event';
import { COACH_IMAGES, type CoachMotifKind, coachMotifKind, pickCoachImage } from './coach-motif';

describe('Bildpool: Anlass und Ziehung (SCRUM-486)', () => {
  it.each([
    ['Training', { eventType: 'Training' }, 'training'],
    ['Spiel', { eventType: 'Spiel' }, 'matchday'],
    ['Pause ohne Termin', { paused: true, eventType: null }, 'break'],
    ['Kader', { squad: true }, 'squad'],
    ['kein Termin', { eventType: null }, 'neutral'],
    ['nichts bekannt', {}, 'neutral'],
    ['Training in einer Pause', { eventType: 'Training', paused: true }, 'training'],
    ['Spiel in einer Pause', { eventType: 'Spiel', paused: true }, 'matchday'],
  ] as const)('%s', (_name, state, kind) => {
    expect(coachMotifKind(state)).toBe(kind);
  });

  it('jede Terminart der App hat Motive', () => {
    for (const eventType of EVENT_TYPES) expect(COACH_IMAGES[coachMotifKind({ eventType })].length).toBeGreaterThan(1);
  });

  it('Pools: je drei für Training und Spieltag, zwei für Pause, Kader wie Training, neutral ohne Bild', () => {
    expect(COACH_IMAGES.training).toHaveLength(3);
    expect(COACH_IMAGES.matchday).toHaveLength(3);
    expect(COACH_IMAGES.break).toHaveLength(2);
    expect(COACH_IMAGES.squad).toBe(COACH_IMAGES.training);
    expect(COACH_IMAGES.neutral).toHaveLength(0);
  });

  it('nutzt nur Dateien aus der eigenen App, keine fremden Adressen', () => {
    for (const kind of Object.keys(COACH_IMAGES) as CoachMotifKind[]) {
      for (const image of COACH_IMAGES[kind]) {
        const urls = [image.avif, image.webp, image.fallback].flatMap((set) => set.split(', ').map((entry) => entry.split(' ')[0]));
        for (const url of urls) expect(url).toMatch(/^assets\/coach\/[a-z0-9-]+\.(avif|webp)$/);
      }
    }
  });

  const pool = COACH_IMAGES.training;

  it('die Zufallszahl bestimmt das Bild, auch an den Rändern', () => {
    expect(pickCoachImage(pool, () => 0)).toBe(pool[0]);
    expect(pickCoachImage(pool, () => 0.5)).toBe(pool[1]);
    expect(pickCoachImage(pool, () => 0.999999)).toBe(pool[2]);
    expect(pickCoachImage(pool, () => 1)).toBe(pool[2]);
  });

  it('lässt das vorige Bild aus, außer es gibt nur eines', () => {
    for (const previous of pool) {
      for (const value of [0, 0.4, 0.6, 0.999]) expect(pickCoachImage(pool, () => value, previous)).not.toBe(previous);
    }
    expect(pickCoachImage([pool[0]], () => 0, pool[0])).toBe(pool[0]);
  });

  it('leerer Pool: kein Bild', () => {
    expect(pickCoachImage([], () => 0.3)).toBeNull();
  });
});

import { TestBed } from '@angular/core/testing';
import { COACH_IMAGES, NEUTRAL_MOTIF } from './coach-motif';
import { COACH_RANDOM, CoachMotifService } from './coach-motif.service';

describe('CoachMotifService: zufällig, aber je Karte stabil (SCRUM-486)', () => {
  /** Dienst mit fester Zahlenfolge; ohne Folge zieht jeder Aufruf dieselbe Zahl. */
  const create = (...values: number[]) => {
    let calls = 0;
    const random = () => values[calls++ % values.length] ?? 0;
    TestBed.configureTestingModule({ providers: [{ provide: COACH_RANDOM, useValue: random }] });
    return { service: TestBed.inject(CoachMotifService), calls: () => calls };
  };

  it('zieht das Bild aus der Zufallsquelle', () => {
    const { service } = create(0.999);
    expect(service.motif('start', { eventType: 'Spiel' }).image).toBe(COACH_IMAGES.matchday[2]);
  });

  it('dieselbe Karte behält Bild und Objekt, egal wie oft gefragt wird', () => {
    const { service, calls } = create(0, 0.9, 0.5);
    const first = service.motif('start', { eventType: 'Training' });
    for (let i = 0; i < 50; i++) expect(service.motif('start', { eventType: 'Training' })).toBe(first);
    expect(calls()).toBe(1);
  });

  it('wechselt der Anlass und kommt zurück, ist auch das Bild wieder da', () => {
    const { service } = create(0, 0.9, 0.5);
    const training = service.motif('start', { eventType: 'Training' });
    expect(service.motif('start', { eventType: 'Spiel' }).kind).toBe('matchday');
    expect(service.motif('start', { eventType: 'Training' })).toBe(training);
  });

  it('die nächste Karte aus demselben Pool bekommt nicht dasselbe Bild, auch Kader neben Training', () => {
    const { service } = create(0);
    const images = [
      service.motif('a', { eventType: 'Training' }),
      service.motif('b', { eventType: 'Training' }),
      service.motif('kader', { squad: true }),
    ].map((motif) => motif.image);
    expect(images).toEqual([COACH_IMAGES.training[0], COACH_IMAGES.training[1], COACH_IMAGES.training[0]]);
  });

  it('ohne Anlass: neutral, ohne Bild', () => {
    const { service } = create(0.5);
    expect(service.motif('start', { eventType: null })).toEqual(NEUTRAL_MOTIF);
  });

  it('beim nächsten Öffnen der App wird neu gezogen', () => {
    const first = create(0).service.motif('start', { eventType: 'Training' }).image;
    TestBed.resetTestingModule();
    const second = create(0.999).service.motif('start', { eventType: 'Training' }).image;
    expect(second).not.toBe(first);
  });

  it('die vorgegebene Zufallsquelle liefert Zahlen von 0 bis unter 1', () => {
    const random = TestBed.inject(COACH_RANDOM);
    for (let i = 0; i < 20; i++) {
      const value = random();
      expect(value).toBeGreaterThanOrEqual(0);
      expect(value).toBeLessThan(1);
    }
  });
});

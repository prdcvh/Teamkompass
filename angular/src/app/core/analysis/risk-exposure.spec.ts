import { MAX_MATCH_DURATION, MAX_TRAINING_DURATION, type TeamEvent, minutesCap } from '../events/event';
import type { Player } from '../player/player';
import { type EventRating } from '../profile/profile';
import { BLANK_RATING, type Attendance } from '../ratings/rating';
import { injuryRisk, sessionExposure, sessionLoad, sessionMinutes, validRecordedMinutes } from './risk';

/** Belastungsampel: tatsächliche Minuten vor angenommenen (SCRUM-271); ausgelagert aus risk.spec.ts (Zeilengrenze). */
describe('risk (Belastungsampel) – Minuten', () => {
  const NOW = new Date('2026-10-16T15:30:00');
  const player = (overrides: Partial<Player> = {}): Player => ({
    id: 'p', name: 'Test', positions: ['ST'], number: 9, birthdate: '2012-01-01', status: 'Fit', injuryUntil: '', injuredSince: '', consentStatus: 'granted', consentDate: '', ...overrides,
  });
  const dayAgo = (n: number): string => {
    const date = new Date(2026, 9, 16 - n);
    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
  };
  /** Ein Termin vor `ago` Tagen; Standard: Training, 90 Minuten, Anstrengung 5. */
  const entry = (ago: number, exertion = 5, minutes: number | null = 90, attendance: Attendance = 'present', type: 'Training' | 'Spiel' = 'Training'): EventRating => ({
    event: {
      id: `e${ago}-${exertion}`, type, title: 'T', date: dayAgo(ago), exertion, intensity: 2, location: '', trainingFocus: '', opponent: '',
      goalsFor: null, goalsAgainst: null, matchDuration: type === 'Spiel' ? (minutes ?? 90) : null, startTime: null, durationMinutes: type === 'Training' ? minutes : null, locationCoords: null, notes: '',
    } as TeamEvent,
    rating: { ...BLANK_RATING, attendance },
  });
  const risk = (items: EventRating[]) => injuryRisk(player(), items, [], [], NOW);

  describe('tatsächliche Minuten vor angenommenen (SCRUM-271)', () => {
    const rate = (item: EventRating, patch: Partial<EventRating['rating'] & object> = {}) => sessionLoad(item.event, { ...item.rating!, ...patch });
    const exposure = (item: EventRating, patch: Partial<EventRating['rating'] & object> = {}) => sessionExposure(item.event, { ...item.rating!, ...patch });

    it('Training 90 Minuten, eingeschränkt, 25 Minuten eingetragen, Anstrengung 6 → 150, nicht 324', () => {
      const training = entry(2, 6, 90);
      expect(rate(training, { attendance: 'limited', minutes: 25 })).toBe(150);
      expect(exposure(training, { attendance: 'limited', minutes: 25 })).toEqual({ minutes: 25, source: 'recorded', reasons: [] });
    });

    it('Training 90 Minuten, eingeschränkt ohne Minuten → bisherige Schätzung 54 Minuten, als „geschätzt“ gekennzeichnet', () => {
      const training = entry(2, 6, 90);
      expect(exposure(training, { attendance: 'limited' })).toEqual({ minutes: 54, source: 'estimated', reasons: ['no-minutes'] });
      expect(rate(training, { attendance: 'limited' })).toBe(324);
      expect(exposure(training)).toEqual({ minutes: 90, source: 'estimated', reasons: ['no-minutes'] });
    });

    it('Spiel 70 Minuten, tatsächlich 30 Minuten, Anstrengung 7 → 210', () => {
      const game = entry(2, 7, 70, 'present', 'Spiel');
      expect(rate(game, { minutes: 30 })).toBe(210);
      expect(exposure(game, { minutes: 30 })?.source).toBe('recorded');
    });

    it('eingetragene 0 Minuten bleiben 0 (Training und Spiel, auch bei „anwesend“) und sind ein Messwert', () => {
      expect(exposure(entry(2, 6, 90), { minutes: 0 })).toEqual({ minutes: 0, source: 'recorded', reasons: [] });
      expect(rate(entry(2, 6, 90), { attendance: 'limited', minutes: 0 })).toBe(0);
      expect(rate(entry(2, 7, 70, 'present', 'Spiel'), { minutes: 0 })).toBe(0);
    });

    it('Nichtteilnahme ergibt keine Belastung – auch nicht mit eingetragenen Minuten', () => {
      for (const attendance of ['absent', 'excluded', 'open'] as const) {
        expect(exposure(entry(2), { attendance, minutes: 45 })).toBeNull();
        expect(sessionMinutes(entry(2).event, { ...entry(2).rating!, attendance, minutes: 45 })).toBe(0);
        expect(rate(entry(2), { attendance, minutes: 45 })).toBe(0);
      }
      // …und zählt deshalb auch nicht in der Ampel.
      expect(risk([{ ...entry(0), rating: { ...BLANK_RATING, attendance: 'absent', minutes: 90 } }]).load).toBe(0);
    });

    it('ungültige Minuten werden nicht als Messwert genommen, sondern wie fehlende geschätzt', () => {
      const training = entry(2, 6, 60);
      // Mehr als die Einheit dauert: nicht auf 60 abgeschnitten, sondern geschätzt.
      expect(exposure(training, { minutes: 250 })).toEqual({ minutes: 60, source: 'estimated', reasons: ['invalid-minutes'] });
      expect(exposure(training, { attendance: 'limited', minutes: 250 })).toEqual({ minutes: 36, source: 'estimated', reasons: ['invalid-minutes'] });
      for (const bad of [-5, Number.NaN, Number.POSITIVE_INFINITY, '30' as unknown as number]) {
        expect(exposure(training, { minutes: bad })).toMatchObject({ source: 'estimated', reasons: ['invalid-minutes'] });
      }
      const game = entry(2, 7, 70, 'present', 'Spiel');
      expect(exposure(game, { minutes: 71 })).toEqual({ minutes: 70, source: 'estimated', reasons: ['invalid-minutes'] });
      expect(exposure(game, { minutes: 70 })?.source).toBe('recorded');
    });

    it('fehlt die Dauer des Termins, werden 90 Minuten nur geschätzt; eingetragene Minuten gelten bis zur größtmöglichen Dauer', () => {
      const noDuration = entry(2, 5, null);
      expect(exposure(noDuration)).toEqual({ minutes: 90, source: 'estimated', reasons: ['no-minutes', 'no-duration'] });
      expect(exposure(noDuration, { minutes: 120 })).toEqual({ minutes: 120, source: 'recorded', reasons: [] });
      expect(exposure(noDuration, { minutes: MAX_TRAINING_DURATION + 1 })).toMatchObject({ source: 'estimated', reasons: ['invalid-minutes', 'no-duration'] });
      expect(validRecordedMinutes(noDuration.event, MAX_TRAINING_DURATION)).toBe(MAX_TRAINING_DURATION);
    });

    it('Obergrenze der Minuten: Dauer des Termins, sonst die größtmögliche Dauer (gleich wie in der Terminprüfung)', () => {
      expect(minutesCap(entry(2, 5, 75).event)).toBe(75);
      expect(minutesCap(entry(2, 5, 70, 'present', 'Spiel').event)).toBe(70);
      expect(minutesCap(entry(2, 5, null).event)).toBe(MAX_TRAINING_DURATION);
      expect(minutesCap({ ...entry(2, 5, 70, 'present', 'Spiel').event, matchDuration: null })).toBe(MAX_MATCH_DURATION);
    });

    it('die Ampel rechnet mit den eingetragenen Trainingsminuten', () => {
      const limited = { ...entry(0, 6, 90), rating: { ...BLANK_RATING, attendance: 'limited' as const, minutes: 25 } };
      expect(risk([limited]).load).toBe(150);
    });
  });
});

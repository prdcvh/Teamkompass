import { describe, expect, it } from 'vitest';
import { HARD_SESSIONS_CALENDAR_REASON, HARD_SESSIONS_REASON, type HardSessionEvent, hardSessionPairs, hardSessionsReason, recentHardSessionPairs } from './hard-sessions';

/** Abstand = Ende der ersten bis Beginn der zweiten Einheit, in echten Stunden (Europe/Berlin); Training 90 Minuten. */
describe('hardSessionPairs (SCRUM-275)', () => {
  let counter = 0;
  const session = (date: string, startTime: string | null, exertion = 8, change: Partial<HardSessionEvent> = {}): HardSessionEvent => ({
    id: `e${counter++}`, type: 'Training', date, startTime, exertion, durationMinutes: 90, matchDuration: null, ...change,
  });

  it('Montag 08:00 bis Mittwoch 20:00 ist nicht „innerhalb von 48 Stunden“', () => {
    expect(hardSessionPairs([session('2026-11-23', '08:00'), session('2026-11-25', '20:00')])).toEqual([]);
  });

  it('Dienstag 18:00 bis Donnerstag 17:00 löst den 48-Stunden-Hinweis aus (gemessen)', () => {
    const pairs = hardSessionPairs([session('2026-11-24', '18:00'), session('2026-11-26', '17:00')]);
    expect(pairs).toHaveLength(1);
    expect(pairs[0]).toMatchObject({ basis: 'hours', gapHours: 45.5 });
    expect(hardSessionsReason(pairs)).toBe(HARD_SESSIONS_REASON);
  });

  it('Grenze: genau 48 Stunden zählt, eine Minute mehr nicht', () => {
    // Ende Dienstag 19:30 -> Donnerstag 19:30 = 48 h
    expect(hardSessionPairs([session('2026-11-24', '18:00'), session('2026-11-26', '19:30')])).toHaveLength(1);
    expect(hardSessionPairs([session('2026-11-24', '18:00'), session('2026-11-26', '19:31')])).toHaveLength(0);
  });

  it('ohne Uhrzeit: nur „höchstens zwei Kalendertage“, keine 48-Stunden-Behauptung', () => {
    const pairs = hardSessionPairs([session('2026-11-23', null), session('2026-11-25', null)]);
    expect(pairs).toHaveLength(1);
    expect(pairs[0]).toMatchObject({ basis: 'calendar', gapHours: null });
    expect(hardSessionsReason(pairs)).toBe(HARD_SESSIONS_CALENDAR_REASON);
    expect(HARD_SESSIONS_CALENDAR_REASON).toContain('48 Stunden nicht gemessen');
    expect(hardSessionPairs([session('2026-11-23', null), session('2026-11-26', null)])).toEqual([]);
    // Eine fehlende Uhrzeit genügt für die Kalendertage-Basis.
    expect(hardSessionPairs([session('2026-11-23', '08:00'), session('2026-11-25', null)])[0].basis).toBe('calendar');
  });

  it('Anstrengung unter 7 zählt nicht', () => {
    expect(hardSessionPairs([session('2026-11-24', '18:00', 6), session('2026-11-25', '18:00')])).toEqual([]);
  });

  it('Zeitumstellung Oktober (Uhr geht zurück, 25.10.2026): der Tag hat 25 Stunden', () => {
    // Ende Samstag 21:30 -> Montag 20:30: Wanduhr 47 h, echt 48 h -> zählt; 20:31 echt 48 h 1 min -> zählt nicht.
    expect(hardSessionPairs([session('2026-10-24', '20:00'), session('2026-10-26', '20:30')])).toHaveLength(1);
    expect(hardSessionPairs([session('2026-10-24', '20:00'), session('2026-10-26', '20:31')])).toHaveLength(0);
  });

  it('Zeitumstellung März (Uhr geht vor, 29.03.2026): der Tag hat 23 Stunden', () => {
    // Ende Samstag 21:30 -> Montag 22:30: Wanduhr 49 h, echt 48 h -> zählt; 22:31 -> nicht.
    expect(hardSessionPairs([session('2026-03-28', '20:00'), session('2026-03-30', '22:30')])).toHaveLength(1);
    expect(hardSessionPairs([session('2026-03-28', '20:00'), session('2026-03-30', '22:31')])).toHaveLength(0);
  });

  it('Spiel: Ende = Start + Spieldauer', () => {
    const game = session('2026-11-24', '10:00', 9, { type: 'Spiel', matchDuration: 120, durationMinutes: null });
    expect(hardSessionPairs([game, session('2026-11-26', '12:00')])[0].gapHours).toBe(48);
  });

  it('gleichzeitige oder doppelte Einheiten sind ein Block, kein Paar', () => {
    expect(hardSessionPairs([session('2026-11-24', '18:00'), session('2026-11-24', '18:00')])).toEqual([]);
    expect(hardSessionPairs([session('2026-11-24', '18:00'), session('2026-11-24', '19:00')])).toEqual([]);
    // Der Block reicht bis zum späteren Ende (18:30 + 240 min = 22:30); die nächste Einheit wird daran gemessen.
    const pairs = hardSessionPairs([session('2026-11-24', '18:00'), session('2026-11-24', '18:30', 8, { durationMinutes: 240 }), session('2026-11-26', '22:00')]);
    expect(pairs).toHaveLength(1);
    expect(pairs[0].gapHours).toBe(47.5);
  });

  it('zwei Einheiten am selben Tag mit Uhrzeit zählen als Paar', () => {
    const pairs = hardSessionPairs([session('2026-11-24', '08:00'), session('2026-11-24', '17:00')]);
    expect(pairs).toHaveLength(1);
    expect(pairs[0].gapHours).toBe(7.5);
  });

  it('mehrere Termine: nur aufeinanderfolgende harte Einheiten, unabhängig von der Reihenfolge der Eingabe', () => {
    const events = [session('2026-11-28', '10:00'), session('2026-11-23', '10:00'), session('2026-11-25', '09:00'), session('2026-11-24', '10:00', 3)];
    const pairs = hardSessionPairs(events);
    expect(pairs.map((pair) => [pair.first.date, pair.second.date])).toEqual([['2026-11-23', '2026-11-25']]);
  });

  it('recentHardSessionPairs: nur die letzten 7 Tage bis heute', () => {
    const events = [session('2026-11-23', '10:00'), session('2026-11-24', '10:00')];
    expect(recentHardSessionPairs(events, '2026-11-29')).toHaveLength(1);
    expect(recentHardSessionPairs(events, '2026-11-30')).toHaveLength(0);
    expect(recentHardSessionPairs(events, '2026-11-23')).toHaveLength(0);
  });

  it('hardSessionsReason: gemessen vor Kalendertage; ohne Paar null', () => {
    const calendar = hardSessionPairs([session('2026-11-20', null), session('2026-11-21', null)]);
    const hours = hardSessionPairs([session('2026-11-24', '18:00'), session('2026-11-25', '18:00')]);
    expect(hardSessionsReason([...calendar, ...hours])).toBe(HARD_SESSIONS_REASON);
    expect(hardSessionsReason(calendar)).toBe(HARD_SESSIONS_CALENDAR_REASON);
    expect(hardSessionsReason([])).toBeNull();
  });
});

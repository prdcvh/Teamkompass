import { MAX_MATCH_DURATION, MAX_TRAINING_DURATION, type TeamEvent, exertionFromLegacyIntensity, minutesCap } from '../events/event';
import type { Player } from '../player/player';
import { type EventRating } from '../profile/profile';
import { BLANK_RATING, type Attendance } from '../ratings/rating';
import type { Absence } from '../records/absence';
import type { Measurement } from '../records/measurement';
import { injuryRisk, sessionExposure, sessionLoad, sessionMinutes, validRecordedMinutes } from './risk';

/**
 * Belastungsampel (SCRUM-137): Minuten × Anstrengung, Wochenvergleich ohne Fehlalarm nach Pausen, Wachstum ab 0,6 cm/Monat,
 * Verfügbarkeit getrennt. Die gleichen Fälle prüft tests/load-assessment.test.mjs für die bisherigen App-Kopien.
 */
describe('risk (Belastungsampel)', () => {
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
  const absence = (overrides: Partial<Absence>): Absence => ({ id: 'a', kind: 'absence', label: 'Urlaub', detail: '', from: '', to: '', ...overrides });
  const measurement = (id: string, date: string, height: number): Measurement => ({ id, date, height, weight: 40 });
  const risk = (items: EventRating[], p: Player = player(), absences: Absence[] = [], measurements: Measurement[] = []) => injuryRisk(p, items, absences, measurements, NOW);
  /** 3 normale Wochen davor: je 2 Trainings à 90 Minuten × 5 = 900. */
  const normalWeeks = [8, 10, 15, 17, 22, 24].map((ago) => entry(ago));

  it('Rückkehr nach 6 Wochen Pause: kein Kader-weites „Anpassen“, nur der Hinweis „Wiedereinstieg“', () => {
    const week1 = risk([entry(2), entry(0)]);
    expect(week1.tier).toBe('unauffaellig');
    expect(week1.reasons).toContain('Wiedereinstieg – langsam steigern');
    const week2 = risk([entry(9), entry(7), entry(2), entry(0)]);
    expect(week2.tier).not.toBe('anpassen');
    expect(week2.weeksWithLoad).toBe(2);
    expect(week2.reasons).toContain('Wiedereinstieg – langsam steigern');
    // Ganzer Kader von 20 Spielern, alle nach derselben Pause: niemand steht auf „Anpassen“.
    const squad = Array.from({ length: 20 }, () => risk([entry(1), entry(3)]));
    expect(squad.filter((result) => result.tier === 'anpassen')).toHaveLength(0);
  });

  it('ein zukünftiger Termin zählt nicht, ein Termin von heute schon', () => {
    const base = [entry(5), entry(12)];
    const future = [entry(-1, 10), entry(-3, 10), entry(-10, 10)];
    expect(risk([...future, ...base])).toEqual(risk(base));
    expect(risk([...future, ...base]).recentEvents).toBe(2);
    expect(risk([entry(0), ...base]).recentEvents).toBe(3);
    // Zwei harte Termine in der Zukunft ergeben keinen Erholungs-Hinweis.
    expect(risk([entry(-1, 9), entry(-2, 9)]).reasons).toEqual([]);
  });

  /**
   * SCRUM-176: Spitze = Müdigkeit (Mittel über 7 Tage) / Fitness (Mittel über 28 Tage) ab 1,5 (stark ab 2,0), nur bei
   * Belastung in 3 der 4 Wochen und wenn die letzten 7 Tage mindestens 15 % über dem Schnitt der 3 Wochen davor liegen.
   */
  /** `weeks` normale Wochen bis gestern vor 7 Tagen: je Woche Termine an den Wochentagen `days` (0 = 7 Tage vor heute …). */
  const history = (weeks: number, days: readonly number[] = [0, 2], from = 7) =>
    Array.from({ length: weeks }, (_, week) => days.map((day) => entry(from + week * 7 + day))).flat();

  it('echte Spitze nach 12 normalen Wochen: 2,4-fache Woche ergibt „Beobachten“, Turnier ergibt „Anpassen“', () => {
    const calm = risk([...history(12), entry(1), entry(4)]);
    expect(calm.baseline).toBe(900);
    expect(calm.fitness).toBe(989);
    expect(calm.tier).toBe('unauffaellig');
    // 4 Einheiten à 90 Minuten × 6 = 2160 (2,4-fach der üblichen 900): Müdigkeit 1,6-fach der Fitness.
    const big = risk([...history(12), entry(5, 6), entry(3, 6), entry(1, 6), entry(0, 6)]);
    expect(big.load).toBe(2160);
    expect(big.ratio).toBe(1.6);
    expect(big.tier).toBe('beobachten');
    expect(big.reasons[0]).toBe('Belastungsspitze (Müdigkeit 1,6-fach der Fitness)');
    // Turnier am Wochenende: je zwei Spiele à 90 Minuten (Anstrengung 9 und 8) gestern und heute nach den zwei üblichen Trainings.
    const tournament = risk([...history(12), entry(6), entry(4), entry(1, 9), entry(1, 8), entry(0, 9), entry(0, 8)]);
    expect(tournament.ratio).toBe(2.2);
    expect(tournament.reasons[0]).toBe('Belastungsspitze (Müdigkeit 2,2-fach der Fitness)');
    expect(tournament.tier).toBe('anpassen');
  });

  it('kein Fehlalarm im normalen Wochenrhythmus, auch nicht bei zwei Einheiten an zwei Tagen hintereinander', () => {
    // Müdigkeit springt nach jeder Einheit hoch (hier bis 1,5-fach der Fitness), die Woche ist aber nicht höher als sonst.
    const rhythm = (days: readonly number[]) => [0, 1, 2, 3, 4, 5, 6].map((shift) => risk(history(13, days, shift)));
    for (const days of [[0, 1], [0, 2], [0, 2, 4], [0]]) {
      expect(rhythm(days).map((result) => result.tier)).toEqual(Array(7).fill('unauffaellig'));
    }
    expect(Math.max(...rhythm([0, 1]).map((result) => result.ratio ?? 0))).toBeGreaterThanOrEqual(1.5);
  });

  it('kein Fehlalarm nach 6 Wochen Pause: weder in den ersten Wochen noch beim langsamen Aufbau der Fitness danach', () => {
    // 12 Wochen Training, 6 Wochen Pause, dann wieder 2 Einheiten pro Woche; geprüft wird jeder Tag der 6 Wochen danach.
    const restart = (weeksBack: number, shift: number) => [...history(12, [0, 2], 7 * (6 + weeksBack) + shift), ...history(weeksBack, [0, 2], shift)];
    for (let weeksBack = 1; weeksBack <= 6; weeksBack += 1) {
      for (let shift = 0; shift < 7; shift += 1) {
        const result = risk(restart(weeksBack, shift));
        expect(result.reasons.some((reason) => reason.startsWith('Belastungsspitze'))).toBe(false);
        expect(result.tier).toBe('unauffaellig');
      }
    }
    expect(risk(restart(1, 0)).reasons).toContain('Wiedereinstieg – langsam steigern');
  });

  it('Wochengrenzen: letzte 7 Tage und die 3 Wochen davor überschneiden sich nicht', () => {
    const result = risk([entry(6, 5, 60), entry(7, 5, 90), entry(27, 10, 30), entry(28, 10, 600)]);
    expect(result.load).toBe(300);
    expect(result.baseline).toBe((450 + 300) / 3);
  });

  it('Wachstum von 0,7 cm pro Monat ergibt einen Hinweis, ab 1,2 einen starken, 0,5 keinen', () => {
    // 92 Tage Abstand (Mindestabstand 90 Tage, SCRUM-305); cm/Monat = cm / Tage × 365,25 / 12.
    const growth = (height: number) => risk([], player(), [], [measurement('m1', '2026-07-01', 150), measurement('m2', '2026-10-01', height)]);
    expect(growth(151.5).tier).toBe('unauffaellig');
    const hint = growth(152.1);
    expect(hint.tier).toBe('beobachten');
    expect(hint.reasons).toEqual(['Wachstumsschub (0,7 cm/Monat, Messungen 01.07.2026 bis 01.10.2026, 92 Tage)']);
    const strong = growth(154);
    expect(strong.tier).toBe('anpassen');
    expect(strong.reasons[0]).toBe('Starker Wachstumsschub (1,3 cm/Monat, Messungen 01.07.2026 bis 01.10.2026, 92 Tage)');
  });

  it('Wachstum: jüngste Messung höchstens 90 Tage alt, Vergleichsmessung 90 bis 365 Tage davor (SCRUM-157, SCRUM-305)', () => {
    const run = (a: string, b: string) => risk([], player(), [], [measurement('m1', a, 150), measurement('m2', b, 154)]);
    expect(run('2025-06-01', '2025-09-01').tier).toBe('unauffaellig'); // jüngste Messung über ein Jahr alt
    expect(run('2026-04-01', '2026-07-15').tier).toBe('unauffaellig'); // jüngste Messung 93 Tage alt
    expect(run('2025-07-01', '2026-10-01').tier).toBe('unauffaellig'); // 457 Tage Abstand: zu lang für einen Hinweis
    expect(run('2026-06-01', '2026-09-01').tier).toBe('anpassen'); // 92 Tage Abstand, 45 Tage alt
  });

  it('zwei Messungen kurz hintereinander lösen keinen Wachstumshinweis aus (SCRUM-305)', () => {
    // Das Beispiel aus dem Ticket: 0,5 cm an zwei aufeinanderfolgenden Tagen waren vorher „15 cm/Monat“.
    const consecutive = risk([], player(), [], [measurement('m1', '2026-10-14', 150), measurement('m2', '2026-10-15', 150.5)]);
    expect(consecutive.tier).toBe('unauffaellig');
    expect(consecutive.reasons).toEqual([]);
    // 89 Tage: noch zu kurz; 90 Tage: zählt.
    expect(risk([], player(), [], [measurement('m1', '2026-07-04', 150), measurement('m2', '2026-10-01', 154)]).reasons).toEqual([]);
    expect(risk([], player(), [], [measurement('m1', '2026-07-03', 150), measurement('m2', '2026-10-01', 154)]).reasons).toEqual(['Starker Wachstumsschub (1,4 cm/Monat, Messungen 03.07.2026 bis 01.10.2026, 90 Tage)']);
    // Eine Messung kurz davor wird übersprungen: Vergleich mit der jüngsten älteren Messung mit mindestens 90 Tagen Abstand
    // (01.07. → 03.10.: 2,5 cm in 94 Tagen), nicht 1,5 cm in 2 Tagen (vorher „22,5 cm/Monat“).
    const skipped = risk([], player(), [], [measurement('m1', '2026-07-01', 150), measurement('m2', '2026-10-01', 151), measurement('m3', '2026-10-03', 152.5)]);
    expect(skipped.reasons).toEqual(['Wachstumsschub (0,8 cm/Monat, Messungen 01.07.2026 bis 03.10.2026, 94 Tage)']);
    expect(skipped.tier).toBe('beobachten');
  });

  it('Wachstum: Ausreißer, markierte und spätere Messungen lösen keinen Hinweis aus (SCRUM-305)', () => {
    // 6 cm in 92 Tagen = 23,8 cm/Jahr: über 20 cm/Jahr gilt als ungeprüfter Ausreißer (wie im Profil, SCRUM-254).
    expect(risk([], player(), [], [measurement('m1', '2026-07-01', 150), measurement('m2', '2026-10-01', 156)]).reasons).toEqual([]);
    // Als auffällig markierte jüngste Messung zählt nicht; dann gibt es keine frische gültige Messung mit Partner.
    const flagged: Measurement = { ...measurement('m2', '2026-10-01', 154), quality: 'flagged' };
    const marked = risk([], player(), [], [measurement('m1', '2026-07-01', 150), flagged]);
    expect(marked.tier).toBe('unauffaellig');
    // SCRUM-306: kein Hinweis, aber gekennzeichnet (siehe eigener Test unten).
    expect(marked.reasons).toEqual(['Einordnung unsicher – Messung prüfen (Messung vom 01.10.2026 zur Prüfung markiert)']);
    // Messung nach dem Auswertungstag zählt nicht (Ampel für einen früheren Tag).
    expect(risk([], player(), [], [measurement('m1', '2026-07-20', 150), measurement('m2', '2026-10-20', 154)]).reasons).toEqual([]);
  });

  describe('markierte Messungen (SCRUM-306, PO-Entscheidung „B“: rechnen wie bisher, aber kennzeichnen)', () => {
    const base = [measurement('m1', '2026-04-01', 148), measurement('m2', '2026-07-01', 150)];
    const flaggedAt = (date: string, height: number): Measurement => ({ ...measurement('mf', date, height), quality: 'flagged', flags: ['height-spread'] });

    it('eine markierte, unbestätigte Messung, die den Wachstumshinweis ändern würde: Stufe gleich, Ampel gekennzeichnet', () => {
      const plain = risk([], player(), [], base);
      const marked = risk([], player(), [], [...base, flaggedAt('2026-10-01', 154)]);
      expect(marked.tier).toBe(plain.tier);
      expect(marked.flaggedMeasurementDates).toEqual(['2026-10-01']);
      expect(marked.reasons).toContain('Einordnung unsicher – Messung prüfen (Messung vom 01.10.2026 zur Prüfung markiert)');
      expect(plain.flaggedMeasurementDates).toEqual([]);
    });

    it('neben einem gültigen Wachstumshinweis: Hinweis und Stufe bleiben, Kennzeichnung kommt dazu', () => {
      const valid = [measurement('m1', '2026-07-01', 150), measurement('m2', '2026-10-01', 154)];
      // Jüngere markierte Messung: würde sie zählen, wäre sie die jüngste Messung (dann Ausreißer, kein Hinweis).
      const marked = risk([], player(), [], [...valid, flaggedAt('2026-10-10', 160)]);
      expect(marked.tier).toBe('anpassen');
      expect(marked.reasons[0]).toBe('Starker Wachstumsschub (1,3 cm/Monat, Messungen 01.07.2026 bis 01.10.2026, 92 Tage)');
      expect(marked.reasons).toContain('Einordnung unsicher – Messung prüfen (Messung vom 10.10.2026 zur Prüfung markiert)');
    });

    it('bestätigt („Messung stimmt“) oder ohne Einfluss auf den Hinweis: keine Kennzeichnung', () => {
      const confirmed = { ...flaggedAt('2026-10-01', 154), review: { at: '2026-10-02T10:00:00Z', by: 'Trainer', byUid: 'c1' } };
      const withConfirmed = risk([], player(), [], [...base, confirmed]);
      expect(withConfirmed.flaggedMeasurementDates).toEqual([]);
      expect(withConfirmed.reasons).toEqual(['Starker Wachstumsschub (1,3 cm/Monat, Messungen 01.07.2026 bis 01.10.2026, 92 Tage)']);
      // Zwei Jahre alte markierte Messung verändert nichts mehr.
      const ancient = risk([], player(), [], [flaggedAt('2024-06-01', 140), measurement('m1', '2026-07-01', 150), measurement('m2', '2026-10-01', 151)]);
      expect(ancient.flaggedMeasurementDates).toEqual([]);
      expect(ancient.reasons).toEqual([]);
    });
  });

  it('Messung nur mit Gewicht zählt nicht als 0 cm Größe (SCRUM-302)', () => {
    const weightOnly = (id: string, date: string): Measurement => ({ id, date, height: null, weight: 40 });
    // Nur Gewicht, dann Größe: keine zwei Größenmessungen → kein Wachstumshinweis (vorher „150 cm/Monat“).
    const single = risk([], player(), [], [weightOnly('m1', '2026-07-01'), measurement('m2', '2026-10-01', 150)]);
    expect(single.tier).toBe('unauffaellig');
    expect(single.reasons).toEqual([]);
    // Gewicht-only zwischen zwei Größenmessungen verdrängt die ältere Größenmessung nicht: 150 → 154 in 92 Tagen.
    const between = risk([], player(), [], [measurement('m1', '2026-07-01', 150), weightOnly('m2', '2026-09-15'), measurement('m3', '2026-10-01', 154)]);
    expect(between.reasons).toEqual(['Starker Wachstumsschub (1,3 cm/Monat, Messungen 01.07.2026 bis 01.10.2026, 92 Tage)']);
    // Gewicht-only als jüngste Messung: die letzten beiden Größenmessungen zählen (kein Sprung auf 0 cm).
    const after = risk([], player(), [], [measurement('m1', '2026-07-01', 150), measurement('m2', '2026-10-01', 150.2), weightOnly('m3', '2026-10-10')]);
    expect(after.tier).toBe('unauffaellig');
  });

  describe('Wachstumsschub nur aus zwei gültigen, tatsächlich gemessenen Größen (SCRUM-260)', () => {
    const weightOnly = (id: string, date: string): Measurement => ({ id, date, height: null, weight: 40 });
    const growthReasons = (measurements: Measurement[]) => risk([], player(), [], measurements).reasons.filter((reason) => reason.includes('Wachstumsschub'));

    it('Ticket-Beispiel: frühere Messung nur mit Gewicht, spätere Größe 160 cm → kein Wachstumsschub', () => {
      const result = risk([], player(), [], [weightOnly('m1', '2026-07-01'), measurement('m2', '2026-10-01', 160)]);
      expect(result.tier).toBe('unauffaellig');
      expect(result.reasons).toEqual([]);
    });

    it('Messung mit Datum in der Zukunft löst keinen Hinweis aus, auch nicht zusammen mit einer gültigen', () => {
      // Heute = 16.10.2026; Messung am 01.12.2026 ist ein Datumsfehler.
      expect(growthReasons([measurement('m1', '2026-08-01', 150), measurement('m2', '2026-12-01', 156)])).toEqual([]);
      expect(growthReasons([measurement('m1', '2026-11-01', 150), measurement('m2', '2027-03-01', 154)])).toEqual([]);
      // Eine gültige Rate bleibt, die Zukunftsmessung ändert sie nicht.
      expect(growthReasons([measurement('m1', '2026-07-01', 150), measurement('m2', '2026-10-01', 154), measurement('m3', '2027-01-15', 170)])).toEqual([
        'Starker Wachstumsschub (1,3 cm/Monat, Messungen 01.07.2026 bis 01.10.2026, 92 Tage)',
      ]);
    });

    it('doppelte Messungen am selben Tag ergeben keine Rate', () => {
      expect(growthReasons([measurement('m1', '2026-10-01', 150), measurement('m2', '2026-10-01', 150), measurement('m3', '2026-10-01', 154)])).toEqual([]);
    });

    it('unmögliche oder ungültige Größenwerte werden übersprungen statt gerechnet', () => {
      // Größe in Metern eingetippt (1,5) bzw. Tippfehler (1540): keine Rate gegen 154 cm.
      expect(growthReasons([measurement('m1', '2026-07-01', 1.5), measurement('m2', '2026-10-01', 154)])).toEqual([]);
      expect(growthReasons([measurement('m1', '2026-07-01', 150), measurement('m2', '2026-10-01', 1540)])).toEqual([]);
      expect(growthReasons([measurement('m1', '2026-07-01', 0), measurement('m2', '2026-10-01', 154)])).toEqual([]);
      expect(growthReasons([measurement('m1', '2026-07-01', Number.NaN), measurement('m2', '2026-10-01', 154)])).toEqual([]);
      // Ungültiges Datum.
      expect(growthReasons([measurement('m1', '2026-13-45', 150), measurement('m2', '2026-10-01', 154)])).toEqual([]);
      // Unmöglicher Wert zwischen zwei gültigen verdrängt die gültige Vergleichsmessung nicht.
      expect(growthReasons([measurement('m1', '2026-07-01', 150), measurement('mx', '2026-09-01', 15), measurement('m2', '2026-10-01', 154)])).toEqual([
        'Starker Wachstumsschub (1,3 cm/Monat, Messungen 01.07.2026 bis 01.10.2026, 92 Tage)',
      ]);
    });

    it('rückwärts erfasste Messungen werden nach Datum geordnet; eine gesunkene Größe ergibt keine Warnung', () => {
      // In umgekehrter Reihenfolge erfasst: gleiche Rate wie in richtiger Reihenfolge.
      expect(growthReasons([measurement('m2', '2026-10-01', 154), measurement('m1', '2026-07-01', 150)])).toEqual([
        'Starker Wachstumsschub (1,3 cm/Monat, Messungen 01.07.2026 bis 01.10.2026, 92 Tage)',
      ]);
      // Größe gesunken (z. B. Datum vertauscht): nie eine Rate, nie eine Warnung.
      expect(growthReasons([measurement('m1', '2026-07-01', 154), measurement('m2', '2026-10-01', 150)])).toEqual([]);
    });
  });

  it('Intensität 1/2/3 wird als Anstrengung 3/5/7 gelesen und fließt so in die Belastung ein', () => {
    expect([1, 2, 3].map(exertionFromLegacyIntensity)).toEqual([3, 5, 7]);
    const event = entry(2).event;
    const legacy = (intensity: number) => ({ ...event, exertion: exertionFromLegacyIntensity(intensity) }) as TeamEvent;
    const rating = entry(2).rating!;
    expect([1, 2, 3].map((intensity) => sessionLoad(legacy(intensity), rating))).toEqual([270, 450, 630]);
  });

  it('Belastung = Minuten × Anstrengung: Dauer, gespielte Minuten, „eingeschränkt“ ohne Minuten 60 %', () => {
    const rate = (item: EventRating, patch: Partial<EventRating['rating'] & object> = {}) => sessionLoad(item.event, { ...item.rating!, ...patch });
    expect(rate(entry(2))).toBe(450);
    expect(rate(entry(2, 5, 60))).toBe(300);
    expect(rate(entry(2, 5, null))).toBe(450); // keine Dauer eingetragen: Standard 90
    expect(rate(entry(2), { attendance: 'limited' })).toBe(270);
    const game = entry(2, 7, 70, 'present', 'Spiel');
    expect(rate(game, { minutes: 30 })).toBe(210);
    expect(rate(game)).toBe(490);
    expect(rate(game, { attendance: 'limited' })).toBe(294);
  });

  it('Erholung: zwei Einheiten mit Anstrengung ≥ 7 innerhalb von 48 Stunden ergeben einen Hinweis', () => {
    const hint = 'Zwei sehr harte Einheiten innerhalb von 48 Stunden';
    expect(risk([...normalWeeks, entry(3, 7, 60), entry(1, 7, 60)]).reasons).toContain(hint);
    expect(risk([...normalWeeks, entry(5, 7, 60), entry(1, 7, 60)]).reasons).not.toContain(hint);
    expect(risk([...normalWeeks, entry(3, 6, 60), entry(1, 7, 60)]).reasons).not.toContain(hint);
  });

  it('Verfügbarkeit ist von der Belastungsstufe getrennt; „Nicht einsetzen“ kommt nur von dort', () => {
    const injured = risk([], player({ status: 'Verletzt', injuryUntil: '2026-10-30' }));
    expect(injured.tier).toBe('unauffaellig');
    expect(injured.availability).toMatchObject({ key: 'verletzt', label: 'Verletzt' });
    expect(injured.availability.action).toContain('Nicht einsetzen');
    expect(risk([], player({ status: 'Angeschlagen' })).availability.key).toBe('angeschlagen');
    expect(risk([]).availability).toMatchObject({ key: 'fit', action: '' });
    const running = risk([], player(), [absence({ kind: 'injury', label: 'Verletzung', from: '2026-10-01', to: '' })]);
    expect(running.availability.key).toBe('verletzt');
    expect(running.tier).toBe('unauffaellig');
  });

  it('Rückkehr nach Verletzung ergibt einen Hinweis, kurz nach Abwesenheit nur eine Info', () => {
    const back = risk([], player(), [absence({ kind: 'injury', label: 'Verletzung', from: '2026-09-20', to: dayAgo(5) })]);
    expect(back.tier).toBe('beobachten');
    expect(back.reasons).toContain('Rückkehr nach Verletzung');
    const vacation = risk([], player(), [absence({ from: '2026-10-01', to: dayAgo(5) })]);
    expect(vacation.tier).toBe('unauffaellig');
    expect(vacation.reasons).toContain('Kurz nach Abwesenheit (Wiedereinstieg)');
  });

  it('ohne Daten unauffällig mit Hinweistext, ohne Prozentzahl', () => {
    const result = risk([]);
    expect(result).toMatchObject({ tier: 'unauffaellig', level: 'Unauffällig', load: 0, baseline: 0, recentEvents: 0, reason: 'Keine auffälligen Belastungsfaktoren' });
    expect('percentage' in result).toBe(false);
  });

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

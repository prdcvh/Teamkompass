import type { TeamEvent } from '../events/event';
import type { Player } from '../player/player';
import { type EventRating } from '../profile/profile';
import { BLANK_RATING, type Attendance } from '../ratings/rating';
import type { Absence } from '../records/absence';
import type { Measurement } from '../records/measurement';
import { latestUnrecorded } from './load-status';
import { countedSessions, injuryRisk } from './risk';

/**
 * Belastung: drei Handlungsstufen plus eigenständiger Datenstatus „Noch nicht beurteilbar“ (SCRUM-269, load-status.ts).
 * Die Hinweis-Regeln selbst (Spitze, Wachstum, Erholung …) prüft risk.spec.ts über `signalStage`.
 */
describe('Handlungsstufen und Datenstatus (SCRUM-269)', () => {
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
  const risk = (items: EventRating[], p: Player = player(), absences: Absence[] = [], measurements: Measurement[] = []) => injuryRisk(p, items, absences, measurements, NOW);
  /** 3 normale Wochen davor: je 2 Trainings à 90 Minuten × 5 = 900. */
  const normalWeeks = [8, 10, 15, 17, 22, 24].map((ago) => entry(ago));
  /** Ein Termin vor `ago` Tagen ohne eingetragene Anwesenheit. */
  const open = (ago: number): EventRating => ({ ...entry(ago), rating: null });

  it('ohne Daten „Noch nicht beurteilbar“ mit „Angaben ergänzen“, niemals „Weiter wie geplant“, ohne Prozentzahl', () => {
    const result = risk([]);
    expect(result).toMatchObject({ status: 'insufficient', level: 'Noch nicht beurteilbar', load: 0, baseline: 0, recentEvents: 0 });
    expect(result.level).not.toBe('Weiter wie geplant');
    expect(result.reason).toBe('Noch keine erfassten Termine');
    expect(result.action).toBe('Angaben ergänzen: Anwesenheit der letzten Termine eintragen.');
    expect(result.meaning).toContain('keine Entwarnung');
    expect(result.reason).not.toContain('Keine auffälligen');
    expect('percentage' in result).toBe(false);
    expect(JSON.stringify(result)).not.toMatch(/%/);
  });

  const openId = (items: EventRating[]) => latestUnrecorded(countedSessions(items), dayAgo(0))?.event.id ?? null;

  it('nennt den jüngsten Termin ohne Anwesenheit im 4-Wochen-Fenster (Ziel zum Nachtragen, SCRUM-512)', () => {
    expect(openId([...normalWeeks, open(30), open(9), open(2)])).toBe('e2-5');
    // Älter als 4 Wochen oder in der Zukunft zählt nicht – wie in der Datendeckung.
    expect(openId([...normalWeeks, open(30), open(-3)])).toBeNull();
  });

  it('nur Termine ohne eingetragene Anwesenheit: nicht beurteilbar', () => {
    const result = risk([open(1), open(3), open(8), open(10), open(15), open(22)]);
    expect(result.status).toBe('insufficient');
    expect(result.coverage).toMatchObject({ observed: 0, unrecorded: 6, sufficient: false });
  });

  it('genügend Daten ohne Hinweis: „Weiter wie geplant“, ausdrücklich ohne Garantie', () => {
    const result = risk([...normalWeeks, entry(1), entry(4)]);
    expect(result).toMatchObject({ status: 'continue', signalStage: 'continue', level: 'Weiter wie geplant', reasons: [] });
    expect(result.reason).toBe('Kein Warnhinweis in den erfassten Daten');
    expect(result.meaning).toContain('keine Garantie');
    expect(result.action).toBe('Training wie geplant fortsetzen und Anwesenheit weiter eintragen.');
    expect(result.coverage).toMatchObject({ observed: 8, unrecorded: 0, sessions: 8, historyWeeks: 3, lastObserved: dayAgo(1), sufficient: true, issues: [], issueText: '' });
    // Die Testtermine haben keine eingetragenen Minuten: geschätzt (SCRUM-271), genannt, aber kein Hindernis.
    expect(result.coverage.summary).toBe('8 Termine erfasst (letzte 4 Wochen), davon 8 mit Teilnahme · Vergleich aus 3 von 3 Wochen · Minuten bei 8 Teilnahmen geschätzt');
  });

  it('„gefehlt“ ist eine Angabe: wer zwei Wochen fehlt, ist beurteilbar', () => {
    const result = risk([...normalWeeks, entry(1, 5, 90, 'absent'), entry(4, 5, 90, 'absent')]);
    expect(result.coverage).toMatchObject({ observed: 8, sessions: 6, sufficient: true });
    expect(result.status).toBe('continue');
  });

  it('veraltete Angaben: letzter erfasster Termin älter als 14 Tage', () => {
    const result = risk([entry(15), entry(17), entry(22), entry(24)]);
    expect(result.status).toBe('insufficient');
    expect(result.coverage.issues.map((issue) => issue.key)).toEqual(['stale']);
    expect(result.reason).toBe(`Angaben veraltet: letzter erfasster Termin am ${dayAgo(15).split('-').reverse().join('.')}`);
    expect(result.action).toBe('Angaben ergänzen: Anwesenheit der aktuellen Termine eintragen.');
    // Ein Termin vor 14 Tagen ist noch aktuell genug.
    expect(risk([entry(14), entry(17), entry(22)]).coverage.issues.map((issue) => issue.key)).toEqual([]);
  });

  it('zu wenig Vergleich (neuer Spieler): nicht beurteilbar, ab 2 der 3 Vergleichswochen beurteilbar', () => {
    const fresh = risk([entry(1), entry(3), entry(5)]);
    expect(fresh.status).toBe('insufficient');
    expect(fresh.coverage).toMatchObject({ historyWeeks: 0 });
    expect(fresh.coverage.issues.map((issue) => issue.key)).toEqual(['history']);
    expect(fresh.coverage.issueText).toBe('Zu wenig Vergleich: erfasste Termine nur in 0 der 3 Wochen davor');
    expect(risk([entry(1), entry(8)]).status).toBe('insufficient');
    expect(risk([entry(1), entry(8), entry(15)]).status).toBe('continue');
  });

  it('lückenhafte Anwesenheit: mehr als die Hälfte der Termine ohne Eintrag', () => {
    const gaps = risk([entry(1), entry(8), entry(15), open(2), open(3), open(9), open(16)]);
    expect(gaps.status).toBe('insufficient');
    expect(gaps.coverage.issues.map((issue) => issue.key)).toEqual(['gaps']);
    expect(gaps.coverage.issueText).toBe('Bei 4 von 7 Terminen fehlt die Anwesenheit');
    expect(gaps.action).toBe('Angaben ergänzen: Fehlende Anwesenheit nachtragen.');
    expect(gaps.coverage.summary).toContain('4 ohne Anwesenheit');
    // Genau die Hälfte offen: noch beurteilbar.
    expect(risk([entry(1), entry(8), entry(15), open(2), open(9), open(16)]).status).toBe('continue');
  });

  it('zukünftige Termine zählen nicht zur Datendeckung', () => {
    expect(risk([open(-1), open(-2), open(-3), entry(1), entry(8), entry(15)]).coverage).toMatchObject({ observed: 3, unrecorded: 0, sufficient: true });
  });

  it('geschätzte Minuten werden gezählt und genannt, sperren aber nicht', () => {
    const measured = (ago: number): EventRating => ({ ...entry(ago), rating: { ...BLANK_RATING, attendance: 'present', minutes: 80 } });
    const result = risk([8, 10, 15, 17, 22, 24, 4].map(measured).concat(entry(1)));
    expect(result.coverage.estimatedMinutes).toBe(1);
    expect(result.coverage.summary).toContain('Minuten bei 1 Teilnahme geschätzt');
    expect(result.status).toBe('continue');
  });

  it('ein vorhandener Hinweis wird nie durch „nicht beurteilbar“ verdeckt; die Lücken werden zusätzlich genannt', () => {
    const back = risk([], player(), [absence({ kind: 'injury', label: 'Verletzung', from: '2026-09-20', to: dayAgo(5) })]);
    expect(back).toMatchObject({ status: 'watch', level: 'Genauer hinschauen', reasons: ['Rückkehr nach Verletzung'] });
    expect(back.action).toBe('Mit dem Spieler sprechen und die nächsten Einheiten bewusst beobachten.');
    expect(back.coverage.sufficient).toBe(false);
    expect(back.signals).toEqual([{ key: 'injury-return', label: 'Rückkehr nach Verletzung', role: 'hint', basis: `Verletzung bis ${dayAgo(5).split('-').reverse().join('.')}, Rückkehr innerhalb von 21 Tagen` }]);
    expect(back.trigger).toEqual({ rule: 'single', keys: ['injury-return'], text: 'Rückkehr nach Verletzung (ein Hinweis allein)' });
  });

  it('nur Infos (z. B. Wiedereinstieg) bei fehlender Vergleichshistorie: nicht beurteilbar, Info bleibt als Grund sichtbar', () => {
    const week1 = risk([entry(2), entry(0)]);
    expect(week1.status).toBe('insufficient');
    expect(week1.reasons).toEqual(['Wiedereinstieg – langsam steigern']);
    expect(week1.signals[0]).toMatchObject({ key: 'reentry', role: 'info' });
    expect(week1.trigger).toBeNull();
    expect(week1.action).toContain('Angaben ergänzen');
  });

  it('zwei Hinweise aus verschiedenen Bereichen: „Belastung überprüfen“ mit nächster Handlung, Gründen und Auslöser', () => {
    const result = risk([...normalWeeks, entry(3, 7, 60), entry(1, 7, 60)], player(), [absence({ kind: 'injury', label: 'Verletzung', from: '2026-09-20', to: dayAgo(5) })]);
    expect(result).toMatchObject({ status: 'review', level: 'Belastung überprüfen' });
    expect(result.action).toContain('überprüfen');
    expect(result.reasons).toContain('Rückkehr nach Verletzung');
    expect(result.signals.map((signal) => signal.key)).toEqual(['hard-sessions', 'injury-return']);
    expect(result.trigger?.text).toBe('Zwei harte Einheiten kurz hintereinander + Rückkehr nach Verletzung (Hinweise aus verschiedenen Bereichen treffen zusammen)');
  });

  it('Verfügbarkeit bleibt getrennt: Verletzt ändert die Stufe nicht und sperrt nicht automatisch', () => {
    const items = [...normalWeeks, entry(1), entry(4)];
    const injured = risk(items, player({ status: 'Verletzt' }));
    expect(injured.status).toBe(risk(items).status);
    expect(injured.status).toBe('continue');
    expect(injured.availability.key).toBe('verletzt');
  });
});

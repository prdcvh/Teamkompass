import type { TeamEvent } from '../events/event';
import type { Player } from '../player/player';
import { type EventRating } from '../profile/profile';
import { BLANK_RATING } from '../ratings/rating';
import type { Absence } from '../records/absence';
import type { Measurement } from '../records/measurement';
import type { WellnessEntry } from '../self-report/self-report';
import { LOAD_RULES_VERSION, type LoadSignal, stageFromSignals } from './load-status';
import { ageContext, injuryRisk, loadSpike } from './risk';

/**
 * Warnlogik 2.0 (SCRUM-272): getrennte Signale mit festen Rollen statt Punktwert, persönliche Baseline beim Lasttrend,
 * Wachstum allein nur Beobachtungshinweis, Kombinationen, Datenlücken, Alter nur als Erklärung. Die Fälle entsprechen dem
 * Vorher/Nachher-Vergleich in docs/belastungsstufen.md.
 */
describe('Warnlogik 2.0 (SCRUM-272)', () => {
  const NOW = new Date('2026-10-16T15:30:00');
  const TODAY = '2026-10-16';
  const player = (overrides: Partial<Player> = {}): Player => ({
    id: 'p', name: 'Test', positions: ['ST'], number: 9, birthdate: '2012-01-01', status: 'Fit', injuryUntil: '', injuredSince: '', consentStatus: 'granted', consentDate: '', ...overrides,
  });
  const dayAgo = (n: number): string => {
    const date = new Date(2026, 9, 16 - n);
    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
  };
  const dotted = (iso: string) => iso.split('-').reverse().join('.');
  let counter = 0;
  /** Training vor `ago` Tagen, 90 Minuten, Anstrengung `exertion`. */
  const entry = (ago: number, exertion = 5, minutes = 90): EventRating => ({
    event: {
      id: `e${(counter += 1)}`, type: 'Training', title: 'T', date: dayAgo(ago), exertion, intensity: 2, location: '', trainingFocus: '', opponent: '',
      goalsFor: null, goalsAgainst: null, matchDuration: null, startTime: null, durationMinutes: minutes, locationCoords: null, notes: '',
    } as TeamEvent,
    rating: { ...BLANK_RATING, attendance: 'present' },
  });
  /** `weeks` Wochen ab `from` Tagen zurück, je Woche Termine an den Tagen `days` mit Anstrengung `exertion`. */
  const weeks = (count: number, from: number, days: readonly number[] = [0, 2], exertion = 5) =>
    Array.from({ length: count }, (_, week) => days.map((day) => entry(from + week * 7 + day, exertion))).flat();
  /** 3 normale Wochen (900 je Woche) plus 2 Termine in den letzten 7 Tagen: genügend Angaben, kein Hinweis. */
  const calm = () => [...weeks(3, 7), entry(1), entry(4)];
  /** Zwei harte Einheiten (Anstrengung 7, je 60 Minuten) an zwei Tagen Abstand; die Woche bleibt unter der üblichen 900. */
  const hardPair = () => [entry(3, 7, 60), entry(1, 7, 60)];
  const calmHistory = () => weeks(3, 7);
  const growth: Measurement[] = [
    { id: 'm1', date: '2026-07-01', height: 150, weight: 40 },
    { id: 'm2', date: '2026-10-01', height: 154, weight: 41 },
  ];
  const injuryBack: Absence = { id: 'i', kind: 'injury', label: 'Verletzung', detail: '', from: '2026-09-20', to: dayAgo(5) };
  const wellnessEntry = (ago: number, value: number, extra: Partial<WellnessEntry> = {}): WellnessEntry => ({
    eventId: `w${ago}`, date: dayAgo(ago), fatigue: value, sleep: value, soreness: value, stress: value, updatedAt: null, ...extra,
  });
  /** 6 Antworten mit Summe 20 in den 4 Wochen davor (Normalwert 20) und heute die Summe `today` × 4. */
  const wellness = (today: number, extra: Partial<WellnessEntry> = {}) => [...[2, 5, 9, 12, 16, 20].map((ago) => wellnessEntry(ago, 5)), wellnessEntry(0, today, extra)];
  const risk = (items: EventRating[], options: { p?: Player; absences?: Absence[]; measurements?: Measurement[]; well?: WellnessEntry[] | null } = {}) =>
    injuryRisk(options.p ?? player(), items, options.absences ?? [], options.measurements ?? [], NOW, options.well === undefined ? wellness(5) : options.well);

  it('Regeln sind versioniert', () => {
    expect(LOAD_RULES_VERSION).toBe('2.0');
    expect(risk(calm()).rulesVersion).toBe('2.0');
  });

  describe('Wachstum allein ist ein Beobachtungshinweis, keine starke Warnstufe', () => {
    it('starker Wachstumsschub ohne andere Hinweise: „Genauer hinschauen“, Auslöser genannt', () => {
      const result = risk(calm(), { measurements: growth });
      expect(result.status).toBe('watch');
      expect(result.signals.find((signal) => signal.key === 'growth')).toMatchObject({ role: 'hint', label: expect.stringContaining('Starker Wachstumsschub (1,3 cm/Monat') });
      expect(result.trigger).toEqual({ rule: 'single', keys: ['growth'], text: 'Wachstumsschub (Beobachtungshinweis – Wachstum allein ergibt keine stärkere Stufe)' });
    });

    it('Wachstum + lokaler Schmerz: „Belastung überprüfen“', () => {
      const result = risk(calm(), { measurements: growth, well: wellness(5, { complaint: 'pain', painArea: 'knee' }) });
      expect(result.status).toBe('review');
      expect(result.trigger).toMatchObject({ rule: 'combination', keys: ['growth', 'pain'] });
      expect(result.trigger?.text).toBe('Wachstumsschub + Schmerzen (Hinweise aus verschiedenen Bereichen treffen zusammen)');
      expect(result.reasons).toContain(`Schmerzen (Knie) gemeldet am ${dotted(TODAY)}`);
    });

    it('Wachstum + kurzfristige Häufung harter Einheiten: „Belastung überprüfen“', () => {
      const result = risk([...calmHistory(), ...hardPair()], { measurements: growth });
      expect(result.status).toBe('review');
      expect(result.trigger?.keys).toEqual(['hard-sessions', 'growth']);
      expect(result.spike).toBe(false);
    });
  });

  describe('Lasttrend gegen die persönliche Baseline', () => {
    // 9 Wochen mit 4 Einheiten à 90 × 6 = 2160 (Tage 28–90), dann 3 leichtere Wochen mit einer Einheit à 450 (Tage 7–27).
    const used = () => [...weeks(9, 28, [0, 1, 2, 3], 6), ...weeks(3, 7, [0])];
    const highWeek = () => [5, 3, 1, 0].map((ago) => entry(ago, 6));

    it('hohe, lange gewohnte Belastung nach einer leichteren Phase ist kein Lastsprung', () => {
      const items = [...used(), ...highWeek()];
      const spike = loadSpike(items, TODAY);
      // Nach der bisherigen Regel (1.x) wäre das eine Belastungsspitze gewesen:
      expect(spike.ratio).toBeGreaterThanOrEqual(1.5); // alt: „Genauer hinschauen“ (Spitze unter 2-fach)
      expect(spike.ratio).toBeLessThan(2);
      expect(spike.weeksWithLoad).toBe(4);
      expect(spike.acute).toBeGreaterThanOrEqual(spike.usual * 1.15);
      // Jetzt: im persönlich gewohnten Bereich (schon mindestens zweimal 2160 in den 12 Wochen davor).
      expect(spike).toMatchObject({ habituated: true, spikeHint: false, habitualWeek: 2160 });
      const result = risk(items);
      expect(result.status).toBe('continue');
      expect(result.spike).toBe(false);
      expect(result.habitualWeek).toBe(2160);
      expect(result.signals).toEqual([
        { key: 'habituated', label: 'Hohe, aber gewohnte Belastung – kein Lastsprung', role: 'info', basis: 'Belastung letzte 7 Tage 2160, übliche Woche davor 450, gewohnte Spitzenwoche (12 Wochen davor) 2160: so viel schon mindestens 2-mal in den 12 Wochen davor' },
      ]);
    });

    it('dieselbe Woche ohne solche Vorgeschichte bleibt eine Belastungsspitze', () => {
      const result = risk([...weeks(12, 7), ...highWeek()]);
      expect(result.spike).toBe(true);
      expect(result.status).toBe('watch');
      expect(result.signals[0]).toMatchObject({ key: 'spike', role: 'hint', basis: expect.stringContaining('mehr als persönlich gewohnt') });
    });

    it('eine einzelne frühere Ausnahmewoche macht noch keine Gewöhnung', () => {
      const once = [...weeks(1, 84, [0, 1, 2, 3], 6), ...weeks(11, 7)];
      expect(loadSpike([...once, ...highWeek()], TODAY)).toMatchObject({ habituated: false, spikeHint: true, habitualWeek: 900 });
    });

    it('starke Belastungsspitze (ab 2-fach) ist allein „Belastung überprüfen“', () => {
      const tournament = [...weeks(12, 7), entry(6), entry(4), entry(1, 9), entry(1, 8), entry(0, 9), entry(0, 8)];
      const result = risk(tournament);
      expect(result.status).toBe('review');
      expect(result.trigger).toEqual({
        rule: 'strong',
        keys: ['spike', 'hard-sessions'],
        text: 'Starke Belastungsspitze (allein schon „Belastung überprüfen“) – außerdem: zwei harte Einheiten kurz hintereinander',
      });
    });

    it('Lastsprung nach einer Pause: nur die Info „Wiedereinstieg“, keine Verletzungswahrscheinlichkeit', () => {
      const result = risk([...weeks(6, 56), entry(2, 6), entry(0, 6)]);
      expect(result.signalStage).toBe('continue');
      expect(result.signals).toEqual([{ key: 'reentry', label: 'Wiedereinstieg – langsam steigern', role: 'info', basis: 'Belastungssprung nach einer Pause: erwartbar, keine Verletzungsprognose' }]);
      expect(JSON.stringify(result)).not.toMatch(/wahrscheinlich|%/i);
    });
  });

  describe('Erholung und Schmerzen zählen nur in Kombination', () => {
    it('hohe Last + schlechte Erholung: „Belastung überprüfen“; schlechte Erholung allein ändert die Stufe nicht', () => {
      const combined = risk([...calmHistory(), ...hardPair()], { well: wellness(3) });
      expect(combined.status).toBe('review');
      expect(combined.trigger?.text).toBe('Zwei harte Einheiten kurz hintereinander + schlechte Erholung (Hinweise aus verschiedenen Bereichen treffen zusammen)');
      expect(combined.signals.find((signal) => signal.key === 'recovery')).toMatchObject({ role: 'combo', label: 'Schlechte Erholung (Befinden 12 statt üblich 20,0 von 28)' });
      const alone = risk(calm(), { well: wellness(3) });
      expect(alone.status).toBe('continue');
      expect(alone.reasons).toEqual(['Schlechte Erholung (Befinden 12 statt üblich 20,0 von 28)']);
      expect(alone.trigger).toBeNull();
    });

    it('Schmerzen allein: Stufe bleibt, Grund sichtbar (eigener Prüfhinweis „Beschwerden gemeldet“)', () => {
      const result = risk(calm(), { well: wellness(5, { complaint: 'pain', painArea: 'heelFoot' }) });
      expect(result.status).toBe('continue');
      expect(result.signals[0]).toMatchObject({ key: 'pain', role: 'combo', basis: expect.stringContaining('Beschwerden gemeldet') });
    });

    it('Krankheitsgefühl ist kein Belastungssignal (eigener Prüfhinweis)', () => {
      expect(risk(calm(), { measurements: growth, well: wellness(5, { complaint: 'ill' }) }).status).toBe('watch');
    });

    it('Rückkehr nach Verletzung + Schmerzen: „Belastung überprüfen“', () => {
      const result = risk(calm(), { absences: [injuryBack], well: wellness(5, { complaint: 'pain', painArea: 'thigh' }) });
      expect(result.status).toBe('review');
      expect(result.trigger?.keys).toEqual(['injury-return', 'pain']);
    });
  });

  describe('Datenlücken bei Befinden und Messwerten werden ausgewiesen', () => {
    it('Befinden nicht einbezogen (z. B. Teamübersicht)', () => {
      expect(risk(calm(), { well: null }).dataNotes).toContain('Befinden und Beschwerden sind hier nicht einbezogen (nicht freigegeben oder in dieser Ansicht nicht geladen)');
    });

    it('keine, veraltete oder zu wenige Befindensangaben', () => {
      expect(risk(calm(), { well: [] }).dataNotes).toContain('Befinden: keine Angaben in den letzten 4 Wochen – Erholung nicht beurteilbar');
      expect(risk(calm(), { well: [wellnessEntry(10, 5)] }).dataNotes).toContain(`Befinden veraltet: letzte Angabe am ${dotted(dayAgo(10))} – Erholung nicht beurteilbar`);
      expect(risk(calm(), { well: [wellnessEntry(4, 5), wellnessEntry(1, 5)] }).dataNotes).toContain('Befinden: noch kein eigener Normalwert (1 von 6 Antworten der 4 Wochen davor)');
      expect(risk(calm()).dataNotes.filter((note) => note.startsWith('Befinden'))).toEqual([]);
    });

    it('Größenmessung fehlt, ist veraltet oder ohne Vergleich – ohne Messung nur in der Wachstumsphase', () => {
      expect(risk(calm()).dataNotes).toContain('Wachstum nicht beurteilbar: keine Größenmessung');
      expect(risk(calm(), { p: player({ birthdate: '2007-01-01' }) }).dataNotes).toEqual([]);
      const stale = risk(calm(), { measurements: [{ id: 'a', date: '2026-01-01', height: 150, weight: 40 }, { id: 'b', date: '2026-05-01', height: 153, weight: 40 }] });
      expect(stale.dataNotes).toEqual([expect.stringMatching(/^Wachstum nicht beurteilbar: Letzte gültige Messung 168 Tage alt/)]);
      const single = risk(calm(), { measurements: [{ id: 'a', date: '2026-10-01', height: 150, weight: 40 }] });
      expect(single.dataNotes).toEqual(['Wachstum nicht beurteilbar: Erst eine Messung: Ausgangswert, noch keine Rate.']);
      expect(risk(calm(), { measurements: growth }).dataNotes).toEqual([]);
    });

    it('Datenlücken ändern die Stufe nicht', () => {
      expect(risk(calm(), { well: null }).status).toBe('continue');
    });
  });

  it('Alter nur als Erklärung: gleiche Daten, gleiche Stufe', () => {
    expect(ageContext(14.2)).toContain('Wachstumsschübe und lokale Beschwerden');
    expect(ageContext(18.5)).toContain('Mehrfachbelastung');
    expect(ageContext(10)).toBeNull();
    expect(ageContext(null)).toBeNull();
    const young = risk([...calmHistory(), ...hardPair()], { p: player({ birthdate: '2012-05-01' }) });
    const older = risk([...calmHistory(), ...hardPair()], { p: player({ birthdate: '2008-05-01' }) });
    expect(young.ageContext).toContain('14 Jahre (etwa U13–U16)');
    expect(older.ageContext).toContain('18 Jahre (etwa U17–U21)');
    expect(young.status).toBe(older.status);
  });

  it('keine automatische Sperre: auch „Belastung überprüfen“ lässt die Verfügbarkeit unverändert', () => {
    const result = risk([...calmHistory(), ...hardPair()], { measurements: growth });
    expect(result.status).toBe('review');
    expect(result.availability.key).toBe('fit');
    expect(result.action).not.toMatch(/sperr|nicht einsetzen/i);
  });

  describe('stageFromSignals (Regeltabelle)', () => {
    const signal = (key: LoadSignal['key'], role: LoadSignal['role']): LoadSignal => ({ key, label: key, role, basis: '' });
    it.each([
      [[], 'continue'],
      [[signal('reentry', 'info'), signal('habituated', 'info')], 'continue'],
      [[signal('pain', 'combo'), signal('recovery', 'combo')], 'continue'],
      [[signal('growth', 'hint')], 'watch'],
      [[signal('growth', 'hint'), signal('recovery', 'combo')], 'review'],
      [[signal('spike', 'hint'), signal('hard-sessions', 'hint')], 'review'],
      [[signal('spike', 'strong')], 'review'],
    ] as const)('%j → %s', (signals, stage) => {
      expect(stageFromSignals(signals).stage).toBe(stage);
    });
  });
});

import type { TeamEvent } from '../events/event';
import type { Player } from '../player/player';
import { type EventRating } from '../profile/profile';
import { profileReportHtml } from '../profile/profile-report';
import { BLANK_RATING } from '../ratings/rating';
import type { Absence } from '../records/absence';
import type { Measurement } from '../records/measurement';
import type { WellnessEntry } from '../self-report/self-report';
import {
  AGE_CONTEXT_NOTE,
  CHECKS_HEADING,
  MAX_CHECKS,
  MAX_NOTICED,
  NOTHING_NOTICED,
  NOTICED_HEADING,
  PLAIN_SIGNALS,
  loadComparison,
  loadExplanation,
  loadExplanationLine,
} from './load-explanation';
import { loadExplanationHtml } from './load-explanation-html';
import { buildLoadReport } from './load-report';
import { loadReportHtml } from './load-report-html';
import { LOAD_STATUS } from './load-status';
import { injuryRisk } from './risk';

/**
 * Erklärung der Belastungseinschätzung (SCRUM-276): Gründe in Alltagssprache, empfohlene Prüfung, Vergleich mit der
 * eigenen Historie ohne falschen Normalbereich, Alter nur als Kontext, gleicher Wortlaut in Profil, Team und Berichten.
 * Die Verläufe sind dieselben wie in risk-rules.spec.ts (Stichtag 16.10.2026).
 */
describe('Belastung erklären (SCRUM-276)', () => {
  const NOW = new Date('2026-10-16T15:30:00');
  const TODAY = '2026-10-16';
  const player = (overrides: Partial<Player> = {}): Player => ({
    id: 'p', name: 'Test', positions: ['ST'], number: 9, birthdate: '2012-01-01', status: 'Fit', injuryUntil: '', injuredSince: '', consentStatus: 'granted', consentDate: '', ...overrides,
  });
  const dayAgo = (n: number): string => {
    const date = new Date(2026, 9, 16 - n);
    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
  };
  let counter = 0;
  const entry = (ago: number, exertion = 5, minutes = 90): EventRating => ({
    event: {
      id: `e${(counter += 1)}`, type: 'Training', title: 'T', date: dayAgo(ago), exertion, intensity: 2, location: '', trainingFocus: '', opponent: '',
      goalsFor: null, goalsAgainst: null, matchDuration: null, startTime: null, durationMinutes: minutes, locationCoords: null, notes: '',
    } as TeamEvent,
    rating: { ...BLANK_RATING, attendance: 'present' },
  });
  const weeks = (count: number, from: number, days: readonly number[] = [0, 2], exertion = 5) =>
    Array.from({ length: count }, (_, week) => days.map((day) => entry(from + week * 7 + day, exertion))).flat();
  const calm = () => [...weeks(3, 7), entry(1), entry(4)];
  const hardPair = () => [entry(3, 7, 60), entry(1, 7, 60)];
  const highWeek = () => [5, 3, 1, 0].map((ago) => entry(ago, 6));
  const growth: Measurement[] = [
    { id: 'm1', date: '2026-07-01', height: 150, weight: 40 },
    { id: 'm2', date: '2026-10-01', height: 154, weight: 41 },
  ];
  const injuryBack: Absence = { id: 'i', kind: 'injury', label: 'Verletzung', detail: '', from: '2026-09-20', to: dayAgo(5) };
  const wellnessEntry = (ago: number, value: number, extra: Partial<WellnessEntry> = {}): WellnessEntry => ({
    eventId: `w${ago}`, date: dayAgo(ago), fatigue: value, sleep: value, soreness: value, stress: value, updatedAt: null, ...extra,
  });
  const wellness = (today: number, extra: Partial<WellnessEntry> = {}) => [...[2, 5, 9, 12, 16, 20].map((ago) => wellnessEntry(ago, 5)), wellnessEntry(0, today, extra)];
  const risk = (items: EventRating[], options: { p?: Player; absences?: Absence[]; measurements?: Measurement[]; well?: WellnessEntry[] | null } = {}) =>
    injuryRisk(options.p ?? player(), items, options.absences ?? [], options.measurements ?? [], NOW, options.well === undefined ? wellness(5) : options.well);

  /** Fachbegriffe und Zahlen, die in der Kurzfassung nicht vorkommen dürfen (ohne Mathematik verständlich). */
  const TECHNICAL = /\bAU\b|ACWR|EWMA|-fach|Verhältnis|Fitness|\d+[,.]\d|cm\/Monat|Punkte|%|wahrscheinlich|Prozent/i;

  it('Gründe ohne Zahlen und Fachbegriffe, mit genau einer empfohlenen ersten Prüfung', () => {
    const cases = [
      risk([...weeks(12, 7), ...highWeek()]),
      risk([...weeks(12, 7), entry(6), entry(4), entry(1, 9), entry(1, 8), entry(0, 9), entry(0, 8)]),
      risk(calm(), { measurements: growth, well: wellness(5, { complaint: 'pain', painArea: 'knee' }) }),
      risk([...weeks(3, 7), ...hardPair()], { absences: [injuryBack] }),
      risk([...weeks(12, 7), ...highWeek()], { well: wellness(2) }),
    ];
    for (const result of cases) {
      const x = loadExplanation(result);
      expect(x.noticed.length).toBeGreaterThanOrEqual(1);
      expect(x.noticed.length).toBeLessThanOrEqual(MAX_NOTICED);
      expect(x.checks.length).toBeGreaterThanOrEqual(1);
      expect(x.checks.length).toBeLessThanOrEqual(MAX_CHECKS);
      // Schmerzen nennen Körperstelle und Datum (das Datum ist kein Rechenwert); sonst keine Zahlen.
      for (const text of [...x.noticed, ...x.checks]) expect(text.replace(/\d{2}\.\d{2}\.\d{4}/g, '')).not.toMatch(TECHNICAL);
    }
  });

  it('starke Belastungsspitze: Grund „sehr viel höher als gewohnt“, zuerst nachfragen, dann die Handlung der Stufe', () => {
    const result = risk([...weeks(12, 7), entry(6), entry(4), entry(1, 9), entry(1, 8), entry(0, 9), entry(0, 8)]);
    expect(result.status).toBe('review');
    const x = loadExplanation(result);
    expect(x.noticed).toEqual([
      'Die Belastung der letzten 7 Tage ist sehr viel höher als für diesen Spieler gewohnt.',
      'Zwei sehr anstrengende Einheiten kurz hintereinander.',
    ]);
    expect(x.checks[0]).toBe(PLAIN_SIGNALS.spike.check);
    expect(x.checks).toContain(LOAD_STATUS.review.action);
    expect(x.comparison.key).toBe('higher');
  });

  it('Wachstum + Schmerzen: auslösende Signale zuerst, Schmerzen vor Wachstum, Verweis auf den Wachstumsverlauf', () => {
    const result = risk(calm(), { measurements: growth, well: wellness(5, { complaint: 'pain', painArea: 'knee' }) });
    expect(result.status).toBe('review');
    const x = loadExplanation(result);
    expect(x.noticed[0]).toBe(`Schmerzen (Knie) gemeldet am 16.10.2026.`);
    expect(x.noticed[1]).toBe('Der Spieler wächst gerade schnell (Wachstumsschub).');
    expect(x.checks[0]).toContain('wo und seit wann es weh tut');
    expect(x.growth).toBe(true);
  });

  it('Schlaf/Müdigkeit schlechter als üblich und Rückkehr nach Verletzung sind eigene, unterscheidbare Gründe', () => {
    const recovery = loadExplanation(risk([...weeks(12, 7), ...highWeek()], { well: wellness(2) }));
    expect(recovery.noticed).toContain(PLAIN_SIGNALS.recovery.text({ key: 'recovery', label: '', role: 'combo', basis: '' }));
    const back = loadExplanation(risk(calm(), { absences: [injuryBack] }));
    expect(back.noticed).toEqual(['Der Spieler ist erst vor kurzem nach einer Verletzung zurückgekehrt.']);
    expect(back.checks[0]).toBe(PLAIN_SIGNALS['injury-return'].check);
  });

  it('höchstens drei Gründe; weitere werden gezählt, nicht verschwiegen', () => {
    const result = risk([...weeks(12, 7), entry(6), entry(4), entry(1, 9), entry(1, 8), entry(0, 9), entry(0, 8)], {
      measurements: growth,
      absences: [injuryBack],
      well: wellness(2, { complaint: 'pain', painArea: 'knee' }),
    });
    const x = loadExplanation(result);
    expect(x.noticed).toHaveLength(MAX_NOTICED);
    expect(x.moreReasons).toBe(result.signals.length - MAX_NOTICED);
    expect(x.moreReasons).toBeGreaterThan(0);
  });

  it('nichts aufgefallen: keine Garantie, Handlung der Stufe, Vergleich ohne Anstieg', () => {
    const result = risk(calm());
    expect(result.status).toBe('continue');
    const x = loadExplanation(result);
    expect(x.noticed).toEqual([NOTHING_NOTICED]);
    expect(x.checks).toEqual([LOAD_STATUS.continue.action]);
    expect(x.comparison.key).toBe('usual');
  });

  it('Schmerzen allein („Weiter wie geplant“): Prüfschritt ohne widersprechendes „wie geplant fortsetzen“', () => {
    const result = risk(calm(), { well: wellness(5, { complaint: 'pain', painArea: 'knee' }) });
    expect(result.status).toBe('continue');
    const x = loadExplanation(result);
    expect(x.checks).toEqual([PLAIN_SIGNALS.pain.check]);
  });

  describe('keine falsche Normalbereichs-Aussage bei zu wenig eigener Historie', () => {
    it('neuer Spieler (nur die letzten Tage erfasst): „Noch kein persönlicher Vergleich“, zuerst Angaben ergänzen', () => {
      const result = risk([entry(1), entry(3)]);
      expect(result.status).toBe('insufficient');
      const x = loadExplanation(result);
      expect(x.comparison.key).toBe('unknown');
      expect(x.comparison.text).toMatch(/^Noch kein persönlicher Vergleich möglich/);
      expect(x.comparison.text).not.toMatch(/üblich|normal|im Rahmen|kein deutlicher Anstieg/i);
      expect(x.checks[0]).toBe(result.action);
      expect(x.checks[0]).toMatch(/^Angaben ergänzen: /);
      expect(x.noticed[0]).toMatch(/^Zu wenig Vergleich/);
    });

    it('lückenhafte Angaben: kein „Wiedereinstieg nach Pause“ in der Kurzfassung (bleibt in den technischen Details)', () => {
      // Sechs Wochen Pause, dann zwei Trainings (Szenario S03): Info „Wiedereinstieg“, aber zu wenig Vergleichswochen.
      const result = risk([...weeks(6, 56), entry(2, 6), entry(0, 6)]);
      expect(result.status).toBe('insufficient');
      expect(result.signals.map((signal) => signal.key)).toContain('reentry');
      const x = loadExplanation(result);
      expect(x.noticed.join(' ')).not.toContain('Pause');
      expect(x.checks.join(' ')).not.toContain('Langsam steigern');
      expect(x.moreReasons).toBe(0);
    });

    it('keine Daten: kein Vergleich, keine Entwarnung', () => {
      const x = loadExplanation(risk([]));
      expect(x.comparison.key).toBe('unknown');
      expect(x.noticed).not.toContain(NOTHING_NOTICED);
    });

    it('auch mit Hinweis (Wachstum) und lückenhaften Angaben kein Normalbereich', () => {
      const result = risk([], { measurements: growth });
      expect(result.status).toBe('watch');
      expect(loadComparison(result).key).toBe('unknown');
    });

    it('Vergleich nutzt nur die Ergebnisse der Spitzenrechnung (gewohnt, Wiedereinstieg), keine neuen Schwellen', () => {
      const used = [...weeks(9, 28, [0, 1, 2, 3], 6), ...weeks(3, 7, [0])];
      expect(loadComparison(risk([...used, ...highWeek()])).key).toBe('habitual');
      expect(loadComparison(risk([...weeks(12, 7), ...highWeek()])).key).toBe('higher');
      // Ohne Belastung in den letzten 7 Tagen, aber mit genug Vergleichswochen.
      const quiet = risk([...weeks(3, 7)]);
      expect(quiet.coverage.sufficient).toBe(true);
      expect(loadComparison(quiet).key).toBe('no-load');
    });
  });

  describe('Alter nur als Kontext', () => {
    const ages = ['2014-06-01', '2012-01-01', '2010-01-01', '2008-01-01', '2006-01-01'];

    it('ändert weder Gründe noch Prüfschritte; nie Freigabe oder Diagnose', () => {
      const base = loadExplanation(risk(calm(), { measurements: growth }));
      for (const birthdate of ages) {
        const x = loadExplanation(risk(calm(), { p: player({ birthdate }), measurements: growth }));
        expect(x.noticed).toEqual(base.noticed);
        expect(x.checks).toEqual(base.checks);
        const texts = [...x.noticed, ...x.checks, x.ageContext ?? ''].join(' ');
        expect(texts).not.toMatch(/freigegeben|darf (wieder )?(spielen|trainieren)|Diagnose:|diagnostiziert|gesperrt/i);
      }
    });

    it('U13–U16 Wachstum und lokale Beschwerden, U17–U21 zusätzlich Mehrfachbelastung und Spiel-/Sprintminuten', () => {
      expect(loadExplanation(risk(calm(), { p: player({ birthdate: '2012-01-01' }) })).ageContext).toContain('Wachstumsschübe und lokale Beschwerden');
      const older = loadExplanation(risk(calm(), { p: player({ birthdate: '2008-01-01' }) })).ageContext;
      expect(older).toContain('Mehrfachbelastung');
      expect(older).toContain('Spiel- und Sprintminuten');
      expect(AGE_CONTEXT_NOTE).toContain('keine Diagnose und keine Trainings- oder Einsatzfreigabe');
      expect(AGE_CONTEXT_NOTE).toContain('geht vor der Altersgruppe');
    });
  });

  it('kein Vergleich zwischen Spielern und keine Prozentzahl in der Erklärung', () => {
    const all = Object.values(PLAIN_SIGNALS).flatMap((plain) => [plain.text({ key: 'spike', label: 'Schmerzen (Knie) gemeldet am 16.10.2026', role: 'hint', basis: '' }), plain.check]);
    for (const text of [...all, NOTHING_NOTICED, AGE_CONTEXT_NOTE]) {
      expect(text).not.toMatch(/%|Prozent|wahrscheinlich|als andere|im Vergleich zum Team|gefährdeter|Rangliste/i);
    }
  });

  describe('gleicher Wortlaut in Teamübersicht und Berichten', () => {
    const items = [...weeks(12, 7), entry(6), entry(4), entry(1, 9), entry(1, 8), entry(0, 9), entry(0, 8)];

    it('Teamzeile: zwei wichtigste Gründe und die erste Prüfung aus derselben Erklärung', () => {
      const x = loadExplanation(risk(items, { well: null }));
      expect(loadExplanationLine(x)).toBe(
        'Die Belastung der letzten 7 Tage ist sehr viel höher als für diesen Spieler gewohnt · Zwei sehr anstrengende Einheiten kurz hintereinander – Prüfen: ' + PLAIN_SIGNALS.spike.check,
      );
    });

    it('Spielerbericht und Belastungsprotokoll enthalten dieselben Gründe und Prüfschritte wie die Teamsicht', () => {
      const x = loadExplanation(injuryRisk(player(), items, [], [], new Date(`${TODAY}T12:00:00`)));
      const profileHtml = profileReportHtml({ teamName: 'T', player: player(), items, absences: [], measurements: [], today: TODAY });
      const report = buildLoadReport({ teamName: 'T', player: player(), items, absences: [], measurements: [], extraSessions: null, from: '2026-09-01', to: TODAY, today: TODAY, createdBy: 'X', includeHealth: true });
      const protocolHtml = loadReportHtml(report);
      const escape = (value: unknown) => String(value).replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#039;' })[char] ?? char);
      expect(report.assessment.explanation).toEqual(x);
      for (const html of [profileHtml, protocolHtml]) {
        expect(html).toContain(NOTICED_HEADING);
        expect(html).toContain(CHECKS_HEADING);
        for (const text of [...x.noticed, ...x.checks, x.comparison.text]) expect(html).toContain(escape(text));
      }
      expect(loadExplanationHtml(x, escape)).toContain('<ol class="lx-checks">');
    });
  });
});

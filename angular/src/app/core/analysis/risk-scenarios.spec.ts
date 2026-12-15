import type { TeamEvent } from '../events/event';
import type { Player } from '../player/player';
import { type EventRating } from '../profile/profile';
import { profileReportHtml } from '../profile/profile-report';
import { BLANK_RATING, type Rating } from '../ratings/rating';
import type { Absence } from '../records/absence';
import type { Measurement } from '../records/measurement';
import type { WellnessEntry } from '../self-report/self-report';
import { dashboardFigures } from '../team/team';
import { buildLoadReport } from './load-report';
import { LOAD_RULES_VERSION, type LoadStage, type LoadStatusKey, loadStatusOf } from './load-status';
import { type InjuryRisk, STRONG_SPIKE_RATIO, injuryRisk, loadSpike } from './risk';

/**
 * Szenario-Matrix der Belastungsregeln (SCRUM-277). Reproduzierbare, erfundene Verläufe (keine echten Spielerdaten) für
 * die Altersklassen U13–U21, je Szenario mit erwarteter Stufe nach dem aktuellen Regelwerk und nach dem früheren
 * Regelwerk 1.x (Punktwert, bis SCRUM-269). Die Tabelle steht gleichlautend in docs/belastungsstufen.md
 * („Szenario-Matrix“) – wer hier etwas ändert, ändert dort mit.
 *
 * Versionierung: {@link MATRIX_VERSION} steigt, wenn Szenarien dazukommen oder sich ändern; {@link LOAD_RULES_VERSION}
 * nennt das Regelwerk, gegen das die Matrix geprüft ist. Ändert sich eine Regel, schlägt hier mindestens ein Szenario fehl
 * – die neue Erwartung wird dann bewusst (mit PO-Freigabe) eingetragen und die Änderungshistorie in der Doku ergänzt.
 */
const MATRIX_VERSION = '1';

const NOW = new Date('2026-10-16T15:30:00');
const TODAY = '2026-10-16';

/** Altersklassen mit typischem Alter am Stichtag (Ux = jünger als x Jahre; ältester Jahrgang x−1). */
const AGE_GROUPS = [
  { group: 'U13', birthdate: '2014-03-01' },
  { group: 'U15', birthdate: '2012-03-01' },
  { group: 'U17', birthdate: '2010-03-01' },
  { group: 'U19', birthdate: '2008-03-01' },
  { group: 'U21', birthdate: '2006-03-01' },
] as const;

const player = (overrides: Partial<Player> = {}): Player => ({
  id: 'p', name: 'Testspieler', positions: ['ST'], number: 9, birthdate: '2012-03-01', status: 'Fit', injuryUntil: '', injuredSince: '', consentStatus: 'granted', consentDate: '', ...overrides,
});
const dayAgo = (n: number): string => {
  const date = new Date(2026, 9, 16 - n);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
};

let counter = 0;
const baseEvent = (ago: number, exertion: number): TeamEvent =>
  ({
    id: `e${(counter += 1)}`, type: 'Training', title: 'T', date: dayAgo(ago), exertion, intensity: 2, location: '', trainingFocus: '', opponent: '',
    goalsFor: null, goalsAgainst: null, matchDuration: null, startTime: null, durationMinutes: 90, locationCoords: null, notes: '',
  }) as TeamEvent;
/** Training vor `ago` Tagen, 90 Minuten, Anstrengung `exertion`, Anwesenheit `attendance`. */
const training = (ago: number, exertion = 5, attendance: Rating['attendance'] = 'present'): EventRating => ({
  event: baseEvent(ago, exertion),
  rating: { ...BLANK_RATING, attendance },
});
/** Spiel vor `ago` Tagen um `startTime`, 70 Minuten Spieldauer, eingetragene Minuten `minutes`. */
const match = (ago: number, exertion: number, startTime: string, minutes = 70, id?: string): EventRating => ({
  event: { ...baseEvent(ago, exertion), ...(id ? { id } : {}), type: 'Spiel', title: 'Spiel', opponent: 'Gegner', matchDuration: 70, durationMinutes: null, startTime } as TeamEvent,
  rating: { ...BLANK_RATING, attendance: 'present', minutes },
});
/** `count` Wochen ab `from` Tagen zurück, je Woche Trainings an den Tagen `days` mit Anstrengung `exertion`. */
const weeks = (count: number, from: number, days: readonly number[] = [0, 2], exertion = 5) =>
  Array.from({ length: count }, (_, week) => days.map((day) => training(from + week * 7 + day, exertion))).flat();
/** 3 normale Wochen (900 je Woche) plus 2 Trainings in den letzten 7 Tagen: genügend Angaben, kein Hinweis. */
const calm = () => [...weeks(3, 7), training(1), training(4)];
/** Ein plötzlich deutlich höherer Wochenumfang: 4 Trainings mit Anstrengung 6 (2160 statt üblich 900). */
const highWeek = () => [5, 3, 1, 0].map((ago) => training(ago, 6));

const wellnessEntry = (ago: number, value: number, extra: Partial<WellnessEntry> = {}): WellnessEntry => ({
  eventId: `w${ago}`, date: dayAgo(ago), fatigue: value, sleep: value, soreness: value, stress: value, updatedAt: null, ...extra,
});
/** 6 Antworten mit Summe 20 (Normalwert) in den 4 Wochen davor und heute die Summe `today` × 4. */
const wellness = (today: number, extra: Partial<WellnessEntry> = {}) => [...[2, 5, 9, 12, 16, 20].map((ago) => wellnessEntry(ago, 5)), wellnessEntry(0, today, extra)];
const kneePain = () => wellness(5, { complaint: 'pain', painArea: 'knee' });

/** 1,3 cm/Monat (ab 1,2 „starker“ Wachstumsschub). */
const strongGrowth: Measurement[] = [
  { id: 'm1', date: '2026-07-01', height: 150, weight: 40 },
  { id: 'm2', date: '2026-10-01', height: 154, weight: 41 },
];
/** 0,8 cm/Monat (Wachstumsschub ab 0,6). */
const moderateGrowth: Measurement[] = [
  { id: 'm1', date: '2026-07-01', height: 150, weight: 40 },
  { id: 'm2', date: '2026-10-01', height: 152.5, weight: 41 },
];
const injuryBack = (): Absence => ({ id: 'i', kind: 'injury', label: 'Verletzung', detail: '', from: '2026-09-20', to: dayAgo(5) });

interface ScenarioInput {
  readonly items: EventRating[];
  readonly absences?: Absence[];
  readonly measurements?: Measurement[];
  /** Befinden für die Profilansicht beim Trainer; Team, Dashboard und Berichte rechnen immer ohne (`null`). */
  readonly wellness?: WellnessEntry[] | null;
}

interface Scenario {
  readonly id: string;
  readonly name: string;
  readonly build: () => ScenarioInput;
  /** Erwartete Anzeige im Spielerprofil (mit Befinden, Regelwerk {@link LOAD_RULES_VERSION}). */
  readonly profile: LoadStatusKey;
  /** Erwartete Anzeige in Team, Dashboard und Berichten (ohne Befinden). */
  readonly team: LoadStatusKey;
  /** Was Regelwerk 1.x im Profil gezeigt hätte (Befinden zählte dort nicht). */
  readonly legacy: LoadStatusKey;
  /** Erwartete Signale (Schlüssel) im Profil, in Reihenfolge. */
  readonly signals: readonly string[];
}

const SCENARIOS: readonly Scenario[] = [
  { id: 'S01', name: 'Leere Daten', build: () => ({ items: [] }), profile: 'insufficient', team: 'insufficient', legacy: 'insufficient', signals: [] },
  {
    id: 'S02a',
    name: 'Unvollständige Wochen: Anwesenheit bei den meisten Terminen nicht eingetragen',
    build: () => ({ items: [...weeks(3, 7, [0, 2]).map((item, index) => (index % 3 === 0 ? item : { ...item, rating: BLANK_RATING })), training(1), training(4, 5, 'open'), training(5, 5, 'open')] }),
    // Befund: nicht eingetragene Anwesenheit zählt als „keine Belastung“, daher die Info „Wiedereinstieg“ – die Stufe
    // bleibt aber korrekt „Noch nicht beurteilbar“.
    profile: 'insufficient', team: 'insufficient', legacy: 'insufficient', signals: ['reentry'],
  },
  {
    id: 'S02b',
    name: 'Unvollständige Wochen: letzter erfasster Termin vor 18 Tagen',
    build: () => ({ items: weeks(2, 18) }),
    profile: 'insufficient', team: 'insufficient', legacy: 'insufficient', signals: [],
  },
  {
    id: 'S03',
    name: '6-Wochen-Pause, dann zwei Trainings',
    build: () => ({ items: [...weeks(6, 49), training(2, 6), training(0, 6)] }),
    profile: 'insufficient', team: 'insufficient', legacy: 'insufficient', signals: ['reentry'],
  },
  {
    id: 'S04',
    name: 'Turnier: vier Spiele an zwei Tagen nach normalen Wochen',
    build: () => ({ items: [...weeks(12, 7), training(6), training(4), training(1, 9), training(1, 8), training(0, 9), training(0, 8)] }),
    profile: 'review', team: 'review', legacy: 'review', signals: ['spike', 'hard-sessions'],
  },
  {
    id: 'S05a',
    name: 'Doppelter Spieltag: Samstag und Sonntag je ein hartes Spiel, sonst normale Woche',
    build: () => ({ items: [...weeks(3, 7), training(4), match(1, 8, '15:00'), match(0, 8, '11:00')] }),
    // Spitze (1,8-fach) und harte Einheiten stammen aus demselben Wochenende, zählen aber als zwei Bereiche (wie in 1.x).
    profile: 'review', team: 'review', legacy: 'review', signals: ['spike', 'hard-sessions'],
  },
  {
    id: 'S05b',
    name: 'Dasselbe Spiel versehentlich doppelt eingetragen (gleiche Anstoßzeit)',
    build: () => ({ items: [...weeks(3, 7), training(4), match(1, 8, '15:00'), match(1, 8, '15:00')] }),
    // Befund (Datenqualität): die harten Einheiten erkennen den Doppeleintrag als einen Block, die Belastungssumme zählt
    // ihn doppelt – Belastungsspitze 1,7-fach aus einem Eingabefehler (falscher Hinweis, aber keine Entwarnung).
    profile: 'watch', team: 'watch', legacy: 'watch', signals: ['spike'],
  },
  {
    id: 'S06',
    name: 'Hohe, lange gewohnte Last nach einer leichteren Phase',
    build: () => ({ items: [...weeks(9, 28, [0, 1, 2, 3], 6), ...weeks(3, 7, [0]), ...highWeek()] }),
    profile: 'continue', team: 'continue', legacy: 'watch', signals: ['habituated'],
  },
  {
    id: 'S07',
    name: 'Plötzlicher Lastsprung ohne solche Vorgeschichte',
    build: () => ({ items: [...weeks(12, 7), ...highWeek()] }),
    profile: 'watch', team: 'watch', legacy: 'watch', signals: ['spike'],
  },
  {
    id: 'S08a',
    name: 'Schwaches Befinden allein',
    build: () => ({ items: calm(), wellness: wellness(3) }),
    profile: 'continue', team: 'continue', legacy: 'continue', signals: ['recovery'],
  },
  {
    id: 'S08b',
    name: 'Schwaches Befinden + plötzlicher Lastsprung',
    build: () => ({ items: [...weeks(12, 7), ...highWeek()], wellness: wellness(3) }),
    profile: 'review', team: 'watch', legacy: 'watch', signals: ['spike', 'recovery'],
  },
  {
    id: 'S09a',
    name: 'Wachstum ohne Beschwerden (0,8 cm/Monat)',
    build: () => ({ items: calm(), measurements: moderateGrowth }),
    profile: 'watch', team: 'watch', legacy: 'watch', signals: ['growth'],
  },
  {
    id: 'S09b',
    name: 'Starkes Wachstum ohne Beschwerden (1,3 cm/Monat)',
    build: () => ({ items: calm(), measurements: strongGrowth }),
    profile: 'watch', team: 'watch', legacy: 'review', signals: ['growth'],
  },
  {
    id: 'S10a',
    name: 'Wachstum (0,8 cm/Monat) + Knieschmerzen',
    build: () => ({ items: calm(), measurements: moderateGrowth, wellness: kneePain() }),
    profile: 'review', team: 'watch', legacy: 'watch', signals: ['pain', 'growth'],
  },
  {
    id: 'S10b',
    name: 'Starkes Wachstum (1,3 cm/Monat) + Knieschmerzen',
    build: () => ({ items: calm(), measurements: strongGrowth, wellness: kneePain() }),
    profile: 'review', team: 'watch', legacy: 'review', signals: ['pain', 'growth'],
  },
  {
    id: 'S11a',
    name: 'Rückkehr nach Verletzung (vor 5 Tagen)',
    build: () => ({ items: calm(), absences: [injuryBack()] }),
    profile: 'watch', team: 'watch', legacy: 'watch', signals: ['injury-return'],
  },
  {
    id: 'S11b',
    name: 'Rückkehr nach Verletzung + Schmerzen',
    build: () => ({ items: calm(), absences: [injuryBack()], wellness: wellness(5, { complaint: 'pain', painArea: 'thigh' }) }),
    profile: 'review', team: 'watch', legacy: 'watch', signals: ['pain', 'injury-return'],
  },
  {
    id: 'S12',
    name: 'Teamwechsel: erst seit 10 Tagen im Team, gleich hoher Umfang',
    build: () => ({ items: [training(9, 6), training(8, 6), training(5, 6), training(3, 6), training(1, 6)] }),
    profile: 'insufficient', team: 'insufficient', legacy: 'insufficient', signals: ['reentry'],
  },
  {
    id: 'S13',
    name: 'Starkes Wachstum, aber keine Anwesenheit erfasst',
    build: () => ({ items: [], measurements: strongGrowth }),
    profile: 'watch', team: 'watch', legacy: 'review', signals: ['growth'],
  },
];

const PROFILE_WELLNESS = () => wellness(5);
const run = (input: ScenarioInput, p: Player, wellnessOverride?: WellnessEntry[] | null, now = NOW): InjuryRisk =>
  injuryRisk(p, input.items, input.absences ?? [], input.measurements ?? [], now, wellnessOverride === undefined ? (input.wellness === undefined ? PROFILE_WELLNESS() : input.wellness) : wellnessOverride);

/**
 * Was Regelwerk 1.x (bis SCRUM-269, Commit 306fb2fa) für dieselben Daten angezeigt hätte – nachgebaut aus den Signalen
 * und der Spitzenrechnung des aktuellen Regelwerks (dieselben Grundrechnungen, nur Gewichte und Kombination anders):
 * Belastungsspitze 1 Punkt (ab 2-fach 2), auch wenn sie heute als „gewohnt“ gilt; zwei harte Einheiten 1; Rückkehr nach
 * Verletzung 1; Wachstumsschub 1 (ab 1,2 cm/Monat 2); Erholung und Schmerzen gab es nicht. Ab 2 Punkten „Belastung
 * überprüfen“, ab 1 „Genauer hinschauen“; Datendeckung unverändert. Gegengeprüft: der alte Code aus 306fb2fa liefert
 * für alle Szenarien dieselben Stufen (einmalig beim Erstellen der Matrix ausgeführt).
 */
function legacyStatus(result: InjuryRisk, input: ScenarioInput): LoadStatusKey {
  const spike = loadSpike(input.items, TODAY);
  const keys = new Set(result.signals.map((signal) => signal.key));
  let score = 0;
  if ((spike.spikeHint || spike.habituated) && spike.ratio !== null) score += spike.ratio >= STRONG_SPIKE_RATIO ? 2 : 1;
  if (keys.has('hard-sessions')) score += 1;
  if (keys.has('injury-return')) score += 1;
  const growth = result.signals.find((signal) => signal.key === 'growth');
  if (growth) score += growth.label.startsWith('Starker') ? 2 : 1;
  const stage: LoadStage = score >= 2 ? 'review' : score >= 1 ? 'watch' : 'continue';
  return loadStatusOf(stage, result.coverage);
}

/** Keine Prozentzahlen und keine Wahrscheinlichkeitsangaben in irgendeinem angezeigten Text. */
const NUMERIC_RISK = /\d\s*(%|Prozent)|Wahrscheinlichkeit\s*(von\s*)?\d|Risiko\s*(von\s*)?\d/i;

describe(`Szenario-Matrix der Belastungsregeln (SCRUM-277, Matrix ${MATRIX_VERSION}, Regelwerk ${LOAD_RULES_VERSION})`, () => {
  it('Matrix ist gegen das aktuelle Regelwerk geprüft', () => {
    // Steigt die Regelversion, muss die Matrix bewusst neu geprüft werden (Erwartungen, Doku, PO-Freigabe).
    expect(LOAD_RULES_VERSION).toBe('2.0');
    expect(new Set(SCENARIOS.map((scenario) => scenario.id)).size).toBe(SCENARIOS.length);
  });

  describe.each(SCENARIOS)('$id $name', (scenario) => {
    it.each(AGE_GROUPS)('$group: Profil, Team und Regelwerk 1.x wie erwartet', ({ birthdate }) => {
      const input = scenario.build();
      const p = player({ birthdate });
      const profile = run(input, p);
      const team = run(input, p, null);
      expect({ profile: profile.status, team: team.status, legacy: legacyStatus(profile, input) }).toEqual({ profile: scenario.profile, team: scenario.team, legacy: scenario.legacy });
      expect(profile.signals.map((signal) => signal.key)).toEqual(scenario.signals);
    });

    it('fehlende Daten erzeugen keine Entwarnung', () => {
      for (const { birthdate } of AGE_GROUPS) {
        for (const result of [run(scenario.build(), player({ birthdate })), run(scenario.build(), player({ birthdate }), null)]) {
          if (!result.coverage.sufficient) expect(result.status).not.toBe('continue');
          if (result.status === 'continue') expect(result.coverage.sufficient).toBe(true);
          if (result.status === 'insufficient') expect(result.action).toMatch(/^Angaben ergänzen/);
        }
      }
    });

    it('keine Prozentzahl, keine Wahrscheinlichkeit, kein Einsatzverbot', () => {
      const result = run(scenario.build(), player());
      const texts = [result.level, result.meaning, result.action, result.reason, result.trigger?.text ?? '', result.coverage.summary, ...result.reasons, ...result.dataNotes, ...result.signals.map((signal) => signal.basis), result.ageContext ?? ''];
      for (const text of texts) expect(text).not.toMatch(NUMERIC_RISK);
      expect(result.action).not.toMatch(/sperr|nicht einsetzen/i);
    });

    it('deterministisch: gleiche Daten, gleiches Ergebnis – auch zu anderer Uhrzeit am selben Tag', () => {
      const first = run(scenario.build(), player());
      const again = run(scenario.build(), player());
      const morning = run(scenario.build(), player(), undefined, new Date('2026-10-16T06:05:00'));
      const evening = run(scenario.build(), player(), undefined, new Date('2026-10-16T23:55:00'));
      for (const other of [again, morning, evening]) {
        expect(other).toEqual(first);
      }
    });

    it('dieselbe Stufe in Teamübersicht, Dashboard, Spielerbericht (PDF) und Belastungsprotokoll', () => {
      const input = scenario.build();
      const p = player();
      const team = run(input, p, null);
      const figures = dashboardFigures([{ player: p, items: input.items, absences: input.absences ?? [], measurements: input.measurements ?? [] }], [], TODAY, NOW);
      expect(figures.highLoad).toBe(team.status === 'review' ? 1 : 0);
      expect(figures.loadUnknown).toBe(team.status === 'insufficient' ? 1 : 0);
      const html = profileReportHtml({ teamName: 'Team', player: p, items: input.items, absences: input.absences ?? [], measurements: input.measurements ?? [], today: TODAY });
      expect(html).toContain(`<strong>${team.level}</strong>`);
      const report = buildLoadReport({
        teamName: 'Team', player: p, items: input.items, absences: input.absences ?? [], measurements: input.measurements ?? [], includeHealth: true, from: dayAgo(27), to: TODAY, today: TODAY, createdBy: 'Trainer',
      });
      expect(report.assessment.status).toBe(team.status);
      expect(report.assessment.trigger).toEqual(team.trigger);
      expect(report.assessment.rulesVersion).toBe(team.rulesVersion);
    });
  });

  it('Alter ändert nie die Stufe, nur die Erklärung', () => {
    for (const scenario of SCENARIOS) {
      const statuses = AGE_GROUPS.map(({ birthdate }) => run(scenario.build(), player({ birthdate })).status);
      expect(new Set(statuses).size).toBe(1);
    }
    const contexts = AGE_GROUPS.map(({ birthdate }) => run(SCENARIOS[0].build(), player({ birthdate })).ageContext);
    expect(contexts[0]).toContain('12 Jahre (etwa U13–U16)');
    expect(contexts[4]).toContain('20 Jahre (etwa U17–U21)');
  });

  it('fehlende Größenmessung ist nur in der Wachstumsphase eine Datenlücke (bis 16 Jahre)', () => {
    const notes = AGE_GROUPS.map(({ birthdate }) => run({ items: calm() }, player({ birthdate })).dataNotes.includes('Wachstum nicht beurteilbar: keine Größenmessung'));
    expect(notes).toEqual([true, true, true, false, false]);
  });

  it('Vorher/Nachher: Unterschiede zu Regelwerk 1.x sind genau die dokumentierten', () => {
    const changed = SCENARIOS.filter((scenario) => scenario.profile !== scenario.legacy).map((scenario) => `${scenario.id}: ${scenario.legacy} → ${scenario.profile}`);
    expect(changed).toEqual(['S06: watch → continue', 'S08b: watch → review', 'S09b: review → watch', 'S10a: watch → review', 'S11b: watch → review', 'S13: review → watch']);
  });

  describe('Warnhäufigkeit im normalen Wochenrhythmus', () => {
    /**
     * 16 Wochen Di/Do Training (90 min, Anstrengung 5) und Sa Spiel (70 min, Anstrengung 7, mit Anstoßzeit); `scale`
     * verändert den Umfang einzelner Wochen (Woche 0 = jüngste). Bewertet wird jeder Tag der letzten 8 Wochen.
     */
    const season = (scale: (week: number) => number = () => 1) =>
      Array.from({ length: 16 }, (_, week) => {
        const factor = scale(week);
        const session = (ago: number): EventRating => {
          const item = training(ago, 5);
          return { ...item, event: { ...item.event, durationMinutes: Math.round(90 * factor) } };
        };
        const game = match(week * 7 + 6, 7, '15:00', Math.round(70 * factor));
        // 16.10.2026 ist ein Freitag: Sa = 6 Tage zurück, Di = 3, Do = 1 (je Woche + 7). Spieldauer 80, damit die
        // eingetragenen Minuten (bis 77) gültig sind.
        return [{ ...game, event: { ...game.event, matchDuration: 80 } }, session(week * 7 + 3), session(week * 7 + 1)];
      }).flat();
    const warnings = (items: readonly EventRating[]) =>
      Array.from({ length: 56 }, (_, ago) => {
        const day = dayAgo(ago);
        return { day, status: injuryRisk(player(), items.filter((item) => item.event.date <= day), [], [], new Date(`${day}T12:00:00`), null).status };
      }).filter((entry) => entry.status !== 'continue');

    it('gleichbleibender Rhythmus: an keinem Tag ein Hinweis', () => {
      expect(warnings(season())).toEqual([]);
    });

    it('Schwankung ±10 % von Woche zu Woche: an keinem Tag ein Hinweis', () => {
      expect(warnings(season((week) => (week % 2 ? 0.9 : 1.1)))).toEqual([]);
    });

    it('Gegenprobe: zusätzliche harte Einheiten in der jüngsten Woche werden erkannt', () => {
      const items = [...season(), training(2, 8), training(0, 8)];
      expect(warnings(items).map((entry) => entry.day)).toContain(TODAY);
    });
  });
});

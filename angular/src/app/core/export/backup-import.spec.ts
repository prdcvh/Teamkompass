import { SERVER_TIME } from '../ratings/player-view';
import { type CurrentIds, type ReportState, backupOperations, isBackupId, overwriteCount, parseBackup, summarizeBackup, summaryLines, validateBackup } from './backup-import';
import { buildExport } from './export';
import type { TeamEvent } from '../events/event';
import type { Opponent } from '../opponents/opponent';
import type { Player } from '../player/player';
import { BLANK_RATING } from '../ratings/rating';
import type { DevelopmentPlan } from '../records/plan';

const TODAY = '2026-10-15';

/** Eine Sicherung so, wie die bisherige App sie schreibt (JSON.stringify(state)): inkl. Startelf, privateNotes und Ergänzungen. */
const liveBackup = () => ({
  players: [
    { id: 'p1', name: 'Ali Adler', positions: ['ZM', 'DM'], number: 8, birthdate: '2012-03-12', status: 'Verletzt', injuryUntil: '2026-11-01', injuredSince: '2026-10-01', consentStatus: 'granted', consentDate: '2026-09-01' },
    { id: 'p2', name: 'Ben Berg', positions: ['IV'], number: 4, birthdate: '2012-11-06', status: 'Fit', injuryUntil: '', injuredSince: '', consentStatus: 'pending', consentDate: '' },
  ],
  events: [
    {
      id: 'e1', type: 'Spiel', title: 'Spiel gegen Eppstein', date: '2026-09-01', intensity: 3, location: 'Platz 1', trainingFocus: '', opponent: 'SG Eppstein',
      goalsFor: 3, goalsAgainst: 1, matchDuration: 70, notes: '',
      ratings: { p1: { attendance: 'present', grade: 2, effort: 2, technique: 2, tactics: 2, comprehension: 2, minutes: 70, goals: 1, assists: '', note: 'stark' } },
      privateNotes: { p1: 'intern: Gespräch nötig' },
    },
    { id: 'e2', type: 'Training', title: 'Dienstag', date: '2026-09-02', intensity: 2, location: '', trainingFocus: 'Umschalten', opponent: '', goalsFor: '', goalsAgainst: '', matchDuration: '', notes: '', ratings: {}, privateNotes: {} },
  ],
  developmentPlans: { p1: [{ id: 'd1', focus: 'Kopfball', goal: 'Mehr Tore', actions: '', selfReflection: '', selfReflectionAt: '', coachReview: '', reviewDate: '', status: 'Offen', dueDate: '', createdAt: '2026-09-01' }], p2: [] },
  absences: { p1: [{ id: 'a1', kind: 'injury', label: 'Verletzung', detail: 'Knie', from: '2026-09-20', to: '' }], p2: [] },
  measurements: { p1: [{ id: 'm1', date: '2026-09-01', height: '151', weight: '40' }], p2: [] },
  opponents: [{ id: 'o1', name: 'SG Eppstein', formation: '4-4-2', style: 'Pressing', strengths: '', weaknesses: '', keyPlayers: '', setPieces: '', gamePlan: '', notes: '', updatedAt: '2026-10-01' }],
  lineup: { assignments: { TW: ['p2'], IV: ['p1', 'unbekannt'] } },
  eventLineups: {},
  selectedEventId: 'e1',
});

const noCurrent = (): CurrentIds => ({
  players: new Set(), events: new Set(), opponents: new Set(), developmentPlans: new Map(), absences: new Map(), measurements: new Map(),
});

describe('Sicherung einspielen: Dateiprüfung', () => {
  it('nimmt eine Sicherung der bisherigen App an', () => {
    expect(validateBackup(liveBackup()).ok).toBe(true);
  });

  it('lehnt fremde oder kaputte Dateien ab (gleiche Fälle wie die bisherige App)', () => {
    const bad: unknown[] = [
      null, [], 'x', {}, { players: [], events: [] }, { players: [{ id: 'p1' }], events: [] },
      { players: [{ id: '../x', name: 'A' }], events: [] },
      { players: [{ id: 'p1', name: 'A' }], events: [{ id: '__proto__/x' }] },
      { players: [{ id: 'p1', name: 'A' }], events: [{ id: 'e1', ratings: { 'a/b': {} } }] },
      { players: [{ id: '__a__', name: 'A' }], events: [] },
      { players: [{ id: 'p1', name: 'A' }], events: [{ id: 'e1', ratings: { p1: null } }] },
      { players: [{ id: 'p1', name: 'A' }], events: [{ id: 'e1', privateNotes: { p1: 5 } }] },
      { players: [{ id: 'p1', name: 'A' }], events: [], absences: { p1: 'kaputt' } },
      { players: [{ id: 'p1', name: 'A' }], events: [], measurements: { p1: [{ id: 'a/b' }] } },
      { players: [{ id: 'p1', name: 'A' }], events: [], opponents: [{ id: '..' }] },
    ];
    for (const raw of bad) {
      expect(validateBackup(raw).ok, JSON.stringify(raw)).toBe(false);
    }
  });

  it('erlaubt nur sichere Kennungen', () => {
    expect(['p1', 'abc-1_2.x', 'a'.repeat(128)].every(isBackupId)).toBe(true);
    expect(['', '.', '..', 'a/b', '__x__', 'a'.repeat(129), 5, null].some(isBackupId)).toBe(false);
  });
});

describe('Sicherung einspielen: Zusammenfassung und Schreibliste', () => {
  const backup = () => parseBackup(liveBackup(), TODAY);

  it('zählt neu und überschrieben getrennt', () => {
    const current: CurrentIds = {
      ...noCurrent(),
      players: new Set(['p1', 'andere']),
      events: new Set(['e2']),
      developmentPlans: new Map([['p1', new Set(['d1'])]]),
    };
    const summary = summarizeBackup(current, backup());
    expect(summary.players).toEqual({ created: 1, overwritten: 1 });
    expect(summary.events).toEqual({ created: 1, overwritten: 1 });
    expect(summary.ratings).toBe(1);
    expect(summary.plans).toEqual({ created: 0, overwritten: 1 });
    expect(summary.absences).toEqual({ created: 1, overwritten: 0 });
    expect(summary.measurements).toEqual({ created: 1, overwritten: 0 });
    expect(summary.lineup).toBe(true);
    expect(overwriteCount(summary)).toBe(3);
    expect(summaryLines(summary)).toContain('Spieler: 1 neu, 1 werden aktualisiert');
    expect(summaryLines(summary)).toContain('Bewertungen in den Events: 1');
  });

  it('schreibt nur Dokumente aus der Datei und löscht nichts', () => {
    const ops = backupOperations(backup());
    const paths = ops.map((op) => op.path.join('/'));
    expect(paths).toEqual([
      'players/p1', 'players/p2', 'events/e1', 'events/e1/ratings/p1', 'events/e1/ratingValues/p1', 'events/e1/ratingGrades/p1',
      'events/e1/privateNotes/p1', 'events/e2',
      'players/p1/developmentPlans/d1', 'players/p1/absences/a1', 'players/p1/measurements/m1', 'opponents/o1', 'meta/lineup',
    ]);
    expect(ops.find((op) => op.path.join('/') === 'events/e1/ratings/p1')!.data['playerId']).toBe('p1');
    // SCRUM-115: Kopien für die Spieleransicht – ohne Kommentar, die Noten mit Server-Zeit.
    const values = ops.find((op) => op.path.join('/') === 'events/e1/ratingValues/p1')!.data;
    expect(Object.keys(values).sort()).toEqual(['assists', 'attendance', 'goals', 'minutes', 'playerId']);
    const grades = ops.find((op) => op.path.join('/') === 'events/e1/ratingGrades/p1')!.data;
    expect(grades['ratedAt']).toBe(SERVER_TIME);
    expect(grades['note']).toBeUndefined();
    expect(backupOperations(backup(), null, { playerCopies: false }).some((op) => op.path.includes('ratingValues') || op.path.includes('ratingGrades'))).toBe(false);
    expect(ops.find((op) => op.path.join('/') === 'events/e1/privateNotes/p1')!.data).toEqual({ playerId: 'p1', note: 'intern: Gespräch nötig' });
  });

  it('trägt bei dokumentierter Einwilligung das einspielende Konto ein (Regeln, SCRUM-245)', () => {
    const ops = backupOperations(backup(), 'uid-trainer');
    expect(ops.find((op) => op.path.join('/') === 'players/p1')!.data['consentByUid']).toBe('uid-trainer');
    expect(ops.find((op) => op.path.join('/') === 'players/p2')!.data['consentByUid']).toBeUndefined();
    expect(backupOperations(backup()).find((op) => op.path.join('/') === 'players/p1')!.data['consentByUid']).toBeUndefined();
  });

  it('übernimmt die Startelf nur mit bekannten Spielern, führt sie zusammen und lässt eine leere weg', () => {
    const ops = backupOperations(backup());
    const lineup = ops.find((op) => op.path.join('/') === 'meta/lineup')!;
    expect(lineup.merge).toBe(true);
    expect((lineup.data['assignments'] as Record<string, string[]>)['IV']).toEqual(['p1']);
    const empty = parseBackup({ ...liveBackup(), lineup: { assignments: { TW: [] } } }, TODAY);
    expect(empty.lineup).toBeNull();
    expect(backupOperations(empty).some((op) => op.path[0] === 'meta')).toBe(false);
  });

  it('verwirft Förderpläne von Spielern, die nicht in der Datei stehen, und vergibt fehlende Kennungen', () => {
    const raw = { ...liveBackup(), developmentPlans: { p1: [{ focus: 'ohne Kennung' }], fremd: [{ id: 'x1', focus: 'weg' }] } };
    const parsed = parseBackup(raw, TODAY, () => 'neu');
    expect(Object.keys(parsed.developmentPlans)).toEqual(['p1']);
    expect(parsed.developmentPlans['p1'][0]['id']).toBe('dpneu');
  });

  it('ältere Felder der bisherigen App kommen sauber an (Messwerte als Text, Gesamtnote)', () => {
    const raw = { ...liveBackup(), events: [{ ...liveBackup().events[0], ratings: { p1: { attendance: 'present', grade: 3, note: '' } } }] };
    const rating = parseBackup(raw, TODAY).events[0].ratings['p1'];
    // Die Gesamtnote bleibt erhalten, es entstehen keine erfundenen Teilnoten (SCRUM-259).
    expect(rating).toMatchObject({ grade: 3, effort: '', technique: '', tactics: '', comprehension: '' });
    expect(parseBackup(liveBackup(), TODAY).players[0]['positions']).toEqual(['ZM', 'DM']);
  });
});

describe('Sicherung einspielen: Sicherungen der bisherigen App und dieser App', () => {
  const player = (id: string, name: string): Player => ({ id, name, positions: ['ST'], number: 9, birthdate: '2012-02-05', status: 'Fit', injuryUntil: '', injuredSince: '', consentStatus: 'granted', consentDate: '' });
  const event = (id: string, title: string): TeamEvent =>
    ({ id, title, date: '2026-09-01', type: 'Training', intensity: 2, exertion: 5, location: '', trainingFocus: 'Umschalten', opponent: '', goalsFor: null, goalsAgainst: null, matchDuration: null, notes: '' }) as TeamEvent;
  const angularExport = () =>
    JSON.parse(
      JSON.stringify(
        buildExport({
          teamId: 'U14',
          now: new Date('2026-10-15T20:00:00Z'),
          players: [player('p1', 'Ali'), player('p2', 'Ben')],
          events: [event('e1', 'Dienstag')],
          ratings: new Map([['e1', new Map([['p1', { ...BLANK_RATING, attendance: 'present' as const, effort: 2, technique: 3, tactics: 2, comprehension: 2, note: 'gut' }]])]]),
          plans: new Map([['p1', [{ id: 'f1', focus: 'Kopfball', goal: '', actions: '', selfReflection: '', selfReflectionAt: '', coachReview: '', reviewDate: '', status: 'Offen', dueDate: '', createdAt: '2026-09-01' } as DevelopmentPlan]]]),
          absences: new Map([['p1', [{ id: 'a1', kind: 'absence' as const, label: 'Urlaub', detail: '', from: '2026-10-01', to: '2026-10-10' }]]]),
          measurements: new Map([['p2', [{ id: 'm1', date: '2026-09-01', height: 150, weight: 40 }]]]),
          opponents: [{ id: 'o1', name: 'SG Eppstein', formation: '4-4-2', style: 'Pressing', strengths: '', weaknesses: '', keyPlayers: '', setPieces: '', gamePlan: '', notes: '', updatedAt: '2026-10-01' } as Opponent],
        }),
      ),
    );

  it('Live → Angular: eine Sicherung der bisherigen App lässt sich vollständig einspielen', () => {
    const raw = liveBackup();
    expect(validateBackup(raw).ok).toBe(true);
    const ops = backupOperations(parseBackup(raw, TODAY));
    expect(ops.find((op) => op.path.join('/') === 'players/p1')!.data).toEqual(raw.players[0]);
    expect(ops.find((op) => op.path.join('/') === 'events/e1')!.data).toMatchObject({ id: 'e1', title: 'Spiel gegen Eppstein', goalsFor: 3, matchDuration: 70 });
    expect(ops.find((op) => op.path.join('/') === 'players/p1/measurements/m1')!.data).toMatchObject({ height: '151', weight: '40', playerId: 'p1' });
  });

  it('das Einspielen ist wiederholbar: gleiche Sicherung zweimal ergibt dieselben Dokumente', () => {
    const exported = angularExport();
    const first = backupOperations(parseBackup(exported, TODAY));
    const again = backupOperations(parseBackup(JSON.parse(JSON.stringify(exported)), TODAY));
    expect(again).toEqual(first);
    const summary = summarizeBackup(
      { ...noCurrent(), players: new Set(['p1', 'p2']), events: new Set(['e1']), opponents: new Set(['o1']), developmentPlans: new Map([['p1', new Set(['f1'])]]) },
      parseBackup(exported, TODAY),
    );
    expect(summary.players).toEqual({ created: 0, overwritten: 2 });
    expect(summary.plans).toEqual({ created: 0, overwritten: 1 });
  });

  it('Feldtests (SCRUM-263) gehen bei Sicherung und Einspielen nicht verloren und werden keine Größe/Gewicht-Messung', () => {
    const fieldTest = {
      id: 'ft1', date: '2026-10-01', sessionId: 's1', protocolId: 'sprint-10', protocolVersion: '1.0', unit: 's', method: 'light-gate', tester: 'Tom',
      surface: 'grass' as const, conditions: '', attempts: [{ n: 1, value: 1.9, valid: true }, { n: 2, value: null, valid: false }], recordedAt: '2026-10-01T18:00:00.000Z',
    };
    const exported = JSON.parse(
      JSON.stringify(
        buildExport({
          teamId: 'U14', now: new Date('2026-10-15T20:00:00Z'), players: [player('p1', 'Ali')], events: [], ratings: new Map(), plans: new Map(), absences: new Map(),
          measurements: new Map([['p1', [{ id: 'm1', date: '2026-09-01', height: 150, weight: 40 }]]]),
          fieldTests: new Map([['p1', [fieldTest]]]),
          opponents: [],
        }),
      ),
    );
    expect(exported.measurements.p1.map((doc: { id: string }) => doc.id)).toEqual(['m1', 'ft1']);
    const ops = backupOperations(parseBackup(exported, TODAY));
    expect(ops.find((op) => op.path.join('/') === 'players/p1/measurements/ft1')!.data).toEqual({ ...fieldTest, kind: 'fieldTest', playerId: 'p1' });
    expect(ops.find((op) => op.path.join('/') === 'players/p1/measurements/m1')!.data).toMatchObject({ height: '150', weight: '40' });
  });

  describe('Reife-Angaben, Anstrengung und Befinden (SCRUM-280)', () => {
    const exportWith = (consent: 'granted' | 'revoked' = 'granted', evidence = true) =>
      JSON.parse(
        JSON.stringify(
          buildExport({
            teamId: 'U14', now: new Date('2026-10-15T20:00:00Z'), players: [{ ...player('p1', 'Ali'), consentStatus: consent }], events: [], ratings: new Map(), plans: new Map(),
            absences: new Map(), measurements: new Map(), opponents: [],
            selfReports: new Map([['p1', [{ id: 'e1', data: { playerId: 'p1', eventId: 'e1', date: '2026-09-01', exertion: 5, by: 'player' } }]]]),
            wellness: new Map([['p1', [{ id: 'e1', data: { playerId: 'p1', eventId: 'e1', date: '2026-09-01', fatigue: 4, sleep: 4, soreness: 4, stress: 4, by: 'player' } }]]]),
            maturity: new Map([['p1', { sex: 'm' as const, parentsConsent: true, motherHeight: 170, fatherHeight: 182, motherHeightSource: 'measured' as const, fatherHeightSource: 'reported' as const, ...(evidence ? { parentsConsentDate: '2026-10-01', parentsConsentBy: 'a@b.de', parentsConsentByUid: 'u1' } : {}) }]]),
          }),
        ),
      );

    it('die Datei wird akzeptiert und enthält alle drei Abschnitte', () => {
      const exported = exportWith();
      expect(validateBackup(exported).ok).toBe(true);
      expect(Object.keys(exported.maturity)).toEqual(['p1']);
      expect(parseBackup(exported, TODAY).maturity['p1']).toMatchObject({ motherHeight: 170, motherHeightSource: 'measured', fatherHeightSource: 'reported' });
    });

    it('lehnt kaputte Abschnitte ab', () => {
      const base = { players: [{ id: 'p1', name: 'A' }], events: [] };
      for (const extra of [{ maturity: [] }, { maturity: { 'a/b': {} } }, { maturity: { p1: 'x' } }, { selfReports: { p1: [{ id: '../x' }] } }, { wellness: { p1: 'x' } }, { selfReports: { p1: [{}] } }]) {
        expect(validateBackup({ ...base, ...extra }).ok, JSON.stringify(extra)).toBe(false);
      }
    });

    it('spielt die Reife-Angaben samt Herkunft und Nachweis ein (Konto des einspielenden Trainers, wie bei der Einwilligung)', () => {
      const ops = backupOperations(parseBackup(exportWith(), TODAY), 'uid-trainer');
      const op = ops.find((entry) => entry.path.join('/') === 'players/p1/maturity/parents')!;
      expect(op.merge).toBe(false);
      expect(op.data).toMatchObject({ playerId: 'p1', sex: 'm', parentsConsent: true, motherHeight: 170, fatherHeight: 182, motherHeightSource: 'measured', fatherHeightSource: 'reported', parentsConsentDate: '2026-10-01', parentsConsentByUid: 'uid-trainer' });
    });

    it('behält einen bestehenden Nachweis unverändert (die Regeln verlangen das)', () => {
      const existing = new Map([['p1', { parentsConsent: true, parentsConsentDate: '2026-09-01', parentsConsentBy: 'x@y.de', parentsConsentByUid: 'alt' }]]);
      const op = backupOperations(parseBackup(exportWith(), TODAY), 'uid-trainer', { existingMaturity: existing }).find((entry) => entry.path.join('/') === 'players/p1/maturity/parents')!;
      expect(op.data).toMatchObject({ parentsConsentDate: '2026-09-01', parentsConsentBy: 'x@y.de', parentsConsentByUid: 'alt' });
    });

    it('ohne Nachweis in der Datei und ohne bestehenden Eintrag wird nichts erfunden, das steht in der Zusammenfassung', () => {
      const backup = parseBackup(exportWith('granted', false), TODAY);
      expect(backupOperations(backup, 'uid-trainer').some((entry) => entry.path.includes('maturity'))).toBe(false);
      const summary = summarizeBackup(noCurrent(), backup);
      expect(summary.maturity).toEqual({ restorable: 0, skipped: 1 });
      expect(summaryLines(summary).join('\n')).toContain('ohne Nachweis');
      // Mit bestehendem Eintrag (Häkchen schon gesetzt) geht es.
      const existing = new Map([['p1', { parentsConsent: true }]]);
      expect(backupOperations(backup, 'uid-trainer', { existingMaturity: existing }).some((entry) => entry.path.includes('maturity'))).toBe(true);
    });

    it('bei widerrufener Einwilligung kommen keine Größen der Eltern zurück (Regeln, SCRUM-252)', () => {
      const exported = exportWith('revoked');
      expect(exported.maturity.p1.motherHeight).toBe(170);
      const maturity = parseBackup(exported, TODAY).maturity['p1'];
      expect(maturity['motherHeight']).toBeNull();
      expect(maturity['fatherHeight']).toBeNull();
      expect(maturity['motherHeightSource']).toBeUndefined();
      expect(maturity['sex']).toBe('m');
    });

    it('Daten fremder Spieler (nicht in der Datei) werden verworfen', () => {
      const exported = exportWith();
      exported.maturity.pX = exported.maturity.p1;
      exported.selfReports.pX = exported.selfReports.p1;
      const backup = parseBackup(exported, TODAY);
      expect(Object.keys(backup.maturity)).toEqual(['p1']);
      expect(Object.keys(backup.selfReports)).toEqual(['p1']);
    });
  });
  describe('Anstrengung und Befinden zurückspielen (SCRUM-280, PO-Freigabe 07.12.2026)', () => {
    const NOW = new Date('2026-10-15T12:00:00Z');
    const AT = '2026-09-01T19:30:00.000Z';
    const withReports = (extra: Record<string, unknown> = {}) => {
      const raw: Record<string, unknown> = {
        ...liveBackup(),
        selfReports: {
          p1: [{ id: 'e1', playerId: 'p1', eventId: 'e1', date: '2026-09-01', exertion: 6, by: 'player', updatedAt: AT }],
          p2: [{ id: 'e1', playerId: 'p2', eventId: 'e1', date: '2026-09-01', exertion: 4, by: 'parent', updatedAt: AT }],
        },
        wellness: {
          p1: [{ id: 'e1', playerId: 'p1', eventId: 'e1', date: '2026-09-01', fatigue: 3, sleep: 5, soreness: null, stress: 6, complaint: 'pain', painArea: 'knee', by: 'player', updatedAt: AT }],
          p2: [{ id: 'e1', playerId: 'p2', eventId: 'e1', date: '2026-09-01', fatigue: 4, sleep: 4, soreness: 4, stress: 4, by: 'player', updatedAt: AT }],
        },
        ...extra,
      };
      // p2 ist in e1 ebenfalls anwesend (eingeschränkt).
      (raw['events'] as { id: string; ratings: Record<string, unknown> }[])[0].ratings['p2'] = { attendance: 'limited', grade: 3 };
      return raw;
    };
    const state = (over: Partial<ReportState> = {}): ReportState => ({ selfReports: new Map(), wellness: new Map(), revoked: new Set(), ...over });
    const reportOps = (raw: Record<string, unknown>, reports?: ReportState, uid: string | null = 'uid-trainer') =>
      backupOperations(parseBackup(raw, TODAY), uid, { reports, now: NOW }).filter((op) => op.path.includes('selfReports') || op.path.includes('wellness'));

    it('legt fehlende Angaben so an, wie der Spieler sie gespeichert hat – mit Vermerk, wer wiederhergestellt hat', () => {
      const ops = reportOps(withReports(), state());
      expect(ops.map((op) => op.path.join('/')).sort()).toEqual(['players/p1/selfReports/e1', 'players/p1/wellness/e1', 'players/p2/selfReports/e1']);
      const exertion = ops.find((op) => op.path.join('/') === 'players/p1/selfReports/e1')!;
      expect(exertion.merge).toBe(false);
      expect(exertion.alone).toBe(true);
      expect(exertion.data).toEqual({ playerId: 'p1', eventId: 'e1', date: '2026-09-01', exertion: 6, by: 'player', updatedAt: new Date(AT), restoredBy: 'uid-trainer', restoredAt: SERVER_TIME });
      // Alle Einzel-Vorgänge stehen am Ende (nach Spielern, Events und Bewertungen).
      const all = backupOperations(parseBackup(withReports(), TODAY), 'uid-trainer', { reports: state(), now: NOW });
      expect(all.slice(all.findIndex((op) => op.alone)).every((op) => op.alone || op.path[0] === 'opponents' || op.path[0] === 'meta')).toBe(true);
    });

    it('Befinden nur mit dokumentierter Einwilligung in der Datei und ohne Widerruf in der Datenbank', () => {
      // p2 hat in der Datei nur "offen": kein Befinden.
      const summary = summarizeBackup({ ...noCurrent(), reports: state() }, parseBackup(withReports(), TODAY));
      expect(summary.reports).toMatchObject({ selfReports: 2, wellness: 1, withoutConsent: 1 });
      // p1 hat inzwischen widerrufen: kein Befinden, die Anstrengung (kein Gesundheitsdatum) schon.
      const ops = reportOps(withReports(), state({ revoked: new Set(['p1']) }));
      expect(ops.some((op) => op.path.join('/') === 'players/p1/wellness/e1')).toBe(false);
      expect(ops.some((op) => op.path.join('/') === 'players/p1/selfReports/e1')).toBe(true);
      expect(summaryLines(summarizeBackup({ ...noCurrent(), reports: state({ revoked: new Set(['p1']) }) }, parseBackup(withReports(), TODAY))).join('\n')).toContain(
        'Befinden: 2 Angaben werden nicht eingespielt, weil keine dokumentierte Einwilligung vorliegt oder sie widerrufen ist',
      );
    });

    it('Beschwerden nur mit Zusatz-Einwilligung im Spieler der Datei', () => {
      const without = reportOps(withReports(), state()).find((op) => op.path.join('/') === 'players/p1/wellness/e1')!;
      expect(without.data['complaint']).toBeUndefined();
      expect(without.data['painArea']).toBeUndefined();
      expect(without.data).toMatchObject({ fatigue: 3, sleep: 5, soreness: null, stress: 6 });
      const raw = withReports();
      (raw['players'] as Record<string, unknown>[])[0]['complaintConsent'] = true;
      const withConsent = reportOps(raw, state()).find((op) => op.path.join('/') === 'players/p1/wellness/e1')!;
      expect(withConsent.data).toMatchObject({ complaint: 'pain', painArea: 'knee' });
    });

    it('bestehende Angaben bleiben unverändert (die Regeln lassen nur Anlegen zu)', () => {
      const current = state({ selfReports: new Map([['p1', new Set(['e1'])]]), wellness: new Map([['p1', new Set(['e1'])]]) });
      expect(reportOps(withReports(), current).map((op) => op.path.join('/'))).toEqual(['players/p2/selfReports/e1']);
      const lines = summaryLines(summarizeBackup({ ...noCurrent(), reports: current }, parseBackup(withReports(), TODAY))).join('\n');
      expect(lines).toContain('Anstrengung nach Terminen: 1 fehlende Angaben werden wiederhergestellt');
      expect(lines).toContain('Anstrengung/Befinden: 2 Angaben gibt es schon – sie bleiben unverändert');
    });

    it('nur zu einem Termin der Datei mit Teilnahme, passendem Datum, Rolle Spieler/Eltern und Zeitpunkt in der Frist', () => {
      const bad: Record<string, unknown>[] = [
        { eventId: 'e2', id: 'e2', date: '2026-09-02' }, // Termin ohne Bewertung des Spielers
        { id: 'gibtsnicht', eventId: 'gibtsnicht' }, // Termin nicht in der Datei
        { date: '2026-09-03' }, // Datum passt nicht zum Termin
        { by: 'trainer' },
        { updatedAt: '2026-09-05T10:00:00.000Z' }, // nach der Frist
        { updatedAt: undefined },
        { updatedAt: '2027-01-01T00:00:00.000Z' }, // in der Zukunft
        { exertion: 11 },
        { exertion: '5' },
      ];
      for (const change of bad) {
        const raw = withReports();
        raw['selfReports'] = { p1: [{ id: 'e1', playerId: 'p1', eventId: 'e1', date: '2026-09-01', exertion: 6, by: 'player', updatedAt: AT, ...change }] };
        raw['wellness'] = {};
        expect(reportOps(raw, state()), JSON.stringify(change)).toEqual([]);
        expect(summarizeBackup({ ...noCurrent(), reports: state() }, parseBackup(raw, TODAY)).reports.unmatched, JSON.stringify(change)).toBe(1);
      }
      // Abwesend laut Datei: die Regeln würden ablehnen.
      const absent = withReports();
      (absent['events'] as { ratings: Record<string, Record<string, unknown>> }[])[0].ratings['p1']['attendance'] = 'absent';
      expect(reportOps(absent, state()).some((op) => op.path[1] === 'p1')).toBe(false);
      // Ungültiger Befindenswert.
      const wrong = withReports();
      (wrong['wellness'] as Record<string, Record<string, unknown>[]>)['p1'][0]['sleep'] = 8;
      expect(reportOps(wrong, state()).some((op) => op.path.join('/') === 'players/p1/wellness/e1')).toBe(false);
    });

    it('ohne angemeldetes Konto wird nichts zurückgespielt (die Regeln verlangen den Vermerk)', () => {
      expect(reportOps(withReports(), state(), null)).toEqual([]);
    });
  });
});

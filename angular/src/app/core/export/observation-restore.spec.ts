import { describe, expect, it } from 'vitest';
import { type CurrentIds, backupOperations, parseBackup, summarizeBackup, summaryLines, validateBackup } from './backup-import';
import type { ObservationState } from './observation-restore';
import { SERVER_TIME } from '../ratings/player-view';

const TODAY = '2026-12-07';
const growth = { id: 'g1', playerId: 'p1', planId: 'd1', hintKey: 'k1', date: '2026-09-02', by: 'Tom', byUid: 'alt-uid', action: 'Pause', createdAt: '2026-09-02T10:00:00Z', fremd: 'x' };
const behavior = { id: 'b1', playerId: 'p1', framework: 'anker-1', criterionId: 'communication', value: 3, date: '2026-09-02', periodFrom: '2026-08-01', periodTo: '2026-09-01', opportunities: 6, eventId: 'e1', evidence: 'Beispiel', source: 'trainer', by: 'Tom', byUid: 'alt-uid', createdAt: '2026-09-02T10:00:00Z' };
const competence = { id: 'c1', playerId: 'p1', framework: 'raster-1', criterionId: 'tech.passing', value: 2, date: '2026-09-02', occasion: 'training', eventId: null, position: null, source: 'trainer', note: '', by: 'Tom', byUid: 'alt-uid', createdAt: '2026-09-02T10:00:00Z' };

const raw = (p1: Record<string, unknown> = {}) => ({
  players: [{ id: 'p1', name: 'Ali Adler', positions: ['ZM'], consentStatus: 'granted', consentDate: '2026-09-01', ...p1 }, { id: 'p2', name: 'Ben Berg', positions: ['IV'], consentStatus: 'granted', consentDate: '2026-09-01' }],
  events: [{ id: 'e1', type: 'Training', title: 'Dienstag', date: '2026-09-01', ratings: {} }],
  developmentPlans: { p1: [{ id: 'd1', focus: 'Kopfball' }], p2: [{ id: 'd2', focus: 'Pass' }] },
  growthReviews: { p1: [growth], p2: [{ ...growth, id: 'g2', playerId: 'p2', planId: 'd2' }] },
  behaviorObservations: { p1: [behavior] },
  competenceObservations: { p1: [competence] },
});
const noCurrent = (): CurrentIds => ({ players: new Set(), events: new Set(), opponents: new Set(), developmentPlans: new Map(), absences: new Map(), measurements: new Map() });
const empty = new Map<string, ReadonlySet<string>>();
const state = (over: Partial<ObservationState> = {}): ObservationState => ({ existing: { growthReviews: empty, behaviorObservations: empty, competenceObservations: empty }, plans: empty, events: new Map(), ...over });
const paths = (ops: ReturnType<typeof backupOperations>) => ops.filter((entry) => entry.alone).map((entry) => entry.path.join('/')).sort();
const ALL = ['players/p1/behaviorObservations/b1', 'players/p1/competenceObservations/c1', 'players/p1/growthReviews/g1', 'players/p2/growthReviews/g2'];

describe('Sicherung einspielen: Wachstums-Prüfungen und Beobachtungen (SCRUM-411)', () => {
  it('liest nur bekannte Felder ein und prüft die Form der Datei', () => {
    const file = parseBackup(raw(), TODAY);
    expect(file.growthReviews['p1'][0]).not.toHaveProperty('fremd');
    expect(file.behaviorObservations['p1']).toHaveLength(1);
    expect(validateBackup({ ...raw(), growthReviews: { p1: [{ planId: 'x' }] } }).ok).toBe(false);
    expect(validateBackup({ ...raw(), behaviorObservations: [] }).ok).toBe(false);
    expect(validateBackup({ ...raw(), competenceObservations: { 'a/b': [] } }).ok).toBe(false);
    expect(validateBackup(raw()).ok).toBe(true);
  });

  it('legt fehlende an: einzeln, mit dem Konto des Schreibenden, Inhalt und Name bleiben', () => {
    const ops = backupOperations(parseBackup(raw(), TODAY), 'uid-trainer', { observations: state() });
    expect(paths(ops)).toEqual(ALL);
    const g1 = ops.find((entry) => entry.path.join('/') === 'players/p1/growthReviews/g1')!;
    expect(g1.merge).toBe(false);
    expect(g1.data).toEqual({ playerId: 'p1', planId: 'd1', hintKey: 'k1', date: '2026-09-02', by: 'Tom', byUid: 'uid-trainer', action: 'Pause', createdAt: SERVER_TIME, originalCreatedAt: '2026-09-02T10:00:00Z' });
    expect(ops.find((entry) => entry.path.join('/') === 'players/p1/competenceObservations/c1')!.data).toMatchObject({ eventId: null, position: null, note: '', byUid: 'uid-trainer', by: 'Tom' });
    const summary = summarizeBackup({ ...noCurrent(), observations: state() }, parseBackup(raw(), TODAY));
    expect(summary.observations).toMatchObject({ growthReviews: 2, behaviorObservations: 1, competenceObservations: 1, kept: 0 });
    expect(summaryLines(summary).join('\n')).toContain('Wachstums-Prüfungen: 2 fehlende werden wiederhergestellt');
  });

  it('Wachstums-Prüfungen, wie die Regeln sie annehmen (SCRUM-397): kein Datum in der Zukunft, alter Zeitstempel-Aufbau wird Text', () => {
    const file = parseBackup(
      { ...raw(), growthReviews: { p1: [{ ...growth, date: '2026-12-08' }, { ...growth, id: 'g3', date: TODAY, createdAt: { seconds: 1788343200, nanoseconds: 0 } }] } },
      TODAY,
    );
    const ops = backupOperations(file, 'u', { observations: state() }).filter((entry) => entry.path[2] === 'growthReviews');
    expect(ops.map((entry) => entry.path[3])).toEqual(['g3']);
    expect(ops[0].data).toMatchObject({ createdAt: SERVER_TIME, originalCreatedAt: '2026-09-02T10:00:00.000Z' });
  });

  it('Beobachtungen: Zeitpunkt vom Server, der ursprüngliche bleibt – auch aus Dateien älterer App-Versionen (SCRUM-493)', () => {
    const file = parseBackup({ ...raw(), behaviorObservations: { p1: [behavior, { ...behavior, id: 'b2', createdAt: { seconds: 1788343200, nanoseconds: 0 } }] } }, TODAY);
    const data = (id: string) => backupOperations(file, 'u', { observations: state() }).find((entry) => entry.path[3] === id)!.data;
    expect(data('b1')).toMatchObject({ by: 'Tom', byUid: 'u', createdAt: SERVER_TIME, originalCreatedAt: '2026-09-02T10:00:00Z' });
    expect(data('b2')).toMatchObject({ createdAt: SERVER_TIME, originalCreatedAt: '2026-09-02T10:00:00.000Z' });
    expect(data('c1')).toMatchObject({ by: 'Tom', byUid: 'u', createdAt: SERVER_TIME, originalCreatedAt: '2026-09-02T10:00:00Z' });
  });

  it('ohne Konto wird nichts angelegt', () => {
    expect(paths(backupOperations(parseBackup(raw(), TODAY), null, { observations: state() }))).toEqual([]);
  });

  it('bestehende Einträge bleiben unverändert (die Regeln erlauben kein Ändern)', () => {
    const existing = new Map([['p1', new Set(['g1', 'b1'])]]);
    const observations = state({ existing: { growthReviews: existing, behaviorObservations: existing, competenceObservations: empty } });
    const file = parseBackup(raw(), TODAY);
    expect(paths(backupOperations(file, 'u', { observations }))).toEqual(['players/p1/competenceObservations/c1', 'players/p2/growthReviews/g2']);
    expect(summarizeBackup({ ...noCurrent(), observations }, file).observations.kept).toBe(2);
  });

  it('Widerruf wird respektiert: in der Datenbank wie in der Datei wird nichts angelegt (SCRUM-416)', () => {
    const file = parseBackup(raw(), TODAY);
    const revoked = { players: new Set(['p1']), strictHealth: false };
    expect(paths(backupOperations(file, 'u', { observations: state(), revoked }))).toEqual(['players/p2/growthReviews/g2']);
    const summary = summarizeBackup({ ...noCurrent(), observations: state(), revoked }, file);
    expect(summary.observations.withoutConsent).toBe(3);
    expect(summaryLines(summary).join('\n')).toContain('3 werden nicht eingespielt, weil die Einwilligung widerrufen ist');
    const inFile = parseBackup(raw({ consentStatus: 'revoked' }), TODAY);
    expect(paths(backupOperations(inFile, 'u', { observations: state() }))).toEqual(['players/p2/growthReviews/g2']);
  });

  it('fremde Vereine: Wachstums-Prüfungen nur mit dokumentierter Einwilligung', () => {
    const file = parseBackup(raw({ consentStatus: 'pending' }), TODAY);
    const revoked = { players: new Set<string>(), strictHealth: true };
    expect(paths(backupOperations(file, 'u', { observations: state(), revoked }))).toEqual(['players/p1/behaviorObservations/b1', 'players/p1/competenceObservations/c1', 'players/p2/growthReviews/g2']);
  });

  it('prüft wie die Regeln: fehlender Förderplan oder Termin, ungültige Werte', () => {
    const bad = {
      ...raw(),
      developmentPlans: {},
      growthReviews: { p1: [growth] },
      behaviorObservations: { p1: [behavior, { ...behavior, id: 'b2', eventId: 'gibt-es-nicht' }, { ...behavior, id: 'b3', value: 9 }, { ...behavior, id: 'b4', source: 'player' }] },
      competenceObservations: { p1: [competence, { ...competence, id: 'c2', value: 5 }, { ...competence, id: 'c3', criterionId: 'x' }] },
    };
    const file = parseBackup(bad, TODAY);
    expect(paths(backupOperations(file, 'u', { observations: state() }))).toEqual(['players/p1/behaviorObservations/b1', 'players/p1/competenceObservations/c1']);
    expect(paths(backupOperations(file, 'u', { observations: state({ plans: new Map([['p1', new Set(['d1'])]]) }) }))).toContain('players/p1/growthReviews/g1');
    const summary = summarizeBackup({ ...noCurrent(), observations: state() }, file);
    expect(summary.observations.unmatched).toBe(6);
    expect(summaryLines(summary).join('\n')).toContain('6 werden nicht eingespielt, weil Förderplan oder Termin fehlt');
  });

  it('Termin nur aus Datei oder Datenbank', () => {
    const file = parseBackup({ ...raw(), events: [] }, TODAY);
    expect(paths(backupOperations(file, 'u', { observations: state() }))).not.toContain('players/p1/behaviorObservations/b1');
    expect(paths(backupOperations(file, 'u', { observations: state({ events: new Map([['e1', '2026-09-01']]) }) }))).toContain('players/p1/behaviorObservations/b1');
  });

  it('Termin außerhalb des Zeitraums: Beobachtung ohne Termin statt abgelehntem Schreibvorgang (SCRUM-408)', () => {
    const b1 = (file: ReturnType<typeof parseBackup>, events: ReadonlyMap<string, string> = new Map()) =>
      backupOperations(file, 'u', { observations: state({ events }) }).find((entry) => entry.path.join('/') === 'players/p1/behaviorObservations/b1')!.data;
    const moved = (date: string) => ({ ...raw(), events: [{ id: 'e1', type: 'Training', title: 'Dienstag', date, ratings: {} }] });
    // Grenzen des Zeitraums 2026-08-01..2026-09-01 eingeschlossen.
    for (const date of ['2026-08-01', '2026-09-01']) expect(b1(parseBackup(moved(date), TODAY))['eventId']).toBe('e1');
    for (const date of ['2026-07-31', '2026-09-02']) {
      const file = parseBackup(moved(date), TODAY);
      expect(b1(file)).toMatchObject({ eventId: null, value: 3, evidence: 'Beispiel' });
      const summary = summarizeBackup({ ...noCurrent(), observations: state() }, file);
      expect(summary.observations).toMatchObject({ behaviorObservations: 1, unlinked: 1, unmatched: 0 });
      expect(summaryLines(summary).join('\n')).toContain('1 davon ohne Termin als Beleg');
    }
    // Termin nur in der Datenbank: dessen Datum gilt. Steht er auch in der Datei, gilt die Datei (sie wird vorher geschrieben).
    const withoutEvents = parseBackup({ ...raw(), events: [] }, TODAY);
    expect(b1(withoutEvents, new Map([['e1', '2026-10-01']]))['eventId']).toBeNull();
    expect(b1(withoutEvents, new Map([['e1', '2026-08-15']]))['eventId']).toBe('e1');
    expect(b1(parseBackup(raw(), TODAY), new Map([['e1', '2026-10-01']]))['eventId']).toBe('e1');
  });

  it('Kompetenzbeobachtung mit gelöschtem Termin: ohne Termin statt abgelehntem Schreibvorgang (SCRUM-492)', () => {
    const linked = { ...competence, eventId: 'e1' };
    const data = (file: ReturnType<typeof parseBackup>, events: ReadonlyMap<string, string> = new Map()) =>
      backupOperations(file, 'u', { observations: state({ events }) }).find((entry) => entry.path.join('/') === 'players/p1/competenceObservations/c1')!.data;
    const withEvent = { ...raw(), competenceObservations: { p1: [linked] } };
    // Termin in der Datei oder nur in der Datenbank: Bezug bleibt, auch mit abweichendem Tag (die Regeln prüfen nur die Existenz).
    expect(data(parseBackup(withEvent, TODAY))['eventId']).toBe('e1');
    expect(data(parseBackup({ ...withEvent, events: [] }, TODAY), new Map([['e1', '2026-10-01']]))['eventId']).toBe('e1');
    // Weder noch: Bezug entfällt, der Rest bleibt.
    const file = parseBackup({ ...withEvent, events: [] }, TODAY);
    expect(data(file)).toMatchObject({ eventId: null, value: 2, criterionId: 'tech.passing', by: 'Tom' });
    const summary = summarizeBackup({ ...noCurrent(), observations: state() }, file);
    expect(summary.observations).toMatchObject({ competenceObservations: 1, unlinkedCompetence: 1 });
    expect(summaryLines(summary).join('\n')).toContain('Kompetenzbeobachtungen: 1 davon ohne Termin, weil es den Termin nicht mehr gibt');
    // Ohne Termin in der Datei: kein Hinweis.
    expect(summarizeBackup({ ...noCurrent(), observations: state() }, parseBackup(raw(), TODAY)).observations.unlinkedCompetence).toBe(0);
  });
});

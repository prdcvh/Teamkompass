import { type CurrentIds, backupOperations, parseBackup, summarizeBackup, summaryLines, validateBackup } from './backup-import';
import { skippedReportsText } from './skipped-reports';

const TODAY = '2026-10-15';
const AT = '2026-09-01T19:30:00.000Z';
const noCurrent = (): CurrentIds => ({
  players: new Set(), events: new Set(), opponents: new Set(), developmentPlans: new Map(), absences: new Map(), measurements: new Map(),
});

/** Eine Sicherung, deren Anstrengung und Befinden bis SCRUM-417 zurückgespielt worden wären (Teilnahme, Frist, Einwilligung passen). */
const withReports = (extra: Record<string, unknown> = {}): Record<string, unknown> => ({
  players: [
    { id: 'p1', name: 'Ali Adler', consentStatus: 'granted', consentDate: '2026-09-01', complaintConsent: true },
    { id: 'p2', name: 'Ben Berg', consentStatus: 'pending' },
  ],
  events: [{ id: 'e1', type: 'Spiel', title: 'Spiel', date: '2026-09-01', ratings: { p1: { attendance: 'present', grade: 2 }, p2: { attendance: 'limited', grade: 3 } } }],
  developmentPlans: { p1: [{ id: 'd1', focus: 'Kopfball' }] },
  opponents: [{ id: 'o1', name: 'SG Eppstein' }],
  lineup: { assignments: { TW: ['p2'] } },
  growthReviews: { p1: [{ id: 'g1', playerId: 'p1', planId: 'd1', hintKey: 'k1', date: '2026-09-02', by: 'Tom', byUid: 'alt', action: 'Pause', createdAt: '2026-09-02T10:00:00Z' }] },
  selfReports: {
    p1: [{ id: 'e1', playerId: 'p1', eventId: 'e1', date: '2026-09-01', exertion: 6, by: 'player', updatedAt: AT }],
    p2: [{ id: 'e1', playerId: 'p2', eventId: 'e1', date: '2026-09-01', exertion: 4, by: 'parent', updatedAt: AT }],
  },
  wellness: { p1: [{ id: 'e1', playerId: 'p1', eventId: 'e1', date: '2026-09-01', fatigue: 3, sleep: 5, soreness: null, stress: 6, complaint: 'pain', painArea: 'knee', by: 'player', updatedAt: AT }] },
  ...extra,
});

describe('Anstrengung und Befinden werden nicht zurückgespielt (SCRUM-417, PO-Entscheidung 22.12.2026)', () => {
  it('schreibt keine einzige dieser Angaben, alles andere aus der Datei weiterhin vollständig', () => {
    const file = withReports();
    expect(validateBackup(file).ok).toBe(true);
    const paths = (raw: Record<string, unknown>) => backupOperations(parseBackup(raw, TODAY), 'uid-trainer').map((op) => op.path.join('/'));
    expect(paths(file).filter((path) => /selfReports|wellness/.test(path))).toEqual([]);
    expect(paths(file)).toEqual([
      'players/p1', 'players/p2',
      'events/e1', 'events/e1/ratings/p1', 'events/e1/ratingValues/p1', 'events/e1/ratingGrades/p1', 'events/e1/ratings/p2', 'events/e1/ratingValues/p2', 'events/e1/ratingGrades/p2',
      'players/p1/developmentPlans/d1', 'players/p1/growthReviews/g1', 'opponents/o1', 'meta/lineup',
    ]);
    // Gegenprobe: dieselbe Datei ohne diese Angaben ergibt dieselbe Schreibliste.
    expect(paths(withReports({ selfReports: undefined, wellness: undefined }))).toEqual(paths(file));
  });

  it('nennt vor und nach dem Einspielen, wie viele Angaben der Datei das betrifft', () => {
    const backup = parseBackup(withReports(), TODAY);
    expect(skippedReportsText(backup)).toBe(
      'Anstrengung und Befinden werden nicht zurückgeholt: Die Datei enthält dazu 3 Angaben (Anstrengung: 2, Befinden: 1). ' +
        'Grund: Die App kann nicht prüfen, ob diese Werte echt sind. Angaben, die schon in der App stehen, bleiben unverändert.',
    );
    expect(skippedReportsText(backup, true)).toBe('Anstrengung und Befinden wurden nicht zurückgeholt: 3 Angaben (Anstrengung: 2, Befinden: 1) aus der Datei.');
    // Die Aufzählung „Datei enthält“ verspricht nichts mehr zu diesen Angaben.
    expect(summaryLines(summarizeBackup(noCurrent(), backup)).join('\n')).not.toMatch(/Anstrengung|Befinden/);
  });

  it('eine einzelne Angabe steht in der Einzahl', () => {
    const backup = parseBackup(withReports({ selfReports: undefined }), TODAY);
    expect(skippedReportsText(backup)).toContain('Die Datei enthält dazu 1 Angabe (Anstrengung: 0, Befinden: 1).');
  });

  it('kein Hinweis, wenn die Datei keine solchen Angaben enthält (auch ältere Sicherungen ohne diese Abschnitte)', () => {
    for (const extra of [{ selfReports: undefined, wellness: undefined }, { selfReports: {}, wellness: {} }, { selfReports: { p1: [] }, wellness: {} }]) {
      const file = withReports(extra);
      expect(validateBackup(file).ok).toBe(true);
      const backup = parseBackup(file, TODAY);
      expect(skippedReportsText(backup)).toBe('');
      expect(skippedReportsText(backup, true)).toBe('');
    }
  });
});

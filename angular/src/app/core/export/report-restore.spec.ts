import { SERVER_TIME } from '../ratings/player-view';
import { type CurrentIds, backupOperations, parseBackup, summarizeBackup, summaryLines } from './backup-import';
import { type ReportState, readReportState } from './report-restore';
import type { Player } from '../player/player';

const TODAY = '2026-10-15';
const noCurrent = (): CurrentIds => ({
  players: new Set(), events: new Set(), opponents: new Set(), developmentPlans: new Map(), absences: new Map(), measurements: new Map(),
});

describe('Anstrengung und Befinden zurückspielen (SCRUM-280, PO-Freigabe 07.12.2026)', () => {
  const NOW = new Date('2026-10-15T12:00:00Z');
  const AT = '2026-09-01T19:30:00.000Z';
  const withReports = (extra: Record<string, unknown> = {}) => {
    const raw: Record<string, unknown> = {
      players: [
        { id: 'p1', name: 'Ali Adler', consentStatus: 'granted', consentDate: '2026-09-01' },
        { id: 'p2', name: 'Ben Berg', consentStatus: 'pending' },
      ],
      events: [
        { id: 'e1', type: 'Spiel', title: 'Spiel', date: '2026-09-01', ratings: { p1: { attendance: 'present', grade: 2 } } },
        { id: 'e2', type: 'Training', title: 'Dienstag', date: '2026-09-02', ratings: {} },
      ],
      opponents: [{ id: 'o1', name: 'SG Eppstein' }],
      lineup: { assignments: { TW: ['p2'] } },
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

  it('liest bestehende Angaben nur für Spieler mit Angaben in der Datei und nennt Widerrufe im Kader', async () => {
    const calls: string[] = [];
    const api = {
      readSelfReports: async (playerId: string, kind: 'selfReports' | 'wellness') => {
        calls.push(`${playerId}/${kind}`);
        return kind === 'selfReports' ? [{ id: 'e1', data: {} }] : [];
      },
    };
    const players = [{ id: 'p1', consentStatus: 'granted' }, { id: 'p3', consentStatus: 'revoked' }] as unknown as Player[];
    const result = await readReportState(api, parseBackup(withReports({ wellness: {} }), TODAY), players);
    expect(calls.sort()).toEqual(['p1/selfReports', 'p2/selfReports']);
    expect([...result.selfReports.get('p1')!]).toEqual(['e1']);
    expect([...result.revoked]).toEqual(['p3']);
  });
});

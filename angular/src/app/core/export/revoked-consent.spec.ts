import { type CurrentIds, backupOperations, parseBackup, summarizeBackup, summaryLines } from './backup-import';
import { readRevokedConsent } from './revoked-consent';

const TODAY = '2026-10-15';

/** Eine Sicherung: p1 mit dokumentierter Einwilligung, Verletzung, Gesundheitsdaten und Reife-Angaben; p2 offen. */
const raw = (p1: Record<string, unknown> = {}) => ({
  players: [
    { id: 'p1', name: 'Ali Adler', positions: ['ZM'], number: 8, status: 'Verletzt', injuryUntil: '2026-11-01', injuredSince: '2026-10-01', consentStatus: 'granted', consentDate: '2026-09-01', ...p1 },
    { id: 'p2', name: 'Ben Berg', positions: ['IV'], number: 4, status: 'Fit', consentStatus: 'pending', consentDate: '' },
  ],
  events: [{ id: 'e1', type: 'Training', title: 'Dienstag', date: '2026-09-01', ratings: { p1: { attendance: 'present' } } }],
  developmentPlans: { p1: [{ id: 'd1', focus: 'Kopfball' }] },
  absences: { p1: [{ id: 'a1', kind: 'injury', label: 'Verletzung', detail: 'Knie', from: '2026-09-20', to: '' }] },
  measurements: { p1: [{ id: 'm1', date: '2026-09-01', height: '151', weight: '40' }] },
  maturity: {
    p1: { sex: 'm', parentsConsent: true, motherHeight: 170, fatherHeight: 182, motherHeightSource: 'measured', fatherHeightSource: 'reported', parentsConsentDate: '2026-10-01', updatedAt: '2026-10-02T08:00:00.000Z' },
  },
});
const noCurrent = (): CurrentIds => ({ players: new Set(), events: new Set(), opponents: new Set(), developmentPlans: new Map(), absences: new Map(), measurements: new Map() });
const own = (players: string[]) => ({ players: new Set(players), strictHealth: false });
const op = (ops: ReturnType<typeof backupOperations>, path: string) => ops.find((entry) => entry.path.join('/') === path);
const PARENT_HEIGHTS = ['motherHeight', 'fatherHeight', 'motherHeightSource', 'fatherHeightSource'];

describe('Sicherung einspielen: Widerruf in der Datenbank bleibt bestehen (SCRUM-416)', () => {
  it('ein Widerruf in der Datenbank bleibt bestehen, auch wenn die Datei „dokumentiert“ enthält', () => {
    const file = parseBackup(raw({ complaintConsent: true, complaintConsentDate: '2026-09-01', consentBy: 'alt@example.org' }), TODAY);
    const revoked = own(['p1']);
    const ops = backupOperations(file, 'uid-trainer', { revoked });
    const p1 = op(ops, 'players/p1')!;
    // Zusammenführen ohne Einwilligungsfelder: Status, Datum, wer eingetragen hat und Zusatz bleiben wie in der Datenbank.
    expect(p1.merge).toBe(true);
    for (const key of ['consentStatus', 'consentDate', 'consentBy', 'consentByUid', 'complaintConsent', 'complaintConsentDate']) expect(p1.data).not.toHaveProperty(key);
    expect(p1.data['name']).toBe('Ali Adler');
    // Auch in eigenen Teams keine Gesundheitsdaten aus der Datei: die Regeln lehnen sie ab (SCRUM-578). Rest unverändert.
    for (const key of ['status', 'injuryUntil', 'injuredSince']) expect(p1.data).not.toHaveProperty(key);
    expect(op(ops, 'players/p1/absences/a1')).toBeUndefined();
    expect(op(ops, 'players/p1/measurements/m1')).toBeUndefined();
    expect(op(ops, 'players/p1/developmentPlans/d1')).toBeTruthy();
    expect(op(ops, 'players/p2')!.data).toMatchObject({ consentStatus: 'pending', status: 'Fit' });
    // Ohne Widerruf in der Datenbank: wie bisher.
    expect(op(backupOperations(file, 'uid-trainer'), 'players/p1')!.data['consentStatus']).toBe('granted');

    const summary = summarizeBackup({ ...noCurrent(), players: new Set(['p1', 'p2']), revoked }, file);
    expect(summary.revoked.revokedKept).toEqual(['Ali Adler']);
    expect(summaryLines(summary)).toContain('Einwilligung widerrufen – bleibt widerrufen: Ali Adler');
    expect(summary.revoked.healthSkipped).toBe(2);
    expect(summary.revoked.statusSkipped).toEqual(['Ali Adler']);
    expect(summaryLines(summary)).toContain('Abwesenheiten und Messungen von Spielern mit widerrufener Einwilligung: 2 werden nicht eingespielt');
    expect(summaryLines(summary)).toContain('Status und „verletzt bis/seit“ bei widerrufener Einwilligung werden nicht eingespielt: Ali Adler');
    // Steht auch in der Datei „widerrufen“, ändert sich nichts – kein Hinweis nötig, die Felder bleiben trotzdem unberührt.
    const alsoRevoked = parseBackup(raw({ consentStatus: 'revoked' }), TODAY);
    expect(summarizeBackup({ ...noCurrent(), revoked }, alsoRevoked).revoked.revokedKept).toEqual([]);
    expect(op(backupOperations(alsoRevoked, 'uid-trainer', { revoked }), 'players/p1')!.data).not.toHaveProperty('consentStatus');
  });

  it('auch ein Widerruf, der nur in der Datei steht, bricht das Einspielen nicht ab: Gesundheitsdaten bleiben weg (SCRUM-578)', () => {
    const file = parseBackup(raw({ consentStatus: 'revoked' }), TODAY);
    const ops = backupOperations(file, 'uid-trainer');
    const p1 = op(ops, 'players/p1')!.data;
    expect(p1['consentStatus']).toBe('revoked');
    for (const key of ['status', 'injuryUntil', 'injuredSince']) expect(p1).not.toHaveProperty(key);
    expect(op(ops, 'players/p1/absences/a1')).toBeUndefined();
    expect(op(ops, 'players/p1/measurements/m1')).toBeUndefined();
    for (const key of PARENT_HEIGHTS) expect(op(ops, 'players/p1/maturity/parents')!.data[key] ?? null).toBeNull();
    expect(summarizeBackup(noCurrent(), file).revoked.healthSkipped).toBe(2);
  });

  it('fremde Vereine – Gesundheitsdaten eines Spielers mit Widerruf werden nicht eingespielt', () => {
    const revoked = { players: new Set(['p1']), strictHealth: true };
    const file = parseBackup(raw(), TODAY);
    const ops = backupOperations(file, 'uid-trainer', { revoked });
    const paths = ops.map((entry) => entry.path.join('/'));
    expect(paths).not.toContain('players/p1/absences/a1');
    expect(paths).not.toContain('players/p1/measurements/m1');
    expect(paths).toContain('players/p1/developmentPlans/d1');
    for (const key of ['status', 'injuryUntil', 'injuredSince', 'consentStatus']) expect(op(ops, 'players/p1')!.data).not.toHaveProperty(key);
    const summary = summarizeBackup({ ...noCurrent(), revoked }, file);
    expect(summary.absences).toEqual({ created: 0, overwritten: 0 });
    expect(summary.revoked.healthSkipped).toBe(2);
    expect(summaryLines(summary)).toContain('Abwesenheiten und Messungen von Spielern mit widerrufener Einwilligung: 2 werden nicht eingespielt');
  });

  it('eine zurückgenommene Zusatz-Einwilligung (Schmerzen/Krankheit) bleibt zurückgenommen', () => {
    const file = parseBackup(raw({ complaintConsent: true, complaintConsentDate: '2026-09-01' }), TODAY);
    const revoked = { players: new Set<string>(), strictHealth: false, complaintWithdrawn: new Set(['p1']) };
    const p1 = op(backupOperations(file, 'uid-trainer', { revoked }), 'players/p1')!.data;
    expect(p1).not.toHaveProperty('complaintConsent');
    expect(p1).not.toHaveProperty('complaintConsentDate');
    expect(p1['consentStatus']).toBe('granted');
    expect(summaryLines(summarizeBackup({ ...noCurrent(), revoked }, file))).toContain('Zusatz-Einwilligung (Schmerzen/Krankheit) zurückgenommen – bleibt zurückgenommen: Ali Adler');
  });

  it('mit SCRUM-280: Reife-Angaben ohne Größen der Eltern, Häkchen und Nachweis gültig', () => {
    // Die Datei sagt „dokumentiert“ und enthält Größen der Eltern; in der Datenbank ist die Einwilligung widerrufen.
    const file = parseBackup(raw(), TODAY);
    expect(file.maturity['p1']['motherHeight']).toBe(170);
    const revoked = own(['p1']);
    // Ohne Widerruf in der Datenbank: Größen wie bisher (Gegenprobe).
    const before = backupOperations(file, 'uid-trainer');
    expect(op(before, 'players/p1/maturity/parents')!.data['motherHeight']).toBe(170);

    const ops = backupOperations(file, 'uid-trainer', { revoked });
    const maturity = op(ops, 'players/p1/maturity/parents')!.data;
    // Wie die Regeln nach dem Schreiben verlangen (revokedAfterWrite → noParentHeights): Größen und Herkunft leer.
    for (const key of PARENT_HEIGHTS) expect(maturity[key] ?? null).toBeNull();
    // Geschlecht und Häkchen bleiben, der Nachweis wie sonst mit dem Konto des einspielenden Trainers (parentsConsentRecordOk).
    expect(maturity).toMatchObject({ playerId: 'p1', sex: 'm', parentsConsent: true, parentsConsentDate: '2026-10-01', parentsConsentByUid: 'uid-trainer' });

    const summary = summarizeBackup({ ...noCurrent(), revoked }, file);
    expect(summary.maturity).toEqual({ restorable: 1, skipped: 0 });
    expect(summaryLines(summary)).toContain('Reife-Angaben von Spielern mit widerrufener Einwilligung: 1 Spieler ohne Größen der Eltern');
  });

  it('mit SCRUM-280, fremder Verein: Reife-Angaben bleiben ganz weg', () => {
    const file = parseBackup(raw(), TODAY);
    const revoked = { players: new Set(['p1']), strictHealth: true };
    expect(backupOperations(file, 'uid-trainer', { revoked }).some((entry) => entry.path.includes('maturity'))).toBe(false);
    const summary = summarizeBackup({ ...noCurrent(), revoked }, file);
    expect(summary.maturity).toEqual({ restorable: 0, skipped: 0 });
    expect(summaryLines(summary)).toContain('Reife-Angaben von Spielern mit widerrufener Einwilligung: 1 Spieler werden nicht eingespielt');
  });

  it('mit SCRUM-280: ohne übrige Reife-Angaben (kein Geschlecht, kein Häkchen) wird für den Spieler nichts geschrieben', () => {
    const file = parseBackup({ ...raw({ consentStatus: 'granted' }), maturity: { p1: { sex: '', parentsConsent: false } } }, TODAY);
    expect(file.maturity['p1']).toBeUndefined();
    const withHeightsOnly = { ...parseBackup(raw(), TODAY), maturity: { p1: { playerId: 'p1', sex: '', parentsConsent: false, motherHeight: 170, fatherHeight: null, updatedAt: '' } } };
    expect(backupOperations(withHeightsOnly, 'uid-trainer', { revoked: own(['p1']) }).some((entry) => entry.path.includes('maturity'))).toBe(false);
  });

  it('liest die Widerrufe frisch aus allen Spielerdokumenten des Teams', async () => {
    const api = {
      readPlayers: async () => [
        { id: 'p1', data: { consentStatus: 'revoked' } },
        { id: 'p2', data: { consentStatus: 'granted', complaintConsent: false } },
        { id: 'p3', data: { consentStatus: 'granted', complaintConsent: true } },
      ],
    };
    const result = await readRevokedConsent(api, 'U14');
    expect([...result.players]).toEqual(['p1']);
    expect([...result.complaintWithdrawn!]).toEqual(['p2']);
    expect(result.strictHealth).toBe(false);
  });
});

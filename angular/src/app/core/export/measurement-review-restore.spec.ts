import { describe, expect, it } from 'vitest';
import { SERVER_TIME } from '../ratings/player-view';
import { FakePlayerRecordsApi } from '../testing/fake-player-records.api';
import { backupOperations, parseBackup } from './backup-import';
import { readStoredReviews } from './measurement-review-restore';

const review = { at: '2026-10-02T10:00:00.000Z', by: 'Tom', byUid: 'alt-uid', reason: 'Nachgemessen' };
const measurement = { id: 'm1', date: '2026-10-01', height: '149', weight: '', quality: 'flagged', flags: ['height-drop'] };
const file = (entry: Record<string, unknown> = { ...measurement, review }) =>
  parseBackup({ players: [{ id: 'p1', name: 'Ali' }, { id: 'p2', name: 'Ben' }], events: [], measurements: { p1: [entry], p2: [measurement] } }, '2026-12-07');
const written = (stored?: unknown, uid: string | null = 'uid-trainer') =>
  backupOperations(file(), uid, { storedReviews: new Map([['p1', new Map([['m1', stored]])]]) }).find((entry) => entry.path[3] === 'm1' && entry.path[1] === 'p1')!.data['review'];

describe('Sicherung einspielen: Bestätigung „Messung stimmt“ (SCRUM-493)', () => {
  it('fehlende: eigenes Konto und Server-Zeit, Name, Grund und ursprünglicher Zeitpunkt bleiben', () => {
    expect(written()).toEqual({ at: SERVER_TIME, originalAt: review.at, by: 'Tom', byUid: 'uid-trainer', reason: 'Nachgemessen' });
  });

  it('dieselbe Bestätigung in der Datenbank bleibt unverändert – als Zeitstempel, alter Text oder schon wiederhergestellt', () => {
    const server = { toDate: () => new Date(review.at) };
    for (const stored of [{ ...review, at: server }, review, { ...review, byUid: 'x', at: { toDate: () => new Date() }, originalAt: review.at }]) expect(written(stored)).toBe(stored);
  });

  it('andere Bestätigung in der Datenbank: die aus der Datei ersetzt sie gekennzeichnet', () => {
    expect(written({ ...review, by: 'Eva' })).toMatchObject({ at: SERVER_TIME, originalAt: review.at, by: 'Tom' });
  });

  it('Messung ohne Bestätigung bleibt ohne', () => {
    const ops = backupOperations(file(measurement), 'uid-trainer', {});
    expect(ops.filter((entry) => entry.path[2] === 'measurements').every((entry) => !('review' in entry.data))).toBe(true);
  });

  it('liest gespeicherte Bestätigungen nur für Spieler, zu denen die Datei welche enthält', async () => {
    const api = new FakePlayerRecordsApi();
    api.playerRecords.set('p1/measurements', new Map<string, Record<string, unknown>>([['m1', { ...measurement, review }], ['m2', measurement]]));
    const stored = await readStoredReviews(api, file());
    expect([...stored.keys()]).toEqual(['p1']);
    expect([...stored.get('p1')!]).toEqual([['m1', review]]);
  });
});

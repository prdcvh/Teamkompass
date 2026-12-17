import { SERVER_TIME } from '../ratings/player-view';
import type { Player } from '../player/player';
import { playerFromDoc } from '../player/player';
import { backupOperations, parseBackup, summarizeBackup, summaryLines, validateBackup } from './backup-import';
import { buildExport } from './export';
import { planExtraSessions, restoredExtraSessionId } from './extra-session-restore';

/** Einheiten außerhalb des Teams (SCRUM-274) in Export und Datensicherung. */
describe('Datensicherung: Einheiten außerhalb des Teams (SCRUM-274)', () => {
  const TODAY = '2026-12-16';
  const stamp = new Date('2026-12-14T20:00:00Z');
  const session = (extra: Record<string, unknown> = {}) => ({
    playerId: 'p1', date: '2026-12-14', kind: 'match', minutes: 60, exertion: 8, setting: 'selection',
    originTeamId: null, originEventId: null, by: 'player', byUid: 'u1', createdAt: stamp, updatedAt: stamp, ...extra,
  });
  const players: Player[] = [
    playerFromDoc('p1', { name: 'Ali', number: 8, birthdate: '2012-03-12', consentStatus: 'granted' }),
    playerFromDoc('p2', { name: 'Ben', number: 4, birthdate: '2012-11-06', consentStatus: 'revoked' }),
  ];
  const exported = () =>
    JSON.parse(
      JSON.stringify(
        buildExport({
          teamId: 'U14', now: new Date('2026-12-16T10:00:00Z'), players, events: [], ratings: new Map(), plans: new Map(), absences: new Map(), measurements: new Map(), opponents: [],
          extraSessions: new Map([
            ['p1', [{ id: 'x1', data: session() }, { id: 'U19__g7', data: session({ setting: 'second-team', minutes: 75, exertion: 7, originTeamId: 'U19', originEventId: 'g7' }) }]],
            ['p2', [{ id: 'y1', data: session({ playerId: 'p2' }) }]],
          ]),
        }),
      ),
    ) as Record<string, unknown>;

  it('der Export enthält die Einheiten mit allen Feldern – ohne Spieler mit widerrufener Einwilligung', () => {
    const data = exported();
    const extra = data['extraSessions'] as Record<string, Record<string, unknown>[]>;
    expect(Object.keys(extra)).toEqual(['p1']);
    expect(extra['p1'][0]).toEqual({
      id: 'x1', playerId: 'p1', date: '2026-12-14', kind: 'match', minutes: 60, exertion: 8, setting: 'selection',
      originTeamId: null, originEventId: null, by: 'player', byUid: 'u1', createdAt: '2026-12-14T20:00:00.000Z', updatedAt: '2026-12-14T20:00:00.000Z',
    });
    expect(validateBackup(data)).toEqual({ ok: true });
  });

  it('Einspielen: fehlende Einheiten werden angelegt – als Einträge des Trainerteams, Zeitpunkte vom Server, einzeln und zuletzt', () => {
    const backup = parseBackup(exported(), TODAY);
    const ops = backupOperations(backup, 'coach', { now: new Date(`${TODAY}T12:00:00`) }).filter((op) => op.path[2] === 'extraSessions');
    expect(ops.map((op) => op.path.join('/'))).toEqual(['players/p1/extraSessions/x1', 'players/p1/extraSessions/U19--g7']);
    expect(ops[0]).toEqual({
      path: ['players', 'p1', 'extraSessions', 'x1'],
      data: { playerId: 'p1', date: '2026-12-14', kind: 'match', minutes: 60, exertion: 8, setting: 'selection', originTeamId: null, originEventId: null, by: 'trainer', byUid: 'coach', createdAt: SERVER_TIME, updatedAt: SERVER_TIME },
      merge: false,
      alone: true,
    });
  });

  it('übernommene Einheiten (Ursprung anderes Team) kommen ohne Ursprung und ohne „__“ in der ID zurück – die Belastung bleibt', () => {
    expect(restoredExtraSessionId('U19__g7')).toBe('U19--g7');
    const backup = parseBackup(exported(), TODAY);
    const plan = planExtraSessions(backup, undefined, undefined, 'coach', TODAY);
    const restored = plan.docs.find((doc) => doc.id === 'U19--g7')!;
    expect(restored.data).toMatchObject({ originTeamId: null, originEventId: null, minutes: 75, exertion: 7, setting: 'second-team' });
    expect(plan.withoutOrigin).toBe(1);
    expect(summaryLines(summarizeBackup({ players: new Set(), events: new Set(), opponents: new Set(), developmentPlans: new Map(), absences: new Map(), measurements: new Map() }, backup, TODAY)).join('\n')).toContain(
      'Einheiten außerhalb des Teams: 1 davon stammten aus einem anderen Team',
    );
  });

  it('bestehende Einträge bleiben unverändert (auch die ursprüngliche übernommene Einheit)', () => {
    const backup = parseBackup(exported(), TODAY);
    const plan = planExtraSessions(backup, { existing: new Map([['p1', new Set(['x1', 'U19__g7'])]]) }, undefined, 'coach', TODAY);
    expect(plan.docs).toEqual([]);
    expect(plan.kept).toBe(2);
  });

  it('Einwilligung: in der Datenbank widerrufen oder (fremder Verein) nicht dokumentiert – nichts anlegen', () => {
    const backup = parseBackup(exported(), TODAY);
    expect(planExtraSessions(backup, undefined, { players: new Set(['p1']), strictHealth: false }, 'coach', TODAY)).toMatchObject({ docs: [], withoutConsent: 2 });
    const pending = parseBackup({ ...exported(), players: [{ id: 'p1', name: 'Ali', consentStatus: 'pending' }] }, TODAY);
    expect(planExtraSessions(pending, undefined, { players: new Set(), strictHealth: true }, 'coach', TODAY)).toMatchObject({ docs: [], withoutConsent: 2 });
    expect(planExtraSessions(pending, undefined, { players: new Set(), strictHealth: false }, 'coach', TODAY).docs).toHaveLength(2);
  });

  it('ungültige Angaben oder Datum in der Zukunft werden nicht eingespielt; ungültiger Abschnitt lehnt die Datei ab', () => {
    const data = exported();
    const extra = data['extraSessions'] as Record<string, Record<string, unknown>[]>;
    extra['p1'] = [{ ...extra['p1'][0], minutes: 999 }, { ...extra['p1'][0], id: 'x9', date: '2026-12-20' }];
    expect(planExtraSessions(parseBackup(data, TODAY), undefined, undefined, 'coach', TODAY)).toMatchObject({ docs: [], unmatched: 2 });
    expect(validateBackup({ ...data, extraSessions: { p1: [{ id: '../x' }] } })).toEqual({ ok: false, error: 'Die Datei enthält ungültige Einheiten außerhalb des Teams.' });
  });

  it('ohne Konto (uid) wird nichts geschrieben', () => {
    expect(backupOperations(parseBackup(exported(), TODAY), null).some((op) => op.path[2] === 'extraSessions')).toBe(false);
  });
});

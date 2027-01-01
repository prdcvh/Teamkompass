import { describe, expect, it } from 'vitest';
import { BACKUP_COVERAGE } from './backup-coverage';
import { backupOperations, overwriteCount, parseBackup, summarizeBackup, summaryLines, validateBackup } from './backup-import';
import { buildExport } from './export';
import { type TeamContentDocs, teamContentLines, teamContentOperations, teamContentSummary } from './team-content';
import { SERVER_TIME } from '../ratings/player-view';
import type { Player } from '../player/player';

const player = (id: string, name: string, consentStatus: Player['consentStatus'] = 'granted'): Player => ({
  id, name, positions: ['ST'], number: 9, birthdate: '2012-02-05', status: 'Fit', injuryUntil: '', injuredSince: '', consentStatus, consentDate: '',
});

const entry = (title: string, extra: Record<string, unknown> = {}) => ({ type: 'link', title, url: 'https://example.org/a', description: 'Text', category: 'Technik', ...extra });
const path = { title: 'Flügel', position: 'ST', ageGroup: 'U14', levels: [{ id: 'l1', title: 'Flanke', unit: 'Üben', minutes: 4, url: null, homeTask: 'Wand' }] };
const puzzle = { title: 'Ecke', question: 'Wohin?', media: 'image', mediaUrl: 'https://example.org/e.png', videoStart: null, answers: ['A', 'B'], level: 2 };

const docs: TeamContentDocs = {
  settings: { knowledge: { k1: entry('Nur Trainer'), kaputt: { type: 'x' } }, homeLocation: 'Platz' },
  sharedKnowledge: [{ id: 'k2', data: entry('Für alle', { audience: 'members', releasedOn: '2026-11-01' }) }],
  learningPaths: [{ id: 'pf1', data: { ...path, updatedAt: { seconds: 1 } } }],
  learningProgress: [
    { id: 'p1', data: { playerId: 'p1', paths: { pf1: { l1: '2026-11-02' } } } },
    { id: 'weg', data: { playerId: 'weg', paths: { pf1: { l1: '2026-11-02' } } } },
  ],
  puzzles: [{ id: 'r1', data: { ...puzzle, updatedAt: { seconds: 1 } } }],
  puzzleSolutions: [{ id: 'r1', data: { correct: 1, explanation: 'Darum', updatedAt: { seconds: 1 } } }],
};
const empty: TeamContentDocs = { settings: null, sharedKnowledge: [], learningPaths: [], learningProgress: [], puzzles: [], puzzleSolutions: [] };

const players = [player('p1', 'Ali'), player('p2', 'Ben', 'revoked')];
const input = { teamId: 'U14', now: new Date('2026-12-01T10:00:00Z'), players, events: [], ratings: new Map(), plans: new Map(), absences: new Map(), measurements: new Map(), opponents: [] };
const file = () => JSON.parse(JSON.stringify(buildExport({ ...input, content: docs }))) as Record<string, unknown>;
const noIds = { players: new Set<string>(), events: new Set<string>(), opponents: new Set<string>(), developmentPlans: new Map(), absences: new Map(), measurements: new Map() };

describe('SCRUM-576: Wissen, Lernpfade und Rätsel in der Datensicherung', () => {
  it('die Datei enthält alle Wissen-Einträge (für Trainer und freigegebene), Pfade, bestätigte Stufen und Rätsel mit Lösung', () => {
    const data = file();
    expect(data['knowledge']).toEqual([
      { id: 'k2', ...entry('Für alle'), audience: 'members', releasedOn: '2026-11-01' },
      { id: 'k1', ...entry('Nur Trainer'), audience: 'trainer', releasedOn: null },
    ]);
    expect(data['learningPaths']).toEqual([{ id: 'pf1', ...path }]);
    expect(data['learningProgress']).toEqual({ p1: { pf1: { l1: '2026-11-02' } } });
    expect(data['puzzles']).toEqual([{ id: 'r1', ...puzzle, solution: { correct: 1, explanation: 'Darum' } }]);
    // Keine Konto-Kennungen, keine übrigen Einstellungen.
    expect(JSON.stringify(data)).not.toMatch(/byUid|homeLocation|Platz/);
  });

  it('jeder Abschnitt der Abdeckungsliste steht in der Datei, und jeder Abschnitt der Datei in der Liste', () => {
    const listed = new Set(Object.values(BACKUP_COVERAGE).flatMap((value) => value.sections ?? []));
    const sections = Object.keys(buildExport(input)).filter((key) => !['app', 'teamId', 'exportedAt'].includes(key));
    expect([...listed].sort()).toEqual(sections.sort());
  });

  it('Rundlauf: nach einem Verlust werden alle Inhalte in der Form der App wieder angelegt', () => {
    const raw = file();
    expect(validateBackup(raw)).toEqual({ ok: true });
    const backup = parseBackup(raw, '2026-12-02');
    const ops = backupOperations(backup, 'uid', { content: empty }).filter((op) => op.path[0] !== 'players');
    expect(ops).toEqual([
      { path: ['sharedKnowledge', 'k2'], data: { ...entry('Für alle'), audience: 'members', releasedOn: '2026-11-01' }, merge: false },
      { path: ['meta', 'settings'], data: { knowledge: { k1: entry('Nur Trainer') } }, merge: true },
      { path: ['learningPaths', 'pf1'], data: { ...path, updatedAt: SERVER_TIME }, merge: false },
      { path: ['learningProgress', 'p1'], data: { playerId: 'p1', paths: { pf1: { l1: '2026-11-02' } }, updatedAt: SERVER_TIME }, merge: true },
      { path: ['puzzles', 'r1'], data: { ...puzzle, updatedAt: SERVER_TIME }, merge: false, together: 'puzzle:r1' },
      { path: ['puzzleSolutions', 'r1'], data: { correct: 1, explanation: 'Darum', updatedAt: SERVER_TIME }, merge: false, together: 'puzzle:r1' },
    ]);
    const summary = summarizeBackup({ ...noIds, content: empty }, backup);
    expect(summaryLines(summary)).toEqual(expect.arrayContaining([
      'Wissen-Einträge: 2 neu, 0 werden aktualisiert',
      'Wissen-Einträge: 1 davon wird wieder für Spieler und Eltern sichtbar',
      'Lernpfade: 1 neu, 0 werden aktualisiert',
      'Bestätigte Lernpfad-Stufen: 1 neu, 0 werden aktualisiert',
      'Rätsel: 1 neu, 0 werden aktualisiert',
    ]));
  });

  it('Vorhandenes zählt als „wird aktualisiert“ (Warnung vor dem Überschreiben)', () => {
    const summary = summarizeBackup({ ...noIds, content: docs }, parseBackup(file(), '2026-12-02'));
    expect(summary.content).toMatchObject({ knowledge: { created: 0, overwritten: 2 }, released: 0, learningPaths: { overwritten: 1 }, confirmedLevels: { overwritten: 1 }, puzzles: { overwritten: 1 } });
    expect(overwriteCount(summary)).toBe(5);
  });

  it('ändert nie, ob Spieler und Eltern einen vorhandenen Eintrag sehen', () => {
    const backup = parseBackup(file(), '2026-12-02');
    // Inzwischen zurückgenommen bzw. freigegeben.
    const now: TeamContentDocs = { ...empty, settings: { knowledge: { k2: entry('zurückgenommen') } }, sharedKnowledge: [{ id: 'k1', data: entry('jetzt frei', { audience: 'members', releasedOn: '2026-11-20' }) }] };
    const paths = teamContentOperations(backup.content, now).map((op) => op.path.join('/'));
    expect(paths.filter((p) => p.startsWith('sharedKnowledge') || p === 'meta/settings')).toEqual([]);
    expect(teamContentSummary(backup.content, now)).toMatchObject({ keptAudience: 2, released: 0, knowledge: { created: 0, overwritten: 0 } });
    expect(teamContentLines(teamContentSummary(backup.content, now))).toContain('Wissen-Einträge: 2 bleiben unverändert, weil die Freigabe inzwischen anders ist');
  });

  it('ein Rätsel ohne Lösung wird nur angelegt, nie über ein vorhandenes geschrieben', () => {
    const raw = { ...file(), puzzles: [{ id: 'r1', ...puzzle }, { id: 'r2', ...puzzle, solution: { correct: 3, explanation: 'passt nicht' } }] };
    const content = parseBackup(raw, '2026-12-02').content;
    expect(content.puzzles.map((item) => item['solution'])).toEqual([undefined, undefined]);
    const ops = teamContentOperations(content, { ...empty, puzzles: docs.puzzles }).filter((op) => op.path[0].startsWith('puzzle'));
    expect(ops.map((op) => op.path.join('/'))).toEqual(['puzzles/r2']);
  });

  it('lässt weg, was die Regeln ablehnen würden (damit das Einspielen nicht abbricht)', () => {
    const raw = {
      players: [{ id: 'p1', name: 'Ali' }],
      events: [],
      knowledge: [
        { id: 'a', ...entry('http', { url: 'http://example.org' }) },
        { id: 'b', ...entry('lang'.repeat(60), { audience: 'members', releasedOn: 'gestern', description: 'x'.repeat(3000) }) },
        { id: 'c', ...entry('ohne Angabe zur Freigabe') },
      ],
      learningPaths: [{ id: 'leer', title: '  ' }],
      puzzles: [{ id: 'u', ...puzzle, mediaUrl: `https://example.org/${'ä'.repeat(600)}` }],
      learningProgress: { p1: { pf1: { l1: 'kein Datum' } }, fremd: { pf1: { l1: '2026-01-01' } } },
    };
    const content = parseBackup(raw, '2026-12-02').content;
    expect(content.knowledge.map((item) => item['id'])).toEqual(['b', 'c']);
    expect(content.knowledge[0]).toMatchObject({ releasedOn: '2026-12-02' });
    expect(String(content.knowledge[0]['title'])).toHaveLength(120);
    expect(String(content.knowledge[0]['description'])).toHaveLength(2000);
    expect(content.knowledge[1]).toMatchObject({ audience: 'trainer', releasedOn: null });
    expect([content.learningPaths, content.puzzles, content.learningProgress]).toEqual([[], [], {}]);
  });

  it('eine ältere Sicherung ohne die neuen Abschnitte bleibt gültig und schreibt davon nichts', () => {
    const raw = { players: [{ id: 'p1', name: 'Ali' }], events: [] };
    expect(validateBackup(raw)).toEqual({ ok: true });
    const backup = parseBackup(raw, '2026-12-02');
    expect(backup.content).toEqual({ knowledge: [], learningPaths: [], learningProgress: {}, puzzles: [] });
    expect(backupOperations(backup, 'uid').map((op) => op.path.join('/'))).toEqual(['players/p1']);
    expect(summaryLines(summarizeBackup(noIds, backup)).join(' ')).not.toMatch(/Wissen|Lernpfad|Rätsel/);
  });

  it('lehnt beschädigte Abschnitte ab', () => {
    const base = { players: [{ id: 'p1', name: 'Ali' }], events: [] };
    for (const broken of [{ knowledge: {} }, { knowledge: [{ id: 'a/b' }] }, { learningPaths: [null] }, { puzzles: [{}] }, { learningProgress: [] }, { learningProgress: { p1: { 'a/b': {} } } }]) {
      expect(validateBackup({ ...base, ...broken })).toMatchObject({ ok: false });
    }
  });
});

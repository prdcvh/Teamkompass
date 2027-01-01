/**
 * Wissen, Lernpfade und Situationsrätsel in der Datensicherung (SCRUM-576). Diese Inhalte gehören dem Team, nicht einem
 * Spieler (Ausnahme: die bestätigten Lernpfad-Stufen). Sie enthalten keine Gesundheitsdaten und keine Konto-Kennungen.
 *
 * In der Datei:
 * - `knowledge`: alle Wissen-Einträge, die für Trainer (`meta/settings`) und die freigegebenen (`sharedKnowledge`),
 *   mit `audience` und `releasedOn`.
 * - `learningPaths`: die Lernpfade; `learningProgress`: die bestätigten Stufen je Spieler.
 * - `puzzles`: die Rätsel, jeweils mit ihrer Lösung (`solution`). Die Antworten der Spieler fehlen: Anlegen darf sie nach
 *   den Regeln nur der Spieler selbst.
 *
 * Einspielen (gegen firestore.rules, damit kein Schreibvorgang abgelehnt wird):
 * - Nur gültige Einträge, in den Längen der Regeln; Zeitpunkte setzt der Server.
 * - Ob Spieler und Eltern einen vorhandenen Wissen-Eintrag sehen, ändert das Einspielen nie: Ist die Freigabe inzwischen
 *   anders als in der Datei, bleibt der Eintrag unverändert. Sonst könnte ein alter, nur für Trainer gedachter Text
 *   sichtbar werden oder eine Rücknahme der Freigabe rückgängig.
 * - Rätsel und Lösung gehen zusammen in einem eigenen Schreibvorgang (`together`): die Regeln prüfen beide gegeneinander.
 *   Ein Rätsel ohne Lösung wird nur angelegt, nie über ein vorhandenes geschrieben.
 * Reine Funktionen; Tests in team-content.spec.ts.
 */
import {
  type KnowledgeEntry,
  docFromEntry,
  entriesFromDoc,
  entriesFromSharedDocs,
  entryFromDoc,
  mergeEntries,
  sharedDocFromEntry,
} from '../knowledge/knowledge';
import type { KnowledgeApi } from '../firebase/knowledge.api';
import type { LearningApi } from '../firebase/learning.api';
import type { PuzzlesApi } from '../firebase/puzzles.api';
import type { RawDoc } from '../firebase/types';
import { type PlayerProgress, docFromPath, pathFromDoc, pathsFromDocs, progressFromDoc } from '../learning/learning-path';
import { MAX_PUZZLE_URL, docFromPuzzle, docFromSolution, puzzleFromDoc, puzzlesFromDocs, solutionFromDoc } from '../puzzles/puzzle';
import { SERVER_TIME } from '../ratings/player-view';
import { isIsoDate } from '../shared/dates';
import type { BackupOperation, Split } from './backup-import';

type Doc = Record<string, unknown>;

/** Rohdokumente aus der Datenbank (Export und Stand vor dem Einspielen). */
export interface TeamContentDocs {
  /** `meta/settings` (enthält die Map `knowledge`); null = noch nicht angelegt. */
  readonly settings: Readonly<Record<string, unknown>> | null;
  readonly sharedKnowledge: readonly RawDoc[];
  readonly learningPaths: readonly RawDoc[];
  readonly learningProgress: readonly RawDoc[];
  readonly puzzles: readonly RawDoc[];
  readonly puzzleSolutions: readonly RawDoc[];
}

/** Die Abschnitte der Datei. Jedes Listen-Dokument trägt seine `id`. */
export interface TeamContent {
  readonly knowledge: Doc[];
  readonly learningPaths: Doc[];
  /** Spieler-ID → Pfad-ID → Stufen-ID → Datum der Bestätigung. */
  readonly learningProgress: Record<string, PlayerProgress>;
  readonly puzzles: Doc[];
}

const knowledgeDoc = (entry: KnowledgeEntry): Doc => ({ id: entry.id, ...sharedDocFromEntry(entry) });

export async function readTeamContent(
  apis: { readonly knowledge: Pick<KnowledgeApi, 'readAll'>; readonly learning: Pick<LearningApi, 'readAll'>; readonly puzzles: Pick<PuzzlesApi, 'readAll'> },
): Promise<TeamContentDocs> {
  const [knowledge, learning, puzzles] = await Promise.all([apis.knowledge.readAll(), apis.learning.readAll(), apis.puzzles.readAll()]);
  return {
    settings: knowledge.settings,
    sharedKnowledge: knowledge.shared,
    learningPaths: learning.paths,
    learningProgress: learning.progress,
    puzzles: puzzles.puzzles,
    puzzleSolutions: puzzles.solutions,
  };
}

/** Abschnitte für den Export; bestätigte Stufen nur für Spieler, die in der Datei stehen. */
export function teamContentExport(docs: TeamContentDocs, playerIds: ReadonlySet<string>): TeamContent {
  const solutions = new Map(docs.puzzleSolutions.map((entry) => [entry.id, solutionFromDoc(entry.data)] as const));
  return {
    knowledge: mergeEntries(entriesFromDoc(docs.settings), entriesFromSharedDocs(docs.sharedKnowledge)).map(knowledgeDoc),
    learningPaths: pathsFromDocs(docs.learningPaths).map((path) => ({ id: path.id, ...docFromPath(path) })),
    learningProgress: Object.fromEntries(
      docs.learningProgress.flatMap((entry) => {
        const progress = progressFromDoc(entry.data);
        return playerIds.has(entry.id) && Object.keys(progress).length ? [[entry.id, progress] as const] : [];
      }),
    ),
    puzzles: puzzlesFromDocs(docs.puzzles).map((puzzle) => {
      const solution = solutions.get(puzzle.id);
      return { id: puzzle.id, ...docFromPuzzle(puzzle), ...(solution ? { solution: docFromSolution(solution) } : {}) };
    }),
  };
}

/** Abschnitte der Datei prüfen (fehlen sie, ist die Datei älter und trotzdem gültig). */
export function validTeamContent(raw: Doc, isId: (id: unknown) => boolean): boolean {
  const isObject = (value: unknown): value is Doc => !!value && typeof value === 'object' && !Array.isArray(value);
  const listOk = (value: unknown) => value === undefined || (Array.isArray(value) && value.every((item) => isObject(item) && isId(item['id'])));
  const progress = raw['learningProgress'];
  return (
    ['knowledge', 'learningPaths', 'puzzles'].every((name) => listOk(raw[name])) &&
    (progress === undefined ||
      (isObject(progress) && Object.entries(progress).every(([playerId, paths]) => isId(playerId) && isObject(paths) && Object.entries(paths).every(([pathId, levels]) => isId(pathId) && isObject(levels) && Object.keys(levels).every(isId)))))
  );
}

/** Einlesen aus der (geprüften) Datei: nur brauchbare Einträge und bekannte Felder, Spieler nur aus der Datei. */
export function parseTeamContent(raw: Doc, playerIds: ReadonlySet<string>, today: string): TeamContent {
  const list = (name: string): Doc[] => (Array.isArray(raw[name]) ? (raw[name] as Doc[]) : []);
  const knowledge = list('knowledge').flatMap((item) => {
    const entry = entryFromDoc(String(item['id']), item);
    if (!entry) return [];
    // Ohne ausdrückliche Freigabe in der Datei bleibt der Eintrag bei den Trainern.
    if (item['audience'] !== 'members') return [knowledgeDoc(entry)];
    const releasedOn = typeof item['releasedOn'] === 'string' && isIsoDate(item['releasedOn']) ? item['releasedOn'] : today;
    return [knowledgeDoc({ ...entry, audience: 'members', releasedOn })];
  });
  const learningPaths = list('learningPaths').flatMap((item) => {
    const path = pathFromDoc(String(item['id']), item);
    return path ? [{ id: path.id, ...docFromPath(path) }] : [];
  });
  const puzzles = list('puzzles').flatMap((item) => {
    const puzzle = puzzleFromDoc(String(item['id']), item);
    // Die Regeln begrenzen die Länge der (beim Lesen kodierten) Adresse.
    if (!puzzle || puzzle.mediaUrl.length > MAX_PUZZLE_URL) return [];
    const solution = solutionFromDoc(item['solution']);
    return [{ id: puzzle.id, ...docFromPuzzle(puzzle), ...(solution && solution.correct < puzzle.answers.length ? { solution: docFromSolution(solution) } : {}) }];
  });
  const learningProgress: Record<string, PlayerProgress> = {};
  for (const [playerId, paths] of Object.entries((raw['learningProgress'] as Record<string, unknown> | undefined) ?? {})) {
    const progress = progressFromDoc({ paths });
    if (playerIds.has(playerId) && Object.keys(progress).length) learningProgress[playerId] = progress;
  }
  return { knowledge, learningPaths, learningProgress, puzzles };
}

interface Plan {
  readonly knowledge: readonly Doc[];
  readonly learningPaths: readonly Doc[];
  readonly learningProgress: Readonly<Record<string, PlayerProgress>>;
  readonly puzzles: readonly Doc[];
  /** Wissen-Einträge, deren Freigabe inzwischen anders ist: bleiben unverändert. */
  readonly keptAudience: number;
  /** Vorhandene Rätsel, zu denen die Datei keine Lösung enthält: bleiben unverändert. */
  readonly keptPuzzles: number;
}

/** Wo ein Wissen-Eintrag jetzt liegt (Rohdaten, damit auch unbrauchbare nicht übersehen werden). */
function audiences(state: TeamContentDocs | undefined): Map<string, 'trainer' | 'members'> {
  const own = state?.settings?.['knowledge'];
  const result = new Map<string, 'trainer' | 'members'>(own && typeof own === 'object' ? Object.keys(own).map((id) => [id, 'trainer']) : []);
  for (const entry of state?.sharedKnowledge ?? []) result.set(entry.id, 'members');
  return result;
}

const ids = (docs: readonly RawDoc[] | undefined) => new Set((docs ?? []).map((entry) => entry.id));

function plan(content: TeamContent, state: TeamContentDocs | undefined): Plan {
  const current = audiences(state);
  const knowledge = content.knowledge.filter((entry) => (current.get(String(entry['id'])) ?? entry['audience']) === entry['audience']);
  const existingPuzzles = ids(state?.puzzles);
  const puzzles = content.puzzles.filter((puzzle) => puzzle['solution'] || !existingPuzzles.has(String(puzzle['id'])));
  return {
    knowledge,
    learningPaths: content.learningPaths,
    learningProgress: content.learningProgress,
    puzzles,
    keptAudience: content.knowledge.length - knowledge.length,
    keptPuzzles: content.puzzles.length - puzzles.length,
  };
}

export interface TeamContentSummary {
  readonly knowledge: Split;
  /** Fehlende Einträge, die für Spieler und Eltern sichtbar werden. */
  readonly released: number;
  readonly learningPaths: Split;
  readonly confirmedLevels: Split;
  readonly puzzles: Split;
  readonly keptAudience: number;
  readonly keptPuzzles: number;
}

export function teamContentSummary(content: TeamContent, state: TeamContentDocs | undefined): TeamContentSummary {
  const planned = plan(content, state);
  const split = (existing: ReadonlySet<string>, items: readonly Doc[]): Split => {
    const overwritten = items.filter((item) => existing.has(String(item['id']))).length;
    return { created: items.length - overwritten, overwritten };
  };
  const current = audiences(state);
  const confirmed = new Map((state?.learningProgress ?? []).map((entry) => [entry.id, progressFromDoc(entry.data)] as const));
  let created = 0;
  let overwritten = 0;
  for (const [playerId, paths] of Object.entries(planned.learningProgress)) {
    for (const [pathId, levels] of Object.entries(paths)) {
      for (const levelId of Object.keys(levels)) {
        if (confirmed.get(playerId)?.[pathId]?.[levelId]) overwritten++;
        else created++;
      }
    }
  }
  return {
    knowledge: split(new Set(current.keys()), planned.knowledge),
    released: planned.knowledge.filter((entry) => entry['audience'] === 'members' && !current.has(String(entry['id']))).length,
    learningPaths: split(ids(state?.learningPaths), planned.learningPaths),
    confirmedLevels: { created, overwritten },
    puzzles: split(ids(state?.puzzles), planned.puzzles),
    keptAudience: planned.keptAudience,
    keptPuzzles: planned.keptPuzzles,
  };
}

const kept = (count: number) => `${count} ${count === 1 ? 'bleibt' : 'bleiben'} unverändert`;

export function teamContentLines(summary: TeamContentSummary): string[] {
  const line = (label: string, part: Split) => (part.created || part.overwritten ? `${label}: ${part.created} neu, ${part.overwritten} werden aktualisiert` : '');
  return [
    line('Wissen-Einträge', summary.knowledge),
    summary.released ? `Wissen-Einträge: ${summary.released} davon ${summary.released === 1 ? 'wird' : 'werden'} wieder für Spieler und Eltern sichtbar` : '',
    summary.keptAudience ? `Wissen-Einträge: ${kept(summary.keptAudience)}, weil die Freigabe inzwischen anders ist` : '',
    line('Lernpfade', summary.learningPaths),
    line('Bestätigte Lernpfad-Stufen', summary.confirmedLevels),
    line('Rätsel', summary.puzzles),
    summary.keptPuzzles ? `Rätsel: ${kept(summary.keptPuzzles)}, weil die Datei dazu keine Lösung enthält` : '',
  ].filter(Boolean);
}

/** Schreibvorgänge wie beim Speichern in der App (Pfade unterhalb von `teams/{teamId}`). */
export function teamContentOperations(content: TeamContent, state: TeamContentDocs | undefined): BackupOperation[] {
  const planned = plan(content, state);
  const ops: BackupOperation[] = [];
  const own: Record<string, Doc> = {};
  for (const item of planned.knowledge) {
    const { id, audience, releasedOn, ...fields } = item;
    const entry = entryFromDoc(String(id), fields);
    if (!entry) continue;
    if (audience === 'members') ops.push({ path: ['sharedKnowledge', entry.id], data: { ...docFromEntry(entry), audience, releasedOn }, merge: false });
    else own[entry.id] = docFromEntry(entry);
  }
  // Zusammenführen: die übrigen Teameinstellungen und Einträge im selben Dokument bleiben.
  if (Object.keys(own).length) ops.push({ path: ['meta', 'settings'], data: { knowledge: own }, merge: true });
  for (const { id, ...path } of planned.learningPaths) ops.push({ path: ['learningPaths', String(id)], data: { ...path, updatedAt: SERVER_TIME }, merge: false });
  // Zusammenführen: seither bestätigte Stufen bleiben.
  for (const [playerId, paths] of Object.entries(planned.learningProgress)) ops.push({ path: ['learningProgress', playerId], data: { playerId, paths, updatedAt: SERVER_TIME }, merge: true });
  for (const { id, solution, ...puzzle } of planned.puzzles) {
    const together = `puzzle:${String(id)}`;
    ops.push({ path: ['puzzles', String(id)], data: { ...puzzle, updatedAt: SERVER_TIME }, merge: false, together });
    if (solution) ops.push({ path: ['puzzleSolutions', String(id)], data: { ...(solution as Doc), updatedAt: SERVER_TIME }, merge: false, together });
  }
  return ops;
}

/** Enthält die Datei solche Inhalte? Sonst muss vor dem Einspielen nichts davon gelesen werden (ältere Sicherungen). */
export function hasTeamContent(content: TeamContent): boolean {
  return content.knowledge.length + content.learningPaths.length + content.puzzles.length + Object.keys(content.learningProgress).length > 0;
}

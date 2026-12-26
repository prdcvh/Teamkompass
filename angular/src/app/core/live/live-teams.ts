/**
 * Teams im Live-Modus (SCRUM-561): reine Logik für die Einteilung eines Trainings.
 *
 * Gespeichert wird getrennt: je Team ein Dokument (Name, Farbe, Reihenfolge) und je Spieler ein Dokument mit der Kennung
 * seines Teams. So ist ein Spieler immer in höchstens einem Team, und zwei Trainer, die gleichzeitig verschiedene Spieler
 * oder Teams ändern, überschreiben einander nichts.
 *
 * Ein gelöschtes Team nimmt nur sein eigenes Dokument mit. Zuordnungen, die noch darauf zeigen, zählen als „Ohne Team“:
 * Würden sie mitgelöscht, ginge die Änderung eines anderen Trainers verloren, der einen Spieler gerade umgesetzt hat.
 */
import { newChangeId } from './live-outbox';
import type { LiveRow } from './live';

/** Farben der Leibchen in der Reihenfolge der Auswahl; `key` steht in der Datenbank (Liste auch in firestore.rules). */
export const TEAM_COLORS = [
  { key: 'red', label: 'Rot' },
  { key: 'blue', label: 'Blau' },
  { key: 'yellow', label: 'Gelb' },
  { key: 'green', label: 'Grün' },
  { key: 'orange', label: 'Orange' },
  { key: 'purple', label: 'Lila' },
  { key: 'white', label: 'Weiß' },
  { key: 'black', label: 'Schwarz' },
] as const;
export type TeamColor = (typeof TEAM_COLORS)[number]['key'];

/** Längster Teamname (auch in firestore.rules). */
export const MAX_TEAM_NAME = 20;

export interface LiveTeam {
  readonly id: string;
  readonly name: string;
  readonly color: TeamColor;
  /** Zeitpunkt des Anlegens (ms): neue Teams kommen immer unten dazu, die Karten darüber bleiben stehen. */
  readonly order: number;
}

/** Team mit angezeigtem Namen: Heißen zwei gleich (zwei Trainer legen zugleich „Team Rot“ an), bekommt das spätere eine Nummer. */
export interface LiveTeamView extends LiveTeam {
  readonly label: string;
}

/** Was „Fertig“ im Blatt „Team anlegen/bearbeiten“ ändert. */
export interface LiveTeamChange {
  readonly id: string;
  /** Neues Team (alle Felder) oder nur die geänderten Felder eines vorhandenen. */
  readonly create?: Omit<LiveTeam, 'id'>;
  readonly update?: Partial<Pick<LiveTeam, 'name' | 'color'>>;
  /** Spieler, die in dieses Team kommen (auch aus einem anderen), und solche, die danach ohne Team sind. */
  readonly assign: readonly string[];
  readonly release: readonly string[];
}

export const newTeamId = (): string => newChangeId();

/** So viele Teams lassen sich auslosen (SCRUM-563). */
export const DRAW_COUNTS = [2, 3, 4] as const;

/** Ein ausgelostes, noch nicht gespeichertes Team samt seinen Spielern. */
export interface LiveTeamDraft {
  readonly id: string;
  readonly create: Omit<LiveTeam, 'id'>;
  readonly members: readonly string[];
}

const isColor = (value: unknown): value is TeamColor => TEAM_COLORS.some((color) => color.key === value);
const same = (a: string, b: string): boolean => a.trim().toLocaleLowerCase('de') === b.trim().toLocaleLowerCase('de');

export function teamFromDoc(id: string, data: Readonly<Record<string, unknown>>): LiveTeam {
  const name = typeof data['name'] === 'string' ? data['name'].trim() : '';
  const order = data['order'];
  return { id, name: name || 'Team', color: isColor(data['color']) ? data['color'] : 'white', order: typeof order === 'number' ? order : 0 };
}

/** Feste Reihenfolge nach dem Anlegen; gleiche Namen werden nummeriert, damit Teams nie nur an der Farbe zu erkennen sind. */
export function teamViews(teams: readonly LiveTeam[]): LiveTeamView[] {
  const labels: string[] = [];
  return [...teams]
    .sort((a, b) => a.order - b.order || a.id.localeCompare(b.id))
    .map((team) => {
      const label = freeName(team.name, labels);
      labels.push(label);
      return { ...team, label };
    });
}

function freeName(name: string, taken: readonly string[]): string {
  let label = name;
  for (let number = 2; taken.some((other) => same(other, label)); number += 1) label = `${name} ${number}`;
  return label;
}

/** Vorgeschlagener Name zur Farbe, z. B. „Team Rot“ (gibt es ihn schon: „Team Rot 2“). */
export function defaultTeamName(color: TeamColor, taken: readonly string[]): string {
  return freeName(`Team ${TEAM_COLORS.find((entry) => entry.key === color)?.label ?? ''}`.trim(), taken);
}

/** Vorausgewählte Farbe für ein neues Team: die erste, die noch kein Team hat. */
export function nextColor(teams: readonly LiveTeam[]): TeamColor {
  return TEAM_COLORS.find((color) => !teams.some((team) => team.color === color.key))?.key ?? TEAM_COLORS[teams.length % TEAM_COLORS.length].key;
}

export interface TeamGroups {
  readonly byTeam: ReadonlyMap<string, readonly LiveRow[]>;
  readonly without: readonly LiveRow[];
}

/** Verteilt die anwesenden Spieler (feste Reihenfolge) auf ihre Teams. Abwesende stehen nicht in `present` und fallen so heraus. */
export function groupByTeam(present: readonly LiveRow[], teams: readonly LiveTeam[], assignments: ReadonlyMap<string, string>): TeamGroups {
  const byTeam = new Map<string, LiveRow[]>(teams.map((team) => [team.id, []]));
  const without: LiveRow[] = [];
  for (const row of present) (byTeam.get(assignments.get(row.id) ?? '') ?? without).push(row);
  return { byTeam, without };
}

/**
 * Änderungen an der Zuordnung aus den angetippten Spielern (`picks`: soll im Team sein?). Nur Angetippte zählen, verglichen mit
 * dem jetzigen Stand: Wen ein anderer Trainer inzwischen umgesetzt hat, den lässt das Speichern in Ruhe.
 */
export function pickedChanges(teamId: string, picks: ReadonlyMap<string, boolean>, assignments: ReadonlyMap<string, string>): Pick<LiveTeamChange, 'assign' | 'release'> {
  const changed = [...picks].filter(([id, picked]) => picked !== (assignments.get(id) === teamId));
  return { assign: changed.filter(([, picked]) => picked).map(([id]) => id), release: changed.filter(([, picked]) => !picked).map(([id]) => id) };
}

/**
 * Lost die Spieler auf `count` Teams aus (SCRUM-563): mischen (Fisher-Yates) und reihum verteilen, so unterscheiden sich die
 * Teams um höchstens einen Spieler (den Zusatzspieler bekommen die ersten). Rein zufällig, ohne Noten oder Positionen.
 * `random` liefert Zahlen von 0 bis unter 1. Weniger Spieler als Teams: keine Teams.
 */
export function drawTeams(playerIds: readonly string[], count: number, random: () => number): string[][] {
  if (count < 1 || playerIds.length < count) return [];
  const mixed = [...playerIds];
  for (let last = mixed.length - 1; last > 0; last--) {
    const pick = Math.floor(random() * (last + 1));
    [mixed[last], mixed[pick]] = [mixed[pick], mixed[last]];
  }
  return Array.from({ length: count }, (_, team) => mixed.filter((_, index) => index % count === team));
}

/** Macht aus den ausgelosten Gruppen neue Teams: Farben ab der ersten, Namen dazu, Reihenfolge ab `order`. */
export function draftTeams(groups: readonly (readonly string[])[], order: number): LiveTeamDraft[] {
  const drafts: LiveTeamDraft[] = [];
  for (const members of groups) {
    const color = nextColor(drafts.map((draft) => ({ id: draft.id, ...draft.create })));
    const name = defaultTeamName(color, drafts.map((draft) => draft.create.name));
    drafts.push({ id: newTeamId(), create: { name, color, order: order + drafts.length }, members });
  }
  return drafts;
}

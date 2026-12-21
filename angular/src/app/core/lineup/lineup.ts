/**
 * Startelf bearbeiten: Aufstellung je Zone, Umwandlung von/nach `teams/{teamId}/meta/lineup`
 * (`{ assignments: { <Zone>: [playerId, …] } }`), Verschieben, Tauschen, Auswechseln, Bank und Mannschaftsnote
 * (wie Alt-App app.js: movePlayerToZone, swapPlayers). Noten sind Schulnoten: kleiner ist besser.
 */
import { roundGrade } from '../ratings/rating';
import { MAX_ON_PITCH, PITCH_BANDS, PITCH_ZONES, type Preset, ZONES, type Zone } from './pitch';
import { type GameFormat, gameFormatInfo, isGameFormat } from './game-format';
import type { Candidate } from './formation-assignment';
import type { Player } from '../player/player';
import type { TeamEvent } from '../events/event';

export type Assignments = Readonly<Record<Zone, readonly string[]>>;

export function emptyAssignments(): Assignments {
  return Object.fromEntries(ZONES.map((zone) => [zone, []])) as unknown as Assignments;
}

/** Dokument → Aufstellung: unbekannte Zonen und (bei bekanntem Kader) unbekannte Spieler fallen weg; Doppelte auch. */
export function normalizeLineup(doc: unknown, playerIds?: ReadonlySet<string>): Assignments {
  const raw = (doc as { assignments?: Record<string, unknown> } | null | undefined)?.assignments;
  const seen = new Set<string>();
  const result: Record<string, string[]> = {};
  for (const zone of ZONES) {
    const ids = Array.isArray(raw?.[zone]) ? (raw![zone] as unknown[]).filter((id): id is string => typeof id === 'string') : [];
    result[zone] = ids.filter((id) => {
      if (seen.has(id) || (playerIds && playerIds.size > 0 && !playerIds.has(id))) return false;
      seen.add(id);
      return true;
    });
  }
  return result as unknown as Assignments;
}

/** Aufstellung → Dokument. */
export function docFromLineup(assignments: Assignments): Record<string, unknown> {
  return { assignments: Object.fromEntries(ZONES.map((zone) => [zone, [...assignments[zone]]])) };
}

export function lineupIsEmpty(assignments: Assignments): boolean {
  return ZONES.every((zone) => assignments[zone].length === 0);
}

export function onPitchCount(assignments: Assignments): number {
  return ZONES.reduce((sum, zone) => sum + assignments[zone].length, 0);
}

export function onPitchIds(assignments: Assignments): Set<string> {
  return new Set(ZONES.flatMap((zone) => assignments[zone]));
}

export function zoneOf(assignments: Assignments, playerId: string): Zone | null {
  return ZONES.find((zone) => assignments[zone].includes(playerId)) ?? null;
}

/** „4-3-3“ aus der Anzahl je Band (leere Bänder entfallen); ohne Spieler „Keine Aufstellung“. */
export function formationName(assignments: Assignments): string {
  const parts = PITCH_BANDS.map((zones) => zones.reduce((sum, zone) => sum + assignments[zone].length, 0)).filter((count) => count > 0);
  return parts.length ? parts.join('-') : 'Keine Aufstellung';
}

function without(assignments: Assignments, ids: readonly string[]): Record<string, string[]> {
  return Object.fromEntries(ZONES.map((zone) => [zone, assignments[zone].filter((id) => !ids.includes(id))]));
}

/** Stellt den Spieler in die Zone (und nimmt ihn aus der bisherigen); „voll“, wenn er neu dazukäme und schon `max` (Standard 11) stehen. */
export function moveToZone(assignments: Assignments, playerId: string, zone: Zone, max: number = MAX_ON_PITCH): Assignments | 'voll' {
  if (zoneOf(assignments, playerId) === null && onPitchCount(assignments) >= max) return 'voll';
  const next = without(assignments, [playerId]);
  next[zone].push(playerId);
  return next as unknown as Assignments;
}

export function removeFromPitch(assignments: Assignments, playerId: string): Assignments {
  return without(assignments, [playerId]) as unknown as Assignments;
}

/** Tauscht zwei Spieler; kommt einer von der Bank, geht der andere dafür auf die Bank (normale Einwechslung). */
export function swapPlayers(assignments: Assignments, a: string, b: string): Assignments {
  if (a === b) return assignments;
  const zoneA = zoneOf(assignments, a);
  const zoneB = zoneOf(assignments, b);
  const next = without(assignments, [a, b]);
  if (zoneB) next[zoneB].push(a);
  if (zoneA) next[zoneA].push(b);
  return next as unknown as Assignments;
}

/** Spieler auf der Bank: beste Note zuerst, noch unbewertete danach nach Rückennummer. */
export function benchOf(assignments: Assignments, entries: readonly Candidate[]): Candidate[] {
  const onPitch = onPitchIds(assignments);
  return entries
    .filter((entry) => !onPitch.has(entry.player.id))
    .sort((a, b) => {
      if (a.grade !== null && b.grade !== null && a.grade !== b.grade) return a.grade - b.grade;
      if (a.grade !== null && b.grade === null) return -1;
      if (a.grade === null && b.grade !== null) return 1;
      return a.player.number - b.player.number;
    });
}

/** Mannschaftsnote der Startelf (Mittel der Durchschnittsnoten); null ohne Noten. */
export function lineupGrade(assignments: Assignments, entries: readonly Candidate[]): number | null {
  const onPitch = onPitchIds(assignments);
  const grades = entries.filter((entry) => onPitch.has(entry.player.id) && entry.grade !== null).map((entry) => entry.grade as number);
  return grades.length ? roundGrade(grades.reduce((sum, value) => sum + value, 0) / grades.length) : null;
}

/** Aufstellung eines Spiels (SCRUM-29 der Live-App): `meta/lineup.byEvent[eventId] = { assignments, savedAt }`. */
export interface EventLineup {
  readonly assignments: Assignments;
  /** ISO-Zeitpunkt des Speicherns; leer, wenn das Dokument keinen hat. */
  readonly savedAt: string;
  /** Spielform nur für dieses Spiel (SCRUM-187); fehlt = die Spielform des Teams. */
  readonly gameFormat?: GameFormat;
}

export type EventLineups = Readonly<Record<string, EventLineup>>;

/**
 * `byEvent` des Dokuments → Aufstellungen je Spiel (wie normalizeEventLineups der Live-App): unbekannte Zonen/Spieler
 * (bei bekanntem Kader) fallen weg. Ein Eintrag ohne Spieler bleibt erhalten, wenn er ein `savedAt` hat: Der Trainer hat
 * das Feld bewusst geleert (SCRUM-219) – das Spiel zeigt dann ein leeres Feld statt der allgemeinen Startelf. Ohne Spieler
 * UND ohne `savedAt` (Altbestand) entfällt der Eintrag.
 */
export function normalizeEventLineups(raw: unknown, playerIds?: ReadonlySet<string>): EventLineups {
  const result: Record<string, EventLineup> = {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return result;
  for (const [eventId, entry] of Object.entries(raw)) {
    const assignments = normalizeLineup(entry, playerIds);
    const rawSavedAt = (entry as { savedAt?: unknown } | null)?.savedAt;
    const savedAt = typeof rawSavedAt === 'string' ? rawSavedAt : '';
    if (lineupIsEmpty(assignments) && !savedAt) continue;
    const rawFormat = (entry as { gameFormat?: unknown } | null)?.gameFormat;
    result[eventId] = isGameFormat(rawFormat) ? { assignments, savedAt, gameFormat: rawFormat } : { assignments, savedAt };
  }
  return result;
}

/** Aufstellung eines Spiels → Eintrag in `byEvent` (genau das Format der Live-App). */
export function docFromEventLineup(assignments: Assignments, savedAt: string, gameFormat?: GameFormat): Record<string, unknown> {
  return { ...docFromLineup(assignments), savedAt, ...(gameFormat ? { gameFormat } : {}) };
}

/**
 * Die Formation der Spielform, die zur Aufstellung am besten passt (meiste gemeinsame Plätze; bei Gleichstand und leerem
 * Feld die erste). null bei 11:11: dort gibt es keine Anpassung, gespeicherte Aufstellungen bleiben unverändert.
 */
export function activePreset(assignments: Assignments, format: GameFormat): Preset | null {
  if (format === '11:11') return null;
  const overlap = (preset: Preset) => ZONES.reduce((sum, zone) => sum + Math.min(assignments[zone].length, preset[zone] ?? 0), 0);
  return gameFormatInfo(format).presets.reduce((best, preset) => (overlap(preset) > overlap(best) ? preset : best));
}

/**
 * Passt eine Aufstellung an eine Spielform an (SCRUM-187): Es bleiben nur Spieler auf Plätzen der passenden Formation
 * (siehe activePreset); wer keinen passenden Platz hat – zu viele auf einer Position, Torwart bei 3:3 –, geht auf die
 * Bank. Bei 11:11 und wenn schon alles passt, bleibt die Aufstellung unverändert (dasselbe Objekt).
 */
export function fitToFormat(assignments: Assignments, format: GameFormat): Assignments {
  const preset = activePreset(assignments, format);
  if (!preset) return assignments;
  const drop = ZONES.flatMap((zone) => assignments[zone].slice(preset[zone] ?? 0));
  return drop.length ? (without(assignments, drop) as unknown as Assignments) : assignments;
}

/**
 * Zonen, die für eine Spielform auf dem Feld angeboten werden: 11:11 alle, sonst nur die Plätze der passenden Formation
 * (siehe activePreset) und – damit nichts verschwindet – bereits besetzte Zonen.
 */
export function zonesForFormat(format: GameFormat, assignments: Assignments): Zone[] {
  const preset = activePreset(assignments, format);
  if (!preset) return ZONES;
  return ZONES.filter((zone) => (preset[zone] ?? 0) > 0 || assignments[zone].length > 0);
}

/** Das nächste anstehende Spiel (heute oder später); null, wenn keins ansteht. */
export function nextGame(events: readonly TeamEvent[], today: string): TeamEvent | null {
  return [...events].filter((event) => event.type === 'Spiel' && event.date >= today).sort((a, b) => a.date.localeCompare(b.date))[0] ?? null;
}

/**
 * Letztes Spiel vor dem Ziel-Spiel (ohne Ziel: vor heute), für das eine Aufstellung gespeichert ist. Bewusst geleerte
 * Aufstellungen (SCRUM-219) werden übersprungen – es gibt nichts zu übernehmen.
 */
export function previousGameWithLineup(events: readonly TeamEvent[], lineups: EventLineups, target: TeamEvent | null, today: string): TeamEvent | null {
  const before = target?.date ?? today;
  return (
    [...events]
      .filter((event) => event.type === 'Spiel' && event.id !== target?.id && event.date < before && lineups[event.id] && !lineupIsEmpty(lineups[event.id].assignments))
      .sort((a, b) => b.date.localeCompare(a.date))[0] ?? null
  );
}

/** Gespeicherte Aufstellung zum Anzeigen (nur lesend): Zeilen je besetzter Zone, Formationsname und Bank. */
export function lineupSummary(assignments: Assignments, players: readonly Player[]) {
  const byId = new Map(players.map((player) => [player.id, player]));
  const rows = ZONES.map((zone) => ({ zone, players: assignments[zone].flatMap((id) => byId.get(id) ?? []) })).filter((row) => row.players.length > 0);
  const onPitch = onPitchIds(assignments);
  const bench = [...players].filter((player) => !onPitch.has(player.id)).sort((a, b) => a.number - b.number);
  return { name: formationName(assignments), rows, bench };
}

/** Name auf einer Spielfeldkarte: Vorname, bei doppeltem Vornamen im Kader zusätzlich die Initiale („Ida“ + „M.“). */
export interface PitchName {
  readonly first: string;
  readonly initial: string;
}

export function pitchNames(players: readonly Player[]): ReadonlyMap<string, PitchName> {
  const parts = players.map((player) => ({ id: player.id, words: player.name.trim().split(/\s+/) }));
  const count = new Map<string, number>();
  for (const { words } of parts) count.set(words[0], (count.get(words[0]) ?? 0) + 1);
  return new Map(
    parts.map(({ id, words }) => [id, { first: words[0], initial: (count.get(words[0]) ?? 0) > 1 && words.length > 1 ? `${words[words.length - 1].charAt(0)}.` : '' }]),
  );
}

/** Ein Spieler als Punkt auf dem Mini-Spielfeld des Start-Dashboards (Prozent, Tor unten wie im Taktikboard). */
export interface PitchMarker {
  readonly id: string;
  readonly name: string;
  readonly number: number;
  readonly zone: Zone;
  readonly x: number;
  readonly y: number;
}

/**
 * Punkte der Startelf: Mehrere Spieler einer Zone werden gleichmäßig über deren Breite verteilt
 * (z. B. zwei Innenverteidiger links und rechts der Mitte). Unbekannte Spieler fallen weg.
 */
export function pitchMarkers(assignments: Assignments, players: readonly Player[]): PitchMarker[] {
  const byId = new Map(players.map((player) => [player.id, player]));
  return ZONES.flatMap((zone) => {
    const { x, y, width } = PITCH_ZONES[zone];
    const placed = assignments[zone].flatMap((id) => byId.get(id) ?? []);
    return placed.map((player, index) => ({
      id: player.id,
      name: player.name,
      number: player.number,
      zone,
      x: Math.round((x - width / 2 + (width * (index + 0.5)) / placed.length) * 10) / 10,
      y,
    }));
  });
}

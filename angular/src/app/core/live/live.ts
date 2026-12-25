/**
 * Live-Modus (SCRUM-213): reine Logik für die Vollbildansicht, in der der Trainer auf dem Platz mit Plus/Minus Punkte vergibt.
 */
import { type Player } from '../player/player';
import { type Attendance } from '../ratings/rating';

/** Feste Schrittweiten der Umschaltleiste (SCRUM-214); die erste ist der Standard. */
export const LIVE_STEPS: readonly number[] = [1, 2, 3, 5];
export const MIN_CUSTOM_STEP = 1;
export const MAX_CUSTOM_STEP = 20;
export const STEP_STORAGE_KEY = 'teamkompass-live-step';

/** Eigene Schrittweite prüfen: nur ganze Zahlen von 1 bis 20. Alles andere (leer, 0, negativ, Kommazahl, Text) ergibt null. */
export function parseCustomStep(input: unknown): number | null {
  const text = typeof input === 'number' ? String(input) : typeof input === 'string' ? input.trim() : '';
  if (!/^\d{1,3}$/.test(text)) return null;
  const value = Number(text);
  return value >= MIN_CUSTOM_STEP && value <= MAX_CUSTOM_STEP ? value : null;
}

export interface StepPrefs {
  readonly step: number;
  /** Zuletzt eingegebene eigene Zahl; erscheint als eigener Knopf in der Leiste (nur wenn sie nicht schon fest ist). */
  readonly custom: number | null;
}

export const DEFAULT_STEP_PREFS: StepPrefs = { step: LIVE_STEPS[0], custom: null };

/** Knöpfe der Leiste: feste Werte, danach ggf. die eigene Zahl. */
export function stepOptions(custom: number | null): number[] {
  return custom !== null && !LIVE_STEPS.includes(custom) ? [...LIVE_STEPS, custom] : [...LIVE_STEPS];
}

/** Gespeicherte Einstellung lesen; Kaputtes oder Ungültiges fällt auf den Standard zurück. */
export function loadStepPrefs(storage: Pick<Storage, 'getItem'> | null): StepPrefs {
  try {
    const raw = storage?.getItem(STEP_STORAGE_KEY);
    if (!raw) return DEFAULT_STEP_PREFS;
    const data = JSON.parse(raw) as { step?: unknown; custom?: unknown };
    const custom = data.custom === null || data.custom === undefined ? null : parseCustomStep(data.custom);
    const step = typeof data.step === 'number' && stepOptions(custom).includes(data.step) ? data.step : LIVE_STEPS[0];
    return { step, custom };
  } catch {
    return DEFAULT_STEP_PREFS;
  }
}

export function saveStepPrefs(storage: Pick<Storage, 'setItem'> | null, prefs: StepPrefs): void {
  try {
    storage?.setItem(STEP_STORAGE_KEY, JSON.stringify(prefs));
  } catch {
    // Speicher gesperrt (privater Modus): dann gilt die Wahl nur für diese Sitzung.
  }
}

/** Zugriff auf den Gerätespeicher, der selbst im gesperrten Zustand nicht wirft. */
export function deviceStorage(): Storage | null {
  try {
    return localStorage;
  } catch {
    return null;
  }
}

/** Punkte als Text mit echtem Minuszeichen (U+2212), damit negative Werte auch draußen sofort auffallen. */
export function pointsLabel(points: number): string {
  return points < 0 ? `−${Math.abs(points)}` : String(points);
}

/** Wer fehlt oder gehört nicht zum Kader dieses Events? Diese Spieler erscheinen gesammelt unter „Nicht da“. */
export function isAway(attendance: Attendance): boolean {
  return attendance === 'absent' || attendance === 'excluded';
}

export interface LiveRow {
  readonly id: string;
  /** Vorname bzw. Rufname; bei gleichem Vornamen mit Anfangsbuchstabe des Nachnamens. */
  readonly label: string;
}

/**
 * Feste Reihenfolge der Sitzung: alphabetisch nach vollem Namen (hängt nie von den Punkten ab, sodass nichts umspringt).
 * Namen: nur der Vorname; teilen sich mehrere Spieler des Kaders einen Vornamen, kommt der Anfangsbuchstabe des Nachnamens dazu.
 */
export function liveRows(players: readonly Pick<Player, 'id' | 'name'>[]): LiveRow[] {
  const counts = new Map<string, number>();
  for (const player of players) {
    const key = (player.name.trim().split(/\s+/)[0] ?? '').toLocaleLowerCase('de');
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return [...players]
    .sort((a, b) => a.name.localeCompare(b.name, 'de') || a.id.localeCompare(b.id))
    .map((player) => {
      const parts = player.name.trim().split(/\s+/);
      const given = parts[0] ?? '';
      const duplicate = (counts.get(given.toLocaleLowerCase('de')) ?? 0) > 1;
      const initial = parts.length > 1 ? (parts[parts.length - 1]?.[0] ?? '') : '';
      return { id: player.id, label: duplicate && initial ? `${given} ${initial.toLocaleUpperCase('de')}.` : given };
    });
}

/** Für die Suche: klein, ohne Akzente und Umlautpunkte („Müller“ → „muller“, „Łukasz“ → „lukasz“). */
function fold(text: string): string {
  return text
    .toLocaleLowerCase('de')
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/ß/g, 'ss')
    .replace(/[øłđæœı]/g, (letter) => ({ ø: 'o', ł: 'l', đ: 'd', æ: 'ae', œ: 'oe', ı: 'i' })[letter] ?? letter);
}

/** Wie `fold`, aber Umlaute ausgeschrieben („Müller“ → „mueller“). */
function spellOut(text: string): string {
  return fold(text.toLocaleLowerCase('de').normalize('NFC').replace(/[äöü]/g, (letter) => ({ ä: 'ae', ö: 'oe', ü: 'ue' })[letter] ?? letter));
}

const words = (text: string): string[] => text.split(/[^\p{L}\p{N}]+/u).filter(Boolean);

/**
 * Namenssuche im Live-Modus (SCRUM-484): Jedes eingegebene Wort muss der Anfang eines Namensteils sein (Vor- oder Nachname).
 * „muller“, „mueller“ und „Mül“ finden „Müller“. Eine leere Eingabe passt auf alle.
 */
export function matchesName(name: string, query: string): boolean {
  const parts = [...words(fold(name)), ...words(spellOut(name))];
  return words(fold(query)).every((word, index) => {
    const spelled = words(spellOut(query))[index] ?? word;
    return parts.some((part) => part.startsWith(word) || part.startsWith(spelled));
  });
}

/** Zwei Tipps auf denselben Knopf innerhalb dieser Zeit gelten als Prellen und zählen nur einmal (SCRUM-215). */
export const DOUBLE_TAP_MS = 300;
/** So viele Änderungen lassen sich Schritt für Schritt zurücknehmen (Ticket: mindestens 10). */
export const UNDO_LIMIT = 20;
/** So lange bleibt der „Rückgängig“-Knopf nach einem Tipp sichtbar. */
export const UNDO_VISIBLE_MS = 6000;

/**
 * Doppeltipp-Schutz: lässt einen Tipp nur durch, wenn der letzte durchgelassene Tipp auf denselben Knopf (`key`) mindestens
 * `windowMs` zurückliegt. Verglichen wird mit dem letzten durchgelassenen Tipp, nicht mit dem letzten Versuch – bewusstes
 * schnelles Tippen (alle ~300 ms oder langsamer) geht deshalb immer durch. Verschiedene Knöpfe stören sich nicht.
 */
export function createTapGuard(windowMs: number = DOUBLE_TAP_MS): (key: string, now: number) => boolean {
  const last = new Map<string, number>();
  return (key, now) => {
    const previous = last.get(key);
    if (previous !== undefined && now >= previous && now - previous < windowMs) return false;
    last.set(key, now);
    return true;
  };
}

export interface LiveChange {
  /** Wer die Änderung bekommen hat: ein Spieler oder alle, die beim Tipp im Team waren (SCRUM-561). */
  readonly playerIds: readonly string[];
  /** Name des Spielers bzw. des Teams. */
  readonly label: string;
  /** Gesetzt bei einem Team-Tipp. */
  readonly teamId?: string;
  /** Vorzeichenbehaftete Änderung, z. B. 2 oder −2. */
  readonly delta: number;
}

/** Text für Rückmeldung und Rückgängig-Knopf, z. B. „Max +2“ bzw. „Max −2“ (echtes Minuszeichen). */
export function changeLabel(change: Pick<LiveChange, 'label' | 'delta'>): string {
  return `${change.label} ${change.delta < 0 ? '−' : '+'}${Math.abs(change.delta)}`;
}

type ShownChange = Pick<LiveChange, 'label' | 'delta'> & Partial<LiveChange>;

/** „ (6 Spieler)“ bei einem Team-Tipp, sonst leer. */
const teamSize = (change: ShownChange): string => (change.teamId === undefined ? '' : ` (${change.playerIds?.length ?? 0} Spieler)`);

/** Beschriftung des Knopfs nach einem Tipp (SCRUM-324), z. B. „+1 Jonas – Rückgängig“ oder „+3 Team Rot (6 Spieler) – Rückgängig“: die Änderung zuerst. */
export function undoLabel(change: ShownChange): string {
  return `${signedLabel(change.delta)} ${change.label}${teamSize(change)} – Rückgängig`;
}

/** Ansage nach einem Tipp für Vorleseprogramme, z. B. „Max +2 → 7“, „Max −2 → −1“ oder „Team Rot +3 (6 Spieler)“. */
export function feedbackText(change: ShownChange, total: number): string {
  return change.teamId === undefined ? `${changeLabel(change)} → ${pointsLabel(total)}` : `${changeLabel(change)}${teamSize(change)}`;
}

/** Rückgängig-Stapel: die letzten Änderungen; die neueste kommt zuerst wieder heraus, die ältesten fallen bei Überlauf weg. */
export function pushChange(stack: readonly LiveChange[], change: LiveChange, limit: number = UNDO_LIMIT): LiveChange[] {
  return [...stack, change].slice(-limit);
}

export function popChange(stack: readonly LiveChange[]): { readonly change: LiveChange | null; readonly rest: LiveChange[] } {
  if (stack.length === 0) return { change: null, rest: [] };
  return { change: stack[stack.length - 1] ?? null, rest: stack.slice(0, -1) };
}

/** Summe der in dieser Live-Sitzung vergebenen Punkte je Spieler (SCRUM-217); Rücknahmen und Korrekturen laufen hier mit ein. */
export function addSessionDelta(deltas: ReadonlyMap<string, number>, playerId: string, delta: number): Map<string, number> {
  return new Map(deltas).set(playerId, (deltas.get(playerId) ?? 0) + delta);
}

/** Vorzeichenbehaftete Punkte für die Zusammenfassung: „+7“, „−2“ (echtes Minuszeichen), „0“. */
export function signedLabel(points: number): string {
  return points > 0 ? `+${points}` : pointsLabel(points);
}

export interface SummaryEntry {
  readonly id: string;
  readonly label: string;
  /** In dieser Sitzung vergebene Punkte (Summe aller Tipps, Rücknahmen und Korrekturen). */
  readonly delta: number;
}

export interface SessionSummary {
  /** Spieler mit Punkten in dieser Sitzung, nach vergebenen Punkten absteigend (bei Gleichstand in Kaderreihenfolge). */
  readonly changed: readonly SummaryEntry[];
  /** Anwesende Spieler ohne Punkte in dieser Sitzung („wen habe ich vergessen?“), in Kaderreihenfolge. */
  readonly untouched: readonly LiveRow[];
}

/**
 * Zusammenfassung beim Beenden. `rows` ist der Kader in fester Reihenfolge, `deltas` die Sitzungs-Summen, `presentIds` die
 * anwesenden Spieler. Ein Spieler, dessen Tipps sich aufheben (+2, dann −2), hat keine Punkte vergeben und steht unten.
 * Abwesende erscheinen nur, wenn sie in der Sitzung Punkte bekommen haben.
 */
export function sessionSummary(rows: readonly LiveRow[], deltas: ReadonlyMap<string, number>, presentIds: ReadonlySet<string>): SessionSummary {
  const changed: SummaryEntry[] = [];
  const untouched: LiveRow[] = [];
  for (const row of rows) {
    const delta = deltas.get(row.id) ?? 0;
    if (delta !== 0) changed.push({ id: row.id, label: row.label, delta });
    else if (presentIds.has(row.id)) untouched.push(row);
  }
  changed.sort((a, b) => b.delta - a.delta); // stabil: gleiche Werte bleiben in Kaderreihenfolge
  return { changed, untouched };
}

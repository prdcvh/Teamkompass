/**
 * Rollen eines Teammitglieds (members/{uid}.role). Seit SCRUM-170 sind Scout und Medizin getrennt:
 * - `physio` (UI: „Medizin-Zugang“): Spielerliste, Status, Abwesenheiten/Verletzungen und Messwerte – keine Noten.
 * - `scout` (UI: „Scout-Zugang“): nur die bereinigte Scout-Sicht (Kompetenzprofil, Notenverlauf, Statistik),
 *   keine Gesundheitsdaten und keine Notizen.
 */
export type Role = 'trainer' | 'player' | 'parent' | 'physio' | 'scout';

const ROLES: readonly Role[] = ['trainer', 'player', 'parent', 'physio', 'scout'];

/**
 * Gespeicherte Kennung → Rolle. Unbekannte Werte ergeben null (kein Zugang) – auch die alte Kennung `medical`
 * des früheren „Scout-Zugangs“ (SCRUM-91), die seit SCRUM-202 nicht mehr als Scout gilt (die Firestore-Regeln
 * behandeln sie ebenso).
 */
export function normalizeRole(value: unknown): Role | null {
  return ROLES.find((role) => role === value) ?? null;
}

/** Spieler und Eltern: Sie haben genau ein verknüpftes Profil und die fünf Bereiche unter `/ansicht` (SCRUM-328). */
export function isMember(role: Role | null): role is 'player' | 'parent' {
  return role === 'player' || role === 'parent';
}

/**
 * Wer Tab-Leiste und Seitenleiste bekommt: der Trainer die volle, Spieler und Eltern die mit ihren fünf Bereichen
 * (SCRUM-328). Medizin und Scouts sehen weiter eine einzelne Ansicht. Was darin steht, entscheidet `AppMenu`.
 */
export function showsNavigation(role: Role | null): boolean {
  return role === 'trainer' || isMember(role);
}

/** Startseite nach der Anmeldung: der Trainer geht zur Übersicht, alle anderen zu ihrer Ansicht (Spieler und Eltern: „Heute“). */
export function homeFor(role: Role | null): string {
  return role === null || role === 'trainer' ? '/' : '/ansicht';
}

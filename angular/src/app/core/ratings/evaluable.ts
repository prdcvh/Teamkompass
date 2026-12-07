/**
 * Wann zählt eine Note für Leistungskennzahlen? (SCRUM-261)
 *
 * Eine Bewertung ist **benotet und auswertbar**, wenn
 * - das Event ein gültiges Datum hat, das nicht nach dem Stichtag liegt (`asOf`, JJJJ-MM-TT; in der App „heute“ wie bei
 *   Anwesenheits- und Einsatzquote, SCRUM-20 `countsForStats`),
 * - der Spieler „Anwesend“ oder „Teilweise“ war (nicht „Offen“, „Fehlt“ oder „Nicht im Kader“) und
 * - eine Gesamtnote vorliegt (`calculatedGrade`: alle vier Teilnoten bzw. eine historische Gesamtnote aus Altdaten).
 *
 * Nur solche Noten fließen in Notenschnitt, Formkurve, Bestenliste, Dashboard, Teamtrend, Vergleich und Berichte ein.
 * Vorab gepflegte Noten künftiger Events, Noten bei noch offener Anwesenheit (z. B. importierte Altwerte) und Events
 * ohne Datum bleiben gespeichert und in der Bewertung sichtbar, verändern aber keine Kennzahl.
 */
import { isIsoDate } from '../shared/dates';
import { type Rating, calculatedGrade } from './rating';

/** Das Event hat ein gültiges Datum und liegt nicht nach dem Stichtag. */
export function isEvaluableDate(date: string, asOf: string): boolean {
  return isIsoDate(date) && date <= asOf;
}

/** Der Spieler war dabei („Anwesend“ oder „Teilweise“). */
export function isEvaluableAttendance(rating: Rating): boolean {
  return rating.attendance === 'present' || rating.attendance === 'limited';
}

/** Gesamtnote, die für Kennzahlen zählt; null, wenn das Event (noch) nicht auswertbar ist. */
export function evaluableGrade(event: { readonly date: string }, rating: Rating | null | undefined, asOf: string): number | null {
  if (!rating || !isEvaluableAttendance(rating) || !isEvaluableDate(event.date, asOf)) return null;
  return calculatedGrade(rating);
}

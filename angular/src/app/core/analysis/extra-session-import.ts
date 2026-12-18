/**
 * Einheiten aus dem eigenen anderen TeamKompass-Team übernehmen (SCRUM-274, PO-Antwort 3 vom 15.12.2026).
 *
 * Datensparsam: Kein Trainerteam liest Daten eines anderen Teams. Nur der Spieler bzw. die Eltern – die im anderen Team
 * selbst Zugang haben – sehen dort ihre eigenen Termine und übernehmen auf Tipp eine Einheit in dieses Team. Übernommen
 * werden nur Datum, Art, echte Minuten, Anstrengung und Ursprung (Team- und Termin-ID); kein Titel, kein Gegner, keine
 * Note, kein Befinden. Die Anstrengung ist die eigene Angabe nach dem Termin dort (falls vorhanden), sonst die des
 * dortigen Trainerteams – keine zweite Abfrage (kompatibel zu SCRUM-138/176).
 * Reine Funktionen; Tests in extra-session-import.spec.ts.
 */
import { DEFAULT_TRAINING_DURATION, type TeamEvent, plannedMinutes } from '../events/event';
import { type Rating } from '../ratings/rating';
import { addDays } from '../shared/dates';
import { EXTRA_MINUTES_MAX, type ExtraSession, type ExtraSessionInput, type ExtraSessionKind, originSessionId } from './extra-sessions';
import { sessionMinutes } from './risk';

/** So weit zurück bietet die App Termine des anderen Teams zum Übernehmen an (heute und 13 Tage davor). */
export const IMPORT_WINDOW_DAYS = 14;

/** Ein Termin des anderen Teams, wie ihn der Spieler dort selbst lesen darf. */
export interface OtherTeamSession {
  readonly event: TeamEvent;
  /** Werte-Kopie der Bewertung (Anwesenheit, Minuten), falls der Trainer dort schon bewertet hat. */
  readonly rating: Rating | null;
  /** Eigene Anstrengung nach dem Termin dort (0–10), falls angegeben. */
  readonly selfExertion: number | null;
}

/** Vorschlag zum Übernehmen. */
export interface ImportCandidate {
  readonly originTeamId: string;
  /** Anzeigename des anderen Teams (z. B. „U19“), nur für die eigene Anzeige, wird nicht gespeichert. */
  readonly teamLabel: string;
  readonly originEventId: string;
  readonly date: string;
  readonly kind: ExtraSessionKind;
  readonly minutes: number;
  readonly exertion: number;
  /** Woher die Anstrengung stammt. */
  readonly exertionSource: 'self' | 'team';
  /** Schon in diesem Team übernommen (dann nicht noch einmal). */
  readonly imported: boolean;
}

const tookPart = (rating: Rating | null) => rating?.attendance === 'present' || rating?.attendance === 'limited';

/** Minuten: eingetragen oder geschätzt wie bei Terminen des Teams; ohne Bewertung die geplante Dauer. */
function minutesOf(session: OtherTeamSession): number {
  const { event, rating } = session;
  const minutes = rating && tookPart(rating) ? sessionMinutes(event, rating) : plannedMinutes(event) || DEFAULT_TRAINING_DURATION;
  return Math.min(EXTRA_MINUTES_MAX, Math.max(1, Math.round(minutes)));
}

/**
 * Vorschläge aus dem anderen Team: vergangene Termine der letzten {@link IMPORT_WINDOW_DAYS} Tage, bei denen der Spieler
 * nicht als abwesend eingetragen ist. Neueste zuerst; schon übernommene sind markiert.
 */
export function importCandidates(
  originTeamId: string,
  teamLabel: string,
  sessions: readonly OtherTeamSession[],
  existing: readonly ExtraSession[],
  today: string,
): ImportCandidate[] {
  const since = addDays(today, -(IMPORT_WINDOW_DAYS - 1));
  const taken = new Set(existing.map((session) => originSessionId(session.originTeamId, session.originEventId)).filter(Boolean));
  return sessions
    .filter(({ event, rating }) => event.date >= since && event.date <= today && (rating === null || tookPart(rating)))
    .map((session): ImportCandidate => {
      const exertion = session.selfExertion ?? session.event.exertion;
      return {
        originTeamId,
        teamLabel,
        originEventId: session.event.id,
        date: session.event.date,
        kind: session.event.type === 'Spiel' ? 'match' : 'training',
        minutes: minutesOf(session),
        exertion,
        exertionSource: session.selfExertion !== null ? 'self' : 'team',
        imported: taken.has(originSessionId(originTeamId, session.event.id)),
      };
    })
    .sort((a, b) => b.date.localeCompare(a.date) || a.originEventId.localeCompare(b.originEventId));
}

/** Eingabe zum Speichern eines Vorschlags (Rahmen „Zweites Team“, mit Ursprung). */
export function inputFromCandidate(candidate: ImportCandidate): ExtraSessionInput {
  return {
    date: candidate.date,
    kind: candidate.kind,
    minutes: candidate.minutes,
    exertion: candidate.exertion,
    setting: 'second-team',
    originTeamId: candidate.originTeamId,
    originEventId: candidate.originEventId,
  };
}

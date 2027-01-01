import type { ObservationKind } from '../../core/records/revoked-observations.service';

/** Was in der Einwilligungskarte gerade nachgefragt wird. */
export type Pending = 'grant' | 'status' | 'absences' | 'measurements' | 'maturity' | 'growthReviews' | 'wellness' | 'extraSessions' | ObservationKind;

/** Was die Rückfrage an Zahlen nennt. */
export interface PendingDetails {
  readonly name: string;
  readonly absences: number;
  readonly measurements: string;
  readonly growthReviews: number;
  readonly wellness: number;
  readonly extraSessions: number;
  readonly behaviorObservations: number;
  readonly competenceObservations: number;
}

/** Überschrift, Text und Knopfbeschriftung der Rückfrage. */
export function consentDialog(kind: Pending | null, details: PendingDetails): { readonly title: string; readonly text: string; readonly confirm: string } {
  const observations = kind === 'behaviorObservations' || kind === 'competenceObservations';
  return {
    title: kind === 'grant' ? 'Einwilligung dokumentieren?' : kind === 'status' ? 'Status zurücksetzen?' : observations ? 'Beobachtungen löschen?' : 'Gesundheitsdaten löschen?',
    text: dialogText(kind, details),
    confirm: kind === 'grant' ? 'Ja, liegt vor' : kind === 'status' ? 'Zurücksetzen' : 'Endgültig löschen',
  };
}

function dialogText(kind: Pending | null, details: PendingDetails): string {
  const { name } = details;
  switch (kind) {
    case 'grant':
      return `Bitte nur bestätigen, wenn die unterschriebene Einwilligung für ${name} vorliegt. Gespeichert werden das heutige Datum und dein Konto.`;
    case 'status':
      return `Status von ${name} wird auf „Fit“ gesetzt, „verletzt bis/seit“ wird gelöscht.`;
    case 'absences':
      return `Alle ${details.absences} Abwesenheiten/Verletzungen von ${name} werden gelöscht. Das lässt sich nicht rückgängig machen.`;
    case 'measurements':
      return `Alle ${details.measurements} von ${name} werden gelöscht. Das lässt sich nicht rückgängig machen.`;
    case 'growthReviews':
      return `Alle ${details.growthReviews} Prüfungen „Wachstum und Belastung“ von ${name} (Datum, Trainer, Maßnahme) werden gelöscht. Die Förderpläne selbst bleiben. Das lässt sich nicht rückgängig machen.`;
    case 'wellness':
      return `Alle ${details.wellness} Befinden-Angaben (Müdigkeit, Schlaf, Muskelkater, Stress, Beschwerden) von ${name} werden gelöscht. Die Anstrengung nach den Terminen bleibt. Das lässt sich nicht rückgängig machen.`;
    case 'extraSessions':
      return `Alle ${details.extraSessions} Einheiten außerhalb des Teams von ${name} werden gelöscht. Das lässt sich nicht rückgängig machen.`;
    case 'behaviorObservations':
      return `Alle ${details.behaviorObservations} Verhaltensbeobachtungen von ${name} werden gelöscht, auch die anderer Trainer. Das lässt sich nicht rückgängig machen.`;
    case 'competenceObservations':
      return `Alle ${details.competenceObservations} Kompetenzbeobachtungen von ${name} werden gelöscht, auch die anderer Trainer. Das lässt sich nicht rückgängig machen.`;
    case 'maturity':
      return `Die Angaben für den Reife-Kompass von ${name} (Größe der Eltern, Einverständnis der Eltern, Geschlecht für die Formel, Einordnung zur Wachstumsspitze) werden gelöscht. Ein Reifestand lässt sich danach nicht mehr berechnen. Das lässt sich nicht rückgängig machen.`;
    default:
      return '';
  }
}

/**
 * Beschwerden im Check-in (SCRUM-273): eine kurze freiwillige Frage „Hast du gerade Schmerzen oder fühlst du dich
 * krank?“ und – nur bei Schmerzen, ebenfalls freiwillig – die grobe Stelle aus einer festen Liste. Bewusst ohne
 * Schmerzskala, Freitext oder Diagnose (Datensparsamkeit, Gesundheitsdaten Minderjähriger).
 *
 * Gespeichert im Befinden (`players/{id}/wellness/{eventId}`, Felder `complaint` und `painArea`), also mit denselben
 * Lese-, Frist- und Löschregeln wie die vier Befindensfragen; zusätzlich nur mit der gesonderten Zusatz-Einwilligung
 * im Spielerdokument (`complaintConsent`, firestore.rules). Löschen nach Widerruf: Das Befinden wird als Ganzes
 * gelöscht (SCRUM-281), die Beschwerden damit auch.
 *
 * Auswertung ({@link complaintSignal}): Die jüngste Antwort der letzten {@link COMPLAINT_CURRENT_DAYS} Tage zählt.
 * - Schmerzen oder Krankheit → eigener, vorrangiger Prüfhinweis „Spieler persönlich prüfen – bei Bedarf medizinisch
 *   abklären“. Er steht NEBEN der Belastungsampel und dem Verfügbarkeitsstatus, wird von niedriger Last nie
 *   überstimmt und ändert beides nicht automatisch: kein automatisches „fit“, keine Diagnose, keine Sperre. Schmerzen
 *   zählen für die Belastungsstufe nur zusammen mit einem anderen Hinweis (Regelwerk 2.0, SCRUM-272, risk.ts).
 * - Keine Antwort → „keine Angabe“, nie „schmerzfrei“.
 * Normaler Muskelkater bleibt die eigene Befindensfrage (Hooper, SCRUM-138) und löst diesen Hinweis nicht aus.
 */
import { type Absence, absenceCoversDate, isInjuryAbsence } from '../records/absence';
import { addDays, formatDate } from '../shared/dates';

export const COMPLAINTS = ['none', 'pain', 'ill'] as const;
export type Complaint = (typeof COMPLAINTS)[number];

/** Antworten für Spieler und Eltern (Ich-Form wie die übrigen Fragen). */
export const COMPLAINT_OPTIONS: Readonly<Record<Complaint, string>> = {
  none: 'Nein, keine Beschwerden',
  pain: 'Ja, Schmerzen (mehr als normaler Muskelkater)',
  ill: 'Ja, ich fühle mich krank',
};

/** Grobe Stelle, feste kurze Liste (typische Stellen im Jugendfußball); keine weiteren Details. */
export const PAIN_AREAS = ['knee', 'heelFoot', 'ankle', 'shinCalf', 'thigh', 'hipGroin', 'back', 'other'] as const;
export type PainArea = (typeof PAIN_AREAS)[number];
export const PAIN_AREA_LABELS: Readonly<Record<PainArea, string>> = {
  knee: 'Knie',
  heelFoot: 'Ferse/Fuß',
  ankle: 'Sprunggelenk',
  shinCalf: 'Schienbein/Wade',
  thigh: 'Oberschenkel',
  hipGroin: 'Hüfte/Leiste',
  back: 'Rücken',
  other: 'Andere Stelle',
};

export const COMPLAINT_QUESTION = 'Hast du gerade Schmerzen oder fühlst du dich krank?';
export const PAIN_AREA_QUESTION = 'Wo? (nur bei Schmerzen)';

export interface ComplaintAnswer {
  readonly complaint: Complaint | null;
  readonly painArea: PainArea | null;
}
export const NO_COMPLAINT: ComplaintAnswer = { complaint: null, painArea: null };

export function complaintFromDoc(data: Readonly<Record<string, unknown>>): ComplaintAnswer {
  const complaint = COMPLAINTS.find((value) => value === data['complaint']) ?? null;
  const painArea = complaint === 'pain' ? (PAIN_AREAS.find((value) => value === data['painArea']) ?? null) : null;
  return { complaint, painArea };
}

/** Felder für das Befinden-Dokument: nur Beantwortetes (die Stelle nur bei Schmerzen). */
export function docFromComplaint(answer: ComplaintAnswer): Record<string, unknown> {
  if (answer.complaint === null) return {};
  return answer.complaint === 'pain' && answer.painArea ? { complaint: 'pain', painArea: answer.painArea } : { complaint: answer.complaint };
}

/** Kurztext einer Antwort für Verläufe, z. B. „Schmerzen (Knie)“; null = keine Angabe. */
export function complaintLabel(answer: Partial<ComplaintAnswer>): string | null {
  switch (answer.complaint) {
    case 'pain':
      return answer.painArea ? `Schmerzen (${PAIN_AREA_LABELS[answer.painArea]})` : 'Schmerzen';
    case 'ill':
      return 'fühlt sich krank';
    case 'none':
      return 'keine Beschwerden';
    default:
      return null;
  }
}

/** So alt darf die jüngste Antwort höchstens sein, damit sie als aktuell zählt (wie beim Befinden). */
export const COMPLAINT_CURRENT_DAYS = 7;

/** Prüfhinweis, wörtlich so in Profil, Verlauf und Hinweisen. */
export const COMPLAINT_ACTION = 'Spieler persönlich prüfen – bei Bedarf medizinisch abklären lassen.';
/** Klarstellung: Der Hinweis entscheidet nichts. */
export const COMPLAINT_NO_DECISION =
  'Kein automatisches Okay und keine automatische Sperre: Über Training und Einsatz entscheiden Trainerteam bzw. medizinische Betreuung.';

export type ComplaintSignal =
  | { readonly state: 'reported'; readonly complaint: 'pain' | 'ill'; readonly painArea: PainArea | null; readonly date: string }
  | { readonly state: 'none'; readonly date: string }
  | { readonly state: 'unknown' };

/**
 * Aktueller Stand zum Tag `today` (ISO) aus den Befindensantworten: jüngste beantwortete Frage der letzten
 * {@link COMPLAINT_CURRENT_DAYS} Tage (bis einschließlich `today`). Ohne Antwort „unknown“ (= keine Angabe).
 */
export function complaintSignal(
  entries: readonly (Partial<ComplaintAnswer> & { readonly date: string; readonly updatedAt?: Date | null })[],
  today: string,
): ComplaintSignal {
  const from = addDays(today, -(COMPLAINT_CURRENT_DAYS - 1));
  const latest = entries
    .filter((entry) => !!entry.complaint && entry.date >= from && entry.date <= today)
    .sort((a, b) => b.date.localeCompare(a.date) || (b.updatedAt?.getTime() ?? 0) - (a.updatedAt?.getTime() ?? 0))[0];
  if (!latest) return { state: 'unknown' };
  if (latest.complaint === 'none') return { state: 'none', date: latest.date };
  return { state: 'reported', complaint: latest.complaint as 'pain' | 'ill', painArea: latest.complaint === 'pain' ? (latest.painArea ?? null) : null, date: latest.date };
}

/** „Schmerzen (Knie) gemeldet am 28.11.2026“ bzw. „Krankheitsgefühl gemeldet am …“. */
export function complaintSignalText(signal: Extract<ComplaintSignal, { state: 'reported' }>): string {
  const what = signal.complaint === 'pain' ? (signal.painArea ? `Schmerzen (${PAIN_AREA_LABELS[signal.painArea]})` : 'Schmerzen') : 'Krankheitsgefühl';
  return `${what} gemeldet am ${formatDate(signal.date)}`;
}

/** Wie lange eine beendete Verletzung als Kontext „Rückkehr nach Verletzung“ gilt (wie die Belastungsampel). */
export const INJURY_CONTEXT_DAYS = 21;

/**
 * Vorverletzung als zeitlich begrenzter Kontext zum Tag `today`: laufende Verletzung (Status oder eingetragene
 * Verletzung) oder Rückkehr innerhalb von {@link INJURY_CONTEXT_DAYS} Tagen (gleiche Quelle wie die Belastungsampel:
 * „ca. verletzt bis“ und eingetragene Verletzungen). Nur ein Hinweistext, keine Bewertung; null = kein Kontext.
 */
export function injuryContext(
  player: { readonly status: string; readonly injuryUntil: string },
  absences: readonly Absence[],
  today: string,
): string | null {
  const injuries = absences.filter(isInjuryAbsence);
  if (player.status === 'Verletzt' || injuries.some((item) => absenceCoversDate(item, today))) {
    return 'Aktuell als verletzt eingetragen';
  }
  const ends = injuries.filter((item) => item.to && item.to < today).map((item) => item.to);
  if (player.injuryUntil && player.injuryUntil < today) ends.push(player.injuryUntil);
  const last = ends.sort().at(-1);
  if (!last || last < addDays(today, -INJURY_CONTEXT_DAYS)) return null;
  return `Rückkehr nach Verletzung (bis ${formatDate(last)})`;
}

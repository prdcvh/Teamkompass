/**
 * Beschwerden im Check-in (SCRUM-273): eine kurze freiwillige Frage „Hast du gerade Schmerzen oder fühlst du dich
 * krank?“ und – nur bei Schmerzen, beides ebenfalls freiwillig – die grobe Stelle aus einer festen Liste und die Stärke
 * 0–10 (SCRUM-296, PO-Entscheidung 22.12.2026: wer keine Schmerzen meldet, bekommt keine zusätzliche Frage). Bewusst
 * ohne Freitext oder Diagnose (Datensparsamkeit, Gesundheitsdaten Minderjähriger).
 *
 * Gespeichert im Befinden (`players/{id}/wellness/{eventId}`, Felder `complaint`, `painArea` und `painLevel`), also mit
 * denselben Lese-, Frist- und Löschregeln wie die vier Befindensfragen; zusätzlich nur mit der gesonderten Zusatz-Einwilligung
 * im Spielerdokument (`complaintConsent`, firestore.rules). Löschen nach Widerruf: Das Befinden wird als Ganzes
 * gelöscht (SCRUM-281), die Beschwerden damit auch.
 *
 * Auswertung ({@link complaintSignal}): Die jüngste Antwort der letzten {@link COMPLAINT_CURRENT_DAYS} Tage zählt.
 * - Schmerzen oder Krankheit → eigener, vorrangiger Prüfhinweis „Spieler persönlich prüfen – bei Bedarf medizinisch
 *   abklären“. Er steht NEBEN der Belastungsampel und dem Verfügbarkeitsstatus, wird von niedriger Last nie
 *   überstimmt und ändert beides nicht automatisch: kein automatisches „fit“, keine Diagnose, keine Sperre. Schmerzen
 *   zählen für die Belastungsstufe nur zusammen mit einem anderen Hinweis (Regelwerk 2.0, SCRUM-272, risk.ts).
 * - Keine Antwort → „keine Angabe“, nie „schmerzfrei“.
 * Normaler Muskelkater bleibt die eigene Befindensfrage (Hooper, SCRUM-138) und löst diesen Hinweis nicht aus – auch
 * nicht „Schmerz wiederholt“ (alert-rules.ts), das nur die gemeldete Stärke zählt. Die Belastungsstufe (risk.ts) nutzt
 * die Stärke nicht.
 */
import type { ScaleOption } from '../events/exertion';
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

/** Stärke der Schmerzen (SCRUM-296): ganze Zahl von 0 bis 10. */
export const PAIN_LEVEL_MAX = 10;
export const PAIN_LEVEL_QUESTION = 'Wie stark sind die Schmerzen? (freiwillig)';
export const PAIN_LEVEL_HINT = '0 = tut gar nicht weh, 10 = stärkster Schmerz, den man sich vorstellen kann.';
const PAIN_LEVEL_WORDS: Readonly<Record<number, string>> = { 0: 'keine', 5: 'mittel', 10: 'stärkste vorstellbare' };
export const PAIN_LEVEL_OPTIONS: readonly ScaleOption[] = Array.from({ length: PAIN_LEVEL_MAX + 1 }, (_, value) => {
  const word = PAIN_LEVEL_WORDS[value] ?? '';
  return { value, label: word ? `${value} · ${word}` : `${value} von ${PAIN_LEVEL_MAX}`, word, anchor: word !== '' };
});

export interface ComplaintAnswer {
  readonly complaint: Complaint | null;
  readonly painArea: PainArea | null;
  readonly painLevel: number | null;
}
export const NO_COMPLAINT: ComplaintAnswer = { complaint: null, painArea: null, painLevel: null };

const painLevelValue = (value: unknown) => (Number.isInteger(value) && (value as number) >= 0 && (value as number) <= PAIN_LEVEL_MAX ? (value as number) : null);

export function complaintFromDoc(data: Readonly<Record<string, unknown>>): ComplaintAnswer {
  const complaint = COMPLAINTS.find((value) => value === data['complaint']) ?? null;
  const painArea = complaint === 'pain' ? (PAIN_AREAS.find((value) => value === data['painArea']) ?? null) : null;
  const painLevel = complaint === 'pain' ? painLevelValue(data['painLevel']) : null;
  return { complaint, painArea, painLevel };
}

/** Felder für das Befinden-Dokument: nur Beantwortetes (Stelle und Stärke nur bei Schmerzen). */
export function docFromComplaint(answer: ComplaintAnswer): Record<string, unknown> {
  if (answer.complaint === null) return {};
  if (answer.complaint !== 'pain') return { complaint: answer.complaint };
  const painLevel = painLevelValue(answer.painLevel);
  return { complaint: 'pain', ...(answer.painArea ? { painArea: answer.painArea } : {}), ...(painLevel !== null ? { painLevel } : {}) };
}

/** „Schmerzen“, „Schmerzen (Knie)“, „Schmerzen (Knie, Stärke 7 von 10)“ – überall gleich. */
function painText(painArea: PainArea | null | undefined, painLevel: number | null | undefined): string {
  const details = [painArea ? PAIN_AREA_LABELS[painArea] : '', typeof painLevel === 'number' ? `Stärke ${painLevel} von ${PAIN_LEVEL_MAX}` : ''].filter(Boolean).join(', ');
  return details ? `Schmerzen (${details})` : 'Schmerzen';
}

/** Kurztext einer Antwort für Verläufe, z. B. „Schmerzen (Knie)“; null = keine Angabe. */
export function complaintLabel(answer: Partial<ComplaintAnswer>): string | null {
  switch (answer.complaint) {
    case 'pain':
      return painText(answer.painArea, answer.painLevel);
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
  | { readonly state: 'reported'; readonly complaint: 'pain' | 'ill'; readonly painArea: PainArea | null; readonly painLevel: number | null; readonly date: string }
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
  const pain = latest.complaint === 'pain';
  return { state: 'reported', complaint: latest.complaint as 'pain' | 'ill', painArea: pain ? (latest.painArea ?? null) : null, painLevel: pain ? (latest.painLevel ?? null) : null, date: latest.date };
}

/** „Schmerzen (Knie, Stärke 7 von 10) gemeldet am 28.11.2026“ bzw. „Krankheitsgefühl gemeldet am …“. */
export function complaintSignalText(signal: Extract<ComplaintSignal, { state: 'reported' }>): string {
  const what = signal.complaint === 'pain' ? painText(signal.painArea, signal.painLevel) : 'Krankheitsgefühl';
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

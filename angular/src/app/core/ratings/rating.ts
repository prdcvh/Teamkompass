/**
 * Spielerbewertung je Event: Modell, Gesamtnote und die reine Logik für Änderungen und Fortschritt.
 * Das Dokument `teams/{teamId}/events/{eventId}/ratings/{playerId}` ist mit der bisherigen App
 * identisch (siehe Alt-App app.js: normalizeRating, calculatedGrade, updateRating).
 * Noten sind Schulnoten: 1 = sehr gut … 6 = ungenügend; kleiner ist besser. Kompetenzstufen (SCRUM-188) werden als ihr
 * Schulnoten-Gegenwert gespeichert (4,5 / 3 / 1,5, siehe `rating-scale.ts`) und rechnen deshalb unverändert mit.
 */
import { LEVEL_OPTIONS, type RatingScale, isScaleValue } from './rating-scale';

export const ATTENDANCES = ['open', 'present', 'limited', 'absent', 'excluded'] as const;
export type Attendance = (typeof ATTENDANCES)[number];

export const ATTENDANCE_LABELS: Readonly<Record<Attendance, string>> = {
  open: 'Offen',
  present: 'Anwesend',
  limited: 'Teilweise',
  absent: 'Fehlt',
  excluded: 'Nicht im Kader',
};

export type AttendanceTone = 'none' | 'green' | 'amber' | 'red' | 'grey';

/** Dezente Zeilenfarbe je Anwesenheit bei diesem Event (offen = keine Farbe). */
export function attendanceTone(attendance: Attendance): AttendanceTone {
  switch (attendance) {
    case 'present':
      return 'green';
    case 'limited':
      return 'amber';
    case 'absent':
      return 'red';
    case 'excluded':
      return 'grey';
    default:
      return 'none';
  }
}

/** Die vier Teilnoten in der Reihenfolge der Bewertungsmatrix. */
export const GRADE_FIELDS = ['effort', 'technique', 'tactics', 'comprehension'] as const;
export type GradeField = (typeof GRADE_FIELDS)[number];

export const GRADE_LABELS: Readonly<Record<GradeField, string>> = {
  effort: 'Einsatz',
  technique: 'Fehlerquote',
  tactics: 'Spielwirkung',
  comprehension: 'Lernfähigkeit',
};

/**
 * Gewichtung der Gesamtnote: keine Teilnote darf allein dominieren. Einsatz und Fehlerquote bleiben mit
 * 30 % die stärksten Faktoren, Spielwirkung ist mit 25 % nahezu gleichwertig und Lernfähigkeit
 * bekommt mit 15 % ein Gewicht, das sie tatsächlich beeinflussen kann (gleiche Werte wie die bisherige App).
 */
export const GRADE_WEIGHTS: Readonly<Record<GradeField, number>> = { effort: 0.3, technique: 0.3, tactics: 0.25, comprehension: 0.15 };

export const MIN_GRADE = 1;
export const MAX_GRADE = 6;
export const MAX_GOALS_OR_ASSISTS = 20;
export const MAX_NOTE_LENGTH = 1000;

export type CountField = 'minutes' | 'goals' | 'assists';
export type RatingField = 'attendance' | GradeField | CountField | 'note';

export interface Rating {
  readonly attendance: Attendance;
  readonly effort: number | null;
  readonly technique: number | null;
  readonly tactics: number | null;
  readonly comprehension: number | null;
  readonly minutes: number | null;
  readonly goals: number | null;
  readonly assists: number | null;
  /** Kommentar zur Bewertung, nur für Trainer: Er steht in keiner Kopie für Spieler und Eltern (`player-view.ts`). */
  readonly note: string;
  /** Von der Abwesenheits-Automatik gesetzt und seither nicht angefasst. Eine Handänderung nimmt die Markierung weg. */
  readonly autoAbsence: boolean;
  /**
   * Von einer Absage gesetzt (SCRUM-175/205, siehe `rsvpAbsenceRating`) und seither nicht angefasst. Eine Handänderung
   * nimmt die Markierung weg (false); dann setzt eine spätere Zusage die Bewertung nicht mehr zurück. Fehlt = nie gesetzt.
   */
  readonly rsvpAbsence?: boolean;
  /**
   * Skala, mit der die Teilnoten vergeben wurden (SCRUM-188). Fehlt = Schulnoten (alle Bewertungen vor SCRUM-188).
   * Wird nur geschrieben, wenn gesetzt – eine Schulnoten-Bewertung ohne Feld bleibt Feld für Feld wie bisher.
   */
  readonly scale?: RatingScale;
  /**
   * Historische Gesamtnote ohne Einzelkriterien (SCRUM-259): Ältere Dokumente haben nur `grade` und keine (oder nicht
   * alle) Teilnoten. Die Gesamtnote zählt weiter für Notendurchschnitte (`calculatedGrade`), wird aber nie als Teilnote
   * ausgegeben – fehlende Teilnoten bleiben fehlend (null) und fließen in keine Kompetenz-/Domänenauswertung ein.
   * Fehlt = keine historische Gesamtnote (jedes vollständig in Teilnoten bewertete Dokument).
   */
  readonly legacyGrade?: number;
}

export const BLANK_RATING: Rating = {
  attendance: 'open',
  effort: null,
  technique: null,
  tactics: null,
  comprehension: null,
  minutes: null,
  goals: null,
  assists: null,
  note: '',
  autoAbsence: false,
};

export function roundGrade(value: number): number {
  return Math.round(value * 10) / 10;
}

/** Hat die Bewertung alle vier Teilnoten? */
function hasAllGrades(rating: Rating): boolean {
  return GRADE_FIELDS.every((field) => rating[field] !== null);
}

/**
 * Gesamtnote: gewichteter Schnitt der vier Teilnoten. Fehlt eine Teilnote, die historische Gesamtnote eines älteren
 * Dokuments (SCRUM-259), sonst null. Null auch bei „Fehlt“ und „Nicht im Kader“.
 */
export function calculatedGrade(rating: Rating): number | null {
  if (rating.attendance === 'absent' || rating.attendance === 'excluded') return null;
  if (!hasAllGrades(rating)) return rating.legacyGrade ?? null;
  let sum = 0;
  for (const field of GRADE_FIELDS) sum += (rating[field] as number) * GRADE_WEIGHTS[field];
  return roundGrade(sum);
}

/** Hinweis zu einer Gesamtnote aus Altdaten, für die es keine (vollständigen) Einzelkriterien gibt. */
export const LEGACY_GRADE_HINT = 'Historische Gesamtnote ohne Einzelkriterien';

/** Beruht die Gesamtnote auf einer historischen Gesamtnote statt auf vier Teilnoten (SCRUM-259)? */
export function isLegacyGrade(rating: Rating): boolean {
  return rating.legacyGrade !== undefined && !hasAllGrades(rating) && calculatedGrade(rating) !== null;
}

/** „2,3“; ohne Note „–“. */
export function gradeLabel(grade: number | null): string {
  return grade === null ? '–' : grade.toFixed(1).replace('.', ',');
}

/** Stufenwerte, die keine ganze Schulnote sind (1,5 und 4,5); 3 ist zugleich Schulnote. */
const LEVEL_ONLY_VALUES: readonly number[] = LEVEL_OPTIONS.map((option) => option.value).filter((value) => !Number.isInteger(value));

/**
 * Gespeicherter Teilnotenwert → Zahl. Gültig sind die Schulnoten 1–6 und die Stufenwerte 1,5 / 3 / 4,5 – unabhängig von
 * der Skala, damit auch Wege ohne Skalenangabe (Zusammenfassung je Spieler, Scout-Sicht) dieselben Zahlen sehen.
 * Bis SCRUM-188 konnte keine App einen halben Wert speichern; für jede bestehende Schulnote ändert sich also nichts.
 */
function gradeValue(value: unknown): number | null {
  if (value === '' || value === null || value === undefined) return null;
  const number = Number(value);
  if (LEVEL_ONLY_VALUES.includes(number)) return number;
  return Number.isInteger(number) && number >= MIN_GRADE && number <= MAX_GRADE ? number : null;
}

/** Eingabe aus dem Formular → Teilnote; nur Werte der Skala, mit der gerade bewertet wird. */
function inputGrade(value: string, scale: RatingScale): number | null {
  const number = gradeValue(value);
  return number !== null && isScaleValue(number, scale) ? number : null;
}

function hasGrade(rating: Rating): boolean {
  return GRADE_FIELDS.some((field) => rating[field] !== null);
}

/**
 * Skala, in der eine Bewertung angezeigt und weiter bearbeitet wird: hat sie schon eine Teilnote, ihre eigene (so mischt
 * ein Wechsel der Teamskala nie zwei Skalen in einer Bewertung); sonst die des Teams.
 */
export function ratingScaleOf(rating: Rating, teamScale: RatingScale): RatingScale {
  // Eine historische Gesamtnote ist immer eine Schulnote (sie stammt aus der Zeit vor SCRUM-188).
  return hasGrade(rating) || rating.legacyGrade !== undefined ? (rating.scale ?? 'grades') : teamScale;
}

function count(value: unknown, max: number): number | null {
  if (value === '' || value === null || value === undefined) return null;
  const number = Number(value);
  return Number.isFinite(number) && number >= 0 ? Math.min(Math.round(number), max) : null;
}

/**
 * Eingetragene Minuten (SCRUM-271): leer = keine Angabe (null); sonst eine Zahl von 0 bis zur Dauer des Termins (gerundet),
 * alles andere ungültig (undefined). Anders als bei Toren wird ein zu großer Wert nicht auf die Dauer abgeschnitten – aus
 * einem Tippfehler (250 statt 25) würde sonst ein scheinbarer Messwert.
 */
export function enteredMinutes(value: string, duration: number): number | null | undefined {
  if (value.trim() === '') return null;
  const number = Number(value);
  if (!Number.isFinite(number) || number < 0) return undefined;
  const minutes = Math.round(number);
  return minutes <= Math.max(0, duration) ? minutes : undefined;
}

/**
 * Dokument → Bewertung. Ältere Dokumente mit einer Gesamtnote `grade`, aber ohne (alle) Teilnoten, behalten diese als
 * historische Gesamtnote (`legacyGrade`, SCRUM-259); fehlende Teilnoten bleiben fehlend und werden nie aus der
 * Gesamtnote abgeleitet. Bei vier Teilnoten wird `grade` wie bisher ignoriert und neu gerechnet.
 */
export function ratingFromDoc(data: Readonly<Record<string, unknown>> | undefined): Rating {
  if (!data) return BLANK_RATING;
  const attendance = ATTENDANCES.find((value) => value === data['attendance']) ?? 'open';
  const grades = {
    effort: gradeValue(data['effort']),
    technique: gradeValue(data['technique']),
    tactics: gradeValue(data['tactics']),
    comprehension: gradeValue(data['comprehension']),
  };
  const legacyGrade = GRADE_FIELDS.every((field) => grades[field] !== null) ? null : gradeValue(data['grade']);
  return {
    attendance,
    ...grades,
    minutes: count(data['minutes'], 999),
    goals: count(data['goals'], MAX_GOALS_OR_ASSISTS),
    assists: count(data['assists'], MAX_GOALS_OR_ASSISTS),
    note: typeof data['note'] === 'string' ? data['note'] : '',
    autoAbsence: data['autoAbsence'] === true,
    ...(data['rsvpAbsence'] === true ? { rsvpAbsence: true } : {}),
    ...(data['scale'] === 'levels' || data['scale'] === 'grades' ? { scale: data['scale'] } : {}),
    ...(legacyGrade !== null ? { legacyGrade } : {}),
  };
}

/**
 * Bewertung → Dokumentfelder (gleiche Feldnamen und Leerwerte wie die bisherige App: '' statt null).
 * `autoAbsence` wird nur geschrieben, wenn es gesetzt ist oder gerade zurückgenommen wurde (`clearAuto`).
 */
export function docFromRating(rating: Rating, options: { clearAuto?: boolean } = {}): Record<string, unknown> {
  const grade = calculatedGrade(rating);
  const doc: Record<string, unknown> = {
    attendance: rating.attendance,
    grade: grade ?? '',
    effort: rating.effort ?? '',
    technique: rating.technique ?? '',
    tactics: rating.tactics ?? '',
    comprehension: rating.comprehension ?? '',
    minutes: rating.minutes ?? '',
    goals: rating.goals ?? '',
    assists: rating.assists ?? '',
    note: rating.note,
  };
  if (rating.autoAbsence) doc['autoAbsence'] = true;
  else if (options.clearAuto) doc['autoAbsence'] = false;
  // Markierung einer Absage (SCRUM-205): nur geschrieben, wenn gesetzt (true) oder gerade zurückgenommen (false).
  if (rating.rsvpAbsence !== undefined) doc['rsvpAbsence'] = rating.rsvpAbsence;
  // Skala (SCRUM-188): nur geschrieben, wenn gesetzt – Schulnoten-Bewertungen ohne Feld bleiben unverändert.
  if (rating.scale !== undefined) doc['scale'] = rating.scale;
  return doc;
}

export interface RatingChange {
  readonly rating: Rating;
  /** Die Handänderung hat eine automatisch (oder durch eine Absage) gesetzte Abwesenheit zur normalen gemacht. */
  readonly clearedAuto: boolean;
}

/**
 * Wendet eine Eingabe auf eine Bewertung an (wie `updateRating` der bisherigen App):
 * - Teilnoten und Zahlen kommen als Text aus dem Formular; leer = nicht erfasst.
 * - Minuten (Spiel und Training, SCRUM-271) gelten von 0 bis zur Dauer des Termins (`maxMinutes` = Spiel- bzw.
 *   Trainingsdauer); ein ungültiger Wert (größer, negativ, keine Zahl) wird nicht abgeschnitten, sondern nicht übernommen –
 *   die Bewertung bleibt unverändert. Tore/Vorlagen 0 bis 20.
 * - „Fehlt“ und „Nicht im Kader“ löschen Noten, Minuten, Tore und Vorlagen.
 * - Eine Handänderung macht aus einer automatisch gesetzten Abwesenheit eine normale.
 * - Teilnoten gelten in der Skala der Bewertung (`ratingScaleOf`, ohne Teilnote die des Teams, SCRUM-188); Stufen
 *   markieren die Bewertung mit `scale: 'levels'`, eine Schulnote auf einer zuvor so markierten, leeren Bewertung mit
 *   `scale: 'grades'`. Eine Bewertung ohne Markierung bekommt bei Schulnoten keine.
 */
export function applyChange(rating: Rating, field: RatingField, value: string, maxMinutes: number, teamScale: RatingScale = 'grades'): RatingChange {
  // Auch eine von einer Absage gesetzte Abwesenheit wird durch die Handänderung zu einer normalen (SCRUM-205).
  const clearedAuto = rating.autoAbsence || rating.rsvpAbsence === true;
  let next: Rating = { ...rating, autoAbsence: false, ...(rating.rsvpAbsence ? { rsvpAbsence: false } : {}) };
  switch (field) {
    case 'attendance': {
      const attendance = ATTENDANCES.find((entry) => entry === value);
      if (!attendance) return { rating, clearedAuto: false };
      next = { ...next, attendance };
      if (attendance === 'absent' || attendance === 'excluded') {
        // Wie die Teilnoten verfällt auch eine historische Gesamtnote (vorher wurde sie als vier Teilnoten gelöscht).
        const rest: { legacyGrade?: number } & Omit<Rating, 'legacyGrade'> = { ...next };
        delete rest.legacyGrade;
        next = { ...rest, effort: null, technique: null, tactics: null, comprehension: null, minutes: null, goals: null, assists: null };
      }
      break;
    }
    case 'effort':
    case 'technique':
    case 'tactics':
    case 'comprehension': {
      const scale = ratingScaleOf(rating, teamScale);
      next = { ...next, [field]: inputGrade(value, scale) };
      if (scale === 'levels' || rating.scale !== undefined) next = { ...next, scale };
      break;
    }
    case 'minutes': {
      // Ungültige Minuten: nichts ändern (auch keine bisher eingetragenen Minuten löschen).
      const minutes = enteredMinutes(value, maxMinutes);
      if (minutes === undefined) return { rating, clearedAuto: false };
      next = { ...next, minutes };
      break;
    }
    case 'goals':
    case 'assists':
      next = { ...next, [field]: count(value, MAX_GOALS_OR_ASSISTS) };
      break;
    case 'note':
      next = { ...next, note: value.slice(0, MAX_NOTE_LENGTH) };
      break;
  }
  return { rating: next, clearedAuto };
}

export type RatingView = 'all' | 'present' | 'missing';
export const RATING_VIEWS: readonly { readonly key: RatingView; readonly label: string }[] = [
  { key: 'all', label: 'Alle Spieler' },
  { key: 'present', label: 'Nur anwesend' },
  { key: 'missing', label: 'Nur fehlend' },
];

/** Filter der Bewertungsansicht („fehlend“ umfasst auch noch offene Spieler, wie in der bisherigen App). */
export function matchesView(rating: Rating, view: RatingView): boolean {
  if (view === 'present') return rating.attendance === 'present' || rating.attendance === 'limited';
  if (view === 'missing') return rating.attendance === 'absent' || rating.attendance === 'excluded' || rating.attendance === 'open';
  return true;
}

/** Erfasst ist, wer eine Gesamtnote hat oder bewusst als fehlend bzw. nicht im Kader markiert wurde. */
export function isRated(rating: Rating): boolean {
  return calculatedGrade(rating) !== null || rating.attendance === 'absent' || rating.attendance === 'excluded';
}

export function progress(ratings: readonly Rating[]): { done: number; total: number; share: number } {
  const done = ratings.filter(isRated).length;
  const total = ratings.length;
  return { done, total, share: total ? Math.round((done / total) * 100) : 0 };
}

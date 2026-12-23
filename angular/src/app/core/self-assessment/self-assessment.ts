/**
 * Freiwillige Selbsteinschätzung des Spielers zu den vier Verhaltens-Kriterien (SCRUM-406, docs/beobachtungsanker.md).
 *
 * Dokument `teams/{teamId}/players/{playerId}/selfAssessments/{criterionId}`: je Kriterium nur die letzte Antwort. Bewusst
 * eine Häufigkeit in Worten und keine Zahl oder Stufe 1–5: So lässt sie sich weder mit den Trainerbeobachtungen verrechnen
 * noch als Note lesen. Kein Freitext, kein Vergleich, keine Rückmeldung „gut/schlecht“.
 *
 * Wer (PO-Antwort „1a, 2a, 3a“): schreiben nur der Spieler selbst, lesen nur er und die Trainer (nicht die Eltern), ab 12
 * Jahren und nur mit dokumentierter Einwilligung. Die Regeln (firestore.rules, selfAssessments) prüfen dasselbe.
 */
import { BEHAVIOR_CRITERIA } from '../observations/behavior-observation';
import type { Player } from '../player/player';
import { ageFromBirthdate } from '../shared/dates';

/** Version der Sätze. Jede inhaltliche Änderung = neue Version; Antworten zu alten Sätzen werden nicht mehr angezeigt. */
export const SELF_ASSESSMENT_VERSION = 'selbst-1';
export const SELF_ASSESSMENT_MIN_AGE = 12;

export const SELF_ANSWERS = ['rarely', 'sometimes', 'often', 'mostly'] as const;
export type SelfAnswer = (typeof SELF_ANSWERS)[number];
export const SELF_ANSWER_LABELS: Readonly<Record<SelfAnswer, string>> = { rarely: 'selten', sometimes: 'manchmal', often: 'oft', mostly: 'fast immer' };

/** Sätze in Ich-Form (selbst-1), Reihenfolge und Kennungen wie bei den Trainerbeobachtungen. */
const STATEMENTS: Readonly<Record<string, string>> = {
  afterMistake: 'Nach einem Fehler mache ich gleich wieder mit.',
  communication: 'Ich rede auf dem Platz mit meinen Mitspielern.',
  responsibility: 'Ich übernehme Aufgaben, auch wenn es schwierig wird.',
  learning: 'Ich probiere neue Tipps im Training aus.',
};

export interface SelfStatement {
  readonly id: string;
  /** Name des Kriteriums (Anzeige beim Trainer). */
  readonly label: string;
  readonly text: string;
}

export const SELF_STATEMENTS: readonly SelfStatement[] = BEHAVIOR_CRITERIA.map((criterion) => ({ id: criterion.id, label: criterion.label, text: STATEMENTS[criterion.id] }));

export interface SelfAssessment {
  readonly criterionId: string;
  readonly answer: SelfAnswer;
  /** Zeitpunkt der Antwort (Server); null, wenn nicht lesbar. */
  readonly at: Date | null;
}

/** Warum die Selbsteinschätzung nicht angeboten wird; `null` = sie wird angeboten. */
export type SelfAssessmentBlock = 'consent' | 'birthdate' | 'age';

/** Einwilligung dokumentiert und mindestens 12 Jahre alt? Ohne Geburtsdatum sicherheitshalber nicht. */
export function selfAssessmentBlock(player: Pick<Player, 'consentStatus' | 'birthdate'>, now: Date = new Date()): SelfAssessmentBlock | null {
  if (player.consentStatus !== 'granted') return 'consent';
  const age = ageFromBirthdate(player.birthdate, now);
  if (age === null) return 'birthdate';
  return age < SELF_ASSESSMENT_MIN_AGE ? 'age' : null;
}

export const BLOCK_TEXTS: Readonly<Record<SelfAssessmentBlock, string>> = {
  consent: 'Wird dem Spieler erst angeboten, wenn die Einwilligung im Profil dokumentiert ist.',
  birthdate: `Wird erst ab ${SELF_ASSESSMENT_MIN_AGE} Jahren angeboten. Im Profil fehlt das Geburtsdatum.`,
  age: `Wird erst ab ${SELF_ASSESSMENT_MIN_AGE} Jahren angeboten.`,
};

export function docFromSelfAssessment(playerId: string, answer: SelfAnswer, byUid: string): Record<string, unknown> {
  return { playerId, framework: SELF_ASSESSMENT_VERSION, answer, byUid };
}

/** Unbekannte Kriterien, Antworten oder Fassungen der Sätze werden nicht angezeigt. */
export function selfAssessmentFromDoc(id: string, data: Readonly<Record<string, unknown>>): SelfAssessment | null {
  const answer = SELF_ANSWERS.find((entry) => entry === data['answer']);
  if (!answer || data['framework'] !== SELF_ASSESSMENT_VERSION || !SELF_STATEMENTS.some((statement) => statement.id === id)) return null;
  const raw = data['updatedAt'];
  const at = raw instanceof Date ? raw : ((raw as { toDate?: () => Date } | null | undefined)?.toDate?.() ?? null);
  return { criterionId: id, answer, at };
}

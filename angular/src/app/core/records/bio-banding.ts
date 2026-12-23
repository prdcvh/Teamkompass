/**
 * Bio-Banding (SCRUM-191): Trainingsgruppen nach biologischer Reife statt nach Alter vorschlagen.
 *
 * QUELLE DER BÄNDER
 *   Premier League, „Bio-Banding“ (https://premierleague.com/news/58833) und Cumming et al., Bio-Banding in Sport
 *   (Sport for Life 2017): Spieler werden nach dem Anteil der erwarteten Erwachsenengröße (Khamis-Roche, siehe
 *   maturity.ts) in Bänder gelegt. Üblich sind: unter 85 %, 85–90 %, 90–95 %, über 95 %.
 *
 * ZUORDNUNG (am auf eine Nachkommastelle gerundeten Wert, so wie er im Profil steht). Die Bänder sind reine
 * Prozentgruppen, keine Aussage „früh“ oder „spät“ (die gibt es nur im Team-Vergleich, maturity-comparison.ts).
 *   unter 85 %          → Band 1
 *   85 % bis unter 90 % → Band 2
 *   90 % bis 95 %       → Band 3 (95,0 gehört noch dazu)
 *   über 95 %           → Band 4
 *
 * Der Vorschlag ist nur eine Hilfe, der Trainer entscheidet. Er nutzt die jüngste Messung je Spieler (nur Spieler
 * von 12 bis 15 Jahren mit Reifestand); alle anderen bekommen keinen Vorschlag.
 *
 * GLEICHE PRÜFUNG WIE IM PROFIL (SCRUM-389): Ob ein Spieler eingeordnet wird, entscheidet `assessMaturity`
 * (maturity-assessment.ts), dieselbe Funktion wie in der Reife-Karte im Profil. Ist der jüngste Wert veraltet (älter
 * als 90 Tage) oder widersprüchlich (z. B. zur Prüfung markierte Messung), kommt der Spieler in keine Gruppe, sondern
 * in die Zeile „nicht eingeordnet“ mit dem Grund.
 */
import type { ConsentStatus } from '../player/player';
import { type MaturityInputs, type MaturityPoint, decimalAge, inMaturityAgeRange, maturityInputsForCalculation, roundPercent } from './maturity';
import { type MaturityAssessmentStatus, assessMaturity } from './maturity-assessment';
import type { Measurement } from './measurement';

export type BioBand = 1 | 2 | 3 | 4;

export interface BioBandInfo {
  readonly band: BioBand;
  readonly label: string;
}

export const BIO_BANDS: readonly BioBandInfo[] = [
  { band: 1, label: 'unter 85 %' },
  { band: 2, label: '85 bis unter 90 %' },
  { band: 3, label: '90 bis 95 %' },
  { band: 4, label: 'über 95 %' },
];

/** Hinweistext für den Trainer: wozu Bio-Banding gut ist. */
export const BIO_BANDING_HINT =
  'Bio-Banding teilt Spieler nach körperlicher Reife statt nach Alter ein. Früh entwickelte Spieler können sich dann nicht mehr auf ihre Kraft verlassen und spielen technischer, spät entwickelte übernehmen mehr Verantwortung. Das ist nur ein Vorschlag aus dem Reifestand, der Trainer entscheidet.';

/** Band zum Prozentwert der erwarteten Erwachsenengröße (geprüft am auf 0,1 gerundeten Wert). */
export function bioBand(percent: number): BioBand {
  const rounded = roundPercent(percent);
  if (rounded < 85) return 1;
  if (rounded < 90) return 2;
  if (rounded <= 95) return 3;
  return 4;
}

export interface BioBandingPlayer {
  readonly id: string;
  readonly name: string;
  readonly birthdate: string;
  /** Bei „widerrufen“ gibt es keinen Vorschlag für den Spieler (SCRUM-252). */
  readonly consentStatus?: ConsentStatus;
}

export interface BioBandingData {
  readonly inputs: MaturityInputs;
  readonly measurements: readonly Measurement[];
}

export interface BioBandingMember {
  readonly id: string;
  readonly name: string;
  readonly point: MaturityPoint;
}

export interface BioBandingGroup extends BioBandInfo {
  /** Spieler dieses Bandes, aufsteigend nach Prozent. */
  readonly players: readonly BioBandingMember[];
}

/** Spieler mit Reifewert, der nicht belastbar ist: keine Gruppe, stattdessen Status und Ursachen aus `assessMaturity`. */
export interface BioBandingUnclassified {
  readonly id: string;
  readonly name: string;
  readonly status: Extract<MaturityAssessmentStatus, 'stale' | 'uncertain'>;
  /** Wie im Profil: „nicht eingeordnet – Messung veraltet“ bzw. „Einordnung unsicher – prüfen“. */
  readonly statusText: string;
  readonly causes: readonly string[];
}

export interface BioBandingSuggestion {
  /** Immer alle vier Bänder, auch leere. */
  readonly groups: readonly BioBandingGroup[];
  /** Spieler mit veraltetem oder unsicherem Reifewert (SCRUM-389), nach Name sortiert. */
  readonly unclassified: readonly BioBandingUnclassified[];
  /** Spieler ohne Vorschlag (kein Reifestand, außerhalb 12–15 Jahren oder Daten nicht geladen). */
  readonly withoutValue: number;
}

/**
 * Vorschlag für Gruppen. Spieler mit widerrufener Einwilligung bekommen nie einen Wert, auch wenn Daten übergeben
 * werden (SCRUM-252). `data` ist null/fehlt für einen Spieler, dessen Angaben nicht geladen werden konnten – er zählt
 * dann zu den Spielern ohne Vorschlag. `today` bestimmt, wer 12 bis 15 Jahre alt ist.
 */
export function suggestBioBanding(players: readonly BioBandingPlayer[], data: ReadonlyMap<string, BioBandingData | null>, today: string): BioBandingSuggestion {
  const members: Record<BioBand, BioBandingMember[]> = { 1: [], 2: [], 3: [], 4: [] };
  const unclassified: BioBandingUnclassified[] = [];
  let withoutValue = 0;
  for (const player of players) {
    const entry = data.get(player.id);
    const assessment = entry && inMaturityAgeRange(decimalAge(player.birthdate, today)) ? assessMaturity(entry.measurements, player.birthdate, maturityInputsForCalculation(entry.inputs, player), today) : null;
    if (!assessment || assessment.status === 'not-calculated' || !assessment.latest) {
      withoutValue += 1;
      continue;
    }
    if (assessment.status === 'usable') {
      members[bioBand(assessment.latest.percent)].push({ id: player.id, name: player.name, point: assessment.latest });
    } else {
      unclassified.push({ id: player.id, name: player.name, status: assessment.status, statusText: assessment.statusText, causes: assessment.causes });
    }
  }
  const groups = BIO_BANDS.map((info) => ({
    ...info,
    players: members[info.band].sort((a, b) => a.point.percent - b.point.percent || a.name.localeCompare(b.name, 'de')),
  }));
  unclassified.sort((a, b) => a.name.localeCompare(b.name, 'de'));
  return { groups, unclassified, withoutValue };
}

/**
 * Einwilligung für Gesundheitsdaten (SCRUM-245, PO-Entscheidung zu SCRUM-173 vom 02.11.2026):
 * - „widerrufen“: Spieler, Eltern und Medizin sehen keine Gesundheitsdaten mehr (die Regeln sperren das Lesen), der
 *   Trainer sieht alles und bekommt die Aufgabe „Daten prüfen und löschen“ – gelöscht wird nie automatisch.
 * - „widerrufen“, Speichern (SCRUM-578): in jedem Team keine neuen oder geänderten Abwesenheiten, Messwerte, Feldtests und
 *   Gesundheitsangaben am Spieler; Löschen, „Fit“ und eine neue Einwilligung gehen.
 * - „offen“ in den eigenen Teams: alles wie bisher.
 * - Fremde Vereine (jedes Team außer den eigenen): Gesundheitsdaten nur mit dokumentierter Einwilligung.
 * Die Regeln (firestore.rules, `isOwnTeam`) entscheiden; die App zeigt dieselbe Grenze vorher an.
 */
import { formatDate } from '../shared/dates';
import type { Player } from './player';

/** Die eigenen Teams (1. FC Königstein). Gleiche Liste wie `isOwnTeam()` in firestore.rules (tests/consent.test.mjs). */
export const OWN_TEAM_IDS: readonly string[] = ['mein-team', 'U14', 'U15', 'U17', 'U19'];

/** Gilt für dieses Team die volle Sperre ohne dokumentierte Einwilligung (fremder Verein)? */
export function requiresDocumentedConsent(teamId: string): boolean {
  return !OWN_TEAM_IDS.includes(teamId);
}

/** Dürfen für diesen Spieler Gesundheitsdaten gespeichert werden (Status außer „Fit“, Abwesenheiten, Messwerte, Absagegrund)? */
export function mayStoreHealth(player: Pick<Player, 'consentStatus'> | null | undefined, teamId: string): boolean {
  return !requiresDocumentedConsent(teamId) || player?.consentStatus === 'granted';
}

/** Stand der Einwilligung für den Trainer: „widerrufen“, „offen“ (fremder Verein: gesperrt) oder „dokumentiert am … von …“. */
export function consentStateLabel(player: Pick<Player, 'consentStatus' | 'consentDate' | 'consentBy'>, teamId: string): string {
  if (player.consentStatus === 'revoked') return 'widerrufen';
  if (player.consentStatus === 'pending') return requiresDocumentedConsent(teamId) ? 'offen – Gesundheitsdaten gesperrt' : 'offen';
  const parts = ['dokumentiert'];
  if (player.consentDate) parts.push(`am ${formatDate(player.consentDate)}`);
  if (player.consentBy) parts.push(`von ${player.consentBy}`);
  return parts.join(' ');
}

/** Darf der Spieler bzw. dürfen die Eltern bei einer Absage einen Grund angeben? */
export function mayGiveReason(player: Pick<Player, 'consentStatus'> | null | undefined, teamId: string): boolean {
  return player?.consentStatus !== 'revoked' && mayStoreHealth(player, teamId);
}

/**
 * Bleibt der Grund einer Abwesenheit oder Absage aus dem Kommentar der Bewertung heraus (SCRUM-248)? Ja bei
 * widerrufener Einwilligung: Dann schreibt die App keinen neuen Grund in die Bewertung, obwohl den nur Trainer lesen.
 */
export function hidesHealthReason(player: Pick<Player, 'consentStatus'> | null | undefined): boolean {
  return player?.consentStatus === 'revoked';
}

/** Hinweis, wenn Speichern gesperrt ist. */
export function healthLockedMessage(name: string): string {
  return `Für ${name} fehlt die dokumentierte Einwilligung. Gesundheitsdaten (Verletzung, Abwesenheit mit Grund, Messwerte) lassen sich erst speichern, wenn die Einwilligung im Profil dokumentiert ist.`;
}

/** Hinweis nach einem Widerruf (SCRUM-578). */
export function healthRevokedMessage(name: string): string {
  return `Die Einwilligung für Gesundheitsdaten von ${name} ist widerrufen. Neue oder geänderte Angaben (Verletzung, Status, Abwesenheit, Messwerte) lassen sich nicht speichern. Löschen und „Fit“ gehen weiter.`;
}

/** Warum sich für den Spieler keine Gesundheitsdaten neu speichern oder ändern lassen; leer = es geht. */
export function healthLockText(player: Pick<Player, 'consentStatus' | 'name'>, teamId: string): string {
  if (player.consentStatus === 'revoked') return healthRevokedMessage(player.name);
  return mayStoreHealth(player, teamId) ? '' : healthLockedMessage(player.name);
}

/** Gesundheitsangaben im Spielerdokument selbst (Status außer „Fit“, „verletzt bis/seit“)? */
export function hasHealthFields(player: Pick<Player, 'status' | 'injuryUntil' | 'injuredSince'>): boolean {
  return player.status !== 'Fit' || !!player.injuryUntil || !!player.injuredSince;
}

/** Hinweis für Spieler und Eltern, wenn die Gesundheitsdaten ausgeblendet sind. */
export const HEALTH_HIDDEN_TEXT =
  'Die Einwilligung für Gesundheitsdaten ist widerrufen. Status, Verletzungen, Abwesenheiten und Messwerte werden hier deshalb nicht angezeigt.';

/** Einwilligungstext aus SCRUM-173 (vom PO am 02.11.2026 freigegeben; Prüfung durch Verein/Datenschutzbeauftragten empfohlen). */
export const CONSENT_TITLE = 'Einwilligung in die Verarbeitung von Gesundheitsdaten in TeamKompass';

export function consentTextParagraphs(club: string): readonly string[] {
  const who = club.trim() || '(Name Verein/Team)';
  return [
    `Wir (${who}) nutzen TeamKompass, um Training und Spiele zu planen. Dafür speichern wir Leistungsdaten (Noten, Anwesenheit, Einsatzzeiten).`,
    'Mit deiner / Ihrer Einwilligung speichern wir zusätzlich Gesundheitsdaten: Verletzungen und Ausfälle, Größe und Gewicht sowie, falls genutzt, deine Angaben zu Müdigkeit, Schlaf, Muskelkater und Stress. Sie dienen nur dazu, die Belastung zu steuern und Verletzungen vorzubeugen.',
    'Sehen können sie: das Trainerteam, und nur die eigenen Daten du selbst bzw. deine Eltern. [Medizin-Rolle: nur falls vorhanden.]',
    'Die Einwilligung ist freiwillig; ohne sie darfst du / darf Ihr Kind trotzdem mitspielen, wir speichern dann keine Gesundheitsdaten.',
    'Bei Spielern unter 16 Jahren geben die Eltern die Einwilligung, ab 16 geben sie Spieler und Eltern gemeinsam.',
    'Du kannst / Sie können sie jederzeit ohne Angabe von Gründen widerrufen, mit Wirkung für die Zukunft; die bis dahin erfolgte Verarbeitung bleibt rechtmäßig. Widerruf an: [Kontakt]. Wir löschen die Daten dann auf Wunsch.',
  ];
}

export const CONSENT_SIGNATURE_LINE = 'Datum, Name, Unterschrift Spieler/Eltern';

/**
 * Gesonderte Zusatz-Einwilligung für die Check-in-Frage nach Schmerzen/Krankheit (SCRUM-273). Bewusst getrennt vom
 * Haupttext (der nur Müdigkeit, Schlaf, Muskelkater und Stress nennt): ohne eigenes Kreuz und Unterschrift wird die
 * Frage nicht gestellt. ENTWURF – Freigabe durch den PO bzw. Verein/Datenschutzbeauftragten offen.
 */
export const COMPLAINT_CONSENT_TITLE = 'Zusatz (freiwillig, gesondert): Frage nach Schmerzen oder Krankheit im Check-in';
export const COMPLAINT_CONSENT_TEXT =
  'Ich bin / wir sind zusätzlich einverstanden, dass im Check-in nach Training und Spiel freiwillig gefragt wird, ob gerade Schmerzen (mehr als normaler Muskelkater) bestehen oder ein Krankheitsgefühl, und bei Schmerzen grob die Stelle (z. B. Knie, Ferse/Fuß) und wie stark sie sind (Zahl von 0 bis 10). Es gibt keinen Freitext und keine Diagnose: Die Angabe ist nur ein Hinweis an das Trainerteam (und ggf. die medizinische Betreuung), den Spieler persönlich anzusprechen. Über Training und Einsatz entscheiden weiterhin Menschen. Diese Zusatz-Einwilligung kann getrennt widerrufen werden; dann wird nicht mehr gefragt und die Angaben werden auf Wunsch gelöscht.';

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char] ?? char);
}

/** Druckfassung (für `FileOutput.print`): Text, Name des Spielers und Unterschriftszeile. */
export function consentPrintHtml(club: string, playerName: string): string {
  const paragraphs = consentTextParagraphs(club)
    .map((text) => `<p>${escapeHtml(text)}</p>`)
    .join('');
  return `<!doctype html><html lang="de"><head><meta charset="utf-8"><title>${escapeHtml(CONSENT_TITLE)}</title></head><body><h1>${escapeHtml(CONSENT_TITLE)}</h1><p class="player">Spieler/in: <strong>${escapeHtml(playerName)}</strong></p>${paragraphs}<div class="sign"><span></span><p>${escapeHtml(CONSENT_SIGNATURE_LINE)}</p></div><div class="sign"><span></span><p>${escapeHtml(CONSENT_SIGNATURE_LINE)}</p></div><h2>${escapeHtml(COMPLAINT_CONSENT_TITLE)}</h2><p>&#9744; ${escapeHtml(COMPLAINT_CONSENT_TEXT)}</p><div class="sign"><span></span><p>${escapeHtml(CONSENT_SIGNATURE_LINE)}</p></div></body></html>`;
}

export const CONSENT_PRINT_CSS = `
  body { font-family: system-ui, sans-serif; color: #111; line-height: 1.5; max-width: 720px; }
  h1 { font-size: 20px; }
  h2 { font-size: 16px; margin-top: 40px; }
  .player { margin: 12px 0 20px; }
  .sign { margin-top: 48px; }
  .sign span { display: block; border-bottom: 1px solid #111; height: 24px; }
  .sign p { margin: 4px 0 0; font-size: 12px; color: #444; }
  @media print { body { margin: 18mm; } }
`;

/**
 * Anstrengung und Befinden (SCRUM-138) in einer Sicherung: Der Export enthält sie, eingespielt werden sie nicht
 * (SCRUM-417, PO-Entscheidung 22.12.2026). Die Regeln lassen nur Spieler und Eltern solche Angaben anlegen, weil sich
 * nicht prüfen lässt, ob Werte wirklich aus einer Sicherung stammen. Wer eine Sicherung einspielt, erfährt vorher und
 * nachher, wie viele Angaben der Datei das betrifft. Reine Funktionen.
 */
import type { Backup } from './backup-import';

/** Angaben des Spielers nach einem Termin, wie sie in der Datei heißen. */
export const REPORT_GROUPS = ['selfReports', 'wellness'] as const;

/** Hinweis zu den nicht eingespielten Angaben; leer, wenn die Datei keine enthält. `done`: nach dem Einspielen. */
export function skippedReportsText(backup: Pick<Backup, (typeof REPORT_GROUPS)[number]>, done = false): string {
  const [exertion, wellness] = REPORT_GROUPS.map((name) => Object.values(backup[name]).reduce((sum, items) => sum + items.length, 0));
  const total = exertion + wellness;
  if (!total) return '';
  const count = `${total} ${total === 1 ? 'Angabe' : 'Angaben'} (Anstrengung: ${exertion}, Befinden: ${wellness})`;
  if (done) return `Anstrengung und Befinden wurden nicht zurückgeholt: ${count} aus der Datei.`;
  return (
    `Anstrengung und Befinden werden nicht zurückgeholt: Die Datei enthält dazu ${count}. ` +
    'Grund: Die App kann nicht prüfen, ob diese Werte echt sind. Angaben, die schon in der App stehen, bleiben unverändert.'
  );
}

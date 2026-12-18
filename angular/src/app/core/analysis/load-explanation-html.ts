/**
 * Kurzfassung der Belastungseinschätzung für die druckbaren Berichte (SCRUM-276): Spielerbericht und Belastungsprotokoll
 * zeigen dieselben Überschriften und Sätze wie das Spielerprofil. Jeder Text wird über `escape` maskiert (SCRUM-13).
 */
import {
  AGE_CONTEXT_NOTE,
  AGE_HEADING,
  CHECKS_HEADING,
  COMPARISON_HEADING,
  type LoadExplanation,
  NOTICED_HEADING,
} from './load-explanation';
import type { LoadSignal } from './load-status';

/** Hinweis auf den Verlauf im Profil (der Bericht wiederholt die Grafik nicht). */
export const GROWTH_CHART_HINT = 'Den Verlauf „Wachstum, Belastung und Befinden“ zeigt das Spielerprofil in der App.';

export function loadExplanationHtml(x: LoadExplanation, escape: (value: unknown) => string): string {
  const items = (texts: readonly string[]) => texts.map((text) => `<li>${escape(text)}</li>`).join('');
  const more = x.moreReasons ? `<p class="muted">Weitere Gründe: siehe technische Details.</p>` : '';
  const age = x.ageContext ? `<p class="muted"><strong>${escape(AGE_HEADING)}:</strong> ${escape(x.ageContext)} ${escape(AGE_CONTEXT_NOTE)}</p>` : '';
  const growth = x.growth ? `<p class="muted">${escape(GROWTH_CHART_HINT)}</p>` : '';
  return `<h3>${escape(NOTICED_HEADING)}</h3>
<ul class="lx-noticed">${items(x.noticed)}</ul>
${more}
<h3>${escape(CHECKS_HEADING)}</h3>
<ol class="lx-checks">${items(x.checks)}</ol>
${growth}
<p><strong>${escape(COMPARISON_HEADING)}:</strong> ${escape(x.comparison.text)}</p>
${age}`;
}

/** „Gründe mit Quelle“ für die technischen Details: jeder Hinweis mit seiner Datengrundlage. */
export function signalSourcesHtml(signals: readonly LoadSignal[], escape: (value: unknown) => string): string {
  if (!signals.length) return '';
  const items = signals.map((signal) => `<li>${escape(signal.label)}${signal.basis ? ` – ${escape(signal.basis)}` : ''}</li>`).join('');
  return `<p class="muted"><strong>Gründe mit Quelle:</strong></p>\n<ul class="muted">${items}</ul>`;
}

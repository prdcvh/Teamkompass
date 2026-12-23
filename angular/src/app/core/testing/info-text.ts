/** Text aller Hilfedialoge (`<tk-info>`) eines Bereichs – Gegenstück zu `visibleText` (SCRUM-467). */
export function infoText(element: Element): string {
  return [...element.querySelectorAll('tk-info')]
    .map((entry) => entry.textContent ?? '')
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim();
}

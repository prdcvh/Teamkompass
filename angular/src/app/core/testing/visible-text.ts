/**
 * Dauerhaft sichtbarer Text eines Bereichs (SCRUM-453): ohne die Hilfedialoge der Info-Knöpfe (`<tk-info>`) und ohne
 * zugeklappte Details (`[hidden]`). Damit prüfen Tests, dass Pflichthinweise sichtbar bleiben und nur die ausführliche
 * Erklärung auf Abruf wandert.
 */
export function visibleText(element: Element): string {
  const copy = element.cloneNode(true) as Element;
  copy.querySelectorAll('tk-info, [hidden]').forEach((entry) => entry.remove());
  return (copy.textContent ?? '').replace(/\s+/g, ' ').trim();
}

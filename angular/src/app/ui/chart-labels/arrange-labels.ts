/**
 * Setzt {@link placeLabels} auf ein gezeichnetes Diagramm um (SCRUM-477): misst Achsen, Punkte und Markierungslinien und
 * verschiebt Werte und Markierungs-Beschriftungen per `transform`. Die Zeichnung selbst bleibt unverändert.
 */
import { type Box, type LabelRequest, brokenDashes, markerCandidates, placeLabels, valueCandidates } from './place-labels';

const MOVABLE = 'text.value, text.marker-label';

/** Zurück an den gezeichneten Platz (z. B. nach dem Drehen des Geräts). */
export function resetLabels(svg: SVGSVGElement): void {
  for (const text of svg.querySelectorAll<SVGTextElement>(MOVABLE)) {
    text.style.removeProperty('transform');
    text.style.removeProperty('visibility');
  }
  for (const line of svg.querySelectorAll<SVGLineElement>('line.marker')) line.style.removeProperty('stroke-dasharray');
}

export function arrangeLabels(svg: SVGSVGElement): void {
  const all = <T extends SVGGraphicsElement>(selector: string) => [...svg.querySelectorAll<T>(selector)];
  const number = (el: Element, name: string) => Number(el.getAttribute(name));
  const obstacles: Box[] = [
    ...all('text.axis').filter((text) => text.style.visibility !== 'hidden').map((text) => text.getBBox()),
    ...all('.dot').map((dot) => dot.getBBox()),
  ];
  const lines = all<SVGLineElement>('line.marker').map((line) => ({ line, x: number(line, 'x1'), y1: number(line, 'y1'), y2: number(line, 'y2') }));
  const markers = all<SVGTextElement>('text.marker-label').map((text) => {
    const natural = text.getBBox();
    // Die Maße einzeln kopieren: `{ ...natural }` eines SVGRect wäre leer.
    const box = { x: natural.x, y: natural.y, width: natural.width, height: natural.height };
    return { text, natural, candidates: markerCandidates(number(text, 'x') - 4, box), required: true };
  });
  // Von rechts nach links: Der jüngste Wert bekommt den besten Platz und bleibt immer sichtbar.
  const values = all<SVGTextElement>('text.value')
    .reverse()
    .map((text, index) => {
      const natural = text.getBBox();
      const candidates = valueCandidates(number(text, 'x'), number(text, 'y') + 14, natural.width, natural.height);
      return { text, natural, candidates, required: index === 0 };
    });
  const labels: (LabelRequest & { text: SVGTextElement; natural: DOMRect })[] = [...markers, ...values];
  const { width, height } = svg.viewBox.baseVal;
  // Über der Zeichnung ist eine knappe halbe Zeile frei (Abstand zur Zeile mit dem Zeitraum).
  const breakable = lines.map(({ x, y1, y2 }) => ({ x: x - 3, y: y1, width: 6, height: y2 - y1 }));
  const places = placeLabels(labels, obstacles, { x: 0, y: -12, width, height: height + 12 }, breakable);
  places.forEach((place, index) => {
    const { text, natural } = labels[index];
    if (!place) text.style.visibility = 'hidden';
    else text.style.transform = `translate(${(place.x - natural.x).toFixed(1)}px, ${(place.y - natural.y).toFixed(1)}px)`;
  });
  const placed = places.filter((place) => place !== null);
  for (const { line, x, y1, y2 } of lines) {
    const dashes = brokenDashes(x, y1, y2, placed);
    if (dashes) line.style.strokeDasharray = dashes;
  }
}

import { type Box, brokenDashes, markerCandidates, placeLabels, valueCandidates } from './place-labels';

const bounds: Box = { x: 0, y: 0, width: 760, height: 340 };
const overlaps = (a: Box, b: Box) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
const inside = (box: Box) => box.x >= 0 && box.y >= 0 && box.x + box.width <= bounds.width && box.y + box.height <= bounds.height;

/** Werte mit Stufenname am Handy: zwei Zeilen, rund 140 × 78 Diagrammeinheiten. */
const value = (x: number, y: number, required = false) => ({ candidates: valueCandidates(x, y, 140, 78), required });

describe('Überschneidungsfreie Diagramm-Beschriftung (SCRUM-477)', () => {
  it('freier Platz: der Wert steht mittig über dem Punkt', () => {
    expect(placeLabels([value(400, 200)], [], bounds)).toEqual([{ x: 330, y: 112, width: 140, height: 78 }]);
  });

  it('erster Punkt neben der Achse, Punkt neben der Markierungslinie und dichte Nachbarn: nichts überschneidet sich', () => {
    const axis: Box = { x: 4, y: 100, width: 112, height: 40 };
    const marker: Box = { x: 397, y: 30, width: 6, height: 312 };
    const places = placeLabels([value(736, 121), value(440, 121), value(360, 194), value(128, 121)], [axis, marker], bounds);
    expect(places.every(Boolean)).toBe(true);
    const boxes = places as Box[];
    for (const [index, box] of boxes.entries()) {
      expect(inside(box)).toBe(true);
      for (const other of [axis, marker, ...boxes.slice(index + 1)]) expect(overlaps(box, other)).toBe(false);
    }
  });

  it('kein Platz: entfällt, außer die Beschriftung muss bleiben', () => {
    const full: Box = { x: 0, y: 0, width: 760, height: 340 };
    const places = placeLabels([value(400, 200), value(400, 200, true)], [full], bounds);
    expect(places[0]).toBeNull();
    expect(places[1]).not.toBeNull();
  });

  it('Markierung am rechten Rand steht links neben der Linie', () => {
    const natural: Box = { x: 690, y: -8, width: 260, height: 40 };
    const [place] = placeLabels([{ candidates: markerCandidates(686, natural), required: true }], [], { ...bounds, y: -12, height: 352 });
    expect(place).toEqual({ x: 422, y: -8, width: 260, height: 40 });
  });

  it('Markierungslinie wird gemieden; nur wenn es nicht anders geht, liegt ein Wert darauf und die Linie bekommt dort eine Lücke', () => {
    const line: Box = { x: 669, y: 30, width: 6, height: 300 };
    const [free] = placeLabels([value(540, 200, true)], [], bounds, [{ ...line, x: 597 }]);
    expect(overlaps(free!, { ...line, x: 597 })).toBe(false);
    // Letzter Punkt dicht hinter der Linie am rechten Rand: rechts ist kein Platz.
    const [last] = placeLabels([value(732, 200, true)], [], bounds, [line]);
    expect(overlaps(last!, line)).toBe(true);
    const dashes = brokenDashes(672, 30, 330, [last!])!.split(' ').map(Number);
    let y = 30;
    dashes.forEach((length, index) => {
      if (index % 2 === 0 && length > 0) expect(y + length <= last!.y || y >= last!.y + last!.height).toBe(true);
      y += length;
    });
    expect(brokenDashes(200, 30, 330, [last!])).toBeNull();
  });

  it('ein Wert steht nie näher an einem fremden Punkt als an seinem eigenen', () => {
    // Lage 1 ist frei, liegt aber am Nachbarpunkt; Lage 2 liegt am eigenen Punkt.
    const own = { x: 300, y: 200 };
    const other = { x: 200, y: 260 };
    const request = { candidates: [{ x: 205, y: 262, width: 80, height: 20 }, { x: 260, y: 170, width: 80, height: 20 }], required: false, point: own };
    expect(placeLabels([request], [], bounds, [], [own, other])).toEqual([request.candidates[1]]);
  });

  it('passt keine feste Lage, rückt der Wert bis an das Hindernis heran, statt zu entfallen', () => {
    // Zwischen Achse und Nachbarwert sind genau 137 Einheiten frei.
    const axis: Box = { x: 4, y: 150, width: 106, height: 200 };
    const neighbour: Box = { x: 247, y: 100, width: 500, height: 240 };
    const point = { x: 214, y: 200 };
    const request = { candidates: valueCandidates(point.x, point.y, 137, 44), required: false, point };
    expect(placeLabels([request], [axis, neighbour], { ...bounds, y: 146 })).toEqual([{ x: 110, y: 146, width: 137, height: 44 }]);
  });
});

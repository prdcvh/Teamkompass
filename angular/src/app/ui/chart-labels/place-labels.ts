/**
 * Überschneidungsfreie Lage für Diagramm-Beschriftungen (SCRUM-477): reine Geometrie ohne DOM, damit sie testbar ist.
 * Alle Angaben in Diagrammeinheiten.
 */
export interface Box {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export interface LabelRequest {
  /** Mögliche Lagen, die beste zuerst. */
  readonly candidates: readonly Box[];
  /** Muss sichtbar bleiben: Ist keine Lage frei, gewinnt die mit der kleinsten Überschneidung. */
  readonly required: boolean;
}

/** Abstand zwischen Punkt und Beschriftung (Radius des Punkts samt Rand, etwas Luft). */
const GAP = 10;
/** Seitlicher Versatz, wenn die Beschriftung am Punkt links- bzw. rechtsbündig steht. */
const EDGE = 8;
/** Seitlicher Mindestabstand zweier Beschriftungen, damit sie nicht wie ein Wort gelesen werden. */
const SPACE = 12;

/** Lagen eines Werts um seinen Punkt: darüber, darunter, daneben, zuletzt weiter weg darüber bzw. darunter. */
export function valueCandidates(px: number, py: number, width: number, height: number): Box[] {
  const columns = [px - width / 2, px - EDGE, px + EDGE - width, px - width / 4, px - (width * 3) / 4];
  const above = py - GAP - height;
  const below = py + GAP;
  const at = (x: number, y: number): Box => ({ x, y, width, height });
  return [
    ...columns.map((x) => at(x, above)),
    ...columns.map((x) => at(x, below)),
    at(px + GAP, py - height / 2),
    at(px - GAP - width, py - height / 2),
    ...columns.map((x) => at(x, above - height / 2)),
    ...columns.map((x) => at(x, below + height / 2)),
    at(px + GAP, above),
    at(px - GAP - width, above),
    at(px + GAP, below),
    at(px - GAP - width, below),
  ];
}

/** Lagen der Markierungs-Beschriftung: rechts oder links neben der Linie, sonst eine Zeile tiefer. */
export function markerCandidates(x: number, natural: Box): Box[] {
  const offset = natural.x - x;
  return [0, natural.height].flatMap((down) => [
    { ...natural, y: natural.y + down },
    { ...natural, x: x - offset - natural.width, y: natural.y + down },
  ]);
}

function overlapArea(a: Box, b: Box): number {
  const width = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x);
  const height = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y);
  return width > 0 && height > 0 ? width * height : 0;
}

/**
 * Vergibt die Lagen in der Reihenfolge der Anfragen (die wichtigste zuerst). Eine Lage ist frei, wenn sie ganz in
 * `bounds` liegt und weder ein Hindernis noch eine schon vergebene Beschriftung schneidet. Zuerst werden auch die
 * `breakable` Hindernisse (Markierungslinien) gemieden; geht das nicht, darf die Beschriftung darauf liegen, die Linie
 * wird dort unterbrochen ({@link brokenDashes}). Ohne freie Lage: `null` (weglassen), außer sie ist `required`.
 */
export function placeLabels(
  requests: readonly LabelRequest[],
  obstacles: readonly Box[],
  bounds: Box,
  breakable: readonly Box[] = [],
): (Box | null)[] {
  const taken = [...obstacles];
  return requests.map(({ candidates, required }) => {
    const outside = (box: Box) => box.width * box.height - overlapArea(box, bounds);
    const cost = (box: Box) => taken.reduce((sum, other) => sum + overlapArea(box, other), outside(box) * 10);
    const free = candidates.filter((box) => cost(box) < 0.5);
    let best = free.find((box) => breakable.every((line) => overlapArea(box, line) === 0)) ?? free[0] ?? null;
    if (!best && required) best = candidates.reduce((a, b) => (cost(b) < cost(a) ? b : a));
    if (best) taken.push({ ...best, x: best.x - SPACE, width: best.width + 2 * SPACE });
    return best;
  });
}

/**
 * `stroke-dasharray` für eine senkrechte Linie von `y1` bis `y2`: Striche wie gezeichnet (`dash`/`gap`), aber mit Lücke
 * überall dort, wo eine Beschriftung über der Linie liegt. Ohne Beschriftung darüber: `null` (Linie bleibt wie sie ist).
 */
export function brokenDashes(x: number, y1: number, y2: number, labels: readonly Box[], dash = 6, gap = 4): string | null {
  const covered = labels.filter((box) => box.x - 2 < x && x < box.x + box.width + 2 && box.y < y2 && box.y + box.height > y1);
  if (!covered.length) return null;
  const pattern: number[] = [];
  let end = y1;
  for (let start = y1; start < y2; start += dash + gap) {
    // Sichtbare Teile dieses Strichs: alles, was keine Beschriftung verdeckt.
    let parts: [number, number][] = [[start, Math.min(start + dash, y2)]];
    for (const box of covered) {
      parts = parts.flatMap(([from, to]): [number, number][] =>
        [
          [from, Math.min(to, box.y - 2)],
          [Math.max(from, box.y + box.height + 2), to],
        ].filter(([a, b]) => b - a > 0.5) as [number, number][],
      );
    }
    for (const [from, to] of parts.sort((a, b) => a[0] - b[0])) {
      if (pattern.length) pattern.push(from - end);
      else if (from > y1) pattern.push(0, from - y1);
      pattern.push(to - from);
      end = to;
    }
  }
  pattern.push(y2 - y1);
  return pattern.map((value) => +value.toFixed(1)).join(' ');
}

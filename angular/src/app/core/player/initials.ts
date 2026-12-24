/**
 * Kürzel eines Spielers für den Platzhalter anstelle eines Fotos (SCRUM-488, Vorgabe des PO): 2 Buchstaben des
 * Vornamens + 3 des Nachnamens, „Max Müller“ → „MaMül“. Gespeichert ist der Name in einem Feld, deshalb die Regel:
 * - Vorname = erstes Wort, Nachname = letztes Wort. Alles dazwischen zählt nicht: Zweitnamen und Zusätze wie
 *   „von“, „van“, „da“, „de“ („Jan van der Berg“ → „JaBer“).
 * - Gezählt werden nur Buchstaben: Bindestriche, Apostrophe und Punkte fallen weg („Jean-Luc O'Neil“ → „JeOne“).
 *   Angaben in Klammern, „Jr.“/„Sr.“ und Wörter ohne Buchstaben werden übersprungen.
 * - Jeder Teil beginnt groß, der Rest ist klein („MAX MÜLLER“ → „MaMül“). Zu kurze Namen bleiben so kurz, wie sie
 *   sind („Bo Li“ → „BoLi“); bei nur einem Wort sind es dessen erste 2 Buchstaben.
 * - Ohne einen Buchstaben: neutrales Zeichen.
 */
export const NO_INITIALS = '–';

const SUFFIX = /^(?:jr|sr)\.?$|^(?:jun|sen)\.$/i;
/** Ein Buchstabe samt angehängter Akzente (falls sie nicht zu einem Zeichen zusammengesetzt werden können). */
const LETTER = /\p{L}\p{M}*/gu;

function part(word: string, length: number): string {
  const [first = '', ...rest] = (word.match(LETTER) ?? []).slice(0, length);
  return first.toLocaleUpperCase('de') + rest.join('').toLocaleLowerCase('de');
}

export function playerInitials(name: string): string {
  const words = name
    .normalize('NFC')
    .replace(/\([^)]*\)/g, ' ')
    .split(/\s+/)
    .filter((word) => /\p{L}/u.test(word) && !SUFFIX.test(word));
  if (words.length === 0) return NO_INITIALS;
  return part(words[0], 2) + (words.length > 1 ? part(words[words.length - 1], 3) : '');
}

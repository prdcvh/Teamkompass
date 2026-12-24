import { activePath, activeTab, isMenuPath, isOutside, isTabPath, isBarrier, pageOf, pathOf } from '../shell/navigation';

/** Richtung eines Seitenwechsels; `none` = ohne Übergang. */
export type PageMove = 'forward' | 'back' | 'fade' | 'none';

export interface PageChange {
  readonly from: string;
  readonly to: string;
  /** Sprung im Verlauf (Zurück/Vor): so viele Einträge weiter; `null` = kein Sprung oder Ziel unbekannt. */
  readonly steps: number | null;
  /** Der Eintrag wurde ersetzt: So führt „‹“ zur übergeordneten Seite, wenn man nicht aus der App kam. */
  readonly replaced: boolean;
  /** Seitenleiste statt Tab-Leiste: Dort sind alle Menüeinträge gleichrangige Bereiche. */
  readonly sidebar: boolean;
}

/** Tiefe einer Seite: 0 = Bereich, 1 = Seite aus „Mehr“, 2 = einzelner Spieler, Termin usw., 3 = Live-Modus darüber. */
function level(path: string, sidebar: boolean): number {
  if (isOutside(path)) return 3;
  if (isTabPath(path) || path === '/ansicht' || (sidebar && isMenuPath(path))) return 0;
  return path === '/profile' || path.split('/').length > 2 ? 2 : 1;
}

/**
 * Wohin bewegt sich die Ansicht (SCRUM-315)? Tiefer von rechts herein, zurück nach rechts hinaus, zwischen Bereichen
 * überblenden. Gleiche Seite mit anderem Inhalt (Filter, anderer Spieler), Anmeldung, Teamwechsel und Abmelden: kein Übergang.
 */
export function pageMove({ from, to, steps, replaced, sidebar }: PageChange): PageMove {
  const [a, b] = [pathOf(from), pathOf(to)];
  const page = (path: string) => (path === '/profile' ? pageOf('/profile/x') : pageOf(path));
  if (page(a) === page(b) || [a, b].some((path) => isBarrier(path) || path === '/abmelden' || path === '/styleguide')) return 'none';
  const [here, there] = [level(a, sidebar), level(b, sidebar)];
  if (steps) {
    if (here === 0 && there === 0) return 'fade';
    // Zurück zu etwas Tieferem (Tab gewechselt, dann „Zurück“) ist kein Weg nach oben, sondern wieder der Tabwechsel.
    if (steps < 0) return there <= here ? 'back' : 'fade';
    return there >= here ? 'forward' : 'fade';
  }
  if (a.startsWith(`${b}/`) || (replaced && there <= here)) return here > 0 ? 'back' : 'fade';
  if (there > 0) return 'forward';
  const owner = sidebar ? activePath(a) : activeTab(a);
  return here > 0 && owner === b ? 'back' : 'fade';
}

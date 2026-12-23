import { DestroyRef, Injectable, Signal, inject, signal } from '@angular/core';

/** Ab dieser Breite (px) gilt die Desktop-Ansicht – derselbe Umbruch wie in der bisherigen App. */
export const MOBILE_MAX_WIDTH = 720;

/**
 * Media-Query in em statt px (SCRUM-313): Stellt jemand im Browser größere Schrift ein, rückt der Umbruch mit – bei 200 %
 * zeigt schon ein 1440 px breites Fenster die Handy-Ansicht, statt Tabellen über den Rand zu schieben. 16 px = 1em.
 */
export const maxWidth = (px: number): string => `(max-width: ${px / 16}em)`;

/**
 * Meldet, ob die Handy- oder die Desktop-Variante des Layouts gezeigt wird. Der Zustand
 * der Seiten liegt in Services, daher bleibt beim Drehen/Größenändern nichts auf der Strecke.
 */
@Injectable({ providedIn: 'root' })
export class LayoutService {
  private readonly query =
    typeof matchMedia === 'function' ? matchMedia(maxWidth(MOBILE_MAX_WIDTH)) : null;

  readonly isMobile = signal(this.query?.matches ?? false);

  constructor() {
    if (!this.query) return;
    const query = this.query;
    const onChange = (event: MediaQueryListEvent) => this.isMobile.set(event.matches);
    query.addEventListener('change', onChange);
    inject(DestroyRef).onDestroy(() => query.removeEventListener('change', onChange));
  }
}

/**
 * Ab dieser Breite (px) passen Tabellen und Matrizen mit allen Spalten neben das Seitenmenü (Seitenmenü 240 px, Seitenränder,
 * Kartenränder). Darunter zeigen die Seiten die Kartenansicht statt seitlich zu scrollen (SCRUM-134).
 */
export const TABLE_MIN_WIDTH = 1280;

/**
 * Signal, das wahr ist, solange das Fenster schmaler als {@link TABLE_MIN_WIDTH} ist. Muss im Injektionskontext
 * (Feld einer Komponente) aufgerufen werden; ohne matchMedia (Tests) bleibt es falsch. Eine Seite mit kompakterer
 * Tabelle kann eine eigene Media-Query mitgeben.
 */
export function injectNarrowViewport(media = maxWidth(TABLE_MIN_WIDTH - 1)): Signal<boolean> {
  const narrow = signal(false);
  if (typeof matchMedia !== 'function') return narrow;
  const query = matchMedia(media);
  narrow.set(query.matches);
  const onChange = (event: MediaQueryListEvent) => narrow.set(event.matches);
  query.addEventListener('change', onChange);
  inject(DestroyRef).onDestroy(() => query.removeEventListener('change', onChange));
  return narrow;
}

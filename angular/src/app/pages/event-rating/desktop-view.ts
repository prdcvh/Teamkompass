import { type ElementRef, type Signal, effect } from '@angular/core';
import { GRADE_FIELDS, GRADE_LABELS, type Rating } from '../../core/ratings/rating';
import type { ScaleOption } from '../../core/ratings/rating-scale';

/** Anzeige-Hilfen der Bewertungstabelle am Desktop (SCRUM-480). */

/** Welche Werte die Tabelle neben Anwesenheit und Gesamtnote zeigt: die vier Teilnoten oder Minuten, Tore, Vorlagen, Punkte. */
export type ColumnSet = 'grades' | 'values';

export function columnSets(isGame: boolean, withPoints: boolean): readonly { readonly key: ColumnSet; readonly label: string }[] {
  return [
    { key: 'grades', label: 'Noten' },
    { key: 'values', label: isGame ? 'Spielwerte' : withPoints ? 'Minuten & Punkte' : 'Minuten' },
  ];
}

/** Anzahl der Spalten zwischen Gesamtnote und Notizen. */
export function valueColumnCount(columns: ColumnSet, isGame: boolean, withPoints: boolean): number {
  return columns === 'grades' ? GRADE_FIELDS.length : (isGame ? 3 : 1) + (withPoints ? 1 : 0);
}

/** Trotz Abwesenheit gespeicherte Werte der gezeigten Spalten, z. B. „Gespeichert: Einsatz gut, Fehlerquote gut“; sonst leer. */
export function storedText(rating: Rating, points: number, columns: ColumnSet, options: readonly ScaleOption[]): string {
  const parts =
    columns === 'grades'
      ? GRADE_FIELDS.filter((field) => rating[field] !== null).map(
          (field) => `${GRADE_LABELS[field]} ${options.find((option) => option.value === rating[field])?.short ?? rating[field]}`,
        )
      : [
          ...(rating.minutes !== null ? [`${rating.minutes} Min.`] : []),
          ...(rating.goals !== null ? [`Tore ${rating.goals}`] : []),
          ...(rating.assists !== null ? [`Vorlagen ${rating.assists}`] : []),
          ...(points !== 0 ? [`Punkte ${points}`] : []),
        ];
  return parts.length ? `Gespeichert: ${parts.join(', ')}` : '';
}

/**
 * Höhe einer mitlaufenden Leiste als CSS-Variable am Element `host` veröffentlichen: Darunter bleiben die nächsten Leisten
 * bzw. die Spaltenüberschriften stehen. Die Höhe hängt von Breite und Hinweisen ab, deshalb wird sie gemessen.
 * Im Injektionskontext aufrufen.
 */
export function publishHeight(bar: Signal<ElementRef<HTMLElement> | undefined>, host: HTMLElement, property: string): void {
  effect((onCleanup) => {
    const element = bar()?.nativeElement;
    if (!element || typeof ResizeObserver !== 'function') return;
    const observer = new ResizeObserver(() => host.style.setProperty(property, `${Math.floor(element.getBoundingClientRect().height)}px`));
    observer.observe(element);
    onCleanup(() => observer.disconnect());
  });
}

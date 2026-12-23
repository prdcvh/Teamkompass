import { type ElementRef, type Signal, effect } from '@angular/core';
import { type TeamEvent, formatDate, resultText } from '../../core/events/event';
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

/** Eine Zeile unter dem Titel; diese Angaben fehlen dafür in den Eventdetails (`EventDetails.withoutHeadFacts`). */
export function headFacts(event: TeamEvent, matchDuration: number): string {
  const duration = event.type === 'Spiel' ? matchDuration : event.durationMinutes;
  const result = resultText(event);
  return [
    event.type,
    formatDate(event.date),
    event.startTime ? `${event.startTime}\u00A0Uhr` : '',
    event.location,
    result ? `Ergebnis ${result}` : '',
    duration ? `${duration}\u00A0Min.` : '',
  ]
    .filter((part) => part.trim() !== '')
    .join(' · ');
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
 * Die Spaltenüberschriften bleiben beim Scrollen direkt unter der mitlaufenden Leiste stehen. Deren Höhe hängt von
 * Breite und Hinweisen ab, deshalb wird sie gemessen (`--rating-bar-height`). Im Injektionskontext aufrufen.
 */
export function keepHeadersBelowBar(bar: Signal<ElementRef<HTMLElement> | undefined>, host: HTMLElement): void {
  effect((onCleanup) => {
    const element = bar()?.nativeElement;
    if (!element || typeof ResizeObserver !== 'function') return;
    const observer = new ResizeObserver(() => host.style.setProperty('--rating-bar-height', `${Math.floor(element.getBoundingClientRect().height)}px`));
    observer.observe(element);
    onCleanup(() => observer.disconnect());
  });
}

import { ChangeDetectionStrategy, Component, input } from '@angular/core';

/**
 * Platzhalter-Zeile, solange Daten laden (SCRUM-487): so hoch wie der Text, der dort erscheint, in dessen Farbe. Reiner
 * Schmuck; dass geladen wird, sagt der Baustein drumherum als Text. Nutzung: `<tk-skeleton width="60%" />`.
 */
@Component({
  selector: 'tk-skeleton',
  template: '',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { 'aria-hidden': 'true', '[style.width]': 'width()' },
})
export class Skeleton {
  readonly width = input('100%');
}

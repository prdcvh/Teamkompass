import { ChangeDetectionStrategy, Component } from '@angular/core';

/**
 * Runder „+“-Knopf am Handy, auf allen Seiten gleich über der Tab-Leiste (SCRUM-317). Steht als letztes in der Seite und
 * hält dort genau so viel Platz frei, dass der Knopf die letzte Zeile nicht verdeckt.
 *
 * Nutzung: `<tk-fab><button type="button" class="fab" aria-label="Spieler anlegen"><tk-icon name="plus" /></button></tk-fab>`
 */
@Component({
  selector: 'tk-fab',
  template: '<ng-content />',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class Fab {}

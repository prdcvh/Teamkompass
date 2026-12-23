import { ChangeDetectionStrategy, Component, booleanAttribute, computed, input } from '@angular/core';
import type { Tone } from '../chip/chip';

/** Gemeinsames Status-Vokabular der Spieler-Ansichten (Figma: Status-Punkt + Text). */
const STATUS_TONES: Readonly<Record<string, Tone>> = {
  Fit: 'green',
  Unauffällig: 'green',
  // Belastungsstufen (SCRUM-269); „Noch nicht beurteilbar“ bewusst neutral, nie grün.
  'Weiter wie geplant': 'green',
  'Genauer hinschauen': 'blue',
  'Belastung überprüfen': 'amber',
  'Noch nicht beurteilbar': 'neutral',
  Angeschlagen: 'amber',
  'Belastung anpassen': 'amber',
  Beobachten: 'blue',
  Verletzt: 'red',
  'Nicht einsetzen': 'red',
  Pause: 'neutral',
  Abwesend: 'neutral',
};

export function toneForStatus(label: string): Tone {
  return STATUS_TONES[label] ?? 'neutral';
}

@Component({
  selector: 'tk-status',
  template: '<span class="dot" aria-hidden="true"></span>{{ label() }}',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '[attr.data-tone]': 'shownTone()', '[attr.data-pill]': 'pill() ? "" : null' },
})
export class Status {
  readonly label = input.required<string>();
  /** Farbe für Wörter außerhalb des gemeinsamen Vokabulars, z. B. „Gesperrt“ in Rot. */
  readonly tone = input<Tone>();
  /** Als farbiges Schild statt als Punkt mit Text, z. B. am Ende einer Listenzeile. */
  readonly pill = input(false, { transform: booleanAttribute });
  protected readonly shownTone = computed(() => this.tone() ?? toneForStatus(this.label()));
}

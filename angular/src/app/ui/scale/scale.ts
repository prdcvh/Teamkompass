import { ChangeDetectionStrategy, Component, computed, input, linkedSignal, output } from '@angular/core';
import type { ScaleOption } from '../../core/events/exertion';

export type ScaleKind = 'exertion' | 'wellness';

let nextId = 0;

/**
 * Antippbare Skala (SCRUM-270) für die Anstrengung 0–10 und die Befindensfragen 1–7: ein Tipp je Antwort, jeder Wert
 * erreichbar, die Wortanker sichtbar beschriftet. Technisch eine Gruppe echter Radio-Buttons – Pfeiltasten, Tab und
 * Screenreader funktionieren wie gewohnt, und im Formular liefert `form.elements[name].value` den gewählten Wert
 * (leer = keine Angabe). Gespeichert wird nur die Zahl; Desktop und Mobil nutzen dieselben Werte.
 */
@Component({
  selector: 'tk-scale',
  templateUrl: './scale.html',
  styleUrl: './scale.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '[attr.data-kind]': 'kind()' },
})
export class Scale {
  /** Name der Radio-Gruppe (je Formular eindeutig). */
  readonly name = input.required<string>();
  /** Sichtbare Überschrift der Skala, z. B. „Deine Anstrengung“. */
  readonly label = input.required<string>();
  readonly options = input.required<readonly ScaleOption[]>();
  readonly value = input<number | null>(null);
  /** Erklärung unter der Überschrift (für Screenreader die Beschreibung der Gruppe). */
  readonly hint = input('');
  /** Zusätzliche Wahl „keine Angabe“ (Wert leer); ohne sie bleibt die Skala ohne Auswahl einfach unbeantwortet. */
  readonly noneLabel = input<string | null>(null);
  readonly kind = input<ScaleKind>('exertion');
  readonly valueChange = output<number | null>();

  protected readonly id = `tk-scale-${++nextId}`;
  protected readonly selected = linkedSignal(() => this.value());
  protected readonly current = computed(() => this.options().find((option) => option.value === this.selected()) ?? null);
  protected readonly anchors = computed(() => this.options().filter((option) => option.anchor));

  /** Name des Werts für Screenreader: „6 · anstrengend – fordernd, man atmet deutlich schneller“. */
  protected spoken(option: ScaleOption): string {
    return option.hint ? `${option.label} – ${option.hint}` : option.label;
  }

  /** Farbstufe: Anstrengung von leicht (grün) bis maximal (rot), Befinden von schlecht (rot) bis gut (grün). */
  protected tone(option: ScaleOption): string {
    if (this.kind() === 'wellness') return option.value <= 2 ? 'red' : option.value === 3 ? 'amber' : option.value === 4 ? 'neutral' : 'green';
    return option.value <= 3 ? 'green' : option.value <= 6 ? 'amber' : 'red';
  }

  protected pick(value: number | null): void {
    this.selected.set(value);
    this.valueChange.emit(value);
  }
}

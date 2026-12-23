import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';

/**
 * Warum ein Abschnitt leer ist (SCRUM-482). Jede Art hat ein eigenes Wort bzw. Zeichen, damit sie nicht verwechselt wird:
 * `none` noch nichts erfasst · `missing` Angaben fehlen für eine Einschätzung (bernsteinfarben, keine Entwarnung) ·
 * `setup` nicht eingerichtet · `blocked` nicht freigegeben (z. B. Einwilligung) · `na` trifft hier nicht zu · `error` Laden fehlgeschlagen.
 */
export type SectionStatusKind = 'none' | 'missing' | 'setup' | 'blocked' | 'na' | 'error';

const KIND_LABELS: Readonly<Record<SectionStatusKind, string>> = {
  none: '',
  missing: '',
  setup: 'Nicht eingerichtet',
  blocked: 'Nicht freigegeben',
  na: 'Nicht zutreffend',
  error: 'Fehler',
};

/**
 * Kopfzeile eines Abschnitts, die ohne Daten zur kompakten Statuszeile wird (SCRUM-482): Titel, Status und höchstens eine
 * Aktion statt einer hohen leeren Karte. Mit Daten bleibt `status` leer und es ist eine normale Überschrift.
 *
 * Titel, `<tk-info>` und Aktion stehen in beiden Fällen in denselben Elementen: Wird aus „leer“ „gefüllt“ (oder umgekehrt),
 * behält der Knopf den Fokus und ein von dort geöffneter Dialog findet zurück. Den Inhalt darunter blendet der Aufrufer aus.
 * Während des Ladens keinen Status setzen, sonst stünde dort kurz „keine Daten“.
 *
 * Nutzung: `<tk-section-head heading="Förderpläne" headingId="plans-title" [status]="leer() ? 'Noch kein Förderplan' : ''" framed>
 * <tk-info …/> <button tkButton>+ Förderplan</button></tk-section-head>`. `framed`, wenn der Kopf nicht in einer Karte steht;
 * in einer Karte bekommt diese ohne Daten die Klasse `tk-compact`.
 */
@Component({
  selector: 'tk-section-head',
  template: `
    <div class="text">
      <div class="title">
        <h2 [attr.id]="headingId() || null">{{ heading() }}</h2>
        <ng-content select="tk-info" />
      </div>
      @if (status(); as text) {
        <p class="status"><span class="marker" aria-hidden="true"></span>@if (label(); as word) {<strong>{{ word }}:</strong>{{ ' ' }}}{{ text }}</p>
      }
    </div>
    <ng-content />
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '[attr.data-kind]': 'status() ? kind() : null', '[attr.data-framed]': 'framed() ? "" : null' },
})
export class SectionHead {
  readonly heading = input.required<string>();
  /** Für `aria-labelledby` des Abschnitts und Sprungziele. */
  readonly headingId = input('');
  /** Kurzer Status ohne Daten, z. B. „Noch kein Förderplan“; leer = Abschnitt hat Daten (oder lädt noch). */
  readonly status = input('');
  readonly kind = input<SectionStatusKind>('none');
  /** Eigener Rahmen für die Statuszeile, wenn der Kopf außerhalb einer Karte steht. */
  readonly framed = input(false, { transform: (value: boolean | '') => value === '' || value });

  protected readonly label = computed(() => KIND_LABELS[this.kind()]);
}

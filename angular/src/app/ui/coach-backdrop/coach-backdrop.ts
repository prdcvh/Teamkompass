import { ChangeDetectionStrategy, Component, computed, input, linkedSignal } from '@angular/core';
import { type CoachMotif, NEUTRAL_MOTIF } from '../../core/motif/coach-motif';

/**
 * Dunkle Fläche mit Motiv aus dem Bildpool hinter dem Inhalt einer Termin- oder Kaderkarte (SCRUM-486). Die Höhe
 * steht schon vor dem Laden fest und das Bild liegt nur dahinter: Laden, Fehler und fehlendes Motiv verschieben
 * nichts. Ohne Bild bleibt die neutrale dunkle Fläche. Das Bild ist Schmuck (kein Vorlesetext).
 * Aufruf: `<tk-coach-backdrop [motif]="motif()">…Inhalt…</tk-coach-backdrop>` mit `motif` aus `CoachMotifService`.
 * Der Inhalt steht in Weiß; nur dafür ist der Kontrast über jedem Bild gesichert (coach-backdrop.css).
 */
@Component({
  selector: 'tk-coach-backdrop',
  template: `
    @if (image(); as img) {
      <picture aria-hidden="true">
        <source type="image/avif" [attr.srcset]="img.avif" [attr.sizes]="sizes" />
        <source type="image/webp" [attr.srcset]="img.webp" [attr.sizes]="sizes" />
        <img [attr.src]="img.fallback" alt="" decoding="async" [style.--tk-coach-focus]="img.focus" (error)="failed.set(true)" />
      </picture>
    }
    <div class="content"><ng-content /></div>
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    '[attr.data-motif]': 'motif().kind',
    '[attr.data-size]': 'size()',
    '[attr.data-image]': "image() ? 'yes' : 'none'",
  },
})
export class CoachBackdrop {
  readonly motif = input<CoachMotif>(NEUTRAL_MOTIF);
  /** `hero` = Terminkarte (mindestens 210 px hoch), `compact` = Kaderkarte (mindestens 134 px). */
  readonly size = input<'hero' | 'compact'>('hero');

  protected readonly sizes = '(min-width: 56.25em) 900px, 100vw';
  private readonly source = computed(() => this.motif().image);
  /** Gilt nur für das Bild, das nicht geladen werden konnte; ein anderes Motiv wird neu versucht. */
  protected readonly failed = linkedSignal({ source: this.source, computation: () => false });
  protected readonly image = computed(() => (this.failed() ? null : this.source()));
}

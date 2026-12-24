import { DestroyRef, Directive, ElementRef, afterNextRender, inject } from '@angular/core';
import { arrangeLabels, resetLabels } from './arrange-labels';

/** Beschriftungen der Datumsleiste unter der Zeichnung. */
const DATES = ':is(.axis.small, .axis[text-anchor="middle"]:not(.empty-text))';

/**
 * Hält Diagramm-Beschriftungen lesbar (SCRUM-313). Ein Diagramm schrumpft mit seiner Karte, seine Schrift bisher mit:
 * am Handy blieben von 12 px gut 6 px. Die Direktive misst, wie stark die Zeichnung verkleinert ist, und gibt den Kehrwert
 * als `--tk-chart-unit` an das CSS (`font-size: var(--tk-chart-text)`, styles/base.css). Achsen-Beschriftungen, die sich dadurch
 * berühren würden, werden ausgelassen; der Text für Vorleseprogramme steht im `aria-label` und bleibt vollständig.
 * Mit `data-place-labels` ordnet sie außerdem Werte und Markierungen überschneidungsfrei an (SCRUM-477).
 */
@Directive({ selector: 'svg[appChartLabels]' })
export class ChartLabels {
  private readonly svg = inject<ElementRef<SVGSVGElement>>(ElementRef).nativeElement;

  constructor() {
    const destroyRef = inject(DestroyRef);
    afterNextRender(() => {
      if (typeof ResizeObserver !== 'function') return;
      const size = new ResizeObserver(() => this.fit());
      size.observe(this.svg);
      // Die Schrift kann nach dem ersten Messen nachladen; dann ändern sich nur die Textbreiten.
      void document.fonts?.ready.then(() => this.fit());
      const content = new MutationObserver(() => this.fit());
      // `y`/`cy`: Eine geänderte Bewertung kann nur die Höhe eines Punkts ändern (gleiche Stufe, gleicher Text, SCRUM-477).
      // Keine Endlosschleife: Das Anordnen selbst schreibt nur `style`, keines dieser Attribute.
      content.observe(this.svg, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ['x', 'y', 'cx', 'cy', 'viewBox'] });
      destroyRef.onDestroy(() => {
        size.disconnect();
        content.disconnect();
      });
    });
  }

  private fit(): void {
    const width = this.svg.getBoundingClientRect().width;
    if (!width) return;
    const drawn = this.svg.viewBox.baseVal.width;
    this.svg.style.setProperty('--tk-chart-unit', (drawn / width).toFixed(3));
    this.svg.style.setProperty('--tk-chart-width', `${drawn}px`);
    this.spread();
  }

  /** Datumsleiste: Randbeschriftungen nach innen ausrichten und weglassen, was eine Nachbarin oder die Skala berühren würde. */
  private spread(): void {
    const labels = [...this.svg.querySelectorAll<SVGTextElement>(DATES)];
    const scale = [...this.svg.querySelectorAll<SVGTextElement>(`text.axis:not(${DATES})`)].map((text) => text.getBBox());
    const width = this.svg.viewBox.baseVal.width;
    for (const label of labels) {
      label.style.visibility = '';
      label.style.removeProperty('text-anchor');
      const box = label.getBBox();
      if (box.x < 0) label.style.setProperty('text-anchor', 'start');
      else if (box.x + box.width > width) label.style.setProperty('text-anchor', 'end');
    }
    resetLabels(this.svg);
    const placing = this.svg.hasAttribute('data-place-labels');
    // Notenwert am ersten Punkt: rechts daneben beginnen statt auf der Skala liegen.
    for (const value of placing ? [] : this.svg.querySelectorAll<SVGTextElement>('text.value')) {
      value.style.removeProperty('text-anchor');
      const box = value.getBBox();
      if (scale.some((other) => box.x < other.x + other.width)) value.style.setProperty('text-anchor', 'start');
      else if (box.x + box.width > width) value.style.setProperty('text-anchor', 'end');
    }
    const shown: DOMRect[] = [...scale];
    for (const [label, box] of labels.map((text) => [text, text.getBBox()] as const)) {
      const gap = box.height / 3;
      const hit = shown.some((other) => box.x < other.x + other.width + gap && other.x < box.x + box.width + gap && box.y < other.y + other.height && other.y < box.y + box.height);
      if (hit) label.style.visibility = 'hidden';
      else shown.push(box);
    }
    if (placing) arrangeLabels(this.svg);
  }
}

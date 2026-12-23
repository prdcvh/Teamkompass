import { ChangeDetectionStrategy, Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ChartLabels } from './chart-labels';

@Component({
  imports: [ChartLabels],
  template: `<svg appChartLabels class="chart" viewBox="0 0 760 240">
    <text class="axis" x="10" y="200">6</text>
    <text class="axis small" x="20" y="200" text-anchor="middle">Jul</text>
    <text class="axis small" x="200" y="200" text-anchor="middle">Aug</text>
    <text class="axis small" x="230" y="200" text-anchor="middle">Sep</text>
    <text class="value" x="30" y="100" text-anchor="middle">2,6</text>
    <text class="axis small" x="755" y="200" text-anchor="middle">Dez</text>
  </svg>`,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
class Host {}

/** jsdom zeichnet nicht: Jede Beschriftung ist hier 60 Einheiten breit und 20 hoch, die Zeichnung halb so breit wie ihre viewBox. */
describe('ChartLabels (SCRUM-313)', () => {
  let resized: () => void;
  const originals = { ResizeObserver: globalThis.ResizeObserver };

  beforeEach(() => {
    globalThis.ResizeObserver = class {
      readonly observe = vi.fn();
      readonly disconnect = vi.fn();
      readonly unobserve = vi.fn();
      constructor(callback: () => void) {
        resized = callback;
      }
    } as unknown as typeof ResizeObserver;
  });

  afterEach(() => {
    globalThis.ResizeObserver = originals.ResizeObserver;
  });

  it('gleicht die Verkleinerung aus und lässt weg, was sich berührt', async () => {
    const fixture = TestBed.createComponent(Host);
    await fixture.whenStable();
    const svg = (fixture.nativeElement as HTMLElement).querySelector('svg')!;
    svg.getBoundingClientRect = () => ({ width: 380 }) as DOMRect;
    Object.defineProperty(svg, 'viewBox', { value: { baseVal: { width: 760 } } });
    const texts = [...svg.querySelectorAll('text')];
    for (const text of texts) {
      (text as unknown as { getBBox: () => DOMRect }).getBBox = () => {
        const x = Number(text.getAttribute('x'));
        const anchor = text.style.getPropertyValue('text-anchor') || text.getAttribute('text-anchor') || 'start';
        return { x: anchor === 'middle' ? x - 30 : anchor === 'end' ? x - 60 : x, y: Number(text.getAttribute('y')), width: 60, height: 20 } as DOMRect;
      };
    }
    resized();

    expect(svg.style.getPropertyValue('--tk-chart-unit')).toBe('2.000');
    const hidden = texts.filter((text) => text.style.visibility === 'hidden').map((text) => text.textContent);
    // „Jul“ läge auf der Skala, „Sep“ auf „Aug“.
    expect(hidden).toEqual(['Jul', 'Sep']);
    // Randbeschriftung bleibt in der Zeichnung.
    expect(texts[5].style.getPropertyValue('text-anchor')).toBe('end');
    // Wert am ersten Punkt rückt neben die Skala.
    expect(texts[4].style.getPropertyValue('text-anchor')).toBe('start');
  });
});

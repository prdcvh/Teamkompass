import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Status } from '../status/status';
import { Progress } from './progress';

@Component({
  imports: [Progress, Status],
  template: `<tk-progress label="Bewertung" [text]="text()" [value]="value()" [max]="max()" /><tk-progress compact label="Kurz" [value]="5" /><tk-status label="Gesperrt" tone="red" /><tk-status label="Gesperrt" />`,
})
class Host {
  readonly text = signal('12 von 18 bewertet');
  readonly value = signal(12);
  readonly max = signal(18);
}

describe('Fortschrittsbalken und Status (SCRUM-314)', () => {
  async function render() {
    const fixture = TestBed.createComponent(Host);
    await fixture.whenStable();
    const root = fixture.nativeElement as HTMLElement;
    return { fixture, root, bar: root.querySelector('[role="progressbar"]')!, fill: root.querySelector<HTMLElement>('.fill')! };
  }

  it('nennt Stand und Bedeutung und füllt anteilig', async () => {
    const { bar, fill } = await render();
    expect(bar.getAttribute('aria-label')).toBe('Bewertung');
    expect(['valuemin', 'valuenow', 'valuemax', 'valuetext'].map((n) => bar.getAttribute(`aria-${n}`))).toEqual(['0', '12', '18', '12 von 18 bewertet']);
    expect(parseFloat(fill.style.width)).toBeCloseTo(66.67, 1);
  });

  it('bleibt bei Ausreißern und leerer Menge im Rahmen', async () => {
    const { fixture, bar, fill } = await render();
    const host = fixture.componentInstance;
    host.text.set('');
    host.value.set(99);
    await fixture.whenStable();
    expect([fill.style.width, bar.getAttribute('aria-valuenow'), bar.getAttribute('aria-valuetext')]).toEqual(['100%', '18', '100 %']);
    host.max.set(0);
    await fixture.whenStable();
    expect([fill.style.width, bar.getAttribute('aria-valuetext')]).toEqual(['0%', '0 %']);
  });

  it('kompakt ohne Textzeile; Status nimmt eine eigene Farbe an', async () => {
    const { root } = await render();
    const compact = root.querySelectorAll('tk-progress')[1];
    expect(compact.querySelector('.head')).toBeNull();
    expect(compact.querySelector('[role="progressbar"]')?.getAttribute('aria-label')).toBe('Kurz');
    expect([...root.querySelectorAll<HTMLElement>('tk-status')].map((s) => s.dataset['tone'])).toEqual(['red', 'neutral']);
  });
});

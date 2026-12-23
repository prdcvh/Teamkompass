import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { FilterChips, type FilterOption } from './filter-chips';

@Component({ imports: [FilterChips], template: `<tk-filter-chips label="Status" [options]="options" [(selected)]="selected" />` })
class Host {
  readonly options: readonly FilterOption[] = [
    { value: 'fit', label: 'Fit', count: 14 },
    { value: 'hurt', label: 'Verletzt', count: 0 },
    { value: 'guest', label: 'Gast', disabled: true },
  ];
  readonly selected = signal<readonly string[]>(['hurt']);
}

describe('Filter-Chips (SCRUM-314)', () => {
  it('sind einzeln an/aus, nennen die Anzahl und melden die Auswahl in fester Reihenfolge', async () => {
    const fixture = TestBed.createComponent(Host);
    await fixture.whenStable();
    const group = (fixture.nativeElement as HTMLElement).querySelector('tk-filter-chips')!;
    const chips = [...group.querySelectorAll('button')];
    expect([group.getAttribute('role'), group.getAttribute('aria-label')]).toEqual(['group', 'Status']);
    expect(chips.map((c) => c.textContent?.trim())).toEqual(['Fit 14', 'Verletzt 0', 'Gast']);
    expect(chips.map((c) => c.getAttribute('aria-pressed'))).toEqual(['false', 'true', 'false']);
    expect(chips[1].querySelector('tk-icon')).not.toBeNull(); // an ist nicht nur Farbe
    expect(chips[2].disabled).toBe(true);
    chips[0].click();
    await fixture.whenStable();
    expect(fixture.componentInstance.selected()).toEqual(['fit', 'hurt']);
    chips[1].click();
    await fixture.whenStable();
    expect(fixture.componentInstance.selected()).toEqual(['fit']);
  });
});

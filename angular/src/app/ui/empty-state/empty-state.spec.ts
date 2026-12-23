import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { EmptyState } from './empty-state';

@Component({
  imports: [EmptyState],
  template: `<tk-empty text="Keine Events" icon="calendar" actionLabel="Event anlegen" [allowAction]="true" (action)="clicks = clicks + 1" /><tk-empty text="Kein Ziel" />`,
})
class Host {
  clicks = 0;
}

describe('Leerer Zustand (SCRUM-314)', () => {
  it('groß mit Symbol, Satz und Aktion; ohne Symbol bleibt die kleine Zeile', async () => {
    const fixture = TestBed.createComponent(Host);
    await fixture.whenStable();
    const [large, small] = [...(fixture.nativeElement as HTMLElement).querySelectorAll<HTMLElement>('tk-empty')];
    expect(large.hasAttribute('data-large')).toBe(true);
    expect(large.querySelector('.symbol tk-icon')).not.toBeNull();
    expect(large.querySelector('.text')?.textContent?.trim()).toBe('Keine Events');
    large.querySelector('button')!.click();
    expect(fixture.componentInstance.clicks).toBe(1);
    expect(small.hasAttribute('data-large')).toBe(false);
    expect(small.querySelector('.symbol')).toBeNull();
    expect(small.querySelector('.marker')).not.toBeNull();
  });
});

import { TestBed } from '@angular/core/testing';
import { PlayerInitials } from './player-initials';

describe('tk-player-initials (SCRUM-488)', () => {
  it('zeigt das Kürzel, ist für Screenreader dekorativ und folgt dem Namen', async () => {
    const fixture = TestBed.createComponent(PlayerInitials);
    fixture.componentRef.setInput('name', 'Max Müller');
    await fixture.whenStable();
    const host = fixture.nativeElement as HTMLElement;
    expect(host.textContent).toBe('MaMül');
    expect(host.getAttribute('aria-hidden')).toBe('true');
    expect(host.getAttribute('data-size')).toBe('md');

    fixture.componentRef.setInput('name', 'Jan van der Berg');
    fixture.componentRef.setInput('size', 'lg');
    await fixture.whenStable();
    expect(host.textContent).toBe('JaBer');
    expect(host.getAttribute('data-size')).toBe('lg');
  });
});

import { TestBed } from '@angular/core/testing';
import { Stat } from './stat';

describe('tk-stat (SCRUM-487)', () => {
  async function render(inputs: Record<string, unknown>) {
    const fixture = TestBed.createComponent(Stat);
    for (const [name, value] of Object.entries({ label: 'Teamnote', ...inputs })) fixture.componentRef.setInput(name, value);
    await fixture.whenStable();
    const host = fixture.nativeElement as HTMLElement;
    const parts = [...host.children].map((el) => el.textContent!.replace(/\s+/g, ' ').trim());
    return { host, parts };
  }

  it('zeigt Zahl, Beschriftung und Zusatz als Listeneintrag', async () => {
    const { host, parts } = await render({ value: '2,3', tone: 'green', note: 'letzte 5 Spiele' });
    expect(parts).toEqual(['2,3', 'Teamnote', 'letzte 5 Spiele']);
    expect(host.getAttribute('role')).toBe('listitem');
    expect(host.dataset['tone']).toBe('green');
  });

  it('0 ist ein Wert, kein fehlender', async () => {
    expect((await render({ value: 0 })).parts).toEqual(['0', 'Teamnote']);
  });

  it.each([null, undefined, ''])('fehlender Wert (%s): „Keine Angabe“ ohne Statusfarbe', async (value) => {
    const { host, parts } = await render({ value, tone: 'green' });
    expect(parts).toEqual(['–', 'Teamnote', 'Keine Angabe']);
    expect(host.querySelector('.stat-value span')!.getAttribute('aria-hidden')).toBe('true');
    expect(host.hasAttribute('data-tone')).toBe(false);
  });

  it('Fehler ersetzt einen alten Wert, Laden zeigt weder Wert noch Farbe', async () => {
    expect((await render({ value: '2,3', error: 'Nicht geladen' })).parts).toEqual(['–', 'Teamnote', 'Nicht geladen']);
    const { host, parts } = await render({ value: '2,3', tone: 'green', loading: true });
    expect(parts).toEqual(['', 'Teamnote wird geladen']);
    expect(host.querySelector('tk-skeleton')!.getAttribute('aria-hidden')).toBe('true');
    expect(host.hasAttribute('data-tone')).toBe(false);
  });
});

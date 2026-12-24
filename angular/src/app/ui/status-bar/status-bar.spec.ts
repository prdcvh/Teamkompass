import { TestBed } from '@angular/core/testing';
import { StatusBar } from './status-bar';
import type { StatusGroup } from './status-segments';

describe('tk-status-bar (SCRUM-487)', () => {
  async function render(groups: readonly StatusGroup[], total?: number) {
    const fixture = TestBed.createComponent(StatusBar);
    fixture.componentRef.setInput('label', 'Rückmeldungen');
    fixture.componentRef.setInput('groups', groups);
    fixture.componentRef.setInput('total', total);
    await fixture.whenStable();
    const host = fixture.nativeElement as HTMLElement;
    return { host, segments: [...host.querySelectorAll<HTMLElement>('.bar-segment')], legend: [...host.querySelectorAll('li')].map((li) => li.textContent) };
  }

  it('nennt jede Zahl als Text; der Balken selbst ist nur Schmuck', async () => {
    const { host, segments, legend } = await render([{ label: 'zugesagt', value: 18, tone: 'green' }, { label: 'abgesagt', value: 0, tone: 'red' }, { label: 'offen', value: null }], 24);
    expect(legend).toEqual(['18 zugesagt', '0 abgesagt', 'offen: keine Angabe', '6 ohne Angabe']);
    expect(host.querySelector('ul')!.getAttribute('aria-label')).toBe('Rückmeldungen');
    expect(host.querySelector('.bar-track')!.getAttribute('aria-hidden')).toBe('true');
    expect(segments.map((el) => [el.dataset['tone'], el.style.flexGrow])).toEqual([['green', '75'], ['neutral', '25']]);
  });

  it('ohne Gruppen: leerer Balken und ein Satz', async () => {
    const { host, segments } = await render([]);
    expect(segments).toHaveLength(0);
    expect(host.querySelector('ul')).toBeNull();
    expect(host.textContent!.trim()).toBe('Rückmeldungen: Noch keine Angaben');
  });

  it('als Filter: jede Gruppe ist ein Umschalter mit gleicher Zahl; antippen wählt, nochmals hebt auf (SCRUM-325)', async () => {
    const fixture = TestBed.createComponent(StatusBar);
    const picked: (string | null)[] = [];
    fixture.componentInstance.selectedChange.subscribe((label) => picked.push(label));
    fixture.componentRef.setInput('label', 'Nach Status filtern');
    fixture.componentRef.setInput('groups', [{ label: 'Fit', value: 7, tone: 'green' }, { label: 'Verletzt', value: 2, tone: 'red' }]);
    fixture.componentRef.setInput('selectable', true);
    fixture.componentRef.setInput('selected', 'Verletzt');
    await fixture.whenStable();
    const buttons = [...(fixture.nativeElement as HTMLElement).querySelectorAll('button')];
    expect(buttons.map((button) => [button.textContent!.trim(), button.getAttribute('aria-pressed')])).toEqual([['7 Fit', 'false'], ['2 Verletzt', 'true']]);
    buttons.forEach((button) => button.click());
    expect(picked).toEqual(['Fit', null]);
  });
});

import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ListGroup } from './list-group';

@Component({
  imports: [ListGroup],
  template: `<tk-list-group heading="App" note="Nur dieses Gerät"><a href="/x">Zeile</a></tk-list-group><tk-list-group heading="Im Dialog" [level]="3" flat /><tk-list-group />`,
})
class Host {}

describe('Gruppierte Liste (SCRUM-314)', () => {
  it('ist nach ihrer Überschrift benannt, mit Hinweis verknüpft', async () => {
    const fixture = TestBed.createComponent(Host);
    await fixture.whenStable();
    const [first, second, bare] = [...(fixture.nativeElement as HTMLElement).querySelectorAll<HTMLElement>('tk-list-group')];
    const named = (el: HTMLElement, attribute: string) => document.getElementById(el.getAttribute(attribute)!);
    expect(first.getAttribute('role')).toBe('group');
    expect(named(first, 'aria-labelledby')?.outerHTML).toMatch(/^<h2.*App/);
    expect(named(first, 'aria-describedby')?.textContent).toBe('Nur dieses Gerät');
    expect(first.querySelector('.rows > a')).not.toBeNull();
    expect(named(second, 'aria-labelledby')?.tagName).toBe('H3');
    expect(second.dataset['flat']).toBe('');
    expect(bare.hasAttribute('aria-labelledby')).toBe(false);
  });
});

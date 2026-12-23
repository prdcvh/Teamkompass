import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Switch } from './switch';

@Component({ imports: [Switch], template: `<label>Darkmode <input tkSwitch name="dark" [checked]="on()" (change)="on.set(!on())" /></label>` })
class Host {
  readonly on = signal(false);
}

describe('Schalter (SCRUM-314)', () => {
  it('ist ein echtes Kästchen mit der Rolle Schalter und schaltet über die Beschriftung', async () => {
    const fixture = TestBed.createComponent(Host);
    await fixture.whenStable();
    const label = (fixture.nativeElement as HTMLElement).querySelector('label')!;
    const input = label.querySelector('input')!;
    expect([input.type, input.getAttribute('role'), input.name, input.checked]).toEqual(['checkbox', 'switch', 'dark', false]);
    expect(input.classList.contains('tk-switch')).toBe(true);
    label.click();
    await fixture.whenStable();
    expect(fixture.componentInstance.on()).toBe(true);
    expect(input.checked).toBe(true);
  });
});

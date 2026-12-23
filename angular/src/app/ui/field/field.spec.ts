import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Segmented } from '../segmented/segmented';
import { Field, FieldInput } from './field';

@Component({
  imports: [Field, FieldInput, Segmented],
  template: `
    <tk-field label="E-Mail" hint="Nur für die Anmeldung" [error]="error()"><input tkInput type="email" /></tk-field>
    <tk-field label="Name"><input tkInput id="player-name" /></tk-field>
    <tk-field label="Spielort" [error]="error()"><tk-segmented [options]="[{ value: 'h', label: 'Heim' }, { value: 'a', label: 'Auswärts' }]" value="h" /></tk-field>
  `,
})
class Host {
  readonly error = signal('');
}

describe('Formularfeld (SCRUM-314)', () => {
  async function render() {
    const fixture = TestBed.createComponent(Host);
    await fixture.whenStable();
    return { fixture, fields: [...(fixture.nativeElement as HTMLElement).querySelectorAll<HTMLElement>('tk-field')] };
  }
  const described = (el: Element) =>
    (el.getAttribute('aria-describedby') ?? '').split(' ').filter(Boolean).map((id) => document.getElementById(id)?.textContent);

  it('verknüpft Beschriftung und Hilfetext mit der Eingabe', async () => {
    const { fields } = await render();
    const input = fields[0].querySelector('input')!;
    expect(input.labels?.[0].textContent).toBe('E-Mail');
    expect(described(input)).toEqual(['Nur für die Anmeldung']);
    expect(input.hasAttribute('aria-invalid')).toBe(false);
  });

  it('zeigt den Fehler zusätzlich zum Hilfetext, liest ihn vor und markiert die Eingabe', async () => {
    const { fixture, fields } = await render();
    fixture.componentInstance.error.set('Bitte ausfüllen.');
    await fixture.whenStable();
    const input = fields[0].querySelector('input')!;
    expect(fields[0].querySelector('[role="alert"]')?.textContent).toBe('Bitte ausfüllen.');
    expect(described(input)).toEqual(['Bitte ausfüllen.', 'Nur für die Anmeldung']);
    expect(input.getAttribute('aria-invalid')).toBe('true');
  });

  it('übernimmt eine eigene id der Eingabe', async () => {
    const { fields } = await render();
    const input = fields[1].querySelector('input')!;
    expect(input.id).toBe('player-name');
    expect(input.labels).toHaveLength(1);
    expect(input.hasAttribute('aria-describedby')).toBe(false);
  });

  it('benennt einen Umschalter im Feld, ohne ein <label> ins Leere', async () => {
    const { fixture, fields } = await render();
    fixture.componentInstance.error.set('Bitte wählen.');
    await fixture.whenStable();
    const group = fields[2].querySelector('tk-segmented')!;
    expect(fields[2].querySelector('label')).toBeNull();
    expect(document.getElementById(group.getAttribute('aria-labelledby')!)?.textContent).toBe('Spielort');
    expect(group.hasAttribute('aria-label')).toBe(false);
    expect(described(group)).toEqual(['Bitte wählen.']);
  });
});

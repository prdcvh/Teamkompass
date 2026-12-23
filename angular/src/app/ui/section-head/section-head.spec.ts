import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { InfoButton } from '../info-button/info-button';
import { SectionHead, type SectionStatusKind } from './section-head';

@Component({
  imports: [InfoButton, SectionHead],
  template: `
    <tk-section-head heading="Förderpläne" headingId="plans" framed [status]="status()" [kind]="kind()">
      <tk-info topic="Was ist das?"><p>Lange Erklärung</p></tk-info>
      <button type="button">+ Förderplan</button>
    </tk-section-head>
  `,
})
class Host {
  readonly status = signal('');
  readonly kind = signal<SectionStatusKind>('none');
}

describe('SectionHead (SCRUM-482)', () => {
  const render = () => {
    const fixture = TestBed.createComponent(Host);
    fixture.detectChanges();
    const head = (fixture.nativeElement as HTMLElement).querySelector('tk-section-head')!;
    return { fixture, head, status: () => head.querySelector('.status')?.textContent ?? null };
  };

  it('mit Daten (oder beim Laden) eine normale Überschrift ohne Status', () => {
    const { head, status } = render();
    expect(head.querySelector('h2#plans')?.textContent).toBe('Förderpläne');
    expect(status()).toBeNull();
    expect(head.hasAttribute('data-kind')).toBe(false);
  });

  it.each([
    ['none', 'Text'],
    ['missing', 'Text'],
    ['setup', 'Nicht eingerichtet: Text'],
    ['blocked', 'Nicht freigegeben: Text'],
    ['na', 'Nicht zutreffend: Text'],
    ['error', 'Fehler: Text'],
  ] as const)('%s wird als „%s“ vorgelesen, nicht nur farblich unterschieden', (kind, expected) => {
    const { fixture, head, status } = render();
    fixture.componentInstance.kind.set(kind);
    fixture.componentInstance.status.set('Text');
    fixture.detectChanges();
    expect(status()).toBe(expected);
    expect(head.getAttribute('data-kind')).toBe(kind);
  });

  it('beim Wechsel leer ↔ gefüllt bleiben Überschrift und Knopf dieselben Elemente, der Fokus bleibt', () => {
    const { fixture, head } = render();
    document.body.append(fixture.nativeElement as HTMLElement);
    fixture.componentInstance.status.set('Noch kein Förderplan');
    fixture.detectChanges();
    const button = head.querySelector<HTMLButtonElement>(':scope > button')!;
    const heading = head.querySelector('h2');
    button.focus();
    fixture.componentInstance.status.set('');
    fixture.detectChanges();
    expect(head.querySelector(':scope > button')).toBe(button);
    expect(head.querySelector('h2')).toBe(heading);
    expect(document.activeElement).toBe(button);
  });
});

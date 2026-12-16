/// <reference types="node" />
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Button } from './button/button';
import { Card } from './card/card';
import { Chip } from './chip/chip';
import { Dialog } from './dialog/dialog';
import { Status, toneForStatus } from './status/status';

@Component({
  imports: [Button, Chip, Status, Card],
  template: `
    <button tkButton variant="primary" size="sm">Speichern</button>
    <a tkButton href="/x">Link</a>
    <tk-chip tone="green">Fit</tk-chip>
    <tk-status label="Verletzt" />
    <tk-card>Inhalt</tk-card>
  `,
})
class Host {}

describe('UI-Basiskomponenten', () => {
  async function render(): Promise<HTMLElement> {
    await TestBed.configureTestingModule({ imports: [Host] }).compileComponents();
    const fixture = TestBed.createComponent(Host);
    await fixture.whenStable();
    return fixture.nativeElement as HTMLElement;
  }

  it('Button übernimmt Variante und Größe als Attribute', async () => {
    const root = await render();
    const button = root.querySelector('button[tkButton]') as HTMLButtonElement;
    expect(button.dataset['variant']).toBe('primary');
    expect(button.dataset['size']).toBe('sm');
  });

  it('Button setzt auf Links kein type-Attribut', async () => {
    const root = await render();
    expect(root.querySelector('a[tkButton]')?.hasAttribute('type')).toBe(false);
  });

  it('Chip und Status tragen den passenden Ton', async () => {
    const root = await render();
    expect((root.querySelector('tk-chip') as HTMLElement).dataset['tone']).toBe('green');
    expect((root.querySelector('tk-status') as HTMLElement).dataset['tone']).toBe('red');
  });

  it('Status kennt das Vokabular der Figma-Ansichten', () => {
    expect(toneForStatus('Fit')).toBe('green');
    expect(toneForStatus('Unauffällig')).toBe('green');
    expect(toneForStatus('Angeschlagen')).toBe('amber');
    expect(toneForStatus('Beobachten')).toBe('blue');
    expect(toneForStatus('Nicht einsetzen')).toBe('red');
    expect(toneForStatus('irgendwas')).toBe('neutral');
    // Belastungsstufen (SCRUM-269): „Noch nicht beurteilbar“ nie grün.
    expect(toneForStatus('Weiter wie geplant')).toBe('green');
    expect(toneForStatus('Genauer hinschauen')).toBe('blue');
    expect(toneForStatus('Belastung überprüfen')).toBe('amber');
    expect(toneForStatus('Noch nicht beurteilbar')).toBe('neutral');
  });
});

describe('Dialog', () => {
  @Component({
    imports: [Dialog],
    template: `<tk-dialog title="Titel" [open]="open" (closed)="closes = closes + 1">Inhalt</tk-dialog>`,
  })
  class DialogHost {
    open = false;
    closes = 0;
  }

  it('meldet das Schließen an den Aufrufer, statt sich selbst zu schließen', async () => {
    await TestBed.configureTestingModule({ imports: [DialogHost] }).compileComponents();
    const fixture = TestBed.createComponent(DialogHost);
    await fixture.whenStable();
    const root = fixture.nativeElement as HTMLElement;
    (root.querySelector('.close') as HTMLButtonElement).click();
    expect(fixture.componentInstance.closes).toBe(1);
    expect(root.querySelector('h2')?.textContent).toBe('Titel');
  });
});

describe('Button: Touch-Ziele (SCRUM-158)', () => {
  const css = readFileSync(resolve(process.cwd(), 'src/app/ui/button/button.css'), 'utf8');
  const coarse = css.slice(css.indexOf('@media (pointer: coarse)'));

  it('Desktop bleibt kompakt: sm 32 px, md 40 px', () => {
    // Styles sind global (SCRUM-458): Host-Klasse .tk-button statt :host.
    expect(css).toMatch(/:is\(button, a\)\.tk-button\[data-size='sm'\]\s*\{\s*min-height: 32px;/);
    expect(css).toMatch(/(^|\n)\.tk-button\s*\{[^}]*min-height: 40px;/);
  });

  it('Desktop: der gerenderte Knopf hat mit den globalen Styles 32 px (sm) bzw. 40 px (md)', async () => {
    @Component({
      imports: [Button],
      template: `<button tkButton size="sm">Klein</button><button tkButton>Normal</button><a tkButton size="sm" href="/x">Link</a>`,
    })
    class Sizes {}
    // Im Unit-Test lädt angular.json → styles nicht; die globale Datei deshalb selbst einhängen.
    const style = document.createElement('style');
    style.textContent = css;
    document.head.append(style);
    try {
      await TestBed.configureTestingModule({ imports: [Sizes] }).compileComponents();
      const fixture = TestBed.createComponent(Sizes);
      await fixture.whenStable();
      const [sm, md, link] = [...(fixture.nativeElement as HTMLElement).querySelectorAll<HTMLElement>('.tk-button')];
      expect(getComputedStyle(sm).minHeight).toBe('32px');
      expect(getComputedStyle(md).minHeight).toBe('40px');
      expect(getComputedStyle(link).minHeight).toBe('32px');
    } finally {
      style.remove();
    }
  });

  it('bei Touch-Zeigern haben md und sm mindestens die Touch-Höhe (44 px)', () => {
    expect(coarse).toContain("data-size='sm'");
    // Gleicher Selektor wie die sm-Regel oben (gleiche Spezifität, steht später) – sonst bliebe sm bei 32 px.
    expect(coarse).toMatch(/\.tk-button,\s*:is\(button, a\)\.tk-button\[data-size='sm'\]\s*\{\s*min-height: var\(--tk-touch\);/);
    expect(coarse).toMatch(/min-height: var\(--tk-touch\);/);
    expect(readFileSync(resolve(process.cwd(), 'src/styles/tokens.css'), 'utf8')).toMatch(/--tk-touch:\s*44px/);
  });
});

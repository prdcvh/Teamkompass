/// <reference types="node" />
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { Component, signal } from '@angular/core';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { Disclosure } from './disclosure/disclosure';
import { EmptyState } from './empty-state/empty-state';
import { InfoButton } from './info-button/info-button';
import { NameList } from './name-list/name-list';

// SCRUM-449: gemeinsame Bausteine gegen Textlast (Info-Knopf, aufklappbare Details, kompakter Leerzustand, Namensliste).
// jsdom kennt keine echte Tastaturaktivierung von Knöpfen; geprüft wird deshalb, dass jeder Auslöser ein echter
// <button type="button"> ist (Enter/Leertaste/Tippen kommen vom Browser) und dass Esc (Ereignis `cancel` am <dialog>)
// schließt. Das Verhalten im echten Chromium prüft `tests/responsive.test.mjs` (Styleguide, Tastatur und Touch).

async function render<T>(host: new () => T): Promise<{ fixture: ComponentFixture<T>; root: HTMLElement }> {
  await TestBed.configureTestingModule({ imports: [host] }).compileComponents();
  const fixture = TestBed.createComponent(host);
  await fixture.whenStable();
  return { fixture, root: fixture.nativeElement as HTMLElement };
}

async function settle(fixture: ComponentFixture<unknown>): Promise<void> {
  fixture.detectChanges();
  await fixture.whenStable();
}

describe('Info-Knopf (tk-info)', () => {
  @Component({
    imports: [InfoButton],
    template: `<tk-info topic="Wie wird das berechnet?"><p class="help">Erklärung</p></tk-info>`,
  })
  class Host {}

  it('hat eine zugängliche Beschriftung und ist ein echter Knopf ohne Hover-Zwang', async () => {
    const { root } = await render(Host);
    const trigger = root.querySelector('tk-info button.trigger') as HTMLButtonElement;
    expect(trigger.tagName).toBe('BUTTON');
    expect(trigger.type).toBe('button');
    expect(trigger.getAttribute('aria-label')).toBe('Erklärung: Wie wird das berechnet?');
    expect(trigger.getAttribute('aria-haspopup')).toBe('dialog');
    expect(trigger.getAttribute('aria-expanded')).toBe('false');
    // Das sichtbare „?“ ist für Screenreader ausgeblendet, damit die Beschriftung nicht „Fragezeichen“ heißt.
    expect(trigger.querySelector('[aria-hidden="true"]')?.textContent).toBe('?');
  });

  it('öffnet per Klick/Tippen den Hilfetext als Dialog mit dem Thema als Überschrift', async () => {
    const { fixture, root } = await render(Host);
    const trigger = root.querySelector('tk-info button.trigger') as HTMLButtonElement;
    trigger.click();
    await settle(fixture);
    expect(trigger.getAttribute('aria-expanded')).toBe('true');
    expect(root.querySelector('tk-info dialog h2')?.textContent).toBe('Wie wird das berechnet?');
    expect(root.querySelector('tk-info dialog .help')?.textContent).toBe('Erklärung');
  });

  it('schließt mit „Verstanden“, × und Esc und gibt den Fokus an den Knopf zurück', async () => {
    const { fixture, root } = await render(Host);
    const trigger = root.querySelector('tk-info button.trigger') as HTMLButtonElement;
    const closers: [string, () => void][] = [
      ['Verstanden', () => (root.querySelector('tk-info .done') as HTMLButtonElement).click()],
      ['×', () => (root.querySelector('tk-info dialog .close') as HTMLButtonElement).click()],
      ['Esc', () => root.querySelector('tk-info dialog')?.dispatchEvent(new Event('cancel', { cancelable: true }))],
    ];
    for (const [name, close] of closers) {
      trigger.click();
      await settle(fixture);
      expect(trigger.getAttribute('aria-expanded'), name).toBe('true');
      close();
      await settle(fixture);
      expect(trigger.getAttribute('aria-expanded'), name).toBe('false');
      expect(document.activeElement, name).toBe(trigger);
    }
    expect((root.querySelector('tk-info .done') as HTMLButtonElement).type).toBe('button');
  });

  it('löst beim Öffnen und Schließen keine Klick-Aktion der umgebenden Zeile aus', async () => {
    @Component({
      imports: [InfoButton],
      template: `<div class="row"><tk-info topic="Thema">Text</tk-info></div>`,
    })
    class RowHost {}
    const { fixture, root } = await render(RowHost);
    let rowClicks = 0;
    root.querySelector('.row')?.addEventListener('click', () => rowClicks++);
    (root.querySelector('tk-info button.trigger') as HTMLButtonElement).click();
    await settle(fixture);
    (root.querySelector('tk-info .done') as HTMLButtonElement).click();
    expect(rowClicks).toBe(0);
  });

  it('nimmt eine eigene Beschriftung an', async () => {
    @Component({ imports: [InfoButton], template: `<tk-info topic="Reife" label="Mehr zum Reife-Kompass">x</tk-info>` })
    class LabelHost {}
    const { root } = await render(LabelHost);
    expect(root.querySelector('tk-info button.trigger')?.getAttribute('aria-label')).toBe('Mehr zum Reife-Kompass');
  });
});

describe('Aufklappbare Details (tk-disclosure)', () => {
  @Component({
    imports: [Disclosure],
    template: `<tk-disclosure summary="Alle Einträge" [count]="3" [(expanded)]="open"><p class="content">Inhalt</p></tk-disclosure>`,
  })
  class Host {
    open = false;
  }

  it('ist standardmäßig zu, mit verknüpftem Inhalt', async () => {
    const { root } = await render(Host);
    const toggle = root.querySelector('tk-disclosure button') as HTMLButtonElement;
    const panel = root.querySelector('tk-disclosure .panel') as HTMLElement;
    expect(toggle.type).toBe('button');
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(toggle.getAttribute('aria-controls')).toBe(panel.id);
    expect(panel.hidden).toBe(true);
    // Zugänglicher Name aus dem sichtbaren Text: Beschriftung und Anzahl.
    expect(toggle.textContent?.replace(/\s+/g, ' ').trim()).toBe('Alle Einträge 3');
  });

  it('klappt per Klick/Tippen auf und wieder zu und meldet den Zustand nach außen', async () => {
    const { fixture, root } = await render(Host);
    const toggle = root.querySelector('tk-disclosure button') as HTMLButtonElement;
    const panel = root.querySelector('tk-disclosure .panel') as HTMLElement;
    toggle.click();
    await settle(fixture);
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    expect(panel.hidden).toBe(false);
    expect(fixture.componentInstance.open).toBe(true);
    toggle.click();
    await settle(fixture);
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(panel.hidden).toBe(true);
    expect(fixture.componentInstance.open).toBe(false);
  });

  it('bekommt je Instanz eine eigene Inhalts-ID', async () => {
    @Component({ imports: [Disclosure], template: `<tk-disclosure summary="A">a</tk-disclosure><tk-disclosure summary="B">b</tk-disclosure>` })
    class TwoHost {}
    const { root } = await render(TwoHost);
    const ids = [...root.querySelectorAll('tk-disclosure .panel')].map((panel) => panel.id);
    expect(new Set(ids).size).toBe(2);
  });
});

describe('Kompakter Leerzustand (tk-empty)', () => {
  @Component({
    imports: [EmptyState],
    template: `<tk-empty text="Noch nicht beobachtet" actionLabel="Erfassen" [allowAction]="allowed()" (action)="clicks = clicks + 1" />`,
  })
  class Host {
    readonly allowed = signal(false);
    clicks = 0;
  }

  it('zeigt eine Zeile ohne Aktion, solange keine Berechtigung gesetzt ist', async () => {
    const { root } = await render(Host);
    expect(root.querySelector('tk-empty .text')?.textContent).toBe('Noch nicht beobachtet');
    expect(root.querySelector('tk-empty button')).toBeNull();
  });

  it('bietet mit Berechtigung die Aktion zum Erfassen an', async () => {
    const { fixture, root } = await render(Host);
    fixture.componentInstance.allowed.set(true);
    await settle(fixture);
    const button = root.querySelector('tk-empty button') as HTMLButtonElement;
    expect(button.textContent?.trim()).toBe('Erfassen');
    expect(button.type).toBe('button');
    button.click();
    expect(fixture.componentInstance.clicks).toBe(1);
  });

  it('markiert fehlende Daten nicht wie eine Entwarnung', async () => {
    @Component({ imports: [EmptyState], template: `<tk-empty text="Daten fehlen" tone="missing" />` })
    class MissingHost {}
    const { root } = await render(MissingHost);
    expect((root.querySelector('tk-empty') as HTMLElement).dataset['tone']).toBe('missing');
    const css = readFileSync(resolve(process.cwd(), 'src/app/ui/empty-state/empty-state.css'), 'utf8');
    expect(css).not.toMatch(/--tk-green/);
    // Globaler Selektor seit SCRUM-458 (vorher `:host([data-tone='missing']) .marker`).
    expect(css).toMatch(/tk-empty\[data-tone='missing'\] > \.text > \.marker\s*\{[^}]*--tk-amber/);
  });
});

describe('Namensliste mit Anzahl (tk-name-list)', () => {
  @Component({
    imports: [NameList],
    template: `<tk-name-list label="Spieler noch nicht beurteilbar" [names]="names()" [emptyText]="emptyText" />`,
  })
  class Host {
    readonly names = signal<readonly string[]>(['Anna', 'Ben', 'Cem']);
    emptyText: string | undefined = undefined;
  }

  it('zeigt Anzahl statt Namen und klappt die vollständige Liste auf', async () => {
    const { fixture, root } = await render(Host);
    const toggle = root.querySelector('tk-name-list button') as HTMLButtonElement;
    expect(toggle.textContent?.replace(/\s+/g, ' ').trim()).toBe('3 Spieler noch nicht beurteilbar Details anzeigen');
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect((root.querySelector('tk-name-list .panel') as HTMLElement).hidden).toBe(true);
    toggle.click();
    await settle(fixture);
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    expect(toggle.textContent).toContain('Details ausblenden');
    expect([...root.querySelectorAll('tk-name-list li')].map((li) => li.textContent)).toEqual(['Anna', 'Ben', 'Cem']);
  });

  it('kennzeichnet fehlende Datengrundlage standardmäßig als Warnung, nicht als Entwarnung', async () => {
    const { root } = await render(Host);
    expect((root.querySelector('tk-disclosure') as HTMLElement).dataset['tone']).toBe('warn');
    expect(root.querySelector('tk-disclosure .marker')).not.toBeNull();
    const css = readFileSync(resolve(process.cwd(), 'src/app/ui/disclosure/disclosure.css'), 'utf8');
    expect(css).toMatch(/\.marker\s*\{[^}]*--tk-amber/);
    expect(css).not.toMatch(/--tk-green/);
  });

  it('zeigt ohne Namen nichts – oder den vorgegebenen Leertext', async () => {
    const { fixture, root } = await render(Host);
    fixture.componentInstance.names.set([]);
    await settle(fixture);
    expect(root.querySelector('tk-name-list')?.textContent?.trim()).toBe('');
    fixture.componentInstance.emptyText = 'Alle beurteilbar';
    fixture.componentInstance.names.set([]);
    fixture.changeDetectorRef.markForCheck();
    await settle(fixture);
    expect(root.querySelector('tk-name-list .empty')?.textContent).toBe('Alle beurteilbar');
  });
});

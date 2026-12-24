import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { PageOrigin } from '../../core/shell/page-origin.service';
import { SyncService } from '../../core/shell/sync.service';
import { PageHead } from './page-head';

@Component({
  imports: [PageHead],
  template: `
    <tk-page-head heading="Planung" eyebrow="Mannschaft" [parent]="parent()" [sync]="sync()" [search]="search()" [small]="small()" [titleInBar]="inBar()">
      <p class="lead">Einleitung</p>
      <button headActions type="button" class="create">Serie anlegen</button>
    </tk-page-head>
  `,
})
class Host {
  readonly parent = signal('/start');
  readonly sync = signal(true);
  readonly small = signal('');
  readonly inBar = signal(false);
  readonly search = signal(false);
}

describe('PageHead (Seitenkopf, SCRUM-317)', () => {
  function render() {
    TestBed.configureTestingModule({ imports: [Host], providers: [provideRouter([])] });
    const fixture = TestBed.createComponent(Host);
    fixture.detectChanges();
    return { fixture, root: fixture.nativeElement as HTMLElement, sync: TestBed.inject(SyncService) };
  }
  const text = (element: Element | null) => element?.textContent?.replace(/\s+/g, ' ').trim();

  it('eine Überschrift, der kleine Titel ist für Vorleseprogramme ausgeblendet, Aktionen stehen in der Leiste', () => {
    const { root } = render();
    expect(root.querySelectorAll('h1')).toHaveLength(1);
    expect(text(root.querySelector('h1'))).toBe('Planung');
    expect(root.querySelector('.head-small')?.getAttribute('aria-hidden')).toBe('true');
    expect(root.querySelector('.head-tools > .create')).not.toBeNull();
    expect(root.querySelector('.head-titles > .lead')).not.toBeNull();
  });

  it('Unterseite: echter Link mit Namen des Ziels; ohne übergeordnete Seite kein „Zurück“', () => {
    const { fixture, root } = render();
    const back = root.querySelector('a.back')!;
    expect(back.getAttribute('href')).toBe('/start');
    expect(back.getAttribute('aria-label')).toBe('Zurück: Heute');
    expect(text(back)).toBe('Heute');
    fixture.componentInstance.parent.set('');
    fixture.detectChanges();
    expect(root.querySelector('a.back')).toBeNull();
  });

  it('Lupe zur Suche nur, wo sie gewünscht ist (Hauptbereiche, SCRUM-318)', () => {
    const { fixture, root } = render();
    expect(root.querySelector('.find')).toBeNull();
    fixture.componentInstance.search.set(true);
    fixture.detectChanges();
    const find = root.querySelector('.head-tools > a.find')!;
    expect(find.getAttribute('href')).toBe('/suche');
    expect(find.getAttribute('aria-label')).toBe('Suche');
  });

  it('Tipp auf „Zurück“ geht über den Verlauf; mit Strg/⌘ bleibt es ein normaler Link', () => {
    const { root } = render();
    const go = vi.spyOn(TestBed.inject(PageOrigin), 'go').mockImplementation(() => undefined);
    const back = root.querySelector('a.back')!;
    const plain = new MouseEvent('click', { bubbles: true, cancelable: true });
    back.dispatchEvent(plain);
    expect(plain.defaultPrevented).toBe(true);
    expect(go).toHaveBeenCalledWith({ url: '/start', label: 'Heute', steps: 0 });
    root.addEventListener('click', (event) => { expect(event.defaultPrevented).toBe(false); event.preventDefault(); });
    back.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, ctrlKey: true }));
    expect(go).toHaveBeenCalledTimes(1);
  });

  it('gespeichert: nur ein Zeichen, für Vorleseprogramme „Gespeichert“', () => {
    const { fixture, root, sync } = render();
    expect(text(root.querySelector('.sync'))).toBe('');
    sync.applySnapshot({ fromCache: false, hasPendingWrites: false });
    fixture.detectChanges();
    const sign = root.querySelector('.sync')!;
    expect(sign.getAttribute('role')).toBe('status');
    expect(sign.querySelector('tk-icon')).not.toBeNull();
    expect(sign.querySelector('.text')).toBeNull();
    expect(text(sign.querySelector('.tk-sr-only'))).toBe('Gespeichert');
    expect(root.querySelector('.head-note')).toBeNull();
  });

  it('Fehler: kurzes Wort in der Leiste, ganzer Satz mit Einzelheiten darunter und für Vorleseprogramme', () => {
    const { fixture, root, sync } = render();
    sync.fail('Spieler konnte nicht gespeichert werden.');
    fixture.detectChanges();
    const full = 'Nicht gespeichert – bitte erneut versuchen – Spieler konnte nicht gespeichert werden.';
    expect(text(root.querySelector('.sync .text'))).toBe('Nicht gespeichert');
    expect(text(root.querySelector('.sync .tk-sr-only'))).toBe(full);
    expect(text(root.querySelector('.head-note'))).toBe(full);
  });

  it('zeigt die Seite die Anzeige woanders, bleibt sie im Kopf ganz weg', () => {
    const { fixture, root, sync } = render();
    fixture.componentInstance.sync.set(false);
    sync.fail('x');
    fixture.detectChanges();
    expect(root.querySelector('.sync, .head-note')).toBeNull();
  });

  it('Titel nur in der Leiste (SCRUM-326): die Überschrift bleibt für Vorleseprogramme, der kurze Text wechselt für sich', () => {
    const { fixture, root } = render();
    expect(root.querySelector('tk-page-head')!.classList.contains('title-in-bar')).toBe(false);
    fixture.componentInstance.inBar.set(true);
    fixture.componentInstance.small.set('8 · Anton Acht');
    fixture.detectChanges();
    expect(root.querySelector('tk-page-head')!.classList.contains('title-in-bar')).toBe(true);
    expect(text(root.querySelector('h1.tk-sr-only'))).toBe('Planung');
    expect(text(root.querySelector('.head-small'))).toBe('8 · Anton Acht');
    fixture.componentInstance.small.set('');
    fixture.detectChanges();
    expect(text(root.querySelector('.head-small'))).toBe('Planung');
  });
});

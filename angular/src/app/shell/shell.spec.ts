/// <reference types="node" />
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { AuthService } from '../core/auth/auth.service';
import { FakeFirebase, provideFakeFirebase } from '../core/testing/fake-firebase';
import { LayoutService } from '../core/shell/layout.service';
import { ThemeService } from '../core/device/theme.service';
import type { Role } from '../core/auth/role';
import { SessionService } from '../core/auth/session.service';
import { routes } from '../app.routes';
import { seasonLabel } from './sidebar/sidebar';
import { App } from '../app';

describe('Shell (in der App)', () => {
  const isMobile = signal(false);

  async function render(role: Role = 'trainer', firebase = new FakeFirebase()) {
    await TestBed.configureTestingModule({
      imports: [App],
      providers: [
        provideRouter(routes),
        { provide: LayoutService, useValue: { isMobile } },
        ...provideFakeFirebase(firebase),
        { provide: AuthService, useValue: { whenResolved: () => Promise.resolve(), status: () => 'ready', notice: signal('') } },
      ],
    }).compileComponents();
    TestBed.inject(SessionService).role.set(role);
    TestBed.inject(SessionService).uid.set('u1');
    const fixture = TestBed.createComponent(App);
    await TestBed.inject(Router).navigateByUrl('/export');
    await fixture.whenStable();
    return fixture;
  }

  const el = (fixture: { nativeElement: unknown }) => fixture.nativeElement as HTMLElement;

  beforeEach(() => isMobile.set(false));

  const texts = (root: ParentNode, selector: string) => [...root.querySelectorAll(selector)].map((a) => a.textContent?.replace(/\s+/g, ' ').trim());

  it('zeigt am PC die Seitenleiste: Suche, dieselben Hauptbereiche wie die Tab-Leiste, dann die Gruppen von „Mehr“', async () => {
    const root = el(await render());
    expect(root.querySelector('tk-tab-bar')).toBeNull();
    expect(texts(root, 'tk-sidebar ul.main a')).toEqual(['Suche', 'Heute', 'Termine', 'Kader', 'Analyse']);
    expect(texts(root, 'tk-sidebar .group')).toEqual(['Training und Wissen', 'Mannschaft', 'Analyse', 'Verwaltung', 'App']);
    expect(texts(root, 'tk-sidebar ul.app a, tk-sidebar ul.app label')).toEqual(['Einstellungen', 'Anpassung', 'Dunkelmodus', 'Abmelden']);
  });

  it.each([false, true])('jede Seite der Seitenleiste ist am Handy in höchstens zwei Tipps erreichbar (Vereinsadmin: %s)', async (clubAdmin) => {
    const firebase = new FakeFirebase();
    if (clubAdmin) firebase.registration.adminClubs = [{ clubId: 'c1', name: 'FC Beispiel', logoUrl: null }];
    const fixture = await render('trainer', firebase);
    const root = el(fixture);
    const links = (selector: string) => [...root.querySelectorAll(selector)].map((a) => [a.textContent?.trim(), a.getAttribute('href')]);
    if (clubAdmin) await vi.waitFor(() => expect(links('tk-sidebar a')).toContainEqual(['Verein', '/verein']));
    else expect(links('tk-sidebar a')).not.toContainEqual(['Verein', '/verein']);
    const [search, ...sidebar] = links('tk-sidebar a');
    expect(search).toEqual(['Suche', '/suche']);

    isMobile.set(true);
    await TestBed.inject(Router).navigateByUrl('/mehr');
    await fixture.whenStable();
    const tabs = links('tk-tab-bar a');
    expect(tabs.at(-1)).toEqual(['Mehr', '/mehr']);
    // Gleiche Namen und gleiche Reihenfolge: erst die Tabs, dann „Mehr“ von oben nach unten.
    expect([...tabs.slice(0, -1), ...links('app-more a.tk-row')]).toEqual(sidebar);
    expect(root.querySelector('app-more input[type="search"]')).not.toBeNull();
  });

  it('schaltet den Dunkelmodus am PC um', async () => {
    const fixture = await render();
    const root = el(fixture);
    const theme = TestBed.inject(ThemeService);
    theme.set(false);
    const toggle = root.querySelector('tk-sidebar input[role="switch"]') as HTMLInputElement;
    toggle.click();
    expect(theme.dark()).toBe(true);
    expect(document.documentElement.dataset['theme']).toBe('dark');
    theme.set(false);
  });

  it('lässt die Sidebar bei kleiner Fensterhöhe scrollen', async () => {
    // Styles der Seitenleiste sind global (SCRUM-458) und im Unit-Test nicht automatisch geladen.
    const style = document.createElement('style');
    style.textContent = readFileSync(resolve(process.cwd(), 'src/app/shell/sidebar/sidebar.css'), 'utf8');
    document.head.append(style);
    try {
      const root = el(await render());
      const nav = root.querySelector('tk-sidebar nav') as HTMLElement;
      expect(getComputedStyle(nav).overflowY).toBe('auto');
    } finally {
      style.remove();
    }
  });

  it('erreicht die Einstellungen über die Sidebar', async () => {
    const fixture = await render();
    const root = el(fixture);
    (root.querySelector('tk-sidebar ul.app a') as HTMLAnchorElement).click();
    await fixture.whenStable();
    await vi.waitFor(() => expect(root.querySelector('app-settings')).not.toBeNull());
  });

  it('markiert den aktuellen Bereich in der Sidebar', async () => {
    const root = el(await render());
    const active = root.querySelector('tk-sidebar a.active');
    expect(active?.textContent?.trim()).toBe('Daten exportieren');
    expect(active?.getAttribute('aria-current')).toBe('page');
  });

  it('zeigt am Handy die Tab-Leiste statt der Sidebar', async () => {
    isMobile.set(true);
    const root = el(await render());
    expect(root.querySelector('tk-sidebar')).toBeNull();
    const tabs = [...root.querySelectorAll('tk-tab-bar a, tk-tab-bar button')].map((a) => a.textContent?.trim());
    expect(tabs).toEqual(['Heute', 'Termine', 'Kader', 'Analyse', 'Mehr']);
    expect(texts(root, 'tk-tab-bar a.active')).toEqual(['Mehr']); // der Export liegt unter „Mehr“
  });

  it('wechselt die Variante live, ohne die Seite neu zu laden', async () => {
    const fixture = await render();
    const root = el(fixture);
    const page = root.querySelector('app-export');
    expect(page).not.toBeNull();
    isMobile.set(true);
    await fixture.whenStable();
    expect(root.querySelector('tk-tab-bar')).not.toBeNull();
    expect(root.querySelector('app-export')).toBe(page);
  });

  it('„Mehr“ ist eine Seite mit Suchfeld; die Eingabe ersetzt die Liste durch Treffer', async () => {
    isMobile.set(true);
    const fixture = await render();
    const root = el(fixture);
    (root.querySelector('tk-tab-bar a[href="/mehr"]') as HTMLAnchorElement).click();
    await vi.waitFor(() => expect(texts(root, 'app-more h2')).toEqual(['Training und Wissen', 'Mannschaft', 'Analyse', 'Verwaltung', 'App']));
    const field = root.querySelector('app-more input[type="search"]') as HTMLInputElement;
    expect(document.activeElement).not.toBe(field); // sonst ginge beim Öffnen die Tastatur auf
    const type = async (value: string) => {
      field.value = value;
      field.dispatchEvent(new Event('input'));
      await fixture.whenStable();
    };
    await type('aufst');
    expect(root.querySelector('app-more a.tk-row')).toBeNull();
    expect([...root.querySelectorAll('app-more a.hit')].map((a) => a.getAttribute('href'))).toEqual(['/aufstellung']);
    await type('');
    expect(root.querySelector('app-more a.tk-row')).not.toBeNull();
  });

  it.each<Role>(['physio', 'scout'])('zeigt %s keine Navigation', async (role) => {
    const root = el(await render(role));
    expect(root.querySelector('tk-sidebar')).toBeNull();
    expect(root.querySelector('tk-tab-bar')).toBeNull();
    expect((root.querySelector('.shell') as HTMLElement).dataset['variant']).toBe('focused');
  });

  it.each<Role>(['player', 'parent'])('%s: dieselbe Leiste mit den fünf eigenen Bereichen, ohne einen Weg in Trainer-Seiten (SCRUM-328)', async (role) => {
    const paths = ['/ansicht', '/ansicht/termine', '/ansicht/wissen', '/ansicht/rangliste', '/ansicht/ich'];
    const hrefs = (root: HTMLElement, selector: string) => [...root.querySelectorAll(selector)].map((a) => a.getAttribute('href'));
    const fixture = await render(role);
    const root = el(fixture);
    // Am Computer nur die fünf Bereiche: keine Suche, keine Gruppen, keine Einstellungen.
    expect(root.querySelector('tk-tab-bar')).toBeNull();
    expect(texts(root, 'tk-sidebar a')).toEqual(['Heute', 'Termine', 'Wissen', 'Rangliste', 'Ich']);
    expect(hrefs(root, 'tk-sidebar a')).toEqual(paths);
    expect(root.querySelector('tk-sidebar .group')).toBeNull();

    isMobile.set(true);
    await fixture.whenStable();
    expect(root.querySelector('tk-sidebar')).toBeNull();
    expect(texts(root, 'tk-tab-bar a')).toEqual(['Heute', 'Termine', 'Wissen', 'Rangliste', 'Ich']);
    expect(hrefs(root, 'tk-tab-bar a')).toEqual(paths);
    expect(texts(root, 'tk-tab-bar a.active')).toEqual(['Heute']);

    // Tab-Wechsel: neue Adresse, neuer aktiver Tab, dieselbe Ansicht bleibt stehen.
    const view = root.querySelector('app-member-view');
    expect(view).not.toBeNull();
    (root.querySelector('tk-tab-bar a[href="/ansicht/rangliste"]') as HTMLAnchorElement).click();
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(texts(root, 'tk-tab-bar a.active')).toEqual(['Rangliste']);
    });
    expect(TestBed.inject(Router).url).toBe('/ansicht/rangliste');
    expect(root.querySelector('app-member-view')).toBe(view);
    expect(root.querySelector('h1')?.textContent?.replace('\u00ad', '').trim()).toBe('Rangliste');
  });
});

describe('seasonLabel', () => {
  it('beginnt die Saison im Juli', () => {
    expect(seasonLabel(new Date(2026, 9, 1))).toBe('2026 / 27');
    expect(seasonLabel(new Date(2027, 2, 15))).toBe('2026 / 27');
    expect(seasonLabel(new Date(2027, 6, 1))).toBe('2027 / 28');
  });
});

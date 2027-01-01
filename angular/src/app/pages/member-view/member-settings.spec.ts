import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import type { Role } from '../../core/auth/role';
import { SessionService } from '../../core/auth/session.service';
import { AppUpdateService } from '../../core/device/app-update.service';
import { TEAM_DATA_PREFIX } from '../../core/device/local-data';
import { LayoutService } from '../../core/shell/layout.service';
import { MEMBER_SETTINGS_PATH } from '../../core/shell/navigation';
import { FakeFirebase, provideFakeFirebase } from '../../core/testing/fake-firebase';
import { MemberView } from './member-view';
import { ANY_ROUTE, openTab } from './testing/member-tabs';

/** „Einstellungen“ unter „Ich“ für Spieler und Eltern (SCRUM-572). */
describe('Spieleransicht: Geräte-Einstellungen (SCRUM-572)', () => {
  let firebase: FakeFirebase;

  beforeEach(() => localStorage.clear());
  afterEach(() => {
    localStorage.clear();
    delete document.documentElement.dataset['theme'];
  });

  async function render(role: Role, options: { url?: string; mutate?: (firebase: FakeFirebase) => void } = {}) {
    firebase = new FakeFirebase();
    firebase.players.players.set('p1', { name: 'Jonas Keller', positions: ['TW'], number: 1, birthdate: '2012-05-05', status: 'Fit', consentStatus: 'granted' });
    firebase.players.readablePlayerDocs = new Set(['p1']);
    options.mutate?.(firebase);
    TestBed.configureTestingModule({
      providers: [provideRouter(ANY_ROUTE), ...provideFakeFirebase(firebase), { provide: LayoutService, useValue: { isMobile: signal(true) } }],
    });
    const session = TestBed.inject(SessionService);
    session.role.set(role);
    session.uid.set('u1');
    session.playerId.set('p1');
    await go(options.url ?? '/ansicht/ich');
    const fixture = TestBed.createComponent(MemberView);
    const root = fixture.nativeElement as HTMLElement;
    const until = (check: () => void) =>
      vi.waitFor(() => {
        TestBed.tick();
        fixture.detectChanges();
        check();
      });
    await fixture.whenStable();
    return { fixture, root, until };
  }
  async function go(url: string) {
    await TestBed.inject(Router).navigateByUrl(url);
    TestBed.tick();
  }
  const text = (element: Element | null | undefined) => element?.textContent?.replaceAll('\u00ad', '').replace(/\s+/g, ' ').trim() ?? '';
  const entry = (root: HTMLElement) => root.querySelector<HTMLAnchorElement>(`a[href="${MEMBER_SETTINGS_PATH}"]`);
  const settings = (root: HTMLElement) => root.querySelector<HTMLElement>('tk-member-settings');
  const darkSwitch = (root: HTMLElement) =>
    [...settings(root)!.querySelectorAll<HTMLLabelElement>('label')].find((label) => text(label) === 'Dunkelmodus')!.querySelector<HTMLInputElement>('input[role="switch"]')!;
  const button = (root: HTMLElement, label: string) => [...settings(root)!.querySelectorAll('button')].find((b) => text(b) === label)!;

  it.each(['player', 'parent'] as const)('%s: „Einstellungen“ mit Symbol unter „Ich“, ein Tipp entfernt', async (role) => {
    const { root, until } = await render(role);
    await until(() => expect(text(entry(root))).toBe('Einstellungen'));
    expect(entry(root)!.querySelector('tk-icon[data-icon="gear"]')).not.toBeNull();
    expect(entry(root)!.closest('[hidden]')).toBeNull();
    entry(root)!.click();
    await until(() => expect(settings(root)).not.toBeNull());
    expect(TestBed.inject(Router).url).toBe(MEMBER_SETTINGS_PATH);
  });

  it('der Eintrag steht nur im Tab „Ich“', async () => {
    const { root, until } = await render('player', { url: '/ansicht' });
    await until(() => expect(root.querySelector('[data-tab="heute"]')).not.toBeNull());
    expect(entry(root)).toBeNull();
    await go('/ansicht/ich');
    await until(() => expect(entry(root)!.closest('[hidden]')).toBeNull());
    await go('/ansicht/termine');
    await until(() => expect(entry(root)!.closest('[hidden]')).not.toBeNull());
  });

  it.each(['player', 'parent'] as const)('%s: nur Optionen für dieses Gerät, nichts zu Team, Verein, Bewertungen oder Konten', async (role) => {
    const { root, until } = await render(role, { url: MEMBER_SETTINGS_PATH });
    await until(() => expect(settings(root)).not.toBeNull());
    expect([...settings(root)!.querySelectorAll('tk-card h2')].map(text)).toEqual(['Darstellung', 'Daten auf diesem Gerät']);
    expect(settings(root)!.querySelectorAll('input[role="switch"]')).toHaveLength(2);
    expect(settings(root)!.querySelectorAll('select')).toHaveLength(0);
    expect(settings(root)!.querySelector('input[type="password"], tk-club-admin-card, tk-rating-scale-card, tk-competence-settings-card')).toBeNull();
    for (const word of ['Passwort', 'Bundesland', 'Spielform', 'Aktivitätsverlauf', 'Kennzahlen-Zusammenfassung']) expect(text(settings(root))).not.toContain(word);
    // Die Tabs darunter sind verdeckt, „Zurück“ führt nach „Ich“.
    expect(root.querySelector<HTMLElement>(':scope > .page')!.hidden).toBe(true);
    expect(settings(root)!.querySelector('a.back')?.getAttribute('href')).toBe('/ansicht/ich');
  });

  it.each(['physio', 'scout'] as const)('%s: kein Eintrag und auch unter der Adresse keine Einstellungen', async (role) => {
    const { root, until } = await render(role, { url: MEMBER_SETTINGS_PATH });
    await until(() => expect(root.querySelector('h1')).not.toBeNull());
    expect(entry(root)).toBeNull();
    expect(settings(root)).toBeNull();
    expect(root.querySelector<HTMLElement>(':scope > .page')!.hidden).toBe(false);
  });

  it('Dunkelmodus gilt sofort, wird gemerkt und steht nach Tabwechsel noch so', async () => {
    const { root, until } = await render('player', { url: MEMBER_SETTINGS_PATH });
    await until(() => expect(settings(root)).not.toBeNull());
    expect(darkSwitch(root).checked).toBe(false);
    darkSwitch(root).click();
    await until(() => expect(document.documentElement.dataset['theme']).toBe('dark'));
    expect(localStorage.getItem('teamkompass-theme')).toBe('dark');
    expect(darkSwitch(root).checked).toBe(true);
    await go('/ansicht/termine');
    await until(() => expect(settings(root)).toBeNull());
    await go(MEMBER_SETTINGS_PATH);
    await until(() => expect(darkSwitch(root).checked).toBe(true));
    darkSwitch(root).click();
    await until(() => expect(document.documentElement.dataset['theme']).toBe('light'));
    expect(localStorage.getItem('teamkompass-theme')).toBe('light');
  });

  it('nach dem Neuladen zeigt der Schalter die gemerkte Wahl', async () => {
    localStorage.setItem('teamkompass-theme', 'dark');
    const { root, until } = await render('parent', { url: MEMBER_SETTINGS_PATH });
    await until(() => expect(darkSwitch(root).checked).toBe(true));
  });

  it('Löschen fragt nach, leert den Speicher dieses Geräts, schreibt nichts auf den Server und lädt neu', async () => {
    localStorage.setItem(`${TEAM_DATA_PREFIX}U14`, 'x');
    localStorage.setItem('teamkompass-theme', 'dark');
    const { root, until } = await render('player', { url: MEMBER_SETTINGS_PATH });
    await until(() => expect(settings(root)).not.toBeNull());
    firebase.calls.length = 0;
    button(root, 'Daten auf diesem Gerät löschen').click();
    await until(() => expect(text(settings(root))).toContain('Was für das Team gespeichert ist, bleibt erhalten.'));
    expect(localStorage.getItem(`${TEAM_DATA_PREFIX}U14`)).toBe('x');
    const reload = vi.spyOn(TestBed.inject(AppUpdateService), 'reload').mockImplementation(() => undefined);
    await until(() => expect(button(root, 'Daten löschen').disabled).toBe(false));
    button(root, 'Daten löschen').click();
    await until(() => expect(reload).toHaveBeenCalledOnce());
    expect(localStorage.getItem(`${TEAM_DATA_PREFIX}U14`)).toBeNull();
    expect(localStorage.getItem('teamkompass-theme')).toBe('dark');
    expect(firebase.calls).toEqual(['clearLocalCache']);
    sessionStorage.clear();
  });

  it('halb Ausgefülltes unter „Heute“ bleibt stehen', async () => {
    const { root, until } = await render('player', { url: '/ansicht', mutate: (f) => f.events.events.set('n1', { type: 'Training', title: 'Training', date: '2999-01-01' }) });
    // Das Feld für den Grund gibt es nur nach einer Absage (SCRUM-329).
    await until(() => expect(root.querySelector('[data-tab="heute"] .rsvp-item button[value="no"]')).not.toBeNull());
    root.querySelector<HTMLButtonElement>('[data-tab="heute"] .rsvp-item button[value="no"]')!.click();
    await until(() => expect(root.querySelector('[data-tab="heute"] input[name="reason"]')).not.toBeNull());
    const field = root.querySelector<HTMLInputElement>('[data-tab="heute"] input[name="reason"]')!;
    field.value = 'Klassenfahrt';
    for (const path of ['/ansicht/ich', MEMBER_SETTINGS_PATH] as const) await go(path);
    await until(() => expect(settings(root)).not.toBeNull());
    await openTab('/ansicht');
    await until(() => expect(settings(root)).toBeNull());
    expect(root.querySelector('[data-tab="heute"] input[name="reason"]')).toBe(field);
    expect(field.value).toBe('Klassenfahrt');
  });

  it('geht auch, wenn das Profil nicht geladen werden kann', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const { root, until } = await render('player', { mutate: (f) => (f.players.readablePlayerDocs = new Set(['p2'])) });
    await until(() => expect(root.querySelector('.notice')).not.toBeNull());
    entry(root)!.click();
    await until(() => expect(darkSwitch(root)).not.toBeNull());
  });
});

import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import type { Role } from '../../core/auth/role';
import { SessionService } from '../../core/auth/session.service';
import { addDays, todayIso } from '../../core/shared/dates';
import { LayoutService } from '../../core/shell/layout.service';
import type { MemberTabPath } from '../../core/shell/navigation';
import { CurrentTeam } from '../../core/team/current-team.service';
import { FakeFirebase, provideFakeFirebase } from '../../core/testing/fake-firebase';
import { MemberView } from './member-view';
import { ANY_ROUTE, openTab } from './testing/member-tabs';

/** Die fünf Tabs von Spielern und Eltern (SCRUM-328): was offen ist, was beim Wechsel stehen bleibt, was immer geht. */
describe('Spieleransicht: fünf Tabs (SCRUM-328)', () => {
  async function render(role: Role, options: { tab?: MemberTabPath; email?: string | null; mutate?: (firebase: FakeFirebase) => void } = {}) {
    const firebase = new FakeFirebase();
    firebase.players.players.set('p1', { name: 'Jonas Keller', positions: ['TW'], number: 1, birthdate: '2012-05-05', status: 'Fit', consentStatus: 'granted' });
    firebase.players.readablePlayerDocs = new Set(['p1']);
    for (const day of [1, 2, 3]) firebase.events.events.set(`n${day}`, { type: 'Training', title: `Training ${day}`, date: addDays(todayIso(), day) });
    options.mutate?.(firebase);
    TestBed.configureTestingModule({
      providers: [provideRouter(ANY_ROUTE), ...provideFakeFirebase(firebase), { provide: LayoutService, useValue: { isMobile: signal(true) } }],
    });
    const session = TestBed.inject(SessionService);
    session.role.set(role);
    session.uid.set('u1');
    session.email.set(options.email ?? null);
    session.playerId.set('p1');
    if (options.tab) await openTab(options.tab);
    const fixture = TestBed.createComponent(MemberView);
    const root = fixture.nativeElement as HTMLElement;
    const until = (check: () => void) =>
      vi.waitFor(() => {
        TestBed.tick();
        fixture.detectChanges();
        check();
      });
    await fixture.whenStable();
    return { firebase, fixture, root, until };
  }
  const text = (element: Element | null | undefined) => element?.textContent?.replaceAll('\u00ad', '').replace(/\s+/g, ' ').trim() ?? '';
  /** Tabs, die gerade zu sehen sind. */
  const open = (root: HTMLElement) => [...root.querySelectorAll<HTMLElement>('[data-tab]')].filter((tab) => !tab.hidden).map((tab) => tab.dataset['tab']);

  it.each([
    ['/ansicht', 'heute', 'Hallo Jonas!'],
    ['/ansicht/termine', 'termine', 'Termine'],
    ['/ansicht/wissen', 'wissen', 'Wissen'],
    ['/ansicht/rangliste', 'rangliste', 'Rangliste'],
    ['/ansicht/ich', 'ich', 'Mein Profil'],
  ] as const)('%s direkt aufgerufen (Neuladen, Lesezeichen): nur dieser Tab ist da', async (path, name, title) => {
    const { root, until } = await render('player', { tab: path });
    await until(() => expect(open(root)).toEqual([name]));
    expect(root.querySelectorAll('[data-tab]')).toHaveLength(1);
    expect(text(root.querySelector('h1'))).toBe(title);
    // „Zugang“ mit „Abmelden“ nur unter „Ich“, die Hinweiszeilen nur unter „Heute“.
    expect(root.querySelector('tk-member-access') !== null).toBe(name === 'ich');
    expect(root.querySelector('tk-member-hints')!.closest<HTMLElement>('.tab')!.hidden).toBe(name !== 'heute');
  });

  it('„Heute“ zeigt nur den nächsten Termin, „Termine“ alle', async () => {
    const { root, until } = await render('player');
    await until(() => expect(root.querySelectorAll('[data-tab="heute"] .rsvp-item')).toHaveLength(1));
    expect(text(root.querySelector('[data-tab="heute"] .rsvp-item'))).toContain('Training 1');
    await openTab('/ansicht/termine');
    await until(() => expect(root.querySelector('[data-tab="termine"] tk-rsvp-panel')).not.toBeNull());
    const more = [...root.querySelectorAll<HTMLButtonElement>('[data-tab="termine"] tk-rsvp-panel button')].find((button) => /weitere|alle|mehr/i.test(text(button)));
    more?.click();
    await until(() => expect(root.querySelectorAll('[data-tab="termine"] .rsvp-item')).toHaveLength(3));
  });

  it('Zusage unter „Heute“ steht sofort auch unter „Termine“', async () => {
    const { root, until } = await render('player');
    await until(() => expect(root.querySelector('[data-tab="heute"] .rsvp-item button')).not.toBeNull());
    root.querySelector<HTMLButtonElement>('[data-tab="heute"] .rsvp-item button[value="yes"]')!.click();
    await openTab('/ansicht/termine');
    await until(() => expect(text(root.querySelector('[data-tab="termine"] .rsvp-item'))).not.toContain('Noch offen'));
  });

  it('halb Ausgefülltes bleibt beim Tab-Wechsel stehen, und es wird nichts doppelt geladen', async () => {
    const { root, until, firebase } = await render('player');
    await until(() => expect(root.querySelector('[data-tab="heute"] .rsvp-item button')).not.toBeNull());
    root.querySelector<HTMLButtonElement>('[data-tab="heute"] .rsvp-item button[value="no"]')!.click();
    await until(() => expect(root.querySelector('[data-tab="heute"] input[name="reason"]')).not.toBeNull());
    const field = root.querySelector<HTMLInputElement>('[data-tab="heute"] input[name="reason"]')!;
    field.value = 'Klassenfahrt';
    const watching = (kind: string) => firebase.calls.filter((call) => call.startsWith(kind)).length;
    const before = [watching('watchPlayerDoc'), watching('watchEvents')];
    for (const path of ['/ansicht/ich', '/ansicht/termine', '/ansicht'] as const) await openTab(path);
    await until(() => expect(open(root)).toEqual(['heute']));
    expect(root.querySelector('[data-tab="heute"] input[name="reason"]')).toBe(field);
    expect(field.value).toBe('Klassenfahrt');
    expect([watching('watchPlayerDoc'), watching('watchEvents')]).toEqual(before);
  });

  it('Tab-Wechsel mit offenem Blatt (Zurück-Taste) schließt es, statt es unsichtbar offen zu lassen', async () => {
    const { root, until } = await render('player', { tab: '/ansicht/ich' });
    await until(() => expect(root.querySelector('.release-note tk-info button')).not.toBeNull());
    // jsdom kennt `showModal`/`close` je nach Version nicht.
    const dialog = root.querySelector<HTMLDialogElement>('.release-note dialog')!;
    dialog.showModal = () => dialog.setAttribute('open', '');
    dialog.close = () => {
      dialog.removeAttribute('open');
      dialog.dispatchEvent(new Event('close'));
    };
    (root.querySelector('.release-note tk-info button') as HTMLButtonElement).click();
    await until(() => expect(root.querySelector('dialog[open]')).not.toBeNull());
    await openTab('/ansicht');
    await until(() => expect(root.querySelector('dialog[open]')).toBeNull());
    // Der Info-Knopf weiß es auch: Beim Zurückkommen geht das Blatt nicht von selbst wieder auf.
    await openTab('/ansicht/ich');
    await until(() => expect(root.querySelector('.release-note tk-info button')?.getAttribute('aria-expanded')).toBe('false'));
  });

  it('Eltern: Name des Kindes und „Team wechseln“ stehen in jedem Tab, die Auswahl bleibt', async () => {
    const { root, until } = await render('parent');
    TestBed.inject(CurrentTeam).choices.set([{ teamId: 'A', role: 'parent', meta: null }, { teamId: 'B', role: 'parent', meta: null }]);
    const team = TestBed.inject(CurrentTeam).id();
    for (const path of ['/ansicht', '/ansicht/termine', '/ansicht/wissen', '/ansicht/rangliste', '/ansicht/ich'] as const) {
      await openTab(path);
      await until(() => expect(text(root.querySelector('tk-page-head'))).toContain('Jonas Keller'));
      expect(root.querySelector('tk-page-head a[href="/team-waehlen"]')).not.toBeNull();
      expect(TestBed.inject(CurrentTeam).id()).toBe(team);
    }
  });

  it('E-Mail sichern: schmale Zeile unter „Heute“, Einzelheiten unter „Ich“ (Startbildschirm: member-hints.spec.ts)', async () => {
    const { root, until } = await render('player');
    await until(() => expect(root.querySelector('[data-testid="hint-email"]')?.getAttribute('href')).toBe('/ansicht/ich#zugang'));
    expect(root.querySelector('tk-connect-email')).toBeNull();
    await openTab('/ansicht/ich');
    await until(() => expect(text(root.querySelector('tk-connect-email'))).toContain('Mit E-Mail verbinden'));
    expect(root.querySelector('#zugang')).not.toBeNull();
  });

  it('mit E-Mail: keine Zeile mehr', async () => {
    const { root, until } = await render('player', { email: 'jonas@example.org' });
    await until(() => expect(open(root)).toEqual(['heute']));
    expect(root.querySelector('[data-testid="hint-email"]')).toBeNull();
  });

  it('Abmelden geht unter „Ich“ auch, wenn das Profil nicht geladen werden kann', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const { root, until } = await render('player', { tab: '/ansicht/ich', mutate: (f) => (f.players.readablePlayerDocs = new Set(['p2'])) });
    await until(() => expect(root.querySelector('.notice')).not.toBeNull());
    expect(root.querySelector('tk-member-access a[href="/abmelden"]')).not.toBeNull();
  });

  it('„Wissen“ ohne Inhalt sagt das, statt leer zu bleiben', async () => {
    const { root, until } = await render('player', { tab: '/ansicht/wissen' });
    await until(() => expect(text(root.querySelector('[data-tab="wissen"]'))).toContain('Hier ist noch nichts.'));
  });
});

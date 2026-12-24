import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { App } from '../../app';
import { routes } from '../../app.routes';
import { AuthService } from '../../core/auth/auth.service';
import type { Role } from '../../core/auth/role';
import { SessionService } from '../../core/auth/session.service';
import { LayoutService } from '../../core/shell/layout.service';
import { CurrentTeam } from '../../core/team/current-team.service';
import { FakeFirebase, provideFakeFirebase } from '../../core/testing/fake-firebase';

/** Seite „Anpassung“ in der ganzen App: echte Routen, Guards, Menüs und Seiten (SCRUM-479). */
describe('Anpassung (SCRUM-479)', () => {
  const isMobile = signal(false);
  let firebase: FakeFirebase;

  async function open(url: string, options: { hidden?: string[]; role?: Role; mobile?: boolean; setup?: (firebase: FakeFirebase) => void } = {}) {
    isMobile.set(options.mobile ?? false);
    firebase = new FakeFirebase();
    if (options.hidden) firebase.modules.docs.set('U14/u1', { hidden: options.hidden });
    options.setup?.(firebase);
    TestBed.configureTestingModule({
      imports: [App],
      providers: [
        provideRouter(routes),
        { provide: LayoutService, useValue: { isMobile } },
        ...provideFakeFirebase(firebase),
        { provide: AuthService, useValue: { whenResolved: () => Promise.resolve(), status: () => 'ready', notice: signal('') } },
      ],
    });
    TestBed.inject(CurrentTeam).id.set('U14');
    TestBed.inject(SessionService).role.set(options.role ?? 'trainer');
    TestBed.inject(SessionService).uid.set('u1');
    const fixture = TestBed.createComponent(App);
    await TestBed.inject(Router).navigateByUrl(url);
    await fixture.whenStable();
    fixture.detectChanges();
    return fixture;
  }
  type Fixture = Awaited<ReturnType<typeof open>>;
  const root = (fixture: Fixture) => fixture.nativeElement as HTMLElement;
  const text = (element: Element | null | undefined) => element?.textContent?.replace(/\s+/g, ' ').trim() ?? '';
  const labels = (fixture: Fixture, selector: string) => [...root(fixture).querySelectorAll(selector)].map(text);
  const settle = async (fixture: Fixture) => {
    await fixture.whenStable();
    fixture.detectChanges();
  };
  const box = (fixture: Fixture, name: string) => root(fixture).querySelector<HTMLInputElement>(`app-customize input[name="${name}"]`)!;
  const resetButton = (fixture: Fixture) => [...root(fixture).querySelectorAll<HTMLButtonElement>('app-customize button')].find((button) => text(button) === 'Auf Standard zurücksetzen')!;
  const NAV = 'tk-sidebar nav a';

  afterEach(() => vi.restoreAllMocks());

  it('listet die optionalen Module mit kurzen Namen, zuerst alle angehakt', async () => {
    const fixture = await open('/anpassung');
    expect(labels(fixture, 'app-customize fieldset label')).toEqual(['Reife-Kompass', 'Gegneranalyse', 'Wissen', 'Teamanalyse', 'Feldtests']);
    expect([...root(fixture).querySelectorAll<HTMLInputElement>('app-customize fieldset input')].every((input) => input.checked)).toBe(true);
    expect(root(fixture).querySelector<HTMLFieldSetElement>('app-customize fieldset')!.disabled).toBe(false);
    expect(resetButton(fixture).disabled).toBe(true);
  });

  it('Haken weg: sofort aus der Seitenleiste, andere bleiben; Haken wieder gesetzt: wieder da; Standard stellt alles her', async () => {
    const fixture = await open('/anpassung');
    const before = labels(fixture, NAV);
    for (const label of ['Wissen', 'Gegneranalyse', 'Feldtests', 'Anpassung']) expect(before).toContain(label);
    box(fixture, 'knowledge').click();
    await settle(fixture);
    expect(labels(fixture, NAV)).toEqual(before.filter((label) => label !== 'Wissen'));
    expect(text(root(fixture).querySelector('app-customize .state'))).toBe('Gespeichert');
    expect(firebase.modules.docs.get('U14/u1')).toEqual({ hidden: ['knowledge'] });
    box(fixture, 'knowledge').click();
    await settle(fixture);
    expect(labels(fixture, NAV)).toEqual(before);
    box(fixture, 'opponents').click();
    box(fixture, 'fieldTests').click();
    await settle(fixture);
    expect(labels(fixture, NAV)).toEqual(before.filter((label) => label !== 'Gegneranalyse' && label !== 'Feldtests'));
    resetButton(fixture).click();
    await settle(fixture);
    expect(labels(fixture, NAV)).toEqual(before);
    expect(box(fixture, 'opponents').checked).toBe(true);
  });

  it('am Handy: „Mehr“ zeigt nur eingeblendete Bereiche, Verwaltung vollständig und immer „Anpassung“', async () => {
    const fixture = await open('/mehr', { mobile: true, hidden: ['reifekompass', 'opponents', 'knowledge', 'teamAnalysis', 'fieldTests'] });
    // Kein toter Tab: Ohne Teamanalyse fällt „Analyse“ aus der Leiste.
    expect(labels(fixture, 'tk-tab-bar a')).toEqual(['Heute', 'Termine', 'Kader', 'Mehr']);
    const entries = labels(fixture, 'app-more a.tk-row');
    for (const label of ['Wissen', 'Gegneranalyse', 'Teamanalyse', 'Feldtests']) expect(entries).not.toContain(label);
    for (const label of ['Planung', 'Aufstellung', 'Messplan', 'Zugänge', 'Daten exportieren', 'Einstellungen', 'Anpassung']) expect(entries).toContain(label);
    for (const list of root(fixture).querySelectorAll('app-more .rows')) expect(list.children.length).toBeGreaterThan(0);
  });

  it('Speichern fehlgeschlagen: Haken springt zurück, Meldung erscheint', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const fixture = await open('/anpassung');
    firebase.modules.saveError = { code: 'permission-denied' };
    box(fixture, 'knowledge').click();
    await settle(fixture);
    expect(text(root(fixture).querySelector('app-customize .state'))).toContain('Speichern fehlgeschlagen');
    expect(box(fixture, 'knowledge').checked).toBe(true);
  });

  it('Auswahl nicht lesbar: App zeigt alle Bereiche, nur diese Seite sagt es und sperrt die Haken', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const fixture = await open('/wissen', { hidden: ['knowledge'], setup: (fake) => (fake.modules.watchError = { code: 'permission-denied' }) });
    expect(TestBed.inject(Router).url).toBe('/wissen');
    expect(labels(fixture, NAV)).toContain('Wissen');
    await TestBed.inject(Router).navigateByUrl('/anpassung');
    await settle(fixture);
    expect(text(root(fixture).querySelector('app-customize [role="alert"]'))).toContain('gerade nicht verfügbar');
    expect(root(fixture).querySelector<HTMLFieldSetElement>('app-customize fieldset')!.disabled).toBe(true);
  });

  it('direkter Aufruf eines ausgeblendeten Moduls führt zur Anpassung; nach dem Einblenden führt ein Link dorthin', async () => {
    for (const [path, id, label] of [['wissen', 'knowledge', 'Wissen'], ['gegneranalyse', 'opponents', 'Gegneranalyse'], ['teamanalyse', 'teamAnalysis', 'Teamanalyse'], ['feldtests', 'fieldTests', 'Feldtests']]) {
      TestBed.resetTestingModule();
      const fixture = await open(`/${path}`, { hidden: [id] });
      expect(TestBed.inject(Router).url).toBe(`/anpassung?modul=${path}`);
      const note = () => root(fixture).querySelector('[data-testid="module-requested"]');
      expect(text(note())).toBe(`„${label}“ ist ausgeblendet.`);
      box(fixture, id).click();
      await settle(fixture);
      expect(note()?.querySelector('a')?.getAttribute('href')).toBe(`/${path}`);
      await TestBed.inject(Router).navigateByUrl(`/${path}`);
      expect(TestBed.inject(Router).url).toBe(`/${path}`);
    }
  });

  it('kein Aufblitzen: das Menü erscheint erst, wenn die Auswahl feststeht', async () => {
    let answer!: () => void;
    const slow = new Promise<void>((resolve) => (answer = resolve));
    let done = false;
    const opening = open('/export', { hidden: ['knowledge'], setup: (fake) => (fake.modules.watchGate = slow) }).then((fixture) => {
      done = true;
      return fixture;
    });
    await vi.waitFor(() => expect(firebase.modules.calls).toEqual(['watch:U14/u1']));
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(done).toBe(false);
    answer();
    const fixture = await opening;
    expect(labels(fixture, NAV).length).toBeGreaterThan(5);
    expect(labels(fixture, NAV)).not.toContain('Wissen');
  });

  it('Rechte bleiben gleich: andere Rollen kommen weder auf die Seite noch in Trainerbereiche', async () => {
    for (const role of ['player', 'parent', 'physio', 'scout'] as const) {
      TestBed.resetTestingModule();
      await open('/anpassung', { role });
      expect(TestBed.inject(Router).url).toBe('/ansicht');
      expect(firebase.modules.calls).toEqual([]);
    }
  });
});

import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { SessionService } from '../../core/auth/session.service';
import { MORE_GROUPS, SIDEBAR_ITEMS } from '../../core/shell/navigation';
import { FakeFirebase, provideFakeFirebase } from '../../core/testing/fake-firebase';
import { visibleText } from '../../core/testing/visible-text';
import { MeasurementPlan } from './measurement-plan';

describe('Messplan (Seite, SCRUM-255)', () => {
  let firebase: FakeFirebase;
  const base = { positions: ['ZM'], number: 8, birthdate: '2012-05-05', status: 'Fit' };

  beforeEach(() => vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-11-17T12:00:00Z') }));
  afterEach(() => vi.useRealTimers());

  async function render(role: 'trainer' | 'physio' | 'player' = 'trainer') {
    firebase = new FakeFirebase();
    firebase.players.players.set('p1', { ...base, name: 'Ali Adler', consentStatus: 'granted' });
    firebase.players.players.set('p2', { ...base, name: 'Ben Bauer', consentStatus: 'granted' });
    firebase.players.players.set('p3', { ...base, name: 'Cem Celik', consentStatus: 'pending' });
    firebase.records.playerRecords.set('p1/measurements', new Map([['m1', { date: '2026-08-01', height: '150', weight: '', playerId: 'p1' }]]));
    await TestBed.configureTestingModule({ imports: [MeasurementPlan], providers: [...provideFakeFirebase(firebase), provideRouter([])] }).compileComponents();
    TestBed.inject(SessionService).role.set(role);
    const fixture = TestBed.createComponent(MeasurementPlan);
    await fixture.whenStable();
    return fixture;
  }
  const root = (fixture: { nativeElement: unknown }) => fixture.nativeElement as HTMLElement;
  const row = (fixture: { nativeElement: unknown }, name: string) => [...root(fixture).querySelectorAll<HTMLElement>('li.row')].find((entry) => entry.textContent?.includes(name))!;
  const button = (scope: HTMLElement, text: string) => [...scope.querySelectorAll<HTMLButtonElement>('button')].find((entry) => entry.textContent?.includes(text))!;

  it('zeigt je Spieler letzte Messung, Termin und Status; ohne Einwilligung neutral darunter', async () => {
    const fixture = await render();
    await vi.waitFor(() => expect(root(fixture).querySelectorAll('li.row')).toHaveLength(2));
    expect(row(fixture, 'Ali Adler').textContent).toContain('Überfällig');
    expect(row(fixture, 'Ali Adler').textContent).toContain('01.08.2026');
    expect(row(fixture, 'Ali Adler').textContent).toContain('01.11.2026');
    expect(row(fixture, 'Ben Bauer').textContent).toContain('Erste Messung fehlt');
    const outside = [...root(fixture).querySelectorAll('tk-card')].find((card) => card.textContent?.includes('Nicht im Messplan'))!.textContent!;
    expect(outside).toContain('Cem Celik');
    expect(outside).toContain('Einwilligung offen');
    expect(root(fixture).textContent).toContain('keine medizinische Frist');
    expect(root(fixture).textContent).toContain('keine medizinische Frist');
    expect(root(fixture).querySelector('.summary')!.textContent).toContain('1 überfällig');
  });

  it('Spieler und Medizin sehen nichts davon', async () => {
    for (const role of ['player', 'physio'] as const) {
      TestBed.resetTestingModule();
      const fixture = await render(role);
      expect(root(fixture).textContent).toContain('Den Messplan sehen nur Trainer.');
      expect(root(fixture).querySelector('li.row')).toBeNull();
      expect(firebase.calls).not.toContain('watchPlan');
    }
  });

  // SCRUM-453: kurze Primäransicht; Hintergründe hinter dem Info-Knopf, Pflichthinweise bleiben sichtbar.
  it('zeigt Kurzfassung und Grenze „keine medizinische Frist“ sichtbar, die Erklärung hinter dem Info-Knopf', async () => {
    const fixture = await render();
    await vi.waitFor(() => expect(root(fixture).querySelectorAll('li.row')).toHaveLength(2));
    const head = root(fixture).querySelector('tk-page-head')!;
    expect(visibleText(head)).toContain('keine medizinische Frist');
    expect(visibleText(head)).not.toContain('Nur Trainer sehen diese Seite');
    expect(head.querySelector('tk-info')!.textContent).toContain('Nur Trainer sehen diese Seite');
    const legend = [...root(fixture).querySelectorAll('.muted')].find((entry) => entry.textContent?.includes('überfällig“'))!;
    expect(visibleText(legend)).not.toContain('Pausierte');
    expect(legend.querySelector('tk-info')!.textContent).toContain('Pausierte Spieler werden nie als fällig oder überfällig gezählt');
  });

  const outsideCard = (fixture: { nativeElement: unknown }) => [...root(fixture).querySelectorAll('tk-card')].find((entry) => entry.textContent?.includes('Nicht im Messplan'))!;

  it('Spieler ohne Einwilligung: Hinweis und Status mit Anzahl sichtbar (bernsteinfarben, nicht wie Entwarnung), kurze Gruppe offen', async () => {
    const fixture = await render();
    await vi.waitFor(() => expect(root(fixture).querySelectorAll('li.row')).toHaveLength(2));
    const card = outsideCard(fixture);
    expect(visibleText(card)).toContain('Einwilligung für Gesundheitsdaten nicht dokumentiert');
    expect(visibleText(card)).toContain('Einwilligung offen 1');
    expect(visibleText(card)).toContain('Cem Celik');
    expect(card.querySelector('tk-disclosure')!.getAttribute('data-tone')).toBe('warn');
  });

  // SCRUM-427: Status einmal je Gruppe, ganze Zeile als Profil-Link, lange Gruppen eingeklappt.
  it('gruppiert nach Einwilligungsstatus, nennt ihn nur einmal und klappt lange Gruppen ein', async () => {
    const fixture = await render();
    const pending = ['Dan', 'Eli', 'Fin', 'Gus', 'Hal'].map((name, index) => [`q${index}`, name] as const);
    for (const [id, name] of pending) firebase.players.players.set(id, { ...base, name, consentStatus: 'pending' });
    firebase.players.players.set('r1', { ...base, name: 'Ida', consentStatus: 'revoked' });
    firebase.players.emitPlayers();
    await fixture.whenStable();
    await vi.waitFor(() => expect(outsideCard(fixture).querySelectorAll('a.player-row')).toHaveLength(7));
    const groups = [...outsideCard(fixture).querySelectorAll('tk-disclosure')];
    expect(groups.map((group) => visibleText(group.querySelector('.head') as HTMLElement).trim())).toEqual(['Einwilligung offen 6', 'Einwilligung widerrufen 1']);
    expect(groups.map((group) => group.querySelector('.toggle')!.getAttribute('aria-expanded'))).toEqual(['false', 'true']);
    expect(outsideCard(fixture).textContent!.match(/Einwilligung offen/g)).toHaveLength(1);
    expect([...groups[1].querySelectorAll('a.player-row')].map((link) => link.getAttribute('href'))).toEqual(['/profile/r1']);
    expect(groups[0].querySelector('a[href="/profile/p3"]')!.textContent).toContain('Cem Celik');
    (groups[0].querySelector('.toggle') as HTMLButtonElement).click();
    fixture.detectChanges();
    expect(visibleText(groups[0] as HTMLElement)).toContain('Dan');
  });

  it('verlinkt auch die Spieler im Messplan als app-eigenen Profil-Link', async () => {
    const fixture = await render();
    await vi.waitFor(() => expect(root(fixture).querySelectorAll('li.row')).toHaveLength(2));
    expect(row(fixture, 'Ali Adler').querySelector('a.player-link')!.getAttribute('href')).toBe('/profile/p1');
  });

  it('Pause speichern und wieder aufheben', async () => {
    const fixture = await render();
    await vi.waitFor(() => expect(root(fixture).querySelectorAll('li.row')).toHaveLength(2));
    button(row(fixture, 'Ali Adler'), 'pausieren').click();
    await vi.waitFor(() => expect(firebase.measurementPlan.plan['p1']).toEqual({ paused: true }));
    fixture.detectChanges();
    expect(row(fixture, 'Ali Adler').textContent).toContain('Pausiert');
    expect(root(fixture).querySelector('.summary')!.textContent).toContain('0 überfällig');
    button(row(fixture, 'Ali Adler'), 'fortsetzen').click();
    fixture.detectChanges();
    expect(row(fixture, 'Ali Adler').textContent).toContain('Fällig');
  });

  it('Messrunde: überspringen schreibt nichts, danach Abschluss', async () => {
    const fixture = await render();
    await vi.waitFor(() => expect(root(fixture).querySelectorAll('li.row')).toHaveLength(2));
    button(root(fixture), 'Messrunde starten (2)').click();
    fixture.detectChanges();
    const round = root(fixture).querySelector('[data-testid="round"]')!;
    expect(round.textContent).toContain('Spieler 1 von 2');
    expect(round.textContent).toContain('Ali Adler');
    button(round as HTMLElement, 'überspringen').click();
    fixture.detectChanges();
    expect(root(fixture).querySelector('[data-testid="round"]')!.textContent).toContain('Ben Bauer');
    button(root(fixture).querySelector('[data-testid="round"]') as HTMLElement, 'überspringen').click();
    fixture.detectChanges();
    expect(root(fixture).querySelector('[data-testid="round"]')!.textContent).toContain('0 gemessen, 2 übersprungen');
    expect(firebase.calls.filter((call) => call.startsWith('savePlayerRecord'))).toEqual([]);
    expect(firebase.records.playerRecords.get('p1/measurements')?.size).toBe(1);
    expect(firebase.records.playerRecords.get('p2/measurements')).toBeUndefined();
  });

  it('der Messplan steht in Sidebar und Mehr-Menü', () => {
    expect(SIDEBAR_ITEMS.map((item) => item.path)).toContain('/messplan');
    expect(MORE_GROUPS.flatMap((group) => group.items).map((item) => item.path)).toContain('/messplan');
  });
});

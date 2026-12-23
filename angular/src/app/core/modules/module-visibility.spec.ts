import { type Type, signal } from '@angular/core';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { EventDetails } from '../../pages/event-rating/event-details';
import { EventDialog } from '../../pages/events/event-dialog';
import { Home } from '../../pages/home/home';
import { q, qa, renderProfile, renderProfileExtras, text } from '../../pages/profile/testing/profile-fixture';
import { Search } from '../../pages/search/search';
import { TeamAnalysis } from '../../pages/team-analysis/team-analysis';
import { SessionService } from '../auth/session.service';
import type { TeamEvent } from '../events/event';
import { EventsService } from '../events/events.service';
import { SquadService } from '../player/squad.service';
import { addDays, todayIso } from '../shared/dates';
import { LayoutService } from '../shell/layout.service';
import { searchTeam } from '../shell/search';
import { CurrentTeam } from '../team/current-team.service';
import { FakeFirebase, provideFakeFirebase } from '../testing/fake-firebase';
import type { ModuleId } from './app-modules';
import { AppModulesService } from './app-modules.service';

/** Einstiege in optionale Module außerhalb der Navigation (SCRUM-479): weg, solange ausgeblendet, danach mit Daten zurück. */
describe('Ausgeblendete Module auf den Seiten (SCRUM-479)', () => {
  const day = (offset: number) => addDays(todayIso(), offset);

  /** Wählt die Module ab bzw. an, wie es die Seite „Anpassung“ tut. */
  async function show(fixture: ComponentFixture<unknown>, id: ModuleId, visible: boolean) {
    const session = TestBed.inject(SessionService);
    if (!session.uid()) session.uid.set('u1');
    const modules = TestBed.inject(AppModulesService);
    await modules.whenReady();
    await modules.setVisible(id, visible);
    expect(modules.isVisible(id)).toBe(visible);
    await fixture.whenStable();
    fixture.detectChanges();
  }

  function configure(seed: (firebase: FakeFirebase) => void) {
    const firebase = new FakeFirebase();
    seed(firebase);
    TestBed.configureTestingModule({ providers: [provideRouter([]), ...provideFakeFirebase(firebase), { provide: LayoutService, useValue: { isMobile: signal(false) } }] });
    TestBed.inject(CurrentTeam).id.set('U14');
    TestBed.inject(SessionService).role.set('trainer');
    TestBed.inject(SessionService).uid.set('u1');
    return firebase;
  }

  async function render<T>(component: Type<T>, seen: string, inputs: Record<string, unknown> = {}) {
    const fixture = TestBed.createComponent(component);
    for (const [name, value] of Object.entries(inputs)) fixture.componentRef.setInput(name, value);
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(q(fixture, seen)).not.toBeNull();
    });
    return fixture;
  }

  it('Profil: Reife-Kompass und Feldtests verschwinden; alle anderen Karten und die Daten bleiben', async () => {
    const { fixture, firebase } = await renderProfileExtras();
    const cards = () => [...new Set(qa(fixture, '*').map((element) => element.tagName.toLowerCase()).filter((tag) => /^tk-.*(card|panel|signal|explanation)$/.test(tag)))];
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(cards()).toContain('tk-maturity-card');
      expect(cards()).toContain('tk-field-test-card');
      expect(cards()).toContain('tk-consent-panel');
    });
    const before = cards();
    const stored = () => JSON.stringify([[...firebase.maturity.docs], [...firebase.records.playerRecords].map(([key, docs]) => [key, [...docs]])]);
    const data = stored();
    // maturity-explanation gehört zur Karte selbst.
    const ofMaturity = ['tk-maturity-card', 'tk-maturity-explanation'];
    await show(fixture, 'reifekompass', false);
    expect(cards()).toEqual(before.filter((tag) => !ofMaturity.includes(tag)));
    await show(fixture, 'fieldTests', false);
    expect(cards()).toEqual(before.filter((tag) => !ofMaturity.includes(tag) && tag !== 'tk-field-test-card'));
    await show(fixture, 'reifekompass', true);
    await show(fixture, 'fieldTests', true);
    expect(cards()).toContain('tk-maturity-card');
    expect(cards()).toContain('tk-field-test-card');
    expect(stored()).toBe(data);
  });

  it('Profil: Lernpfade gehören zu „Wissen“', async () => {
    const { fixture } = await renderProfile({
      id: 'p1',
      setup: (firebase) => firebase.learning.paths.set('l1', { title: 'Passspiel', position: '', ageGroup: '', levels: [{ id: 's1', title: 'Kurzpass', unit: '', link: '', homework: '' }] }),
    });
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(text(q(fixture, 'tk-learning-summary'))).not.toBe('');
    });
    const before = text(q(fixture, 'tk-learning-summary'));
    await show(fixture, 'knowledge', false);
    expect(text(q(fixture, 'tk-learning-summary'))).toBe('');
    await show(fixture, 'knowledge', true);
    expect(text(q(fixture, 'tk-learning-summary'))).toBe(before);
  });

  it('Teamanalyse: ohne Reife-Kompass keine Entwicklungsansicht, der Rest bleibt', async () => {
    configure((firebase) => firebase.players.players.set('p1', { name: 'Ali', positions: ['ST'], number: 9, birthdate: '2012-02-05', status: 'Fit' }));
    const fixture = await render(TeamAnalysis, 'tk-development-view-card');
    await show(fixture, 'reifekompass', false);
    expect(q(fixture, 'tk-development-view-card')).toBeNull();
    expect(q(fixture, 'tk-club-comparison-card')).not.toBeNull();
    expect(q(fixture, '[data-insight="belastung"]')).not.toBeNull();
  });

  async function loadEvent(type: 'Spiel' | 'Training') {
    configure((firebase) => {
      firebase.events.events.set('e1', { type, title: 'Termin', date: day(-1), opponent: 'SV Nord', opponentId: 'o1' });
      firebase.opponents.opponents.set('o1', { name: 'SV Nord', formation: '4-4-2', style: 'Pressing', gamePlan: 'Früh stören', updatedAt: '2026-10-01' });
    });
    const events = TestBed.inject(EventsService);
    events.start();
    TestBed.inject(SquadService).start();
    await vi.waitFor(() => expect(events.load()).toBe('ready'));
    return events.events()[0] as TeamEvent;
  }

  it('Termin: ohne Gegneranalyse kein Gegnerprofil, der Gegner am Spiel bleibt stehen', async () => {
    const event = await loadEvent('Spiel');
    const fixture = await render(EventDetails, 'section, dl, p', { event, canEdit: true });
    const all = () => text(fixture.nativeElement as HTMLElement);
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(all()).toContain('Pressing');
    });
    await show(fixture, 'opponents', false);
    expect(all()).not.toContain('Pressing');
    expect(all()).toContain('SV Nord');
    await show(fixture, 'opponents', true);
    expect(all()).toContain('Pressing');
  });

  it('Training: ohne Reife-Kompass keine Gruppen nach Reifestand, auch wenn sie gerade offen sind', async () => {
    const event = await loadEvent('Training');
    const fixture = await render(EventDetails, '.bio-toggle button', { event, canEdit: true });
    q<HTMLButtonElement>(fixture, '.bio-toggle button')!.click();
    fixture.detectChanges();
    expect(q(fixture, '[data-test="bio-banding"]')).not.toBeNull();
    await show(fixture, 'reifekompass', false);
    expect(q(fixture, '.bio-toggle')).toBeNull();
    expect(q(fixture, '[data-test="bio-banding"]')).toBeNull();
  });

  it('Termin bearbeiten: ohne Gegneranalyse nur der Name; die Verknüpfung zum Profil bleibt beim Speichern erhalten', async () => {
    const event = await loadEvent('Spiel');
    const fixture = await render(EventDialog, 'select[name="opponentId"]', { event, open: true });
    await show(fixture, 'opponents', false);
    expect(q(fixture, 'select[name="opponentId"]')).toBeNull();
    expect(q<HTMLInputElement>(fixture, 'input[name="opponent"]')?.value).toBe('SV Nord');
    const title = q<HTMLInputElement>(fixture, 'input[name="title"]')!;
    title.value = 'Neuer Titel';
    title.dispatchEvent(new Event('input'));
    q<HTMLFormElement>(fixture, 'form')!.dispatchEvent(new Event('submit'));
    await vi.waitFor(() => expect(TestBed.inject(EventsService).events()[0]).toMatchObject({ title: 'Neuer Titel', opponentId: 'o1', opponent: 'SV Nord' }));
  });

  it('Suche: ausgeblendete Bereiche und Gegner sind keine Treffer', async () => {
    configure((firebase) => {
      firebase.players.players.set('p1', { name: 'Nordin', positions: ['ST'], number: 9, birthdate: '2012-02-05', status: 'Fit' });
      firebase.opponents.opponents.set('o1', { name: 'SV Nord', formation: '4-4-2', updatedAt: '2026-10-01' });
    });
    const fixture = await render(Search, 'input[type="search"]');
    const type = (value: string) => {
      const field = q<HTMLInputElement>(fixture, 'input[type="search"]')!;
      field.value = value;
      field.dispatchEvent(new Event('input'));
      fixture.detectChanges();
      return qa(fixture, 'a.hit').map(text).join(' | ');
    };
    await vi.waitFor(() => expect(type('nord')).toMatch(/Nordin.*SV Nord/));
    await show(fixture, 'opponents', false);
    expect(type('nord')).toContain('Nordin');
    expect(type('nord')).not.toContain('SV Nord');
    expect(type('analyse')).toContain('Teamanalyse');
    expect(type('analyse')).not.toContain('Gegneranalyse');
    expect(q<HTMLInputElement>(fixture, 'input[type="search"]')!.placeholder).not.toContain('Gegner');
    // Ohne Auswahl unverändert.
    expect(searchTeam({ players: [], events: [], opponents: [] }, 'wissen')).toHaveLength(1);
  });

  it('Start: Einstieg „App anpassen“; ohne Teamanalyse steht „Belastung im Blick“ auf der Startseite', async () => {
    configure((firebase) => {
      firebase.players.players.set('p1', { name: 'Ali Adler', positions: ['ST'], number: 9, birthdate: '2012-05-05', status: 'Fit', consentStatus: 'granted' });
      // Schnelles Wachstum: 4 cm in 92 Tagen → „Genauer hinschauen“.
      firebase.records.playerRecords.set('p1/measurements', new Map([['m1', { date: day(-107), height: '150', weight: '40' }], ['m2', { date: day(-15), height: '154', weight: '41' }]]));
      for (const offset of [-23, -21, -16, -14, -9, -7, -4, -1]) {
        firebase.events.events.set(`t${offset}`, { type: 'Training', title: 'Training', date: day(offset), intensity: 2, exertion: 5, durationMinutes: 90 });
        firebase.ratings.ratings.set(`t${offset}`, new Map([['p1', { attendance: 'present', playerId: 'p1' }]]));
      }
    });
    const fixture = await render(Home, '.stats');
    expect(q(fixture, 'a.customize')?.getAttribute('href')).toBe('/anpassung');
    expect(q(fixture, '[data-testid="home-load-watch"]')).toBeNull();
    await show(fixture, 'teamAnalysis', false);
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(text(q(fixture, '[data-testid="home-load-watch"]'))).toContain('Ali Adler');
    });
    expect(q(fixture, 'tk-alerts-panel')).not.toBeNull();
    await show(fixture, 'teamAnalysis', true);
    expect(q(fixture, '[data-testid="home-load-watch"]')).toBeNull();
  });

  it('Medizin sieht Reife-Kompass und Feldtests weiter, auch mit gleichnamigem Dokument', async () => {
    const { fixture, firebase } = await renderProfileExtras('physio', (fake) => fake.modules.docs.set('U14/u1', { hidden: ['reifekompass', 'fieldTests'] }));
    TestBed.inject(SessionService).uid.set('u1');
    await fixture.whenStable();
    fixture.detectChanges();
    expect(q(fixture, 'tk-maturity-card')).not.toBeNull();
    expect(q(fixture, 'tk-field-test-card')).not.toBeNull();
    expect(firebase.modules.calls).toEqual([]);
  });
});

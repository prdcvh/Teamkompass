import { signal } from '@angular/core';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { BehaviorSubject } from 'rxjs';
import { SessionService } from '../../core/auth/session.service';
import { SquadService } from '../../core/player/squad.service';
import { AbsenceSyncService } from '../../core/records/absence-sync.service';
import { LayoutService } from '../../core/shell/layout.service';
import { CurrentTeam } from '../../core/team/current-team.service';
import { FakeFirebase, provideFakeFirebase } from '../../core/testing/fake-firebase';
import { EventRating } from './event-rating';

/** Sammelmeldung für übersprungene „Fehlt“-Einträge (SCRUM-485); nur in fremden Vereinen (SCRUM-245). */
describe('Übersprungene Abwesenheiten in der Eventbewertung (SCRUM-485)', () => {
  /** Die ersten `revoked` betroffenen Spieler haben widerrufen, bei den übrigen fehlt die Einwilligung. */
  async function render(affected: number, options: { revoked?: number; mobile?: boolean } = {}) {
    const { revoked = 0, mobile = true } = options;
    const firebase = new FakeFirebase();
    firebase.events.events.set('e1', { type: 'Training', title: 'Training Montag', date: '2026-10-05', intensity: 2 });
    for (let i = 1; i <= Math.max(affected, 1) + 1; i++) {
      const consentStatus = i <= revoked ? 'revoked' : i <= affected ? 'pending' : 'granted';
      firebase.players.players.set(`p${i}`, { name: `Testspieler ${i}`, positions: ['ST'], number: i, birthdate: '2012-05-05', status: 'Fit', consentStatus });
    }
    TestBed.configureTestingModule({
      providers: [
        ...provideFakeFirebase(firebase),
        provideRouter([]),
        { provide: LayoutService, useValue: { isMobile: signal(mobile) } },
        { provide: ActivatedRoute, useValue: { paramMap: new BehaviorSubject(convertToParamMap({ id: 'e1' })) } },
      ],
    });
    TestBed.inject(SessionService).role.set('trainer');
    TestBed.inject(CurrentTeam).id.set('gastverein-u14'); // fremder Verein
    const fixture = TestBed.createComponent(EventRating);
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect((fixture.nativeElement as HTMLElement).querySelector('.toolbar')).not.toBeNull();
    });
    // Über den echten Abgleich, damit die Überspringlogik selbst mitläuft.
    const sync = TestBed.inject(AbsenceSyncService);
    const squad = [...TestBed.inject(SquadService).players()].sort((a, b) => a.number - b.number);
    for (const player of squad.slice(0, affected)) expect(sync.allowedReason(player, 'Krank')).toBe('skip');
    fixture.detectChanges();
    return fixture;
  }

  const root = (fixture: ComponentFixture<EventRating>) => fixture.nativeElement as HTMLElement;
  const all = (fixture: ComponentFixture<EventRating>, selector: string) => [...root(fixture).querySelectorAll<HTMLElement>(selector)];
  const text = (element: Element | null | undefined) => element?.textContent?.replace(/\s+/g, ' ').trim() ?? '';
  const notices = (fixture: ComponentFixture<EventRating>) => all(fixture, 'tk-skipped-consent-notice tk-disclosure');
  const toggle = (notice: HTMLElement) => notice.querySelector<HTMLButtonElement>(':scope > .toggle')!;
  const panel = (notice: HTMLElement) => notice.querySelector<HTMLElement>(':scope > .panel')!;

  it('zeigt ohne Betroffene keine Meldung', async () => {
    const fixture = await render(0);
    expect(notices(fixture)).toHaveLength(0);
    expect(text(root(fixture).querySelector('tk-skipped-consent-notice'))).toBe('');
  });

  it.each([1, 5, 25])('fasst %i Betroffene in einer zugeklappten Zeile zusammen, Namen und Profillinks darunter', async (affected) => {
    const fixture = await render(affected);
    expect(notices(fixture)).toHaveLength(1);
    const [notice] = notices(fixture);
    expect(text(toggle(notice))).toContain(`${affected} Spieler: „Fehlt“ nicht eingetragen – Einwilligung fehlt`);
    expect(toggle(notice).getAttribute('aria-expanded')).toBe('false');
    expect(panel(notice).hidden).toBe(true);
    // Kein langer Absatz je Spieler: der erklärende Satz steht genau einmal, im zugeklappten Bereich.
    const long = all(fixture, 'p').filter((p) => text(p).includes('wurde nicht automatisch eingetragen'));
    expect(long).toHaveLength(1);
    expect(panel(notice).contains(long[0])).toBe(true);

    toggle(notice).click();
    fixture.detectChanges();
    expect(panel(notice).hidden).toBe(false);
    const links = [...panel(notice).querySelectorAll('a')];
    expect(links.map((a) => text(a.querySelector('.name')))).toEqual(Array.from({ length: affected }, (_, i) => `Testspieler ${i + 1}`));
    expect(links.map((a) => a.getAttribute('href'))).toEqual(Array.from({ length: affected }, (_, i) => `/profile/p${i + 1}#einwilligung`));
  });

  it('hält fehlende und widerrufene Einwilligung als getrennte Meldungen auseinander', async () => {
    const fixture = await render(3, { revoked: 1 });
    const [missing, revoked] = notices(fixture);
    expect(notices(fixture)).toHaveLength(2);
    expect(text(toggle(missing))).toContain('2 Spieler: „Fehlt“ nicht eingetragen – Einwilligung fehlt');
    expect(text(toggle(revoked))).toContain('1 Spieler: „Fehlt“ nicht eingetragen – Einwilligung widerrufen');
    expect(text(panel(revoked))).toContain('Testspieler 1');
    expect(text(panel(revoked))).toContain('Einwilligung widerrufen wurde');
    expect(text(panel(missing))).not.toContain('Testspieler 1 ');
    expect(text(root(fixture).querySelector('tk-skipped-consent-notice [role="status"]'))).toContain('Einwilligung widerrufen');
  });

  it('behält die Warnung bei der Eingabe des betroffenen Spielers', async () => {
    const fixture = await render(2, { revoked: 1 });
    expect(text(root(fixture).querySelector('.rating-card'))).toContain('Einwilligung widerrufen');
    all(fixture, 'button').find((b) => text(b).startsWith('Weiter'))!.click();
    fixture.detectChanges();
    expect(text(root(fixture).querySelector('.rating-card'))).toContain('Einwilligung fehlt – bitte keine Gesundheitsangaben');
  });

  it('nennt Spieler nicht mehr, sobald gespeichert werden darf oder sie nicht mehr im Kader sind (SCRUM-519)', async () => {
    const fixture = await render(3);
    const squad = TestBed.inject(SquadService);
    const names = () => all(fixture, 'tk-skipped-consent-notice li .name').map(text);
    const [first, second, third] = [...squad.players()].sort((a, b) => a.number - b.number);
    expect(names()).toEqual(['Testspieler 1', 'Testspieler 2', 'Testspieler 3']);

    // Einwilligung im Profil nachgetragen bzw. Spieler aus dem Kader entfernt.
    squad.players.set([{ ...first, consentStatus: 'granted' }, third]);
    fixture.detectChanges();
    expect(names()).toEqual(['Testspieler 3']);
    expect(text(toggle(notices(fixture)[0]))).toContain('1 Spieler:');

    squad.players.set([{ ...first, consentStatus: 'granted' }, { ...second, consentStatus: 'granted' }]);
    fixture.detectChanges();
    expect(notices(fixture)).toHaveLength(0);
  });
});

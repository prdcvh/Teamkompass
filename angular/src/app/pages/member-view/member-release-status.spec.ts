import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import type { Role } from '../../core/auth/role';
import { SessionService } from '../../core/auth/session.service';
import { LayoutService } from '../../core/shell/layout.service';
import { FakeFirebase, provideFakeFirebase } from '../../core/testing/fake-firebase';
import { MemberView } from './member-view';
import { ANY_ROUTE, openTab } from './testing/member-tabs';

/** SCRUM-557: kurze Statuszeile je Zustand der Freigabe, Erklärung hinter dem Info-Knopf. */
describe('MemberView: Statuszeile zur Freigabe', () => {
  let firebase: FakeFirebase;

  const releaseNow = (firebase: FakeFirebase, expiresAt: Date | null = null) =>
    firebase.gradeReleases.releases.set('p1', { playerId: 'p1', publishedUntil: new Date(), expiresAt, createdBy: 'coach' });

  async function render(role: Role, options: { mutate?: (firebase: FakeFirebase) => void } = {}) {
    firebase = new FakeFirebase();
    firebase.players.players.set('p1', { name: 'Jonas Keller', positions: ['TW'], number: 1, birthdate: '2012-05-05', status: 'Fit', consentStatus: 'granted' });
    firebase.players.readablePlayerDocs = new Set(['p1']);
    firebase.events.events.set('e1', { type: 'Training', title: 'Training Montag', date: '2026-09-01', intensity: 2 });
    firebase.ratings.ratings.set('e1', new Map([['p1', { playerId: 'p1', attendance: 'present', effort: 2, technique: 2, tactics: 2, comprehension: 2 }]]));
    options.mutate?.(firebase);
    TestBed.configureTestingModule({
      providers: [provideRouter(ANY_ROUTE), ...provideFakeFirebase(firebase), { provide: LayoutService, useValue: { isMobile: signal(false) } }],
    });
    const session = TestBed.inject(SessionService);
    session.role.set(role);
    session.playerId.set('p1');
    const fixture = TestBed.createComponent(MemberView);
    await fixture.whenStable();
    await openTab('/ansicht/ich');
    return fixture;
  }

  const root = (fixture: { nativeElement: unknown }) => fixture.nativeElement as HTMLElement;
  const text = (fixture: { nativeElement: unknown }, selector?: string) => {
    const element = selector ? root(fixture).querySelector(selector) : root(fixture);
    return element?.textContent?.replaceAll('\u00ad', '').replace(/\s+/g, ' ').trim() ?? '';
  };

  async function settled(fixture: { detectChanges: () => void }, check: () => void) {
    await vi.waitFor(() => {
      TestBed.tick();
      fixture.detectChanges();
      check();
    });
  }

  const status = '.release-note [role="status"]';

  it('ohne Freigabe: nur die kurze Zeile, die Erklärung liegt hinter dem Info-Knopf', async () => {
    const fixture = await render('player');
    await settled(fixture, () => expect(text(fixture, status)).toBe('Bewertungen noch nicht freigegeben'));
    expect(root(fixture).querySelector('.release-note dialog')?.hasAttribute('open')).toBe(false);
    expect(text(fixture, status)).not.toContain('Trainer');
    expect(root(fixture).querySelectorAll('.release-note')).toHaveLength(1);
    const info = root(fixture).querySelector('.release-note tk-info button') as HTMLButtonElement;
    expect(info.getAttribute('aria-label')).toBe('Erklärung: Freigabe der Bewertungen');
    info.click();
    await settled(fixture, () => expect(text(fixture, '.release-note tk-info')).toContain('Dein Trainer gibt deine Bewertungen frei. Einsätze, Tore, Vorlagen und Anwesenheit kannst du auch ohne Freigabe sehen.'));
    // Die Hilfe fragt nichts Zusätzliches ab.
    expect(firebase.calls.filter((call) => call.startsWith('watchGradesDoc:'))).toEqual([]);
  });

  it('Eltern: Erklärung ohne „deine“', async () => {
    const fixture = await render('parent');
    await settled(fixture, () => expect(text(fixture, status)).toBe('Bewertungen noch nicht freigegeben'));
    (root(fixture).querySelector('.release-note tk-info button') as HTMLButtonElement).click();
    await settled(fixture, () => expect(text(fixture, '.release-note tk-info')).toContain('Der Trainer gibt die Bewertungen frei.'));
  });

  it('befristet gültig: Zeitraum und Ende in einer Zeile', async () => {
    const fixture = await render('player', { mutate: (f) => releaseNow(f, new Date('2099-03-05T12:00:00')) });
    await settled(fixture, () => expect(text(fixture, status)).toMatch(/^Bewertungen bis \d\d\.\d\d\.\d{4} freigegeben · sichtbar bis 05\.03\.2099$/));
  });

  it('abgelaufen: nennt das Ablaufdatum', async () => {
    const fixture = await render('player', { mutate: (f) => releaseNow(f, new Date('2026-01-05T12:00:00')) });
    await settled(fixture, () => expect(text(fixture, status)).toBe('Freigabe abgelaufen am 05.01.2026'));
    expect(root(fixture).querySelector('[data-testid="average"]')).toBeNull();
  });

  it('läuft bei offener Ansicht ab: Status und Noten ändern sich, auch nach dem Standby', async () => {
    const expiresAt = new Date(Date.now() + 3_600_000);
    const fixture = await render('player', { mutate: (f) => releaseNow(f, expiresAt) });
    await settled(fixture, () => expect(root(fixture).querySelector('[data-testid="average"]')).not.toBeNull());
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      vi.setSystemTime(expiresAt.getTime() + 1000);
      document.dispatchEvent(new Event('visibilitychange'));
    } finally {
      vi.useRealTimers();
    }
    await settled(fixture, () => expect(text(fixture, status)).toMatch(/^Freigabe abgelaufen am /));
    expect(root(fixture).querySelector('[data-testid="average"]')).toBeNull();
    expect(text(fixture)).not.toContain('Notenverlauf');
  });

  it('zurückgenommen bei offener Ansicht: eigener Status, keine alten Noten; neu freigegeben wieder gültig', async () => {
    const fixture = await render('player', { mutate: (f) => releaseNow(f) });
    await settled(fixture, () => expect(root(fixture).querySelector('[data-testid="average"]')).not.toBeNull());
    firebase.gradeReleases.set('p1', null);
    await settled(fixture, () => expect(text(fixture, status)).toBe('Freigabe zurückgenommen'));
    expect(root(fixture).querySelector('[data-testid="average"]')).toBeNull();
    expect(text(fixture)).not.toContain('Kompetenzprofil');
    firebase.gradeReleases.set('p1', { playerId: 'p1', publishedUntil: new Date(), expiresAt: null, createdBy: 'coach' });
    await settled(fixture, () => expect(text(fixture, status)).toContain('freigegeben · unbefristet sichtbar'));
  });

  it('noch nicht vom Server beantwortet: „wird geprüft“, nie „nicht freigegeben“', async () => {
    const fixture = await render('player', {
      mutate: (f) => {
        f.gradeReleases.watchRelease = async (_id, onData) => {
          onData(null, { fromCache: true, hasPendingWrites: false });
          return () => undefined;
        };
      },
    });
    await settled(fixture, () => expect(text(fixture, status)).toBe('Freigabe wird geprüft …'));
  });

  it('Prüfung fehlgeschlagen: sagt das und behauptet keine fehlende Freigabe', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const fixture = await render('player', { mutate: (f) => (f.gradeReleases.watchError = { code: 'unavailable' }) });
    await settled(fixture, () => expect(text(fixture, status)).toBe('Freigabe konnte nicht geprüft werden'));
    expect(root(fixture).querySelector('[data-testid="average"]')).toBeNull();
  });
});

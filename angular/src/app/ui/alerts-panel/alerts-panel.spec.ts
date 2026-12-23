import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { SessionService } from '../../core/auth/session.service';
import { addDays, todayIso } from '../../core/shared/dates';
import { EXTRA_SESSIONS_WINDOW_DAYS } from '../../core/analysis/extra-sessions';
import { FakeFirebase, provideFakeFirebase } from '../../core/testing/fake-firebase';
import { visibleText } from '../../core/testing/visible-text';
import { AlertsPanel } from './alerts-panel';

/** Automatische Hinweise (SCRUM-195): Trainer und Medizin sehen sie, alle anderen Rollen nicht. */
describe('AlertsPanel (Wenn-dann-Regeln)', () => {
  let firebase: FakeFirebase;
  const day = (offset: number) => addDays(todayIso(), offset);

  async function render(role: 'trainer' | 'physio' | 'player' | 'scout', mutate?: (firebase: FakeFirebase) => void) {
    firebase = new FakeFirebase();
    firebase.players.players.set('p1', { name: 'Ali Adler', positions: ['ST'], number: 9, birthdate: '2012-05-05', status: 'Fit', consentStatus: 'granted' });
    firebase.players.players.set('p2', { name: 'Ben Berg', positions: ['IV'], number: 4, birthdate: '2012-06-06', status: 'Verletzt', consentStatus: 'revoked' });
    // Ali meldet zweimal starke Schmerzen (SCRUM-296); beide Male älter als die 7 Tage des Hinweises „Beschwerden gemeldet“.
    firebase.selfReports.set('p1', 'wellness', 'e1', { date: day(-10), fatigue: 4, sleep: 4, soreness: 4, stress: 4, complaint: 'pain', painLevel: 7 });
    firebase.selfReports.set('p1', 'wellness', 'e2', { date: day(-8), fatigue: 4, sleep: 4, soreness: 4, stress: 4, complaint: 'pain', painLevel: 6 });
    mutate?.(firebase);
    TestBed.configureTestingModule({ providers: [provideRouter([]), ...provideFakeFirebase(firebase)] });
    const session = TestBed.inject(SessionService);
    session.role.set(role);
    if (role === 'player') session.playerId.set('p1');
    const fixture = TestBed.createComponent(AlertsPanel);
    await fixture.whenStable();
    return fixture;
  }
  const root = (fixture: { nativeElement: unknown }) => fixture.nativeElement as HTMLElement;
  const text = (fixture: { nativeElement: unknown }) => root(fixture).textContent?.replace(/\s+/g, ' ') ?? '';
  const hints = (fixture: { nativeElement: unknown }) => [...root(fixture).querySelectorAll('[data-testid="alert-hint"]')].map((el) => el.getAttribute('data-rule'));
  const ready = (fixture: { detectChanges: () => void; nativeElement: unknown }) =>
    vi.waitFor(() => {
      fixture.detectChanges();
      expect(text(fixture)).not.toContain('werden berechnet');
      expect(root(fixture).querySelector('[data-testid="alerts-panel"]')).not.toBeNull();
    });

  it('Trainer: Hinweis „Schmerz wiederholt“ mit Link zum Profil, Einwilligung widerrufen, und das Protokoll', async () => {
    const fixture = await render('trainer');
    await ready(fixture);
    expect(hints(fixture)).toEqual(['pain', 'consentRevoked']);
    const pain = root(fixture).querySelector('[data-rule="pain"]')!;
    expect(pain.textContent).toContain('Ali Adler');
    expect(pain.querySelector('a')?.getAttribute('href')).toBe('/profile/p1');
    // Widerruf führt direkt zur Aufgabe „Gesundheitsdaten prüfen und löschen“ (SCRUM-464).
    expect(root(fixture).querySelector('[data-rule="consentRevoked"] a')?.getAttribute('href')).toBe('/profile/p2#einwilligung');
    expect(text(fixture)).toContain('Regeln einstellen');
    // Protokoll: Schmerz wiederholt, Widerruf und der inzwischen abgelaufene Hinweis „Beschwerden gemeldet“.
    expect(root(fixture).querySelectorAll('[data-testid="alert-log-entry"]')).toHaveLength(3);
    // Das Befinden wird nur für das Fenster der Regeln geladen.
    expect(firebase.calls.some((call) => call.startsWith('watchSelfReports:p1:wellness:'))).toBe(true);
  });

  it('Trainer: Einheiten außerhalb des Teams nicht lesbar → Hinweis, dass die Belastung unvollständig ist (SCRUM-463)', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const note = (fixture: { nativeElement: unknown }) => root(fixture).querySelector('[data-testid="alerts-load-incomplete"]');
    // Ben (widerrufen) ist nicht lesbar: zählt ohnehin nicht, kein Hinweis.
    let fixture = await render('trainer', (fake) => fake.extraSessions.watchErrors.set('p2', { code: 'permission-denied' }));
    await ready(fixture);
    expect(note(fixture)).toBeNull();
    TestBed.resetTestingModule();
    fixture = await render('trainer', (fake) => fake.extraSessions.watchErrors.set('p1', { code: 'permission-denied' }));
    await ready(fixture);
    expect(note(fixture)?.textContent).toContain('zählen nur Termine dieses Teams');
    // Je Spieler genau ein Abo (gemeinsam mit der Teamübersicht), begrenzt auf das Fenster.
    expect(firebase.extraSessions.calls.filter((call) => call.startsWith('watch:p1'))).toEqual([`watch:p1:${day(-EXTRA_SESSIONS_WINDOW_DAYS)}`]);
  });

  it('Trainer: Belastungsspitze durch Einheiten außerhalb des Teams erscheint auf der Startseite (SCRUM-463)', async () => {
    const fixture = await render('trainer', (fake) => {
      const ratings = new Map([['p1', { attendance: 'present', playerId: 'p1' }]]);
      for (let week = 0; week < 6; week += 1) {
        fake.events.events.set(`t${week}`, { type: 'Training', title: 'Training', date: day(-(2 + week * 7)), exertion: 5, durationMinutes: 90 });
        fake.ratings.ratings.set(`t${week}`, ratings);
      }
      for (const ago of [1, 3, 5]) {
        fake.extraSessions.set('p1', `x${ago}`, { playerId: 'p1', date: day(-ago), kind: 'match', minutes: 60, exertion: 6, setting: 'selection', originTeamId: null, originEventId: null, by: 'player', byUid: 'u1' });
      }
    });
    await ready(fixture);
    const spike = root(fixture).querySelector('[data-rule="loadSpike"]');
    expect(spike?.textContent).toContain('Belastung letzte 7 Tage (alles Bekannte): 1530, davon Termine dieses Teams 450 · außerhalb des Teams 1080');
  });

  it('Trainer: ausgeschaltete Vorlagen erscheinen nicht', async () => {
    const fixture = await render('trainer', (fake) => (fake.settings.settings = { alertRules: { pain: false, consentRevoked: false } }));
    await ready(fixture);
    expect(hints(fixture)).toEqual([]);
    expect(root(fixture).querySelector('[data-testid="alerts-empty"]')).not.toBeNull();
  });

  it('Medizin: nur Schmerz/Befinden, ohne Link und ohne Teameinstellungen oder Bewertungen zu lesen', async () => {
    const fixture = await render('physio');
    await ready(fixture);
    expect(hints(fixture)).toEqual(['pain']);
    expect(root(fixture).querySelector('[data-rule="pain"] a')).toBeNull();
    expect(text(fixture)).not.toContain('Regeln einstellen');
    expect(text(fixture)).not.toContain('Ben Berg');
    expect(firebase.calls).not.toContain('watchSettings');
    expect(firebase.calls.some((call) => call.startsWith('watchRatings') || call.startsWith('watchPlayerStats'))).toBe(false);
    expect(firebase.calls.some((call) => call.startsWith('watchSelfReports:p2'))).toBe(false);
  });

  it('Aktive Hinweise bleiben sichtbar, das Protokoll erst auf Abruf, Erklärung hinter dem Info-Knopf (SCRUM-469)', async () => {
    const fixture = await render('trainer');
    await ready(fixture);
    const panel = root(fixture).querySelector('[data-testid="alerts-panel"]')!;
    const shown = visibleText(panel);
    expect(shown).toContain('2× Schmerzen mit Stärke');
    expect(shown).toContain('Einwilligung');
    expect(shown).toContain('Protokoll (28 Tage) 3');
    expect(shown).not.toContain('läuft noch');
    expect(shown).not.toContain('aus den gespeicherten Daten berechnet');
    expect(panel.querySelector('tk-info')?.textContent).toContain('aus den gespeicherten Daten berechnet');

    const toggle = panel.querySelector<HTMLButtonElement>('[data-testid="alerts-log"] button')!;
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    toggle.click();
    fixture.detectChanges();
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    expect(visibleText(panel)).toContain('läuft noch');
  });

  it('„Nicht geprüft“-Meldung bleibt sichtbar, auch ohne Hinweise (SCRUM-469)', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const fixture = await render('trainer', (fake) => fake.extraSessions.watchErrors.set('p1', { code: 'permission-denied' }));
    await ready(fixture);
    expect(visibleText(root(fixture))).toContain('Die echte Belastung kann höher sein.');
  });

  it('Medizin: der Geltungsbereich bleibt sichtbar (SCRUM-469)', async () => {
    const fixture = await render('physio');
    await ready(fixture);
    expect(visibleText(root(fixture))).toContain('nur Hinweise zu Beschwerden, Schmerz und Befinden');
    expect(visibleText(root(fixture))).not.toContain('stellt das Trainerteam ein');
    expect(root(fixture).querySelector('tk-info')?.textContent).toContain('stellt das Trainerteam ein');
  });

  for (const role of ['player', 'scout'] as const) {
    it(`${role}: keine Hinweise und kein Abo auf das Befinden`, async () => {
      const fixture = await render(role);
      fixture.detectChanges();
      await fixture.whenStable();
      expect(root(fixture).querySelector('[data-testid="alerts-panel"]')).toBeNull();
      expect(firebase.calls.some((call) => call.includes(':wellness'))).toBe(false);
    });
  }
});

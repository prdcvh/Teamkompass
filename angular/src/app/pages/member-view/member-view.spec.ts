import { CurrentTeam } from '../../core/team/current-team.service';
import { LOAD_STATUS } from '../../core/analysis/load-status';
import { visibleText } from '../../core/testing/visible-text';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { LayoutService } from '../../core/shell/layout.service';
import type { Role } from '../../core/auth/role';
import { SessionService } from '../../core/auth/session.service';
import { FakeFirebase, provideFakeFirebase } from '../../core/testing/fake-firebase';
import { eventFromDoc } from '../../core/events/event';
import { playerFromDoc } from '../../core/player/player';
import { ratingFromDoc } from '../../core/ratings/rating';
import { buildScoutProfiles } from '../../core/scout/scout-profile';
import { MemberView } from './member-view';
import { ANY_ROUTE, openAllTabs } from './testing/member-tabs';

describe('MemberView (Ansicht für Spieler, Eltern und Medizin)', () => {
  let firebase: FakeFirebase;

  const grades = (grade: number, extra: Record<string, unknown> = {}) => ({ attendance: 'present', effort: grade, technique: grade, tactics: grade, comprehension: grade, ...extra });

  /** Freigabe der Noten (SCRUM-115): veröffentlicht „jetzt“, unbefristet bzw. bis `expiresAt`. */
  const releaseNow = (firebase: FakeFirebase, expiresAt: Date | null = null) =>
    firebase.gradeReleases.releases.set('p1', { playerId: 'p1', publishedUntil: new Date(), expiresAt, createdBy: 'coach' });

  async function render(role: Role, options: { playerId?: string | null; mutate?: (firebase: FakeFirebase) => void } = {}) {
    const playerId = options.playerId === undefined ? 'p1' : options.playerId;
    firebase = new FakeFirebase();
    firebase.players.players.set('p1', { name: 'Jonas Keller', positions: ['TW'], number: 1, birthdate: '2012-05-05', status: 'Fit', consentStatus: 'granted' });
    firebase.players.players.set('p2', { name: 'Elias Wagner', positions: ['RV'], number: 2, birthdate: '2012-06-06', status: 'Verletzt', injuryUntil: '2026-12-01', consentStatus: 'pending' });
    firebase.events.events.set('e1', { type: 'Training', title: 'Training Montag', date: '2026-09-01', intensity: 2, notes: 'Interne Planung' });
    firebase.events.events.set('e2', { type: 'Spiel', title: 'Heimspiel', date: '2026-09-08', goalsFor: 3, goalsAgainst: 1 });
    firebase.ratings.ratings.set('e1', new Map([['p1', grades(3, { playerId: 'p1' })], ['p2', grades(5, { playerId: 'p2', note: 'Nur für Elias' })]]));
    firebase.ratings.ratings.set('e2', new Map([['p1', grades(1, { playerId: 'p1', note: 'Starkes Spiel', goals: 2, assists: 1 })]]));
    firebase.ratings.privateNotes.set('e2', new Map([['p1', { playerId: 'p1', note: 'GEHEIME Trainernotiz' }]]));
    firebase.records.playerRecords.set('p1/developmentPlans', new Map([['dp1', { focus: 'Orientierung', goal: 'Blick heben', status: 'In Arbeit', createdAt: '2026-09-01', selfReflection: '', coachReview: 'Gut dran' }]]));
    firebase.records.playerRecords.set('p1/absences', new Map([['ab1', { kind: 'absence', label: 'Schule', from: '2026-09-01', to: '2026-09-02', playerId: 'p1' }]]));
    firebase.records.playerRecords.set('p1/measurements', new Map([['me1', { date: '2026-07-02', height: '150', weight: '40', playerId: 'p1' }]]));
    firebase.records.playerRecords.set('p2/absences', new Map([['ab2', { kind: 'injury', label: 'Zerrung', from: '2026-09-01', to: '2026-12-01', playerId: 'p2' }]]));
    // Spieler und Eltern dürfen wie in den Regeln nur ihr eigenes Spielerdokument lesen.
    if (role === 'player' || role === 'parent') firebase.players.readablePlayerDocs = new Set(playerId ? [playerId] : []);
    options.mutate?.(firebase);
    TestBed.configureTestingModule({
      providers: [provideRouter(ANY_ROUTE), ...provideFakeFirebase(firebase), { provide: LayoutService, useValue: { isMobile: signal(false) } }],
    });
    const session = TestBed.inject(SessionService);
    session.role.set(role);
    session.playerId.set(playerId);
    const fixture = TestBed.createComponent(MemberView);
    await fixture.whenStable();
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(root(fixture).querySelector('tk-member-next, .header, .notice, .empty')).not.toBeNull();
    });
    // Spieler und Eltern (SCRUM-328): alle fünf Tabs öffnen, „Ich“ bleibt vorn. Was wo steht, prüft member-tabs.spec.ts.
    if (role === 'player' || role === 'parent') await openAllTabs();
    fixture.detectChanges();
    return fixture;
  }

  const root = (fixture: { nativeElement: unknown }) => fixture.nativeElement as HTMLElement;
  const text = (fixture: { nativeElement: unknown }, selector?: string) => {
    const element = selector ? root(fixture).querySelector(selector) : root(fixture);
    return element?.textContent?.replaceAll('\u00ad', '').replace(/\s+/g, ' ').trim() ?? '';
  };

  async function settled(fixture: { detectChanges: () => void; whenStable: () => Promise<unknown> }, check: () => void) {
    await vi.waitFor(() => {
      TestBed.tick();
      fixture.detectChanges();
      check();
    });
  }

  /** Spieler/Eltern: die vergangenen Termine sind eingeklappt (SCRUM-402) – aufklappen und auf den Termin warten. */
  async function openPast(fixture: { detectChanges: () => void; whenStable: () => Promise<unknown>; nativeElement: unknown }) {
    await settled(fixture, () => expect(root(fixture).querySelector('[data-testid="history-toggle"]')).not.toBeNull());
    (root(fixture).querySelector('[data-testid="history-toggle"]') as HTMLButtonElement).click();
    await settled(fixture, () => expect(text(fixture)).toContain('Heimspiel'));
  }

  describe('Spieler', () => {
    it('zeigt die Rangliste aus dem Ranglisten-Dokument, ohne Einzelpunkte zu lesen (SCRUM-105)', async () => {
      const today = new Date();
      const iso = (date: Date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
      const { monthPeriod, weekPeriod } = await import('../../core/points/ranking');
      const week = weekPeriod(iso(today));
      const month = monthPeriod(iso(today));
      const fixture = await render('player', {
        mutate: (f) => {
          f.ranking.doc = {
            week: { ...week, entries: [{ rank: 1, name: 'Elias Wagner', points: 9 }, { rank: 2, name: 'Jonas Keller', points: 4 }] },
            month: { ...month, entries: [] },
            updatedAt: 'x',
          };
        },
      });
      await settled(fixture, () => expect(root(fixture).querySelector('tk-member-ranking tk-card')).not.toBeNull());
      const names = [...root(fixture).querySelectorAll('tk-member-ranking .name')].map((name) => name.textContent?.trim());
      expect(names).toEqual(['Elias Wagner', 'Jonas Keller']);
      expect(text(fixture, 'tk-member-ranking .places li')).toBe('Silberpokal, Platz 2Jonas KellerDu4 Punkte');
      expect(firebase.calls.filter((call) => call.startsWith('readPrivateNotes'))).toEqual([]);
    });

    it('zeigt nur das eigene Profil mit veröffentlichten Noten, nie Kommentare oder fremde Daten', async () => {
      const fixture = await render('player', { mutate: (f) => releaseNow(f) });
      await settled(fixture, () => expect(text(fixture, '[data-testid="average"] .stat-value')).toBe('2,0'));
      expect(text(fixture, '[data-testid="average"] .stat-note')).toBe('gut');
      expect(text(fixture, 'h1')).toBe('Mein Profil');
      expect(text(fixture, 'tk-member-hero .hero-title')).toBe('Jonas Keller');
      expect(text(fixture, 'tk-member-hero tk-player-initials')).toBe('JoKel');
      // Keine Spielerauswahl (nur die Zeitraumwahl des Notenverlaufs, SCRUM-265).
      expect(root(fixture).querySelector('select:not([data-testid="trend-period"])')).toBeNull();
      expect(text(fixture)).toContain('Notenverlauf');
      expect(text(fixture, '.release-note [role="status"]')).toMatch(/^Bewertungen bis \d\d\.\d\d\.\d{4} freigegeben · unbefristet sichtbar$/);
      // SCRUM-115: Kommentare der Bewertung sieht der Spieler nie.
      expect(text(fixture)).not.toContain('Starkes Spiel');
      // Nichts von anderen Spielern oder internen Notizen.
      expect(text(fixture)).not.toContain('Elias');
      expect(text(fixture)).not.toContain('Nur für Elias');
      expect(text(fixture)).not.toContain('GEHEIME');
      expect(text(fixture)).not.toContain('Interne Planung');
      expect(text(fixture)).not.toContain('Belastungsindikator');
      // SCRUM-554: dieselbe Stufe wie beim Trainer, aber mit eigenem Schritt und ohne Traineraufgaben (früher nur eine Zahl).
      const load = root(fixture).querySelector('tk-member-load-card')!;
      expect(Object.values(LOAD_STATUS).map((status) => status.label)).toContain(load.querySelector('[data-testid="load-level"]')?.textContent);
      expect(visibleText(load)).not.toMatch(/\d{3}|\bAU\b/);
      expect(load.textContent).toContain('Schnitt der 3 Wochen davor');
      expect(load.querySelector('a')).toBeNull();
      for (const trainerOnly of ['Anwesenheit nachtragen', 'Was kann ich als Trainer prüfen?', 'Müdigkeit (7 Tage)', 'Unauffällig', 'Anpassen']) expect(load.textContent).not.toContain(trainerOnly);
    });

    it('liest nur die eigenen Kopien und eigene Daten, nie Bewertungen, Kader, Notizen, Gegner oder Aufstellung', async () => {
      const fixture = await render('player', { mutate: (f) => releaseNow(f) });
      await settled(fixture, () => expect(text(fixture, '[data-testid="average"] .stat-value')).toBe('2,0'));
      const calls = firebase.calls;
      expect(calls).toContain('watchPlayerDoc:p1');
      expect(calls).not.toContain('watchPlayers');
      expect(calls.filter((call) => call.startsWith('watchPrivateNotes') || call.startsWith('watchRatings:') || call.startsWith('watchRatingDoc:'))).toEqual([]);
      expect(calls).not.toContain('watchOpponents');
      expect(calls).not.toContain('watchLineup');
      expect(calls).toContain('watchRelease:p1');
      expect(calls.filter((call) => call.startsWith('watchValuesDoc:') || call.startsWith('watchGradesDoc:')).every((call) => call.endsWith(':p1'))).toBe(true);
      expect(calls).toContain('watchGradesDoc:e2:p1');
      // Zusatzdaten nur gefiltert auf die eigene playerId (verlangen die Regeln für Listenabfragen).
      for (const kind of ['developmentPlans', 'absences', 'measurements']) expect(calls).toContain(`ownOnly:p1:${kind}`);
    });

    it('ohne Veröffentlichung: Werte (Einsätze, Tore, Vorlagen, Anwesenheit) ja, Noten nein (SCRUM-115)', async () => {
      const fixture = await render('player', {
        mutate: (f) => f.ratings.ratings.get('e2')!.set('p1', grades(1, { playerId: 'p1', note: 'Starkes Spiel', goals: 2, assists: 1, minutes: 55 })),
      });
      await openPast(fixture);
      expect(root(fixture).querySelector('[data-testid="average"]')).toBeNull();
      expect(text(fixture)).not.toContain('Notenverlauf');
      expect(text(fixture)).not.toContain('Kompetenzprofil');
      expect(text(fixture)).not.toContain('Ø Note');
      expect(text(fixture, '.release-note [role="status"]')).toBe('Bewertungen noch nicht freigegeben');
      expect(text(fixture)).toContain('55 Min. · 2 Tore · 1 Vorlagen');
      expect(text(fixture)).toContain('Verfügbarkeit');
      expect(text(fixture)).toMatch(/55 ?Einsatzminuten/);
      expect(text(fixture)).toMatch(/2 \+ 1 ?Tore \+ Vorlagen/);
      expect(text(fixture)).not.toContain('Starkes Spiel');
      // Ohne Freigabe fragt die App keine Noten ab.
      expect(firebase.calls.filter((call) => call.startsWith('watchGradesDoc:'))).toEqual([]);
    });

    it('nur Noten bis zum Veröffentlichungszeitpunkt; Zurücknehmen blendet sie sofort aus', async () => {
      const fixture = await render('player', {
        mutate: (f) => {
          // e1 vor, e2 nach dem Klick bewertet.
          f.ratings.grades.set('e1', new Map([['p1', { playerId: 'p1', grade: 3, effort: 3, technique: 3, tactics: 3, comprehension: 3, ratedAt: new Date(Date.now() - 3_600_000) }]]));
          f.ratings.grades.set('e2', new Map([['p1', { playerId: 'p1', grade: 1, effort: 1, technique: 1, tactics: 1, comprehension: 1, ratedAt: new Date(Date.now() + 3_600_000) }]]));
          releaseNow(f);
        },
      });
      await settled(fixture, () => expect(text(fixture, '[data-testid="average"] .stat-value')).toBe('3,0'));
      firebase.gradeReleases.set('p1', null);
      await settled(fixture, () => expect(root(fixture).querySelector('[data-testid="average"]')).toBeNull());
      expect(text(fixture)).not.toContain('Notenverlauf');
    });

    it('abgelaufene Freigabe zeigt keine Noten', async () => {
      const fixture = await render('player', { mutate: (f) => releaseNow(f, new Date(Date.now() - 60_000)) });
      await openPast(fixture);
      expect(root(fixture).querySelector('[data-testid="average"]')).toBeNull();
      expect(firebase.calls.filter((call) => call.startsWith('watchGradesDoc:'))).toEqual([]);
    });

    it('zeigt Förderplan, Abwesenheit und Messwerte; die Selbstreflexion lässt sich speichern', async () => {
      const fixture = await render('player');
      await settled(fixture, () => expect(text(fixture)).toContain('Orientierung'));
      expect(text(fixture)).toContain('Blick heben');
      expect(text(fixture)).toContain('Trainerreview: Gut dran');
      expect(text(fixture)).toContain('Schule');
      expect(text(fixture)).toContain('02.07.2026');

      const area = root(fixture).querySelector('textarea') as HTMLTextAreaElement;
      area.value = 'Ich achte mehr auf den Blick.';
      area.dispatchEvent(new Event('input'));
      const save = [...root(fixture).querySelectorAll('button')].find((button) => button.textContent?.includes('Reflexion speichern')) as HTMLButtonElement;
      save.click();
      await vi.waitFor(() => expect(firebase.calls).toContain('saveSelfReflection:p1:dp1'));
      expect(firebase.records.playerRecords.get('p1/developmentPlans')?.get('dp1')?.['selfReflection']).toBe('Ich achte mehr auf den Blick.');
    });

    it('hat keine Schaltflächen zum Ändern von Plänen, Abwesenheiten oder Messwerten', async () => {
      const fixture = await render('player');
      await settled(fixture, () => expect(text(fixture)).toContain('Orientierung'));
      // Ausnahme (SCRUM-274, PO 15.12.2026): Einheiten außerhalb des Teams tragen Spieler und Eltern selbst ein.
      const labels = [...root(fixture).querySelectorAll('button')].filter((button) => !button.closest('tk-extra-sessions-card')).map((button) => button.textContent?.trim());
      expect(labels.some((label) => /Bearbeiten|Löschen|\+ /.test(label ?? ''))).toBe(false);
      await settled(fixture, () => expect(root(fixture).querySelector('[data-testid="xs-add"]')).not.toBeNull());
    });

    it('bietet Abmelden an und verlinkt nicht in Trainer-Bereiche', async () => {
      const fixture = await render('player');
      const links = [...root(fixture).querySelectorAll('a')].map((link) => link.getAttribute('href'));
      // Dazu nur die Zeilen von „Heute“ zu den Einzelheiten unter „Ich“ (SCRUM-328) und die Geräte-Einstellungen (SCRUM-572).
      expect(links.filter((link) => !link?.startsWith('/ansicht/ich#'))).toEqual(['/ansicht/ich/einstellungen', '/abmelden']);
    });

    it('Konto in mehreren Teams: bietet „Team wechseln“ an (SCRUM-182)', async () => {
      const fixture = await render('player');
      TestBed.inject(CurrentTeam).choices.set([
        { teamId: 'A', role: 'trainer', meta: null },
        { teamId: 'B', role: 'player', meta: null },
      ]);
      fixture.detectChanges();
      const links = [...root(fixture).querySelectorAll('a')].map((link) => link.getAttribute('href'));
      expect(links.filter((link) => !link?.startsWith('/ansicht/ich#'))).toEqual(['/team-waehlen', '/ansicht/ich/einstellungen', '/abmelden']);
    });

    it('meldet einen Fehler, wenn das Profil nicht gelesen werden darf', async () => {
      vi.spyOn(console, 'error').mockImplementation(() => undefined);
      const fixture = await render('player', { mutate: (f) => (f.players.readablePlayerDocs = new Set(['p2'])) });
      expect(text(fixture, '.notice')).toContain('Kader konnte nicht geladen werden');
      expect(text(fixture)).not.toContain('Jonas Keller');
    });

    it('zeigt einen Hinweis, wenn kein Spielerprofil verknüpft ist, und lädt nichts', async () => {
      const fixture = await render('player', { playerId: null });
      expect(text(fixture, '.empty')).toContain('kein Spielerprofil verknüpft');
      // Nur der teamweite Pausen-Hinweis (SCRUM-150) wird gelesen, nichts aus Profil oder Bewertungen.
      expect(firebase.calls.filter((call) => call.startsWith('watch') && call !== 'watchBreaks')).toEqual([]);
    });

    it('zeigt ein nicht (mehr) vorhandenes Profil verständlich an', async () => {
      const fixture = await render('player', { mutate: (f) => f.players.players.delete('p1') });
      expect(text(fixture, '.empty')).toContain('nicht gefunden');
    });
  });

  describe('Eltern', () => {
    it('sehen das Profil des Kindes nur lesend (keine Selbstreflexion)', async () => {
      const fixture = await render('parent', { mutate: (f) => releaseNow(f) });
      await settled(fixture, () => expect(text(fixture)).toContain('Orientierung'));
      expect(text(fixture, 'h1')).toBe('Profil von Jonas Keller');
      // Gleiche Regel wie für Spieler (SCRUM-115): veröffentlichte Noten ja, Kommentare nie.
      await settled(fixture, () => expect(text(fixture, '[data-testid="average"] .stat-value')).toBe('2,0'));
      expect(text(fixture)).not.toContain('Starkes Spiel');
      expect(root(fixture).querySelector('textarea')).toBeNull();
      expect(text(fixture)).not.toContain('Elias');
      expect(firebase.calls).not.toContain('watchPlayers');
    });
  });

  describe('Medizin', () => {
    it('sieht Spieler mit Status, Abwesenheiten und Messwerten – ohne Noten, Bewertungen und Förderpläne', async () => {
      const fixture = await render('physio', { playerId: null });
      await settled(fixture, () => expect(text(fixture)).toContain('Schule'));
      expect(text(fixture, 'h1')).toBe('Medizin-Ansicht');
      expect(text(fixture, '.who strong')).toBe('Jonas Keller');
      expect(root(fixture).querySelector('.grade')).toBeNull();
      expect(root(fixture).querySelector('.chart')).toBeNull();
      expect(text(fixture)).not.toContain('Förderpläne');
      expect(text(fixture)).not.toContain('Starkes Spiel');
      expect(text(fixture)).toContain('02.07.2026');
      const calls = firebase.calls;
      expect(calls.filter((call) => call.startsWith('watchRatingDoc') || call.startsWith('watchRatings') || call.startsWith('watchPrivateNotes'))).toEqual([]);
      expect(calls.filter((call) => call.includes('developmentPlans'))).toEqual([]);
      expect(calls).toContain('watchPlayerRecords:p1:absences');
      expect(calls).toContain('watchPlayerRecords:p1:measurements');
    });

    it('wechselt den Spieler über die Auswahl', async () => {
      const fixture = await render('physio', { playerId: null });
      await settled(fixture, () => expect(text(fixture)).toContain('Schule'));
      const select = root(fixture).querySelector('select') as HTMLSelectElement;
      select.value = 'p2';
      select.dispatchEvent(new Event('change'));
      await settled(fixture, () => expect(text(fixture)).toContain('Zerrung'));
      expect(text(fixture, '.who strong')).toBe('Elias Wagner');
      expect(text(fixture)).toContain('Verletzt');
      expect(text(fixture)).not.toContain('Schule');
    });
  });

  // SCRUM-170: Scouts sehen Kompetenzprofil, Notenverlauf und Statistik – aus der bereinigten Scout-Sicht, ohne
  // Gesundheitsdaten, Abwesenheitsgründe, Rückmeldungen oder Notizen, und sie lesen keine Rohdaten.
  describe('Scout', () => {
    const publishScoutView = (fake: FakeFirebase) => {
      const players = [...fake.players.players].map(([id, data]) => playerFromDoc(id, data));
      const events = [...fake.events.events].map(([id, data]) => eventFromDoc(id, data));
      const ratings = new Map([...fake.ratings.ratings].map(([eventId, byPlayer]) => [eventId, new Map([...byPlayer].map(([playerId, data]) => [playerId, ratingFromDoc(data)]))]));
      for (const [id, doc] of buildScoutProfiles(players, events, ratings)) fake.scout.profiles.set(id, JSON.parse(JSON.stringify(doc)) as Record<string, unknown>);
    };

    it('sieht Noten, Kompetenzprofil und Statistik, aber keine Gesundheitsdaten, Rückmeldungen oder Notizen', async () => {
      const fixture = await render('scout', { playerId: null, mutate: publishScoutView });
      await settled(fixture, () => expect(text(fixture)).toContain('Kompetenzprofil'));
      expect(text(fixture, 'h1')).toBe('Scout-Ansicht');
      expect(text(fixture, '.who strong')).toBe('Jonas Keller');
      expect(text(fixture, '.grade')).toContain('gut (2,0)');
      expect(root(fixture).querySelector('.chart')).not.toBeNull();
      expect(text(fixture)).toContain('Einsatzquote');
      expect(text(fixture)).toContain('Heimspiel');
      for (const hidden of ['Fit', 'Verletzt', 'Schule', 'Zerrung', 'Starkes Spiel', 'GEHEIME', 'Interne Planung', 'Orientierung', 'Verfügbarkeit', '02.07.2026', 'Messwerte', 'Abwesenheiten']) {
        expect(text(fixture)).not.toContain(hidden);
      }
      expect(root(fixture).querySelector('tk-profile-extras')).toBeNull();
      expect(root(fixture).querySelector('tk-status')).toBeNull();
      // Nur die Scout-Sicht wird gelesen – keine Spieler-, Event-, Bewertungs- oder Gesundheitsdokumente.
      const reads = firebase.calls.filter((call) => call.startsWith('watch') || call.startsWith('read'));
      expect(reads.filter((call) => call !== 'watchScoutProfiles' && !call.startsWith('watchBreaks'))).toEqual([]);
    });

    it('wechselt den Spieler, ohne dessen Verletzung zu zeigen', async () => {
      const fixture = await render('scout', { playerId: null, mutate: publishScoutView });
      await settled(fixture, () => expect(text(fixture)).toContain('Kompetenzprofil'));
      const select = root(fixture).querySelector('select') as HTMLSelectElement;
      select.value = 'p2';
      select.dispatchEvent(new Event('change'));
      await settled(fixture, () => expect(text(fixture, '.who strong')).toBe('Elias Wagner'));
      expect(text(fixture)).not.toContain('Verletzt');
      expect(text(fixture)).not.toContain('Nur für Elias');
      expect(text(fixture, '.grade')).toContain('5,0');
    });

    it('zeigt einen Hinweis, solange der Trainer noch keine Scout-Sicht veröffentlicht hat', async () => {
      const fixture = await render('scout', { playerId: null });
      expect(text(fixture, '.empty')).toContain('Noch keine Spieler für die Scout-Ansicht freigegeben.');
    });
  });
});

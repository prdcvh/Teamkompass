import { TestBed } from '@angular/core/testing';
import { SessionService } from '../../core/auth/session.service';
import { berlinTodayIso } from '../../core/events/warmup';
import { RankingService } from '../../core/points/ranking.service';
import { CurrentTeam } from '../../core/team/current-team.service';
import type { FakeFirebase } from '../../core/testing/fake-firebase';
import { day, ready, renderHome, root, text } from './testing/home-fixture';

describe('Home (Seite „Heute“, SCRUM-319)', () => {
  const stats = (fixture: { nativeElement: unknown }) =>
    [...root(fixture).querySelectorAll('.glance > tk-stat')].map((el) => `${el.querySelector('.stat-label')?.textContent} ${el.querySelector('.stat-value')?.textContent?.trim()}`);

  it('zeigt drei Kennzahlen, die übrigen aufklappbar – mit denselben Werten wie bisher', async () => {
    const fixture = await renderHome();
    await ready(fixture);
    expect(stats(fixture)).toEqual(['Verfügbar 1/2', 'Ø Teamnote 2', 'Bilanz 1-0-0']);
    const more = [...root(fixture).querySelectorAll('.more-figures > div')].map((el) => `${el.querySelector('dt')?.textContent} ${el.querySelector('dd')?.textContent}`);
    expect(more).toEqual(['Kader 2', 'Fit 1', 'Termine 2', 'Bilanz (Siege-Unentschieden-Niederlagen) 1-0-0', 'Tore 3:1', 'Belastung überprüfen 0', 'Belastung: Daten fehlen 2']);
    expect(root(fixture).querySelector('.others .figures')?.getAttribute('data-expanded')).toBe('false');
    expect(text(fixture)).toContain('Ali Adler');
    // SCRUM-488: dasselbe Kürzel wie im Kader.
    expect(root(fixture).querySelector('.board .avatar')?.textContent).toBe('AlAdl');
    expect(text(fixture)).toContain('Ø 2');
    expect(text(fixture)).toContain('1 Einsatz');
    expect(text(fixture)).not.toContain('1 Einsätze');
    expect(root(fixture).querySelector('.board .spark')?.getAttribute('aria-label')).toBe('Letzte Noten: 2,0');
  });

  it('Kopf und Schnellzugriff: Begrüßung, Team, Datum und drei Ziele; „Team-ID“ steht nirgends', async () => {
    const fixture = await renderHome();
    await ready(fixture);
    expect(root(fixture).querySelector('h1')?.textContent).toBe('Hallo!');
    expect(root(fixture).querySelector('.team')?.textContent).toBe(TestBed.inject(CurrentTeam).title());
    TestBed.inject(SessionService).displayName.set('max.muster');
    fixture.detectChanges();
    expect(root(fixture).querySelector('h1')?.textContent).toBe('Hallo, Max!');
    expect([...root(fixture).querySelectorAll('.quick a')].map((a) => [a.textContent?.trim(), a.getAttribute('href')])).toEqual([['Kader', '/kader'], ['Aufgaben', '/aufgaben'], ['Anpassen', '/anpassung']]);
    expect(text(fixture)).not.toContain('Team-ID');
  });

  it('gibt Namen und Titel nie als HTML aus', async () => {
    const fixture = await renderHome();
    await ready(fixture);
    expect(root(fixture).querySelector('img[src=x]')).toBeNull();
    expect(root(fixture).querySelector('.hero-title')?.textContent).toBe('<img src=x onerror=alert(1)>');
    expect(root(fixture).querySelector('b')).toBeNull();
    expect(text(fixture)).toContain('<img src=x onerror=alert(1)>');
  });

  it('zeigt am Handy höchstens fünf Plätze in der Bestenliste', async () => {
    const fixture = await renderHome('trainer', true);
    await ready(fixture);
    expect(root(fixture).querySelector('.page')?.getAttribute('data-variant')).toBe('mobile');
    expect(root(fixture).querySelectorAll('.board li').length).toBeLessThanOrEqual(5);
  });

  it('zeigt die Aufstellung als eine Zeile mit Formation und Zahl der Spieler', async () => {
    const fixture = await renderHome('trainer', false, { assignments: { ST: ['p1'], IV: ['p2'], TW: [] } });
    const row = () => root(fixture).querySelector<HTMLAnchorElement>('.others a.lineup')!;
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(row().textContent?.replace(/\s+/g, ' ').trim()).toBe('Aufstellung 1-1 · 2 Spieler');
    });
    expect(row().getAttribute('href')).toBe('/aufstellung');
    expect(root(fixture).querySelector('app-home-lineup')).toBeNull();
  });

  it('weist ohne gespeicherte Aufstellung auf die Aufstellung hin', async () => {
    const fixture = await renderHome();
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(root(fixture).querySelector('a[href="/aufstellung"]')?.textContent).toContain('Aufstellung anlegen');
    });
  });

  it('Leeres nimmt keinen Platz ein: ohne Noten und Training keine Zeile dafür; die Rangliste bleibt (SCRUM-571)', async () => {
    const fixture = await renderHome('trainer', false, null, (fb) => fb.ratings.ratings.clear());
    await ready(fixture);
    const rows = [...root(fixture).querySelectorAll('.others tk-disclosure .summary')].map((el) => el.textContent);
    expect(rows).toEqual(['Weitere Kennzahlen', 'MVP der Woche und des Monats']);
  });

  it('lädt für Spieler keine Teamauswertung', async () => {
    const fixture = await renderHome('player');
    const { firebase } = fixture;
    fixture.detectChanges();
    expect(root(fixture).querySelector('.team')?.textContent).toBe(TestBed.inject(CurrentTeam).title());
    expect(root(fixture).querySelector('.glance, .quick')).toBeNull();
    expect(firebase.calls).not.toContain('watchPlayers');
    expect(firebase.lineup.lineupWatchers).toBe(0);
  });

  describe('Aufwärmprogramm (SCRUM-178)', () => {
    const today = berlinTodayIso();
    const panel = (fixture: { nativeElement: unknown }) => root(fixture).querySelector('[data-testid=warmup-panel]')!;

    it('zeigt die Wochenquote der laufenden Woche und keinen Hinweis, wenn ein Programm gemacht wurde', async () => {
      const fixture = await renderHome('trainer', false, null, (fb) => {
        fb.events.events.set('w1', { type: 'Training', title: 'Training A', date: today, warmup: '11+ Kids' });
      });
      await ready(fixture);
      expect(panel(fixture).querySelector('[data-testid=warmup-quote]')?.textContent).toBe('1 von 1 Training');
      expect(panel(fixture).querySelector('[data-testid=warmup-hint-current]')).toBeNull();
      const link = panel(fixture).querySelector<HTMLAnchorElement>('a[href^="https://"]')!;
      expect(link.getAttribute('target')).toBe('_blank');
      expect(link.getAttribute('rel')).toBe('noopener noreferrer');
    });

    it('weist auf ein Training ohne Programm hin', async () => {
      const fixture = await renderHome('trainer', false, null, (fb) => {
        fb.events.events.set('w1', { type: 'Training', title: 'Training A', date: today });
      });
      await ready(fixture);
      expect(panel(fixture).querySelector('[data-testid=warmup-quote]')?.textContent).toBe('0 von 1 Training');
      expect(panel(fixture).querySelector('[data-testid=warmup-hint-current]')).not.toBeNull();
    });

    it('zählt ein doppelt eingetragenes Training einmal; das Programm reicht bei einem der beiden (SCRUM-511)', async () => {
      const fixture = await renderHome('trainer', false, null, (fb) => {
        const double = { type: 'Training', title: 'Training A', date: today, startTime: '18:00' };
        // Ohne Programm ist der Eintrag mit mehr Anstrengung: er zählt, das Programm kommt vom anderen.
        fb.events.events.set('w1', { ...double, intensity: 8, exertion: 8 });
        fb.events.events.set('w2', { ...double, warmup: '11+' });
      });
      await ready(fixture);
      expect(panel(fixture).querySelector('[data-testid=warmup-quote]')?.textContent).toBe('1 von 1 Training');
      expect(panel(fixture).querySelector('[data-testid=warmup-hint-current]')).toBeNull();
    });

    it('zeigt in einer Woche ohne Training nichts', async () => {
      const fixture = await renderHome();
      await ready(fixture);
      expect(panel(fixture)).toBeNull();
    });
  });

  describe('MVP der Woche und des Monats (SCRUM-105)', () => {
    const withPoints = (firebase: FakeFirebase) => {
      firebase.events.events.set('e3', { type: 'Training', title: 'Training heute', date: day(0) });
      firebase.ratings.privateNotes.set('e3', new Map([['p1', { playerId: 'p1', points: 5 }], ['p2', { playerId: 'p2', points: 5 }]]));
    };
    const lists = (fixture: { nativeElement: unknown }) => [...root(fixture).querySelectorAll('app-home-ranking .panel')];

    it('zeigt zwei Ranglisten mit Platz, Name und Punkten; Gleichstand teilt sich Platz 1 und beide sind MVP', async () => {
      const fixture = await renderHome('trainer', false, null, withPoints);
      await vi.waitFor(() => {
        fixture.detectChanges();
        expect(lists(fixture)).toHaveLength(2);
      });
      const [week, month] = lists(fixture);
      expect(week.querySelector('h2')?.textContent).toBe('MVP der Woche');
      expect(month.querySelector('h2')?.textContent).toBe('MVP des Monats');
      const rows = [...week.querySelectorAll('li')].map((li) => li.textContent?.replace(/\s+/g, ' ').trim());
      // Ziffer auf dem Kelch und Vorlesetext des Pokals, dann Name und Punkte.
      expect(rows).toEqual(['1Goldpokal, Platz 1 <b>Ben</b> MVP5 Punkte', '1Goldpokal, Platz 1 Ali Adler MVP5 Punkte']);
      expect(root(fixture).querySelector('app-home-ranking b')).toBeNull();
    });

    it('ohne Punkte die ganze Mannschaft mit 0, ohne Pokal und MVP; bei einem Ladefehler „Erneut versuchen“ (SCRUM-571)', async () => {
      const fixture = await renderHome();
      await ready(fixture);
      await vi.waitFor(() => {
        fixture.detectChanges();
        expect(lists(fixture)).toHaveLength(2);
      });
      for (const list of lists(fixture)) {
        expect(list.querySelector('.muted:not(.panel-head *)')?.textContent).toMatch(/^Noch keine Punkte (in dieser Woche|in diesem Monat)$/);
        expect([...list.querySelectorAll('li .points')].map((el) => el.textContent)).toEqual(['0 Punkte', '0 Punkte']);
        expect([...list.querySelectorAll('li .rank')].map((el) => el.textContent?.trim())).toEqual(['–ohne Platz', '–ohne Platz']);
        expect(list.querySelector('tk-trophy, .mvp')).toBeNull();
      }
      TestBed.inject(RankingService).load.set('error');
      fixture.detectChanges();
      expect(root(fixture).querySelector('app-home-ranking [role=alert]')).not.toBeNull();
    });

    it('sagt bei leerem Kader kurz, dass noch keine Spieler da sind (SCRUM-571)', async () => {
      const fixture = await renderHome('trainer', false, null, (fb) => fb.players.players.clear());
      await ready(fixture);
      await vi.waitFor(() => {
        fixture.detectChanges();
        expect(root(fixture).querySelector('app-home-ranking .panel')?.textContent).toContain('Noch keine Spieler im Kader');
      });
      expect(root(fixture).querySelector('app-home-ranking li')).toBeNull();
    });

    it('stapelt die Listen am Handy untereinander', async () => {
      const fixture = await renderHome('trainer', true, null, withPoints);
      await vi.waitFor(() => {
        fixture.detectChanges();
        expect(lists(fixture)).toHaveLength(2);
      });
      expect(root(fixture).querySelector('app-home-ranking .ranking')?.getAttribute('data-variant')).toBe('mobile');
    });
  });

  describe('Pausen-Hinweis (SCRUM-150)', () => {
    const short = (iso: string) => `${iso.slice(8, 10)}.${iso.slice(5, 7)}.`;
    const notice = (fixture: { nativeElement: unknown }) => root(fixture).querySelector('[data-testid="break-notice"]')?.textContent?.trim();

    async function withBreak(role: 'trainer' | 'player', start: number, end: number) {
      const fixture = await renderHome(role);
      fixture.firebase.planning.breaksDoc = { breaks: { b1: { name: 'Herbstferien', startDate: day(start), endDate: day(end) } } };
      fixture.firebase.planning.emitBreaks();
      await vi.waitFor(() => {
        fixture.detectChanges();
        expect(notice(fixture)).toBeDefined();
      });
      return fixture;
    }

    it('weist Trainer und Spieler auf eine Pause in der nächsten Woche hin', async () => {
      for (const role of ['trainer', 'player'] as const) {
        TestBed.resetTestingModule();
        const fixture = await withBreak(role, 7, 18);
        expect(notice(fixture)).toBe(`Ab ${short(day(7))} Herbstferien (bis ${short(day(18))})`);
      }
    });

    it('nennt eine laufende Pause und zeigt bei ferner Pause nichts', async () => {
      const fixture = await withBreak('player', -2, 5);
      expect(notice(fixture)).toBe(`Herbstferien bis ${short(day(5))}`);
      TestBed.resetTestingModule();
      const far = await renderHome('trainer');
      fixture.firebase.planning.breaksDoc = { breaks: { b1: { name: 'Sommerpause', startDate: day(30), endDate: day(60) } } };
      fixture.firebase.planning.emitBreaks();
      far.detectChanges();
      await far.whenStable();
      expect(notice(far)).toBeUndefined();
    });
  });
});

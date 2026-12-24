import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { LayoutService } from '../../core/shell/layout.service';
import { TeamSettingsService } from '../../core/team-settings/team-settings.service';
import { SessionService } from '../../core/auth/session.service';
import { FakeFirebase, provideFakeFirebase } from '../../core/testing/fake-firebase';
import { TeamAnalysis, formatGoals, formatRecord } from './team-analysis';

describe('TeamAnalysis (Teamanalyse)', () => {
  let firebase: FakeFirebase;
  const isMobile = signal(false);
  const grades = (grade: number) => ({ attendance: 'present', effort: grade, technique: grade, tactics: grade, comprehension: grade });

  async function render(role: 'trainer' | 'player' = 'trainer', mobile = false, withData = true, seed?: (firebase: FakeFirebase) => void) {
    isMobile.set(mobile);
    firebase = new FakeFirebase();
    if (withData) {
      firebase.players.players.set('p1', { name: 'Ali Adler', positions: ['ST', 'LA'], number: 9, birthdate: '2012-02-05', status: 'Fit' });
      firebase.players.players.set('p2', { name: '<b>Ben</b>', positions: ['IV'], number: 4, birthdate: '2012-11-06', status: 'Fit' });
      firebase.events.events.set('e1', { type: 'Spiel', title: '<img src=x onerror=alert(1)>', date: '2026-09-01', goalsFor: 3, goalsAgainst: 1, intensity: 3 });
      firebase.events.events.set('e2', { type: 'Training', title: 'Training', date: '2026-09-03', trainingFocus: 'Umschalten', intensity: 2 });
      firebase.ratings.ratings.set('e1', new Map([['p1', { ...grades(2), playerId: 'p1' }], ['p2', { ...grades(4), playerId: 'p2' }]]));
      firebase.ratings.ratings.set('e2', new Map([['p1', { ...grades(2), playerId: 'p1' }]]));
    }
    seed?.(firebase);
    TestBed.configureTestingModule({
      providers: [provideRouter([]), ...provideFakeFirebase(firebase), { provide: LayoutService, useValue: { isMobile } }],
    });
    TestBed.inject(SessionService).role.set(role);
    const fixture = TestBed.createComponent(TeamAnalysis);
    await fixture.whenStable();
    return fixture;
  }

  const root = (fixture: { nativeElement: unknown }) => fixture.nativeElement as HTMLElement;
  const text = (fixture: { nativeElement: unknown }) => root(fixture).textContent?.replace(/\s+/g, ' ') ?? '';
  const ready = (fixture: { detectChanges: () => void; nativeElement: unknown }) =>
    vi.waitFor(() => {
      fixture.detectChanges();
      expect(root(fixture).querySelector('.stats')).not.toBeNull();
    });

  it('Teamziel: zählt die Check-ins der Mannschaft im Monat, ohne Spielernamen oder Rangliste (SCRUM-194)', async () => {
    const month = new Date().toISOString().slice(0, 7);
    const fixture = await render('trainer', false, false, (fb) => {
      fb.players.players.set('p1', { name: 'Ali Adler', positions: ['ST'], number: 9, birthdate: '2012-02-05', status: 'Fit' });
      fb.players.players.set('p2', { name: 'Ben Bär', positions: ['IV'], number: 4, birthdate: '2012-11-06', status: 'Fit' });
      fb.selfReports.set('p1', 'selfReports', 'e1', { playerId: 'p1', eventId: 'e1', date: `${month}-01`, exertion: 4 });
      fb.selfReports.set('p1', 'selfReports', 'e2', { playerId: 'p1', eventId: 'e2', date: `${month}-02`, exertion: 4 });
      fb.selfReports.set('p2', 'selfReports', 'e1', { playerId: 'p2', eventId: 'e1', date: `${month}-01`, exertion: 5 });
      fb.selfReports.set('p2', 'selfReports', 'e0', { playerId: 'p2', eventId: 'e0', date: '2020-01-01', exertion: 5 });
      fb.settings.settings = { checkInGoal: 6 };
    });
    await vi.waitFor(() => {
      fixture.detectChanges();
      const goal = root(fixture).querySelector('[data-testid="team-goal"]');
      expect(goal?.textContent?.replace(/\s+/g, ' ')).toContain('3 von 6 Check-ins');
    });
    const goal = root(fixture).querySelector('[data-testid="team-goal"]')!;
    expect(goal.querySelector('progress')?.getAttribute('value')).toBe('50');
    expect(goal.textContent).not.toContain('Ali');
    expect(goal.textContent).toContain('ohne Rangliste');
  });

  it('ohne Teamziel: Statuszeile „Nicht eingerichtet“ hinter den Auswertungen, erst nach dem Laden (SCRUM-482)', async () => {
    const fixture = await render();
    await ready(fixture);
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(root(fixture).querySelector('[data-testid="team-goal-missing"]')).not.toBeNull();
    });
    const row = root(fixture).querySelector('[data-testid="team-goal-missing"]')!;
    expect(row.getAttribute('data-kind')).toBe('setup');
    expect(row.querySelector('.status')?.textContent).toMatch(/^Nicht eingerichtet: kein Ziel für /);
    expect(row.querySelector('a')?.getAttribute('href')).toBe('/einstellungen');
    expect(root(fixture).querySelector('[data-testid="team-goal"]')).toBeNull();
    expect(root(fixture).querySelector('.insights')!.compareDocumentPosition(row) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    // Solange die Einstellungen laden, wird nichts über das Ziel behauptet; ein Fehler heißt Fehler.
    const settings = TestBed.inject(TeamSettingsService);
    settings.load.set('loading');
    fixture.detectChanges();
    expect(root(fixture).querySelector('[data-testid="team-goal-missing"]')).toBeNull();
    settings.load.set('error');
    fixture.detectChanges();
    expect(root(fixture).querySelector('[data-testid="team-goal-missing"] .status')?.textContent).toBe('Fehler: Die Einstellung konnte nicht geladen werden');
  });

  it('doppelt eingetragenes Spiel: Kennzahlen zählen einmal, mit Hinweis (SCRUM-497)', async () => {
    const fixture = await render('trainer', false, true, (fb) => {
      const game = { ...fb.events.events.get('e1'), date: '2026-09-08', startTime: '15:00' };
      fb.events.events.set('e1', game);
      fb.events.events.set('e1b', game);
      fb.ratings.ratings.set('e1b', new Map([['p1', { attendance: 'absent', playerId: 'p1' }]]));
    });
    await ready(fixture);
    const cards = Object.fromEntries([...root(fixture).querySelectorAll('.stat')].map((el) => [el.querySelector('span')?.textContent, el.querySelector('strong')?.textContent]));
    expect(cards).toMatchObject({ Spiele: '1', Bilanz: '1 S · 0 U · 0 N', Torverhältnis: '3:1', 'Ø Teamnote': '2,5', Teilnahmequote: '100%' });
    expect(root(fixture).querySelector('[data-testid="stats-duplicate-hint"]')?.textContent?.trim()).toBe('Möglicher Doppeleintrag (Spiel am 08.09.2026, 15:00 Uhr): nur einmal gezählt. Unter „Termine“ prüfen, ob ein Termin doppelt angelegt ist. Vor dem Löschen des überzähligen prüfen, an welchem Eintrag die Bewertungen hängen.');
  });

  it('zeigt Kennzahlen, Teamform, Geburtsquartale, Positionsabdeckung und Trainingsfokus', async () => {
    const fixture = await render();
    await ready(fixture);
    const cards = Object.fromEntries([...root(fixture).querySelectorAll('.stat')].map((el) => [el.querySelector('span')?.textContent, el.querySelector('strong')?.textContent]));
    expect(cards).toMatchObject({
      Spiele: '1',
      Bilanz: '1 S · 0 U · 0 N',
      Torverhältnis: '3:1',
      'Ø Teamnote': '2,5', // Spiel Ø 3,0 · Training Ø 2,0
      Teilnahmequote: '100%',
      'Ø Anstrengung': '6,0',
      'Training BB/GGB': '0/0',
      'Training Umschalten': '1',
      'Geburten Q1/Q2': '1/0',
      'Geburten Q3/Q4': '0/1',
      Positionslücken: '3', // ST, LA, IV je nur ein Spieler
    });
    expect(root(fixture).querySelector('svg.chart')?.getAttribute('aria-label')).toContain('Teamnoten nach Event (1 ist die beste Note): ');
    expect(root(fixture).querySelectorAll('svg.chart .dot')).toHaveLength(2);
    // Überschriften der Seite; die Info-Fenster (SCRUM-452) bringen eigene Überschriften mit und zählen nicht.
    const headings = [...root(fixture).querySelectorAll('h2')].filter((h) => !h.closest('dialog')).map((h) => h.textContent);
    // Vereinsvergleich ist hier nicht eingeschaltet: Der Bereich fehlt ganz (SCRUM-482).
    expect(headings.filter((heading) => !heading?.startsWith('Teamziel'))).toEqual(['Teamform', 'Nützliche Kennzahlen', 'Geburtsquartale', 'Positionsabdeckung', 'Trainingsfokus', 'Entwicklungsansicht: Geburtsquartal und Reife']);
    expect(text(fixture)).toContain('Umschalten (Einheiten)');
    // Knapp besetzte Positionen (SCRUM-452): Anzahl sichtbar, alle Positionen aufklappbar, neutral markiert.
    const thin = root(fixture).querySelector('[data-insight="kaderstruktur"] tk-name-list');
    expect(thin?.querySelector('.toggle')?.textContent?.replace(/\s+/g, ' ')).toContain('3 Positionen knapp besetzt');
    expect([...(thin?.querySelectorAll('li') ?? [])].map((li) => li.textContent)).toEqual(['IV', 'LA', 'ST']);
    expect(thin?.querySelector('tk-disclosure')?.getAttribute('data-tone')).toBe('plain');
    expect(root(fixture).querySelector('[aria-label="Q1: 1 Spieler"]')).not.toBeNull();
    expect(root(fixture).querySelector('[aria-label="ST: 1 Spieler"]')).not.toBeNull();
  });

  it('zeigt die fünf Kennzahlen-Blöcke mit hervorgehobenen Zahlen und Profil-Links', async () => {
    const fixture = await render();
    await ready(fixture);
    const blocks = [...root(fixture).querySelectorAll('.insights .insight')];
    expect(blocks.map((b) => b.querySelector('h3')?.textContent)).toEqual(['Topform', 'Belastung im Blick', 'Spielauswertung', 'Trainingssteuerung', 'Kaderstruktur']);
    const figures = [...root(fixture).querySelectorAll('[data-insight="spielauswertung"] .figure strong')].map((el) => el.textContent);
    expect(figures).toEqual(['1 S · 0 U · 0 N', '3:1']);
    const quarters = [...root(fixture).querySelectorAll('[data-insight="kaderstruktur"] .figure')].map((el) => el.textContent?.replace(/\s+/g, ' ').trim());
    expect(quarters).toEqual(['1Q1', '0Q2', '0Q3', '1Q4']);
    const link = root(fixture).querySelector('[data-insight="topform"] a');
    expect(link?.getAttribute('href')).toBe('/profile/p1');
    expect(root(fixture).querySelector('[data-insight="topform"] .value-badge')?.textContent).toContain('Note');
    expect(root(fixture).querySelector('.insights [style]')).toBeNull();
  });

  it('legt die Teamform-Kurve über die volle Breite und füllt das Kennzahlen-Raster lückenlos (SCRUM-287)', async () => {
    const fixture = await render();
    await ready(fixture);
    expect(root(fixture).querySelector('.columns.stack .chart')).not.toBeNull();
    const spans: number[] = [...root(fixture).querySelectorAll('.insights .insight')].map((b) => (b.classList.contains('s2') ? 2 : b.classList.contains('s3') ? 3 : 0));
    expect(spans.reduce((a, b) => a + b, 0)).toBe(12);
  });

  it('formatiert Bilanz und Torverhältnis', () => {
    expect(formatRecord({ wins: 2, draws: 1, losses: 0 })).toBe('2 S · 1 U · 0 N');
    expect(formatGoals({ goalsFor: 0, goalsAgainst: 0 })).toBe('0:0');
  });

  it('gibt Spielernamen und Eventtitel nie als HTML aus', async () => {
    const fixture = await render();
    await ready(fixture);
    expect(root(fixture).querySelector('img')).toBeNull();
    expect(root(fixture).querySelector('b')).toBeNull();
    expect(text(fixture)).toContain('<b>Ben</b>');
    // der Eventtitel steht im Tooltip des Diagrammpunkts, ebenfalls als Text
    expect(root(fixture).querySelector('svg title')?.textContent).toContain('<img src=x onerror=alert(1)>');
  });

  it('zeigt ohne Daten leere Zustände statt Fehlern', async () => {
    const fixture = await render('trainer', false, false);
    await ready(fixture);
    // Leere Abschnitte sind Statuszeilen, fehlende Werte „–“ statt 0 (SCRUM-482).
    const status = (heading: string) => [...root(fixture).querySelectorAll('tk-section-head')].find((head) => head.querySelector('h2')?.textContent === heading)?.querySelector('.status')?.textContent;
    expect(status('Teamform')).toBe('Noch keine Teamnoten');
    expect(status('Geburtsquartale')).toBe('Noch kein Geburtsdatum im Kader');
    expect(status('Positionsabdeckung')).toBe('Noch keine Spieler im Kader');
    expect(status('Trainingsfokus')).toBe('Noch kein Training mit Fokus');
    expect(root(fixture).querySelector('svg.chart')).toBeNull();
    expect(root(fixture).querySelector('.bars')).toBeNull();
    const cards = Object.fromEntries([...root(fixture).querySelectorAll('.stat')].map((el) => [el.querySelector('span')?.textContent, el.querySelector('strong')?.textContent]));
    expect(cards).toMatchObject({ Bilanz: '–', Torverhältnis: '–', Teilnahmequote: '–', 'Training BB/GGB': '–', 'Training Umschalten': '–', 'Geburten Q1/Q2': '–', 'Geburten Q3/Q4': '–' });
    expect(text(fixture)).toContain('Noch keine Bewertungen.');
    expect(text(fixture)).toContain('Noch keine Spieler im Kader.');
    // Ohne Spieler wurde nichts geprüft: keine Entwarnung.
    expect(text(fixture)).not.toContain('keine auffälligen Lücken');
    expect(text(fixture)).not.toContain('Kein Warnhinweis');
    expect(root(fixture).querySelector('[data-test="load-unknown"]')).toBeNull();
    expect(root(fixture).querySelectorAll('.insight-empty')).toHaveLength(5);
  });

  it('Belastung: Spieler ohne aktuelle Angaben stehen als „Noch nicht beurteilbar“ da, nicht als Entwarnung (SCRUM-269)', async () => {
    const fixture = await render();
    await ready(fixture);
    const box = root(fixture).querySelector('[data-insight="belastung"]');
    const unknown = box?.querySelector('[data-test="load-unknown"]');
    // SCRUM-452: Anzahl und Handlungsbedarf sofort sichtbar, Namen erst nach Antippen – vollständig.
    const toggle = unknown?.querySelector<HTMLButtonElement>('.toggle');
    expect(toggle?.textContent?.replace(/\s+/g, ' ')).toContain('2 Spieler noch nicht beurteilbar – Angaben ergänzen');
    expect(toggle?.getAttribute('aria-expanded')).toBe('false');
    expect(unknown?.querySelector<HTMLElement>('.panel')?.hidden).toBe(true);
    toggle?.click();
    fixture.detectChanges();
    expect(toggle?.getAttribute('aria-expanded')).toBe('true');
    expect(unknown?.querySelector<HTMLElement>('.panel')?.hidden).toBe(false);
    expect([...(unknown?.querySelectorAll('li') ?? [])].map((li) => li.textContent)).toEqual(['Ali Adler', '<b>Ben</b>']);
    // Fehlende Datengrundlage ist bernsteinfarben markiert, nie neutral oder grün.
    expect(unknown?.querySelector('tk-disclosure')?.getAttribute('data-tone')).toBe('warn');
    expect(box?.querySelector('tk-empty')?.getAttribute('data-tone')).toBe('missing');
    expect(box?.textContent).not.toContain('Weiter wie geplant');
    expect(box?.textContent?.replace(/\s+/g, ' ')).toContain('Für keinen Spieler genug Angaben');
    expect(box?.textContent).not.toContain('kein Warnhinweis');
  });

  it('Belastung: Erklärung und Hinweis auf gemeldete Beschwerden stehen hinter dem Info-Knopf an der Kachel (SCRUM-452)', async () => {
    const fixture = await render();
    await ready(fixture);
    const box = root(fixture).querySelector('[data-insight="belastung"]')!;
    const info = box.querySelector('tk-info button');
    expect(info?.getAttribute('aria-label')).toBe('Erklärung: So liest du „Belastung im Blick“');
    const dialog = box.querySelector('tk-info dialog');
    expect(dialog?.textContent).toContain('Automatische Hinweise');
    expect(dialog?.textContent).toContain('keine Garantie');
    expect(dialog?.textContent).toContain('keine Entwarnung');
  });

  it('Kennzahlen-Kacheln bleiben vollständig: Trainingsschwerpunkte als Zeilen, Bilanz und Tore nebeneinander (SCRUM-452)', async () => {
    const fixture = await render();
    await ready(fixture);
    const rows = [...root(fixture).querySelectorAll('[data-insight="trainingssteuerung"] .figure-row')].map((el) => [el.querySelector('span')?.textContent, el.querySelector('strong')?.textContent]);
    expect(rows).toEqual([
      ['Eigener Ballbesitz (Einheiten)', '0'],
      ['Gegnerischer Ballbesitz (Einheiten)', '0'],
      ['Umschalten (Einheiten)', '1'],
    ]);
    const labels = [...root(fixture).querySelectorAll('[data-insight="spielauswertung"] .figure span')].map((el) => el.textContent);
    expect(labels).toEqual(['Siege · Unentschieden · Niederlagen', 'Tore erzielt : Gegentore']);
  });

  it('zeigt am Handy eine Spalte', async () => {
    const fixture = await render('trainer', true);
    await ready(fixture);
    expect(root(fixture).querySelector('.page')?.getAttribute('data-variant')).toBe('mobile');
  });

  it('lädt für Nicht-Trainer nichts und zeigt nur einen Hinweis', async () => {
    const fixture = await render('player');
    fixture.detectChanges();
    expect(text(fixture)).toContain('nur Trainer');
    expect(root(fixture).querySelector('.stats')).toBeNull();
    expect(firebase.calls).not.toContain('watchPlayers');
  });
});

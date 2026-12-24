import { TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { ActivatedRoute, Router, convertToParamMap } from '@angular/router';
import { BehaviorSubject, EMPTY } from 'rxjs';
import { LayoutService } from '../../core/shell/layout.service';
import { SessionService } from '../../core/auth/session.service';
import { FakeFirebase, provideFakeFirebase } from '../../core/testing/fake-firebase';
import { visibleText } from '../../core/testing/visible-text';
import { LoadExplanationCard } from './load-explanation';
import { Profile } from './profile';
import { isMobile, q, qa, root, text, renderProfile } from './testing/profile-fixture';

describe('Profile (Spielerprofil)', () => {
  let firebase: FakeFirebase;
  let navigate: ReturnType<typeof vi.fn>;

  async function render(...args: Parameters<typeof renderProfile>) {
    const result = await renderProfile(...args);
    firebase = result.firebase;
    navigate = result.navigate;
    return result.fixture;
  }

  it('zeigt den ersten Spieler mit Kopfbereich, Schnitt und Datennutzung', async () => {
    const fixture = await render();
    expect(text(q(fixture, '.who strong'))).toBe('Jonas Keller');
    // SCRUM-488: derselbe Platzhalter wie in der Kaderliste, groß, dekorativ, mit Rückennummer darunter.
    expect(text(q(fixture, '.header tk-player-initials[data-size="lg"][aria-hidden="true"]'))).toBe('JoKel');
    expect(text(q(fixture, '.header .number'))).toBe('1');
    expect(text(q(fixture, '.who'))).toContain('TW');
    expect(text(q(fixture, '.who'))).toContain('Verletzt (ca. bis 01.12.2026)');
    expect(text(q(fixture, '.who'))).toContain('Datennutzung: dokumentiert am 01.09.2026');
    expect(text(q(fixture, '.grade strong'))).toBe('gut (2,0)'); // Schnitt aus 3 und 1; „Fehlt“ und Zukunft zählen nicht
  });

  it('zeigt Verlaufsdiagramm, Kompetenzprofil und Verfügbarkeit', async () => {
    const fixture = await render();
    // Zeitraum „Alles“, damit der Test nicht vom heutigen Datum abhängt (Standard: laufende Saison, SCRUM-265).
    const period = q(fixture, '[data-testid="trend-period"]') as HTMLSelectElement;
    period.value = 'all';
    period.dispatchEvent(new Event('change'));
    fixture.detectChanges();
    await fixture.whenStable();
    expect(qa(fixture, 'tk-grade-trend-card svg circle')).toHaveLength(2);
    expect(q(fixture, 'tk-grade-trend-card svg')?.getAttribute('aria-label')).toContain('Notenverlauf (1 ist die beste Note), gesamter Verlauf: ');
    expect(text(q(fixture, '[data-testid="trend-range"]'))).toContain('gesamter Verlauf: 01.09.2026 – ');
    expect(text(q(fixture, '[data-testid="trend-development"]'))).toContain('zu wenig Daten');
    const labels = (list: Element) => [...list.querySelectorAll('.bar')].map((bar) => bar.getAttribute('aria-label'));
    expect(labels(qa(fixture, '.bars')[0])).toEqual(['Einsatz gut (2,0)', 'Fehlerquote gut (2,0)', 'Spielwirkung gut (2,0)', 'Lernfähigkeit gut (2,0)']);
    // das Zukunftsevent mit „Fehlt“ zählt nicht
    expect(labels(qa(fixture, '.bars')[1])).toEqual(['Anwesend 2/2', 'Teilweise 0/2', 'Fehlt 0/2', 'Nicht im Kader 0/2']);
  });

  it('doppelt eingetragenes Spiel: Statistik zählt einmal, Hinweis für den Trainer, Historie zeigt beide (SCRUM-497)', async () => {
    const stats = (fixture: Parameters<typeof qa>[0]) => Object.fromEntries(qa(fixture, '.stat').map((el) => [text(el.querySelector('span')), text(el.querySelector('strong'))]));
    const fixture = await render({
      setup: (fb) => {
        const game = { ...fb.events.events.get('e2'), startTime: '15:00' };
        fb.events.events.set('e2', game);
        fb.events.events.set('e2b', game);
        fb.ratings.ratings.set('e2b', new Map(fb.ratings.ratings.get('e2')));
      },
    });
    expect(stats(fixture)).toMatchObject({ 'Bewertete Events': '2', Teilnahmen: '2', 'Tore + Vorlagen': '2 + 1', 'Min./Spiel': '80' });
    expect(text(q(fixture, '[data-testid="stats-duplicate-hint"]'))).toBe('Möglicher Doppeleintrag (Spiel am 08.09.2026, 15:00 Uhr): nur einmal gezählt. Unter „Termine“ prüfen, ob ein Termin doppelt angelegt ist, und den überzähligen löschen.');
    expect(text(q(fixture, '.history-fold summary'))).toBe('Eventhistorie · 3');
  });

  it('ohne Doppeleintrag kein Hinweis bei der Statistik (SCRUM-497)', async () => {
    expect(q(await render(), '[data-testid="stats-duplicate-hint"]')).toBeNull();
  });

  it('zeigt die Belastungskurve (Müdigkeit, Fitness, Form) und den Hinweis, dass die Ampel keine Verletzungswahrscheinlichkeit ist (SCRUM-176)', async () => {
    const fixture = await render();
    const card = q(fixture, 'tk-load-curve-card');
    expect(text(card)).toContain('Belastungskurve');
    expect(text(card?.querySelector('.legend') ?? null)).toMatch(/Müdigkeit \(7 Tage\) \d+\s*Fitness \(28 Tage\) \d+\s*Form [+-]?\d+/);
    expect(card?.querySelectorAll('path.curve')).toHaveLength(3);
    expect(card?.querySelector('svg')?.getAttribute('aria-label')).toContain('Heute: Müdigkeit');
    expect(text(q(fixture, '.risk'))).toContain('keine Verletzungswahrscheinlichkeit und keine Einsatzfreigabe');
  });

  it('Belastung nennt Regelwerk-Version und Datenlücken bei Befinden und Messwerten (SCRUM-272)', async () => {
    const fixture = await render();
    expect(text(q(fixture, '.risk'))).toContain('Regelwerk Version 2.1');
    expect(text(q(fixture, '[data-test="risk-data-notes"]'))).toMatch(/^Nicht beurteilbar: .*Befinden/);
  });

  it('Belastung: Status, Grund und nächste Aktion sichtbar, Werte und Erklärung hinter „?“ (SCRUM-276, SCRUM-512)', async () => {
    const fixture = await render();
    const box = q(fixture, '.risk')!;
    const short = visibleText(box);
    expect(qa(fixture, '[data-test="lx-noticed"] li').length).toBeGreaterThan(0);
    expect(qa(fixture, '[data-test="risk-next"], [data-test="risk-backfill"]').length).toBeGreaterThan(0);
    expect(short).not.toMatch(/\bAU\b|Fitness|-fach|%|Regelwerk|Vergleich möglich|Alter/);
    // Zu wenig eigene Historie: kein Normalbereich, sondern ausdrücklich „noch kein persönlicher Vergleich“.
    expect(q(fixture, '[data-test="lx-comparison"]')?.getAttribute('data-key')).toBe('unknown');
    expect(text(q(fixture, '[data-test="lx-comparison"]'))).toContain('Noch kein persönlicher Vergleich möglich');
    // Alter nur als Kontext, mit dem festen Zusatz.
    expect(text(q(fixture, '[data-test="risk-age-context"]'))).toContain('keine Diagnose und keine Trainings- oder Einsatzfreigabe');
    const details = q(fixture, '[data-test="risk-details"]')!;
    expect(details.closest('tk-info')).not.toBeNull();
    expect(text(details)).toContain('Datengrundlage (letzte 4 Wochen)');
    expect(text(details)).toContain('Regelwerk Version');
    expect(text(details)).toContain('Müdigkeit (7 Tage)');
  });

  it('Belastung: „Anwesenheit nachtragen“ führt zum jüngsten Termin ohne Anwesenheit (SCRUM-512)', async () => {
    const today = new Date().toLocaleDateString('sv-SE');
    const fixture = await render({ setup: (fb) => fb.events.events.set('offen', { type: 'Training', title: 'Offen', date: today }) });
    // Die Adresse selbst prüft load-explanation.spec.ts; hier ist der Router eine Attrappe ohne Adressbildung.
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(text(q(fixture, '[data-test="risk-backfill"]'))).toBe('Anwesenheit nachtragen');
    });
    expect(fixture.debugElement.query(By.directive(LoadExplanationCard)).componentInstance.openEventId()).toBe('offen');
  });

  it('zeigt Statistik-Karten mit den berechneten Werten', async () => {
    const fixture = await render();
    const cards = Object.fromEntries(qa(fixture, '.stat').map((card) => [text(card.querySelector('span')), text(card.querySelector('strong'))]));
    expect(cards['Notenschnitt']).toBe('gut (2,0)');
    expect(cards['Spiel-Schnitt']).toBe('sehr gut (1,0)');
    expect(cards['Training-Schnitt']).toBe('befriedigend (3,0)');
    expect(cards['Bewertete Events']).toBe('2');
    expect(cards['Teilnahmen']).toBe('2');
    expect(cards['Letzte Änderung']).toBe('+2 nach 7 Tagen'); // 3 → 1 von 01.09. bis 08.09.
    // SCRUM-265: zwei Bewertungen eine Woche auseinander sind keine Entwicklung (früher „+2“).
    expect(cards['Entwicklung Saison']).not.toMatch(/besser|schlechter|\+/);
    expect(cards['Bestes Event']).toBe('sehr gut (1,0) · Spiel');
    expect(cards['Einsatzquote']).toBe('100%'); // 80 von 80 Minuten
    expect(cards['Tore + Vorlagen']).toBe('2 + 1');
    expect(cards['Scorer/Spiel']).toBe('3');
    expect(cards['Min./Spiel']).toBe('80');
  });

  it('zeigt die Eventhistorie, neueste zuerst, mit Ergebnis und Notiz', async () => {
    const fixture = await render();
    const rows = qa(fixture, '.history li');
    expect(rows).toHaveLength(2);
    expect(text(rows[0])).toContain('08.09.2026');
    expect(text(rows[0])).toContain('Spiel · 3:1 · Note 1,0');
    expect(text(rows[0])).toContain('Starkes Spiel');
    expect(text(rows[1])).toContain('Training Montag');
    expect(text(rows[1])).toContain('Passspiel'); // Event-Notiz, wenn kein Feedback da ist
  });

  describe('Einklappbare Listen (SCRUM-226)', () => {
    it('Eventhistorie und Trainingspunkte sind eingeklappt und zeigen die Anzahl in der Überschrift', async () => {
      const fixture = await render();
      const folds = qa<HTMLDetailsElement>(fixture, 'details.fold');
      expect(folds).toHaveLength(2);
      expect(folds.every((fold) => !fold.open)).toBe(true);
      expect(text(q(fixture, '.history-fold summary'))).toBe('Eventhistorie · 2');
      expect(text(q(fixture, '.points-fold summary'))).toBe('Trainingspunkte · 2');
      q<HTMLElement>(fixture, '.history-fold summary')!.click();
      expect(q<HTMLDetailsElement>(fixture, '.history-fold')!.open).toBe(true);
    });

    it('Nicht-Trainer sehen nur die Eventhistorie', async () => {
      const fixture = await render();
      TestBed.inject(SessionService).role.set('physio');
      fixture.detectChanges();
      expect(qa(fixture, 'details.fold')).toHaveLength(1);
    });

    it('Trainingspunkte listen unbewertete Events nur, wenn dort Punkte stehen; die Gesamtsumme bleibt unverändert', async () => {
      const fixture = await render();
      firebase.events.events.set('e4', { type: 'Training', title: 'Training ohne Bewertung', date: '2026-09-15' });
      firebase.events.events.set('e5', { type: 'Training', title: 'Training nur Punkte', date: '2026-09-16' });
      firebase.events.emitEvents();
      await firebase.ratings.savePoints('e1', 'p1', 4);
      await firebase.ratings.savePoints('e5', 'p1', 3); // Punkte, aber keine Bewertung des Spielers
      await vi.waitFor(() => {
        fixture.detectChanges();
        expect(text(q(fixture, '.points-total'))).toContain('7 Punkte gesamt');
      });
      const rows = qa(fixture, '.points-history li').map(text);
      expect(rows).toHaveLength(3); // e1, e3 (Fehlt) und e5 (unbewertet, aber 3 Punkte); e4 (unbewertet, 0 Punkte) fehlt
      expect(rows.join()).not.toContain('ohne Bewertung');
      expect(rows[1]).toContain('nur Punkte');
      expect(rows[1]).toContain('Summe 7');
      expect(text(q(fixture, '.points-fold summary'))).toBe('Trainingspunkte · 3');
    });
  });

  describe('Trainingspunkte (SCRUM-104)', () => {
    it('zeigt Summe und Verlauf; ein Spiel ohne „Punkte vergeben“ zählt nicht, Punkte bleiben gespeichert', async () => {
      const fixture = await render();
      await firebase.ratings.savePoints('e1', 'p1', 4);
      await firebase.ratings.savePoints('e2', 'p1', 9); // Spiel ohne pointsEnabled
      await firebase.ratings.savePoints('e3', 'p1', 2);
      fixture.detectChanges();
      expect(text(q(fixture, '.points-total'))).toContain('6 Punkte gesamt');
      const rows = qa(fixture, '.points-history li').map(text);
      expect(rows).toHaveLength(2); // das Spiel taucht nicht auf
      expect(rows[0]).toContain('Training Zukunft');
      expect(rows[1]).toContain('Training Montag');
      expect(rows[1]).toContain('Summe 4');
      // Auf „ja“ gestellt, zählen die gespeicherten 9 Punkte wieder.
      firebase.events.events.set('e2', { ...firebase.events.events.get('e2'), pointsEnabled: true });
      firebase.events.emitEvents();
      await vi.waitFor(() => {
        fixture.detectChanges();
        expect(text(q(fixture, '.points-total'))).toContain('15 Punkte gesamt');
      });
    });

    it('bleibt für Nicht-Trainer verborgen', async () => {
      const fixture = await render();
      TestBed.inject(SessionService).role.set('physio');
      fixture.detectChanges();
      expect(q(fixture, '.points-total')).toBeNull();
    });
  });

  it('maskiert Namen und Titel (keine unmaskierte HTML-Ausgabe)', async () => {
    const fixture = await render();
    expect(root(fixture).querySelector('img')).toBeNull();
    expect(text(q(fixture, '.history'))).toContain('<img src=x onerror=alert(1)>');
    const picker = qa<HTMLOptionElement>(fixture, '.picker option').map(text);
    expect(picker).toContain('2 · <b>Elias</b> Wagner');
    expect(root(fixture).querySelector('.picker b')).toBeNull();
  });

  it('wechselt den Spieler per Auswahl und passt die Adresse an', async () => {
    const fixture = await render();
    const select = q<HTMLSelectElement>(fixture, '.picker select')!;
    select.value = 'p2';
    select.dispatchEvent(new Event('change'));
    await fixture.whenStable();
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(text(q(fixture, '.who strong'))).toContain('Wagner');
    });
    expect(navigate).toHaveBeenCalledWith(['/profile', 'p2'], { replaceUrl: true });
    expect(text(q(fixture, '.who'))).toContain('Datennutzung: noch offen');
    expect(qa(fixture, 'tk-section-head').map(text)).toContain('EventhistorieNoch keine Bewertung');
    expect(text(q(fixture, '.grade strong'))).toBe('–');
    expect(firebase.calls).toContain('watchRatingDoc:e1:p2');
  });

  it('öffnet den Spieler aus der Adresse', async () => {
    const fixture = await render({ id: 'p2' });
    expect(text(q(fixture, '.who strong'))).toContain('Wagner');
  });

  it('zeigt bei leerem Kader einen Hinweis', async () => {
    isMobile.set(false);
    firebase = new FakeFirebase();
    TestBed.configureTestingModule({
      providers: [
        ...provideFakeFirebase(firebase),
        { provide: LayoutService, useValue: { isMobile } },
        { provide: ActivatedRoute, useValue: { paramMap: new BehaviorSubject(convertToParamMap({})) } },
        { provide: Router, useValue: { navigate: vi.fn(), events: EMPTY } },
      ],
    });
    TestBed.inject(SessionService).role.set('trainer');
    const fixture = TestBed.createComponent(Profile);
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(q(fixture, '.empty')).not.toBeNull();
    });
    expect(text(q(fixture, '.empty'))).toContain('Noch kein Spieler im Kader.');
  });

  it('zeigt Ladefehler mit „Erneut versuchen“', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    isMobile.set(false);
    firebase = new FakeFirebase();
    firebase.players.players.set('p1', { name: 'Jonas Keller', positions: ['TW'], number: 1, birthdate: '2012-05-05', status: 'Fit' });
    firebase.events.events.set('e1', { type: 'Training', title: 'T', date: '2026-09-01' });
    firebase.ratings.watchRatingDocError = { code: 'permission-denied' };
    TestBed.configureTestingModule({
      providers: [
        ...provideFakeFirebase(firebase),
        { provide: LayoutService, useValue: { isMobile } },
        { provide: ActivatedRoute, useValue: { paramMap: new BehaviorSubject(convertToParamMap({})) } },
        { provide: Router, useValue: { navigate: vi.fn(), events: EMPTY } },
      ],
    });
    TestBed.inject(SessionService).role.set('trainer');
    const fixture = TestBed.createComponent(Profile);
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(q(fixture, '.notice')).not.toBeNull();
    });
    expect(text(q(fixture, '.notice'))).toContain('Das Profil konnte nicht geladen werden');
    firebase.ratings.watchRatingDocError = null;
    q<HTMLButtonElement>(fixture, '.notice button')!.click();
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(q(fixture, '.header')).not.toBeNull();
    });
  });

  it('nutzt am Handy dieselbe Seite einspaltig', async () => {
    const fixture = await render({ mobile: true });
    expect(q(fixture, '.page')?.getAttribute('data-variant')).toBe('mobile');
    expect(qa(fixture, '.stat')).toHaveLength(14);
  });

  describe('Einwilligung (SCRUM-51)', () => {
    it('warnt bei widerrufener Einwilligung im Profil und bei den Zusatzdaten', async () => {
      const fixture = await render({ id: 'p2', consent: 'revoked' });
      const warnings = qa(fixture, '.consent-warning');
      expect(warnings.length).toBeGreaterThanOrEqual(1);
      expect(text(warnings[0])).toContain('wurde widerrufen');
      expect(text(q(fixture, '.who'))).toContain('Datennutzung: widerrufen');
      // HTML im Namen wird als Text ausgegeben
      expect(text(warnings[0])).toContain('<b>Elias</b> Wagner');
      expect(root(fixture).querySelector('.consent-warning b')).toBeNull();
    });

    it.each(['pending', 'granted'])('zeigt bei „%s“ keine Warnung', async (consent) => {
      const fixture = await render({ id: 'p2', consent });
      expect(q(fixture, '.consent-warning')).toBeNull();
    });

    it('zeigt „noch offen“ ohne Problemhinweis', async () => {
      const fixture = await render({ id: 'p2' });
      expect(text(q(fixture, '.who'))).toContain('Datennutzung: noch offen');
      expect(q(fixture, '.consent-warning')).toBeNull();
    });
  });
});

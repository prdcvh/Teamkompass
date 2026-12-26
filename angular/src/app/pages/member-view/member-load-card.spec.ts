import { TestBed } from '@angular/core/testing';
import { LOAD_NOW, type LoadSetup, setupLoad, wellnessDoc } from '../../core/testing/load-setup';
import { visibleText } from '../../core/testing/visible-text';
import { SelfReportPanel } from './self-report-panel';

/** „Deine Belastung“ unter „Mein Profil“ (SCRUM-554), zusammen mit dem Formular darüber. */
describe('Belastung für Spieler und Eltern', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(LOAD_NOW);
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
  });
  afterEach(() => vi.useRealTimers());

  async function render(setup: LoadSetup = {}, role: 'player' | 'parent' = 'player', until = '[data-testid="load-level"]') {
    const { player, firebase } = setupLoad(role, setup);
    const fixture = TestBed.createComponent(SelfReportPanel);
    fixture.componentRef.setInput('player', player);
    const root = fixture.nativeElement as HTMLElement;
    document.body.append(root);
    const settle = (check: () => void) =>
      vi.waitFor(() => {
        TestBed.tick();
        fixture.detectChanges();
        check();
      });
    const card = () => root.querySelector<HTMLElement>('tk-member-load-card')!;
    const part = (name: string) => card().querySelector(name)?.textContent?.replace(/\s+/g, ' ').trim() ?? null;
    await settle(() => expect(card().querySelector(until)).not.toBeNull());
    const click = (selector: string) => {
      card().querySelector<HTMLElement>(selector)!.click();
      fixture.detectChanges();
    };
    return { root, card, part, settle, click, firebase };
  }
  const pain = (f: Parameters<NonNullable<LoadSetup['mutate']>>[0]) => f.selfReports.set('p1', 'wellness', 't1', wellnessDoc(1, 5, { complaint: 'pain', painArea: 'knee', painLevel: 5 }));

  it('zeigt Stufe, Grund und Schritt statt einer großen Zahl; die Zahlen stehen in den Details', async () => {
    const { card, part, click } = await render({ sessions: { 1: 9, 2: 8, 3: 9, 4: 8 } });
    expect(part('[data-testid="load-level"]')).toBe('Belastung überprüfen');
    expect(part('[data-test="load-reason"]')).toBe('Zuletzt deutlich mehr Belastung als für dich gewohnt.');
    expect(part('[data-test="load-step"]')).toBe('Jetzt: Sprich vor der nächsten harten Einheit mit deinem Trainer über Umfang und Erholung.');
    expect(visibleText(card())).not.toMatch(/\d{3}|%|\bAU\b/);
    click('tk-disclosure > button');
    const open = visibleText(card());
    for (const part of ['Letzte 7 Tage', '3060 Belastungseinheiten', 'Schnitt der 3 Wochen davor', '720 Belastungseinheiten', 'Belastung = Minuten × Anstrengung (0 bis 10).', '4-mal Trainerwert', 'Stand: 04.11.2026', 'Regelwerk Version']) {
      expect(open).toContain(part);
    }
  });

  it('fehlende Teilnahme: Bitte ans Trainerteam, kein Knopf und kein Link zur Anwesenheit', async () => {
    const { card, part } = await render({ mutate: (f) => ['t1', 't4'].forEach((id) => f.ratings.ratings.delete(id)) });
    expect(part('[data-testid="load-level"]')).toBe('Noch nicht beurteilbar');
    expect(part('[data-test="load-step"]')).toBe('Jetzt: Bitte dein Trainerteam, die Teilnahme nachzutragen.');
    expect(card().querySelector('a')).toBeNull();
    expect(card().textContent).not.toContain('Anwesenheit nachtragen');
  });

  it('Beschwerden und Datenlücke stehen beide da', async () => {
    const { part } = await render({ mutate: (f) => (pain(f), ['t1', 't4'].forEach((id) => f.ratings.ratings.delete(id))) });
    expect(part('[data-test="load-reason"]')).toContain('Schmerzen (Knie, Stärke 5 von 10)');
    expect(part('[data-test="load-gap"]')).toContain('fehlt bei 2 Terminen noch, ob du dabei warst');
  });

  it('Details öffnen und schließen verliert keine Eingaben im Formular', async () => {
    const { root, click } = await render();
    const chosen = () => root.querySelector<HTMLInputElement>('input[type="radio"][name="exertion"][value="7"]')!;
    chosen().click();
    const form = root.querySelector('form.sr-form');
    click('tk-disclosure > button');
    click('tk-disclosure > button');
    expect(root.querySelector('form.sr-form')).toBe(form);
    expect(chosen().checked).toBe(true);
  });

  it('„Jetzt angeben“ setzt den Fokus auf die Frage zum offenen Termin; ist alles beantwortet, fehlt der Knopf', async () => {
    const { root, card, click, settle, firebase } = await render();
    click('[data-test="load-report"]');
    expect(document.activeElement?.id).toBe('sr-t1');
    firebase.selfReports.set('p1', 'selfReports', 't1', { playerId: 'p1', eventId: 't1', date: '2026-11-03', exertion: 4, by: 'player' });
    await settle(() => expect(card().querySelector('[data-test="load-report"]')).toBeNull());
    expect(root.querySelector('tk-member-load-card')).not.toBeNull();
  });

  it('Teil nicht geladen: keine Entwarnung; „Erneut versuchen“ behält die Eingabe im Formular', async () => {
    const { root, part, click, settle, firebase } = await render({ mutate: (f) => f.extraSessions.watchErrors.set('p1', { code: 'unavailable' }) });
    expect(part('[data-testid="load-level"]')).toBe('Noch nicht beurteilbar');
    expect(part('[data-test="load-reason"]')).toBe('Nicht geladen: Einheiten außerhalb des Teams. Das ist keine Entwarnung.');
    const chosen = () => root.querySelector<HTMLInputElement>('input[type="radio"][name="exertion"][value="7"]')!;
    chosen().click();
    firebase.extraSessions.watchErrors.clear();
    click('[data-test="load-retry"]');
    await settle(() => expect(part('[data-testid="load-level"]')).toBe('Weiter wie geplant'));
    expect(chosen().checked).toBe(true);
  });

  it('gar nicht geladen: keine Stufe, gemeldete Schmerzen bleiben sichtbar', async () => {
    const { card, part, settle } = await render({ mutate: (f) => (pain(f), (f.records.watchPlayerRecordsError = { code: 'unavailable' })) }, 'player', '[role="alert"]');
    await settle(() => expect(part('[data-test="load-reason"]')).toContain('Schmerzen (Knie'));
    expect(card().querySelector('[data-testid="load-level"]')).toBeNull();
    expect(part('[role="alert"]')).toBe('Die Belastung konnte nicht geladen werden. Das ist keine Entwarnung.');
  });

  it('Eltern: Ansprache über das Kind', async () => {
    const { part } = await render({}, 'parent');
    expect(part('h2')).toBe('Belastung');
    expect(part('[data-test="load-step"]')).toContain('deinem Kind');
  });

  it('„Verletzt“ steht getrennt und ändert die Stufe nicht, aber der Schritt heißt nicht „weiter nach Plan“', async () => {
    const { root } = await render();
    expect(root.querySelector('[data-test="load-availability"]')).toBeNull();
    TestBed.resetTestingModule();
    const hurt = await render({ status: 'Verletzt' });
    expect(hurt.part('[data-testid="load-level"]')).toBe('Weiter wie geplant');
    expect(hurt.part('[data-test="load-availability"]')).toBe('Status, getrennt von der Belastung: Verletzt');
    expect(hurt.part('[data-test="load-step"]')).toBe('Jetzt: Halte dich an das, was mit deinem Trainerteam abgesprochen ist.');
  });
});

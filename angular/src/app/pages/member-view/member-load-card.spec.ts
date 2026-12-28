import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import type { Player } from '../../core/player/player';
import { LOAD_NOW, type LoadSetup, setupLoad, wellnessDoc } from '../../core/testing/load-setup';
import { visibleText } from '../../core/testing/visible-text';
import { MemberLoadCard } from './member-load-card';
import { SelfReportPanel } from './self-report-panel';

/** Formular („Heute“) und Belastung („Ich“) wie in der Ansicht zugleich im Dokument. */
@Component({
  imports: [MemberLoadCard, SelfReportPanel],
  template: `<tk-self-report-panel [player]="player()" /><tk-member-load-card [player]="player()" [now]="now" [audience]="audience()" [canReport]="open()" (reportRequested)="requests.push(1)" />`,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
class Host {
  readonly player = input.required<Player>();
  readonly audience = input<'player' | 'parent'>('player');
  readonly open = input(true);
  readonly now = LOAD_NOW;
  readonly requests: number[] = [];
}

/** „Deine Belastung“ unter „Ich“ (SCRUM-554/558), zusammen mit dem Formular unter „Heute“. */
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
    const fixture = TestBed.createComponent(Host);
    fixture.componentRef.setInput('player', player);
    fixture.componentRef.setInput('audience', role);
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
    return { fixture, root, card, part, settle, click, firebase };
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

  it('„Jetzt angeben“ meldet sich; ist alles beantwortet, fehlt der Knopf (Weg nach „Heute“: member-today.spec.ts)', async () => {
    const { fixture, card, click } = await render();
    click('[data-test="load-report"]');
    expect(fixture.componentInstance.requests).toHaveLength(1);
    fixture.componentRef.setInput('open', false);
    fixture.detectChanges();
    expect(card().querySelector('[data-test="load-report"]')).toBeNull();
  });

  it('rechnet mit der eigenen Angabe, sobald sie gespeichert ist, und sagt das in den Details', async () => {
    const { part, settle, firebase } = await render();
    expect(part('tk-load-details .risk-compare')).toContain('720');
    firebase.selfReports.set('p1', 'selfReports', 't1', { playerId: 'p1', eventId: 't1', date: '2026-11-03', exertion: 7, by: 'player' });
    await settle(() => expect(part('tk-load-details .risk-compare')).toContain('990'));
    expect(part('tk-load-details')).toContain('Belastung = Minuten × Anstrengung (0 bis 10).');
    expect(part('tk-load-details')).toContain('zählt dein eigener Wert, sonst der Wert des Trainerteams.');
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
    expect(part('tk-load-details')).toContain('zählt der eigene Wert deines Kindes, sonst der Wert des Trainerteams.');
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

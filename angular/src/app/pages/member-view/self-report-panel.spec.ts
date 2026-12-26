import { TestBed } from '@angular/core/testing';
import type { Role } from '../../core/auth/role';
import { SessionService } from '../../core/auth/session.service';
import { type ConsentStatus, playerFromDoc } from '../../core/player/player';
import { ExtraSessionsService } from '../../core/analysis/extra-sessions.service';
import { ProfileService } from '../../core/profile/profile.service';
import { RecordsStateService } from '../../core/records/records-state.service';
import { SelfReportsService } from '../../core/self-report/self-reports.service';
import { FakeFirebase, provideFakeFirebase } from '../../core/testing/fake-firebase';
import { visibleText } from '../../core/testing/visible-text';
import { SelfReportPanel } from './self-report-panel';

/** Einen Wert der antippbaren Skala wählen (SCRUM-270) – wie ein Tipp bzw. Klick auf das Kästchen. */
function tap(root: HTMLElement, name: string, value: string): void {
  const input = root.querySelector<HTMLInputElement>(`input[type="radio"][name="${name}"][value="${value}"]`);
  if (!input) throw new Error(`Kein Skalenwert ${name}=${value}`);
  input.click();
}

/** „Wie anstrengend war die Einheit insgesamt für dich?“ (SCRUM-138, Skala SCRUM-270) mit fester Uhr: Mittwoch, 04.11.2026, 10:00 Uhr. */
describe('SelfReportPanel: Anstrengung und Befinden nach dem Termin', () => {
  const text = (element: Element | null | undefined) => element?.textContent?.replace(/\s+/g, ' ').trim() ?? '';

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-11-04T10:00:00+01:00'));
  });
  afterEach(() => vi.useRealTimers());

  async function render(role: Role, consent: ConsentStatus = 'granted', mutate?: (firebase: FakeFirebase) => void) {
    const firebase = new FakeFirebase();
    const player = { name: 'Jonas Keller', positions: ['TW'], number: 1, birthdate: '2012-05-05', status: 'Fit', consentStatus: consent };
    firebase.players.players.set('p1', player);
    firebase.events.events.set('e1', { type: 'Training', title: 'Training Dienstag', date: '2026-11-03', exertion: 4, startTime: '18:00', durationMinutes: 90 });
    firebase.events.events.set('e2', { type: 'Training', title: 'Training Montag', date: '2026-11-02', exertion: 4, startTime: '18:00', durationMinutes: 90 });
    firebase.events.events.set('e3', { type: 'Training', title: 'Training gefehlt', date: '2026-11-03', exertion: 4, startTime: '17:00', durationMinutes: 60 });
    firebase.ratings.ratings.set('e1', new Map([['p1', { attendance: 'present', playerId: 'p1' }]]));
    firebase.ratings.ratings.set('e2', new Map([['p1', { attendance: 'present', playerId: 'p1' }]]));
    firebase.ratings.ratings.set('e3', new Map([['p1', { attendance: 'absent', playerId: 'p1' }]]));
    mutate?.(firebase);
    TestBed.configureTestingModule({ providers: [...provideFakeFirebase(firebase)] });
    const session = TestBed.inject(SessionService);
    session.role.set(role);
    session.playerId.set(role === 'player' || role === 'parent' ? 'p1' : null);
    TestBed.inject(ProfileService).start('p1');
    TestBed.inject(RecordsStateService).start('p1');
    TestBed.inject(SelfReportsService).start('p1');
    TestBed.inject(ExtraSessionsService).start('p1');
    const fixture = TestBed.createComponent(SelfReportPanel);
    fixture.componentRef.setInput('player', playerFromDoc('p1', player));
    const root = fixture.nativeElement as HTMLElement;
    await vi.waitFor(() => {
      TestBed.tick();
      fixture.detectChanges();
      if (role === 'player' || role === 'parent') expect(root.querySelector('#sr-week')).not.toBeNull();
    });
    return { fixture, root, firebase };
  }

  it('Spieler: nur der gestrige Termin mit Teilnahme ist offen; Anstrengung und Befinden werden gespeichert', async () => {
    const { fixture, root, firebase } = await render('player');
    const forms = root.querySelectorAll('form.sr-form');
    expect(forms).toHaveLength(1);
    expect(text(root.querySelector('.sr-head'))).toContain('Training Dienstag');
    expect(text(root)).toContain('Offen bis Mittwoch, 04.11. um 24 Uhr');
    expect(text(root)).toContain('Sie sehen nur du, dein Trainerteam und ggf. die medizinische Betreuung. Die Fragen zum Befinden sind freiwillig.');
    expect(text(root.querySelector('h2'))).toBe('Wie anstrengend war die Einheit insgesamt für dich?');
    expect([...root.querySelectorAll('fieldset tk-scale .scale-label')].map(text)).toEqual(['Müdigkeit', 'Schlafqualität', 'Muskelkater', 'Stress']);
    expect(text(root.querySelector('[data-test="wellness-direction"]'))).toBe('Bei allen Fragen gilt: 1 = am schlechtesten, 7 = am besten.');
    tap(root, 'exertion', '7');
    tap(root, 'fatigue', '3');
    tap(root, 'stress', '6');
    root.querySelector<HTMLButtonElement>('button[type="submit"]')!.click();
    await vi.waitFor(() => expect(firebase.selfReports.docs.get('p1/wellness')?.get('e1')).toBeDefined());
    expect(firebase.selfReports.docs.get('p1/selfReports')?.get('e1')).toMatchObject({ playerId: 'p1', eventId: 'e1', date: '2026-11-03', exertion: 7, by: 'player' });
    expect(firebase.selfReports.docs.get('p1/wellness')?.get('e1')).toMatchObject({ fatigue: 3, sleep: null, soreness: null, stress: 6, by: 'player' });
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(text(root.querySelector('.sr-done'))).toBe('Gespeichert');
    });
    // Belastung der Woche rechnet mit dem Spielerwert: Montag 90 × 4 + Dienstag 90 × 7.
    expect(text(root.querySelector('tk-member-load-card tk-load-details .risk-compare'))).toContain('990');
  });

  it('freiwillige Fragen sind zugeklappt und gehen mit der Anstrengung von selbst auf (SCRUM-328)', async () => {
    const { fixture, root } = await render('player');
    const toggle = () => root.querySelector('.sr-wellness tk-disclosure .toggle')?.getAttribute('aria-expanded');
    expect(text(root.querySelector('.sr-wellness tk-disclosure .toggle'))).toContain('freiwillig');
    expect(toggle()).toBe('false');
    tap(root, 'exertion', '7');
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(toggle()).toBe('true');
    });
  });

  it('Befinden übersprungen: nur die Anstrengung wird gespeichert', async () => {
    const { root, firebase } = await render('player');
    tap(root, 'exertion', '2');
    root.querySelector<HTMLButtonElement>('button[type="submit"]')!.click();
    await vi.waitFor(() => expect(firebase.selfReports.docs.get('p1/selfReports')?.get('e1')).toMatchObject({ exertion: 2 }));
    expect(firebase.selfReports.docs.get('p1/wellness')).toBeUndefined();
  });

  it('ohne dokumentierte Einwilligung: keine Befindensfragen, Anstrengung geht', async () => {
    for (const consent of ['pending', 'revoked'] as const) {
      TestBed.resetTestingModule();
      const { root, firebase } = await render('player', consent);
      expect(root.querySelector('fieldset')).toBeNull();
      expect(text(root)).not.toContain('Befinden sind freiwillig');
      tap(root, 'exertion', '5');
      root.querySelector<HTMLButtonElement>('button[type="submit"]')!.click();
      await vi.waitFor(() => expect(firebase.selfReports.docs.get('p1/selfReports')?.get('e1')).toMatchObject({ exertion: 5 }));
      expect(firebase.calls).not.toContain('saveSelfReport:p1:wellness:e1');
    }
  });

  it('Befinden nicht lesbar (z. B. Regeln): keine Befindensfragen', async () => {
    const { root } = await render('player', 'granted', (firebase) => firebase.selfReports.watchErrors.set('wellness', { code: 'permission-denied' }));
    expect(root.querySelector('form.sr-form')).not.toBeNull();
    expect(root.querySelector('fieldset')).toBeNull();
  });

  it('Eltern antworten für ihr Kind; die eigene Angabe ist vorausgewählt', async () => {
    const { root } = await render('parent', 'granted', (firebase) => firebase.selfReports.set('p1', 'selfReports', 'e1', { exertion: 8, date: '2026-11-03', updatedAt: new Date() }));
    expect(text(root.querySelector('h2'))).toBe('Wie anstrengend war die Einheit insgesamt für Jonas Keller?');
    expect(text(root.querySelector('.sr-form .scale-label'))).toBe('Anstrengung von Jonas Keller (Spielerwert, 0–10)');
    expect(root.querySelector<HTMLInputElement>('input[name="exertion"]:checked')!.value).toBe('8');
    expect(text(root.querySelector('.sr-done'))).toBe('Beantwortet');
  });

  it('Skala (SCRUM-270): alle Werte 0–10 antippbar, mit Wortankern und Bezug auf die Einheit', async () => {
    const { root } = await render('player');
    const radios = [...root.querySelectorAll<HTMLInputElement>('input[type="radio"][name="exertion"]')];
    expect(radios.map((radio) => radio.value)).toEqual(['0', '1', '2', '3', '4', '5', '6', '7', '8', '9', '10']);
    expect(radios[6].getAttribute('aria-label')).toBe('6 · anstrengend – fordernd, man atmet deutlich schneller');
    expect(radios[7].getAttribute('aria-label')).toBe('7 · anstrengend bis sehr anstrengend');
    const group = root.querySelector('tk-scale[name="exertion"] [role="radiogroup"]')!;
    expect(text(root.querySelector('#' + group.getAttribute('aria-labelledby')))).toBe('Deine Anstrengung (Spielerwert, 0–10)');
    expect(text(root.querySelector('#' + group.getAttribute('aria-describedby')))).toBe('Nur diese Einheit – so, wie sie sich für dich angefühlt hat.');
    const legend = (name: string) => [...root.querySelector(`input[name="${name}"]`)!.closest('tk-scale')!.querySelectorAll('.scale-legend li')].map(text);
    expect(legend('exertion')).toEqual(['0 Ruhe', '2 leicht', '4 mäßig', '6 anstrengend', '8 sehr anstrengend', '10 maximal']);
    // Befinden: je Frage 7 Werte und „keine Angabe“, Endpunkte beschriftet.
    expect(root.querySelectorAll('input[type="radio"][name="fatigue"]')).toHaveLength(8);
    expect(legend('fatigue')).toEqual(['1 völlig erschöpft', '4 normal', '7 sehr frisch']);
  });

  // SCRUM-468: kurze Primäransicht; Rechenweg und Einzelheiten hinter dem Info-Knopf, Datenschutzhinweis bleibt sichtbar.
  it('Einzelheiten stehen hinter dem Info-Knopf, der Rechenweg in den Details zur Belastung; der Datenschutzhinweis bleibt sichtbar', async () => {
    const { root } = await render('player');
    const visible = visibleText(root);
    expect(visible).toContain('Sie sehen nur du, dein Trainerteam und ggf. die medizinische Betreuung.');
    expect(visible).toContain('Die Fragen zum Befinden sind freiwillig.');
    expect(visible).toContain('mit welchem Zugang die Angaben eingetragen wurden.');
    expect(visible).toContain('Offen bis Mittwoch, 04.11. um 24 Uhr.');
    for (const moved of ['Minuten × Anstrengung', 'nicht der Plan', 'Am besten bald', 'bis dahin ändern']) expect(visible).not.toContain(moved);
    const [event] = [...root.querySelectorAll('tk-info .body')].map(text);
    const week = text(root.querySelector('tk-member-load-card tk-disclosure .panel'));
    expect(event).toContain('Gemeint ist nur diese Einheit vom 03.11.2026, wie sie tatsächlich gelaufen ist – nicht der ganze Tag und nicht der Plan.');
    expect(event).toContain('Du kannst deine Angabe bis dahin ändern.');
    expect(week).toContain('Belastung = Minuten × Anstrengung (0 bis 10).');
    expect(week).toContain('zählt dein eigener Wert, sonst der Wert des Trainerteams.');
    expect([...root.querySelectorAll('tk-info .trigger')].map((button) => button.getAttribute('aria-label'))).toEqual([
      'Erklärung zur Anstrengung: Training Dienstag, 03.11.2026, 18:00 Uhr · Training',
    ]);
  });

  it('Eltern: Kurzfassung und Rechenweg beziehen sich auf das Kind', async () => {
    const { root } = await render('parent');
    expect(visibleText(root)).toContain('so, wie sie sich für dein Kind angefühlt hat.');
    expect(text(root)).toContain('zählt der eigene Wert deines Kindes, sonst der Wert des Trainerteams.');
  });

  it('ohne gewählte Anstrengung: Hinweis, nichts gespeichert', async () => {
    const { fixture, root, firebase } = await render('player');
    root.querySelector<HTMLButtonElement>('button[type="submit"]')!.click();
    fixture.detectChanges();
    expect(text(root.querySelector('.sr-alert'))).toContain('Bitte zuerst die Anstrengung antippen');
    expect(firebase.selfReports.docs.get('p1/selfReports')?.get('e1')).toBeUndefined();
    tap(root, 'exertion', '0');
    root.querySelector<HTMLButtonElement>('button[type="submit"]')!.click();
    await vi.waitFor(() => expect(firebase.selfReports.docs.get('p1/selfReports')?.get('e1')).toMatchObject({ exertion: 0 }));
    fixture.detectChanges();
    expect(root.querySelector('.sr-alert')).toBeNull();
  });

  it('„keine Angabe“ nimmt eine frühere Befindens-Antwort zurück (gespeichert als leer, nicht als Zahl)', async () => {
    const { root, firebase } = await render('player', 'granted', (f) =>
      f.selfReports.set('p1', 'wellness', 'e1', { playerId: 'p1', eventId: 'e1', date: '2026-11-03', fatigue: 2, sleep: 5, soreness: null, stress: null, updatedAt: new Date() }),
    );
    expect(root.querySelector<HTMLInputElement>('input[name="fatigue"]:checked')!.value).toBe('2');
    expect(root.querySelector<HTMLInputElement>('input[name="soreness"]:checked')!.value).toBe('');
    tap(root, 'exertion', '10');
    tap(root, 'fatigue', '');
    root.querySelector<HTMLButtonElement>('button[type="submit"]')!.click();
    await vi.waitFor(() => expect(firebase.selfReports.docs.get('p1/selfReports')?.get('e1')).toMatchObject({ exertion: 10 }));
    await vi.waitFor(() => expect(firebase.selfReports.docs.get('p1/wellness')?.get('e1')).toMatchObject({ fatigue: null, sleep: 5, soreness: null, stress: null }));
  });

  it('nach Ende des Folgetags ist die Frage weg', async () => {
    vi.setSystemTime(new Date('2026-11-05T00:00:00+01:00'));
    const { root } = await render('player');
    expect(root.querySelector('form.sr-form')).toBeNull();
  });

  it('Trainer, Medizin und Scout sehen hier nichts', async () => {
    for (const role of ['trainer', 'physio', 'scout'] as const) {
      TestBed.resetTestingModule();
      const { root } = await render(role);
      expect(root.querySelector('.sr')).toBeNull();
    }
  });
});

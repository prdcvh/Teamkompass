import { TestBed } from '@angular/core/testing';
import { SessionService } from '../../core/auth/session.service';
import { playerFromDoc } from '../../core/player/player';
import { ProfileService } from '../../core/profile/profile.service';
import { RecordsStateService } from '../../core/records/records-state.service';
import { SelfReportsService } from '../../core/self-report/self-reports.service';
import { FakeFirebase, provideFakeFirebase } from '../../core/testing/fake-firebase';
import { SelfReportPanel } from './self-report-panel';

/** Check-in-Frage nach Schmerzen/Krankheit (SCRUM-273): nur mit Zusatz-Einwilligung, freiwillig, Stelle und Stärke (SCRUM-296) nur bei Schmerzen. */
describe('SelfReportPanel: Beschwerden-Frage', () => {
  const text = (element: Element | null | undefined) => element?.textContent?.replace(/\s+/g, ' ').trim() ?? '';

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-11-04T10:00:00+01:00'));
  });
  afterEach(() => vi.useRealTimers());

  async function render(extra: Record<string, unknown>) {
    const firebase = new FakeFirebase();
    const player = { name: 'Jonas Keller', positions: ['TW'], number: 1, birthdate: '2012-05-05', status: 'Fit', consentStatus: 'granted', ...extra };
    firebase.players.players.set('p1', player);
    firebase.events.events.set('e1', { type: 'Training', title: 'Training Dienstag', date: '2026-11-03', exertion: 4, startTime: '18:00', durationMinutes: 90 });
    firebase.ratings.ratings.set('e1', new Map([['p1', { attendance: 'present', playerId: 'p1' }]]));
    TestBed.configureTestingModule({ providers: [...provideFakeFirebase(firebase)] });
    const session = TestBed.inject(SessionService);
    session.role.set('player');
    session.playerId.set('p1');
    TestBed.inject(ProfileService).start('p1');
    TestBed.inject(RecordsStateService).start('p1');
    TestBed.inject(SelfReportsService).start('p1');
    const fixture = TestBed.createComponent(SelfReportPanel);
    fixture.componentRef.setInput('player', playerFromDoc('p1', player));
    const root = fixture.nativeElement as HTMLElement;
    await vi.waitFor(() => {
      TestBed.tick();
      fixture.detectChanges();
      expect(TestBed.inject(SelfReportsService).loaded() && !TestBed.inject(ProfileService).loading()).toBe(true);
    });
    const radio = (name: string, value: string) => root.querySelector<HTMLInputElement>(`input[type="radio"][name="${name}"][value="${value}"]`)!;
    // Die Beschwerden sind Antippfelder (SCRUM-329), die Stelle ist eine Auswahlliste.
    const select = (name: string, value: string) => {
      if (name === 'complaint') radio(name, value).click();
      else root.querySelector<HTMLSelectElement>(`select[name="${name}"]`)!.value = value;
    };
    // Wie ein Nutzer: nach einem Speichern erst „Angabe ändern“, dann „Weiter“ bis „Speichern“.
    const submit = () => {
      fixture.detectChanges();
      root.querySelector<HTMLButtonElement>('.sr-change')?.click();
      fixture.detectChanges();
      for (let step = 0; step < 8; step++) {
        const button = root.querySelector<HTMLButtonElement>('.sr-form button[type="submit"]')!;
        const last = button.textContent!.trim() === 'Speichern';
        button.click();
        fixture.detectChanges();
        if (last) return;
      }
    };
    // Anstrengung über die antippbare Skala (SCRUM-270).
    const exertion = (value: string) => root.querySelector<HTMLInputElement>(`input[type="radio"][name="exertion"][value="${value}"]`)!.click();
    // Auswahl wie durch den Nutzer (mit `change`), damit die Nachfrage nach der Stärke erscheint.
    const choose = (value: string) => {
      select('complaint', value);
      fixture.detectChanges();
    };
    const level = (value: string) => root.querySelector<HTMLInputElement>(`input[type="radio"][name="painLevel"][value="${value}"]`);
    const saved = () => firebase.selfReports.docs.get('p1/wellness')?.get('e1');
    const update = async (check: () => void) =>
      vi.waitFor(() => {
        TestBed.tick();
        fixture.detectChanges();
        check();
      });
    return { root, firebase, radio, select, submit, exertion, choose, level, saved, update };
  }

  it('ohne Zusatz-Einwilligung keine Frage', async () => {
    for (const extra of [{}, { complaintConsent: false }]) {
      TestBed.resetTestingModule();
      const { root } = await render(extra);
      expect(root.querySelector('[data-step="fatigue"]')).not.toBeNull();
      expect(root.querySelector('[name="complaint"]')).toBeNull();
    }
  });

  it('mit Zusatz: Frage mit „Überspringen“ vorausgewählt; Schmerzen mit Stelle werden gespeichert', async () => {
    const { root, firebase, select, submit, exertion } = await render({ complaintConsent: true });
    const options = [...root.querySelectorAll<HTMLInputElement>('input[name="complaint"]')];
    expect(options.find((option) => option.checked)!.value).toBe('');
    expect(options.map((option) => text(option.closest('label')))).toEqual([
      'Nein, keine Beschwerden',
      'Ja, Schmerzen (mehr als normaler Muskelkater)',
      'Ja, ich fühle mich krank',
      'Überspringen',
    ]);
    expect(text(root.querySelector('[data-test="complaint-note"]'))).toContain('Die App stellt keine Diagnose.');
    exertion('3');
    select('complaint', 'pain');
    select('painArea', 'knee');
    submit();
    await vi.waitFor(() => expect(firebase.selfReports.docs.get('p1/wellness')?.get('e1')).toMatchObject({ complaint: 'pain', painArea: 'knee', fatigue: null }));
  });

  it('Stelle ohne Schmerzen wird nicht gespeichert; nur Beschwerden beantwortet reicht für einen Eintrag', async () => {
    const { firebase, select, submit, exertion } = await render({ complaintConsent: true });
    exertion('3');
    select('complaint', 'ill');
    select('painArea', 'back');
    submit();
    await vi.waitFor(() => expect(firebase.selfReports.docs.get('p1/wellness')?.get('e1')).toBeDefined());
    const saved = firebase.selfReports.docs.get('p1/wellness')!.get('e1')!;
    expect(saved['complaint']).toBe('ill');
    expect('painArea' in saved).toBe(false);
  });

  it('nichts angegeben: kein Befinden-Eintrag (keine Angabe ist nicht „schmerzfrei“)', async () => {
    const { firebase, submit, exertion } = await render({ complaintConsent: true });
    exertion('3');
    submit();
    await vi.waitFor(() => expect(firebase.selfReports.docs.get('p1/selfReports')?.get('e1')).toBeDefined());
    expect(firebase.selfReports.docs.get('p1/wellness')).toBeUndefined();
  });

  it('Antippen der Antwort speichert den Check-in; bei „Schmerzen“ erst „Speichern“ (SCRUM-329)', async () => {
    const { root, firebase, exertion, radio, saved, update } = await render({ complaintConsent: true });
    const finger = (value: string) => {
      vi.setSystemTime(new Date(Date.now() + 1000));
      radio('complaint', value).dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, detail: 1 }));
    };
    exertion('3');
    for (let step = 1; step < 6; step++) {
      root.querySelector<HTMLButtonElement>('.sr-form button[type="submit"]')!.click();
      await update(() => expect(root.querySelector('.sr-progress')!.textContent).toContain(`Frage ${step + 1} von 6`));
    }
    finger('pain');
    await update(() => expect(root.querySelector('tk-scale[name="painLevel"]')).not.toBeNull());
    expect(firebase.selfReports.docs.get('p1/selfReports')?.get('e1')).toBeUndefined();
    finger('none');
    await update(() => expect(saved()).toMatchObject({ complaint: 'none' }));
  });

  it('Stärke wird nur bei Schmerzen gefragt: 0–10, freiwillig, und beim Wechsel weg von „Schmerzen“ verworfen', async () => {
    const { root, submit, exertion, choose, level, saved, update } = await render({ complaintConsent: true });
    for (const value of ['', 'none', 'ill']) {
      choose(value);
      expect(root.querySelector('tk-scale[name="painLevel"]')).toBeNull();
    }
    choose('pain');
    const scale = root.querySelector('tk-scale[name="painLevel"]')!;
    expect(text(scale.querySelector('.scale-label'))).toBe('Wie stark sind die Schmerzen? (freiwillig)');
    expect(text(scale.querySelector('.scale-hint'))).toContain('0 = tut gar nicht weh, 10 =');
    expect([...scale.querySelectorAll<HTMLInputElement>('input[type="radio"]')].map((input) => input.value)).toEqual(['0', '1', '2', '3', '4', '5', '6', '7', '8', '9', '10', '']);
    expect(level('')!.checked).toBe(true);
    exertion('3');
    level('7')!.click();
    submit();
    await update(() => expect(saved()).toMatchObject({ complaint: 'pain', painLevel: 7 }));
    // Doch keine Schmerzen: Frage weg, Stärke wird nicht mehr gespeichert.
    choose('none');
    expect(root.querySelector('tk-scale[name="painLevel"]')).toBeNull();
    submit();
    await update(() => expect(saved()).toMatchObject({ complaint: 'none' }));
    expect('painLevel' in saved()!).toBe(false);
  });

  it('Schmerzen ohne Stärke sind erlaubt; Stärke 0 wird als 0 gespeichert', async () => {
    const { submit, exertion, choose, level, saved, update } = await render({ complaintConsent: true });
    exertion('3');
    choose('pain');
    submit();
    await update(() => expect(saved()).toMatchObject({ complaint: 'pain' }));
    expect('painLevel' in saved()!).toBe(false);
    level('0')!.click();
    submit();
    await update(() => expect(saved()).toMatchObject({ painLevel: 0 }));
  });

  it('noch alte Datenbankregeln: die übrige Angabe wird gespeichert und der Spieler erfährt, dass die Stärke fehlt', async () => {
    const { root, firebase, submit, exertion, choose, level, saved, update } = await render({ complaintConsent: true });
    const write = firebase.selfReports.saveSelfReport.bind(firebase.selfReports);
    vi.spyOn(firebase.selfReports, 'saveSelfReport').mockImplementation((playerId, kind, eventId, data) =>
      'painLevel' in data ? Promise.reject({ code: 'permission-denied' }) : write(playerId, kind, eventId, data),
    );
    exertion('3');
    choose('pain');
    level('8')!.click();
    submit();
    await update(() => expect(root.querySelector('[data-test="pain-level-missing"]')).not.toBeNull());
    expect(saved()).toMatchObject({ complaint: 'pain' });
    expect('painLevel' in saved()!).toBe(false);
    expect(text(root.querySelector('[data-test="pain-level-missing"]'))).toContain('konnte noch nicht gespeichert werden');
  });
});

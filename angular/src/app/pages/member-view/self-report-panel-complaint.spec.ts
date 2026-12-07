import { TestBed } from '@angular/core/testing';
import { SessionService } from '../../core/auth/session.service';
import { playerFromDoc } from '../../core/player/player';
import { ProfileService } from '../../core/profile/profile.service';
import { RecordsStateService } from '../../core/records/records-state.service';
import { SelfReportsService } from '../../core/self-report/self-reports.service';
import { FakeFirebase, provideFakeFirebase } from '../../core/testing/fake-firebase';
import { SelfReportPanel } from './self-report-panel';

/** Check-in-Frage nach Schmerzen/Krankheit (SCRUM-273): nur mit Zusatz-Einwilligung, freiwillig, Stelle nur bei Schmerzen. */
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
      expect(root.querySelector('#sr-week')).not.toBeNull();
    });
    const select = (name: string, value: string) => (root.querySelector<HTMLSelectElement>(`select[name="${name}"]`)!.value = value);
    const submit = () => root.querySelector<HTMLButtonElement>('button[type="submit"]')!.click();
    // Anstrengung über die antippbare Skala (SCRUM-270).
    const exertion = (value: string) => root.querySelector<HTMLInputElement>(`input[type="radio"][name="exertion"][value="${value}"]`)!.click();
    return { root, firebase, select, submit, exertion };
  }

  it('ohne Zusatz-Einwilligung keine Frage', async () => {
    for (const extra of [{}, { complaintConsent: false }]) {
      TestBed.resetTestingModule();
      const { root } = await render(extra);
      expect(root.querySelector('fieldset')).not.toBeNull();
      expect(root.querySelector('select[name="complaint"]')).toBeNull();
    }
  });

  it('mit Zusatz: Frage mit „keine Angabe“ vorausgewählt; Schmerzen mit Stelle werden gespeichert', async () => {
    const { root, firebase, select, submit, exertion } = await render({ complaintConsent: true });
    const complaint = root.querySelector<HTMLSelectElement>('select[name="complaint"]')!;
    expect(complaint.value).toBe('');
    expect([...complaint.options].map((option) => option.text)).toEqual([
      '– keine Angabe –',
      'Nein, keine Beschwerden',
      'Ja, Schmerzen (mehr als normaler Muskelkater)',
      'Ja, ich fühle mich krank',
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
});

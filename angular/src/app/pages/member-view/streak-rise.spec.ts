import { TestBed } from '@angular/core/testing';
import { SessionService } from '../../core/auth/session.service';
import { eventFromDoc } from '../../core/events/event';
import { playerFromDoc } from '../../core/player/player';
import { BreaksStore } from '../../core/planning/breaks-store';
import { ProfileService } from '../../core/profile/profile.service';
import { RecordsStateService } from '../../core/records/records-state.service';
import { SelfReportsService } from '../../core/self-report/self-reports.service';
import { CurrentTeam } from '../../core/team/current-team.service';
import { FakeFirebase, provideFakeFirebase } from '../../core/testing/fake-firebase';
import { hold, settled } from '../../core/testing/team-switch-setup';
import { StreakPanel } from './streak-panel';

const text = (element: Element | null | undefined) => element?.textContent?.replace(/\s+/g, ' ').trim() ?? '';
const PLAYER = { name: 'Jonas Keller', positions: ['TW'], number: 1, birthdate: '2012-05-05', status: 'Fit', consentStatus: 'granted' };
const WELLNESS = { fatigue: 3, sleep: null, soreness: null, stress: null };

/** Trainings e1 bis e6, je 18 bis 19:30 Uhr. Es ist der 10.11., 10 Uhr: e6 (gestern) ist noch offen, die Fristen davor sind vorbei. */
const DATES = ['2026-10-26', '2026-10-28', '2026-11-02', '2026-11-04', '2026-11-06', '2026-11-09'];
const eventDoc = (index: number) => ({ type: 'Training', title: `Training ${index + 1}`, date: DATES[index], exertion: 4, startTime: '18:00', durationMinutes: 90 });

/** Rückmeldung nach einem neuen Check-in (SCRUM-556): genau einmal und nur, wenn er bestätigt gespeichert ist und die Serie wächst. */
describe('Check-in-Serie: „+1“ nach einem neuen, bestätigt gespeicherten Check-in', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-11-10T10:00:00+01:00'));
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  async function setup(answered: readonly number[], mutate?: (firebase: FakeFirebase) => void) {
    const firebase = new FakeFirebase();
    firebase.players.players.set('p1', PLAYER);
    DATES.forEach((_, index) => {
      firebase.events.events.set(`e${index + 1}`, eventDoc(index));
      firebase.ratings.ratings.set(`e${index + 1}`, new Map([['p1', { attendance: 'present', playerId: 'p1' }]]));
    });
    for (const nr of answered) firebase.selfReports.set('p1', 'selfReports', `e${nr}`, { playerId: 'p1', eventId: `e${nr}`, date: DATES[nr - 1], exertion: 5 });
    mutate?.(firebase);
    TestBed.configureTestingModule({ providers: [...provideFakeFirebase(firebase)] });
    const session = TestBed.inject(SessionService);
    session.role.set('player');
    session.playerId.set('p1');
    const start = () => {
      TestBed.inject(ProfileService).start('p1');
      TestBed.inject(RecordsStateService).start('p1');
      TestBed.inject(SelfReportsService).start('p1');
    };
    start();
    const said: string[] = [];
    let rises = 0;
    const open = () => {
      const fixture = TestBed.createComponent(StreakPanel);
      fixture.componentRef.setInput('player', playerFromDoc('p1', PLAYER));
      const root = fixture.nativeElement as HTMLElement;
      let shown = false;
      const look = () => {
        TestBed.tick();
        fixture.detectChanges();
        const gain = root.querySelector('[data-testid="streak-gain"]') !== null;
        if (gain && !shown) rises += 1;
        shown = gain;
        const now = text(root.querySelector('[data-testid="streak-said"]'));
        if (now && now !== said.at(-1)) said.push(now);
      };
      const count = () => text(root.querySelector('.flame > .count'));
      const gain = () => text(root.querySelector('[data-testid="streak-gain"]'));
      const until = (value: string) =>
        vi.waitFor(() => {
          look();
          expect(count()).toBe(value);
        });
      /** Alles Angestoßene durchlaufen lassen und die Anzeige nachziehen. */
      const rest = async () => {
        for (let i = 0; i < 3; i += 1) {
          await settled();
          look();
        }
      };
      return { fixture, root, count, gain, until, rest };
    };
    const service = TestBed.inject(SelfReportsService);
    const save = (nr: number, exertion = 5, wellness: typeof WELLNESS | null = null) => service.save(eventFromDoc(`e${nr}`, eventDoc(nr - 1)), exertion, wellness);
    return { firebase, service, session, start, open, save, said, rises: () => rises };
  }

  it.each([
    ['0 → 1', [], '0', '1', '+1'],
    ['4 → 5', [2, 3, 4, 5], '4', '5', '+1'],
  ])('%s: Zahl steigt, „+1“ und genau eine höfliche Ansage', async (_name, answered, before, after, gain) => {
    const env = await setup(answered);
    const page = env.open();
    await page.until(before);
    expect([page.gain(), env.said]).toEqual(['', []]);
    expect(await env.save(6)).toBe(true);
    await page.rest();
    expect([page.count(), page.gain()]).toEqual([after, gain]);
    expect(page.root.querySelector('.flame')?.getAttribute('data-celebrate')).toBe('rise');
    expect(page.root.querySelector('[data-testid="streak-said"]')?.getAttribute('role')).toBe('status');
    expect(env.said).toEqual([`Check-in gespeichert. Deine Check-in-Serie: ${after} in Folge, plus 1.`]);
    // Danach wieder ruhig.
    await vi.waitFor(() => {
      page.fixture.detectChanges();
      expect(page.gain()).toBe('');
    }, 4000);
    expect(page.count()).toBe(after);
    expect(page.root.querySelector('.flame')?.hasAttribute('data-celebrate')).toBe(false);
  });

  it('nachgetragener Termin verbindet zwei Serien: die wirkliche Differenz, nicht „+1“', async () => {
    // e5 ist verpasst und trennt e1–e4 von e6; die Attrappe prüft die Frist nicht.
    const env = await setup([1, 2, 3, 4, 6]);
    const page = env.open();
    await page.until('1');
    await env.save(5);
    await page.rest();
    expect([page.count(), page.gain()]).toEqual(['6', '+5']);
  });

  it('Serie wächst nicht (Termin in einer Pause bzw. ohne Teilnahme): unverändert 5, keine Feier, keine Ansage', async () => {
    for (const mutate of [
      (firebase: FakeFirebase) => void (firebase.planning.breaksDoc = { breaks: { b1: { name: 'Pause', startDate: '2026-11-09', endDate: '2026-11-15' } } }),
      (firebase: FakeFirebase) => void firebase.ratings.ratings.set('e6', new Map([['p1', { attendance: 'absent', playerId: 'p1' }]])),
    ]) {
      TestBed.resetTestingModule();
      const env = await setup([1, 2, 3, 4, 5], mutate);
      const page = env.open();
      await page.until('5');
      expect(await env.save(6)).toBe(true);
      await page.rest();
      expect([page.count(), page.gain(), env.said]).toEqual(['5', '', []]);
    }
  });

  it('erst die Bestätigung zählt: solange nur vorgemerkt, bleibt die Zahl stehen', async () => {
    const env = await setup([2, 3, 4, 5]);
    const page = env.open();
    await page.until('4');
    const write = hold(env.firebase.selfReports, 'saveSelfReport');
    const saving = env.save(6);
    await write.reached();
    await page.rest();
    // Die Datenbank zeigt die Angabe schon lokal an.
    expect(env.service.reports().has('e6')).toBe(true);
    expect([page.count(), page.gain()]).toEqual(['4', '']);
    write.release();
    await saving;
    await page.rest();
    expect([page.count(), page.gain(), env.rises()]).toEqual(['5', '+1', 1]);
  });

  it('Speichern abgelehnt: Zahl bleibt, auch wenn die Datenbank die Angabe erst danach zurücknimmt; der nächste Versuch zählt einmal', async () => {
    const env = await setup([2, 3, 4, 5]);
    const page = env.open();
    await page.until('4');
    vi.spyOn(env.firebase.selfReports, 'saveSelfReport').mockImplementationOnce(async (playerId, kind, eventId, data) => {
      env.firebase.selfReports.set(playerId, kind, eventId, { ...data }); // lokal schon sichtbar
      throw { code: 'unavailable' };
    });
    expect(await env.save(6)).toBe(false);
    await page.rest();
    expect([page.count(), page.gain()]).toEqual(['4', '']);
    await env.firebase.selfReports.deleteSelfReport('p1', 'selfReports', 'e6');
    await page.rest();
    expect([page.count(), env.rises(), env.said]).toEqual(['4', 0, []]);
    expect(await env.save(6)).toBe(true);
    await page.rest();
    expect([page.count(), env.rises()]).toEqual(['5', 1]);
  });

  it('Korrektur, nur Befinden, Doppeltipp und wiederholte Datenmeldung feiern nicht noch einmal', async () => {
    const env = await setup([2, 3, 4, 5]);
    const page = env.open();
    await page.until('4');
    await Promise.all([env.save(6), env.save(6)]); // Doppeltipp
    await page.rest();
    expect([page.count(), env.rises(), env.said.length]).toEqual(['5', 1, 1]);
    await vi.waitFor(() => {
      page.fixture.detectChanges();
      expect(page.gain()).toBe('');
    }, 4000);
    await env.save(6, 8); // Korrektur
    await page.rest();
    await env.save(6, 8, WELLNESS); // nur Befinden
    await page.rest();
    env.firebase.selfReports.set('p1', 'selfReports', 'e6', env.firebase.selfReports.docs.get('p1/selfReports')!.get('e6')!); // Wiederverbinden
    await page.rest();
    expect([page.count(), page.gain(), env.rises(), env.said.length]).toEqual(['5', '', 1, 1]);
  });

  it('Anstrengung gespeichert, Befinden nicht: Die Serie zählt, und die Meldung sagt, was fehlt', async () => {
    const env = await setup([2, 3, 4, 5]);
    const page = env.open();
    await page.until('4');
    const wellness = hold(env.firebase.selfReports, 'saveSelfReport', { call: 2, error: { code: 'unavailable' } });
    const saving = env.save(6, 5, WELLNESS);
    await wellness.reached();
    await page.rest();
    expect([page.count(), page.gain()]).toEqual(['5', '+1']);
    wellness.release();
    expect(await saving).toBe(false);
    await page.rest();
    expect([page.count(), env.rises()]).toEqual(['5', 1]);
    expect(vi.mocked(console.error)).toHaveBeenCalled();
  });

  it('Laden, neue Angabe von einem anderen Gerät und erneutes Öffnen: keine Feier', async () => {
    const env = await setup([2, 3, 4, 5]);
    const first = env.open();
    await first.until('4');
    env.firebase.selfReports.set('p1', 'selfReports', 'e6', { playerId: 'p1', eventId: 'e6', date: DATES[5], exertion: 5 });
    await first.until('5');
    first.fixture.destroy();
    const second = env.open();
    await second.until('5');
    await second.rest();
    expect([env.rises(), env.said]).toEqual([0, []]);
  });

  it('Seite verlassen und zurück, bevor die Bestätigung kommt: nur der aktuelle Stand', async () => {
    const env = await setup([2, 3, 4, 5]);
    const first = env.open();
    await first.until('4');
    const write = hold(env.firebase.selfReports, 'saveSelfReport');
    const saving = env.save(6);
    await write.reached();
    first.fixture.destroy();
    const second = env.open();
    await second.until('4');
    write.release();
    await saving;
    await second.until('5');
    await second.rest();
    expect([env.rises(), env.said]).toEqual([0, []]);
  });

  it.each(['anderes Team', 'hin und zurück', 'abgemeldet'])('späte Bestätigung nach Wechsel (%s): weder Zahl noch Feier', async (how) => {
    const env = await setup([2, 3, 4, 5]);
    const page = env.open();
    await page.until('4');
    const write = hold(env.firebase.selfReports, 'saveSelfReport');
    const saving = env.save(6);
    await write.reached();
    env.session.clear();
    await page.rest();
    expect(page.root.querySelector('.flame')).toBeNull();
    if (how !== 'abgemeldet') {
      TestBed.inject(CurrentTeam).select('team-b');
      if (how === 'hin und zurück') TestBed.inject(CurrentTeam).reset();
      // Im neuen Team gibt es zu denselben Terminen nur zwei Angaben.
      env.firebase.selfReports.docs.set('p1/selfReports', new Map(['e4', 'e5'].map((id) => [id, { date: '2026-11-04', exertion: 5 }])));
      env.session.role.set('player');
      env.session.playerId.set('p1');
      env.start();
      TestBed.inject(BreaksStore).start();
      await page.until('2');
    }
    write.release();
    await saving;
    await page.rest();
    expect(page.count()).toBe(how === 'abgemeldet' ? '' : '2');
    expect([env.rises(), env.said]).toEqual([0, []]);
  });

  it('Abmelden während „+1“ steht: sofort weg', async () => {
    const env = await setup([2, 3, 4, 5]);
    const page = env.open();
    await page.until('4');
    await env.save(6);
    await page.rest();
    expect(page.gain()).toBe('+1');
    env.session.clear();
    await page.rest();
    expect(text(page.root)).toBe('');
  });

  it('„Bewegung reduzieren“: Zahl und „+1“ stehen einfach da, ohne Bewegung; die Ansage bleibt', async () => {
    vi.stubGlobal('matchMedia', () => ({ matches: true }));
    const env = await setup([2, 3, 4, 5]);
    const page = env.open();
    await page.until('4');
    await env.save(6);
    await page.rest();
    expect([page.count(), page.gain()]).toEqual(['5', '+1']);
    expect(page.root.querySelector('.flame')?.getAttribute('data-celebrate')).toBe('still');
    expect(env.said).toHaveLength(1);
  });

  it('Fokus bleibt, wo er war', async () => {
    const env = await setup([2, 3, 4, 5]);
    const page = env.open();
    await page.until('4');
    const button = document.body.appendChild(document.createElement('button'));
    button.focus();
    await env.save(6);
    await page.rest();
    expect(page.gain()).toBe('+1');
    expect(document.activeElement).toBe(button);
    button.remove();
  });
});

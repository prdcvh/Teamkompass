import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { SessionService } from '../../core/auth/session.service';
import { FakeFirebase, provideFakeFirebase } from '../../core/testing/fake-firebase';
import { EventAreaMemory } from '../event-rating/event-areas';
import { Tasks } from './tasks';

describe('Zu erledigen (SCRUM-527)', () => {
  beforeEach(() => vi.useFakeTimers({ toFake: ['Date'], now: new Date('2027-01-12T20:00:00+01:00') }));
  afterEach(() => vi.useRealTimers());

  async function render(seed: (firebase: FakeFirebase) => void) {
    const firebase = new FakeFirebase();
    seed(firebase);
    TestBed.configureTestingModule({ providers: [provideRouter([]), ...provideFakeFirebase(firebase)] });
    TestBed.inject(SessionService).role.set('trainer');
    const fixture = TestBed.createComponent(Tasks);
    const root = fixture.nativeElement as HTMLElement;
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(root.querySelector('[data-testid=tasks-count]')).not.toBeNull();
    });
    return root;
  }
  const player = { name: 'Ali Adler', positions: ['ST'], number: 9, birthdate: '2012-05-05', status: 'Fit' };

  it('nennt heutige Termine zum Bewerten und die Hinweise mit Verlauf und Regeln; die Zahl zählt beides', async () => {
    const root = await render((fb) => {
      fb.players.players.set('p1', player);
      fb.events.events.set('heute', { type: 'Training', title: 'Passspiel', date: '2027-01-12', startTime: '18:00', durationMinutes: 90 });
      fb.events.events.set('gestern', { type: 'Training', title: 'Torschuss', date: '2027-01-11' });
    });
    expect(root.querySelector('[data-testid=tasks-count]')?.textContent).toBe('2 offene Aufgaben');
    const today = root.querySelector<HTMLAnchorElement>('[data-testid=tasks-today] a')!;
    expect(today.getAttribute('href')).toBe('/events/heute');
    expect(today.textContent).toContain('1 offen');
    vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
    today.click();
    expect(TestBed.inject(EventAreaMemory).recall('heute')).toBe('rating');
    expect(root.querySelector('[data-testid=alert-hint] a')?.getAttribute('href')).toBe('/events/gestern');
    expect(root.querySelector('[data-testid=alerts-log]')).not.toBeNull();
    expect(root.querySelector('a[href="/einstellungen"]')?.textContent).toBe('Regeln einstellen');
  });

  it('ohne Aufgaben: ein Satz, keine leere Liste', async () => {
    const root = await render(() => undefined);
    expect(root.querySelector('[data-testid=tasks-count]')?.textContent).toBe('Keine offenen Aufgaben');
    expect(root.querySelector('[data-testid=tasks-today]')).toBeNull();
    expect(root.querySelector('[data-testid=alerts-empty]')).not.toBeNull();
  });
});

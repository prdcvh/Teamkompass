import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { EventsService } from '../../../core/events/events.service';
import type { FakeFirebase } from '../../../core/testing/fake-firebase';
import { EventAreaMemory } from '../../event-rating/event-areas';
import { ready, renderHome, root } from '../testing/home-fixture';

describe('Heute, große Karte: Hauptaktion nach Uhrzeit (SCRUM-319)', () => {
  const at = (time: string) => vi.useFakeTimers({ toFake: ['Date'], now: new Date(`2027-01-12T${time}:00+01:00`) });
  afterEach(() => vi.useRealTimers());

  async function hero(data: Record<string, unknown> | null, mutate?: (fb: FakeFirebase) => void) {
    const fixture = await renderHome('trainer', true, null, (fb) => {
      fb.events.events.clear();
      fb.ratings.ratings.clear();
      if (data) fb.events.events.set('h', { type: 'Training', title: 'Passspiel', date: '2027-01-12', startTime: '18:00', durationMinutes: 90, location: 'Kunstrasen', ...data });
      mutate?.(fb);
    });
    await ready(fixture);
    const el = root(fixture).querySelector('app-home-next')!;
    const action = () => el.querySelector<HTMLAnchorElement>('.next-action')!;
    return { fixture, el, action, words: () => el.textContent?.replace(/\s+/g, ' ') ?? '' };
  }

  it('vorher: Zu- und Absagen als Zahlen', async () => {
    at('12:00');
    const { fixture, words, action } = await hero({ date: '2027-01-16', type: 'Spiel', opponent: 'SV Nord', matchDuration: 70, startTime: '11:00' }, (fb) => fb.rsvp.set('h', 'p1', { playerId: 'p1', status: 'yes', reason: '', by: 'player' }));
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(words()).toContain('1 zugesagt');
    });
    expect(words()).toContain('0 abgesagt');
    expect(words()).toContain('1 offen');
    expect(words()).toContain('Nächstes Spiel · in 4 Tagen');
    expect(words()).toContain('Sa., 16.01. · 11:00 Uhr');
    expect(words()).toContain('gegen SV Nord · Kunstrasen');
    expect([action().textContent?.trim(), action().getAttribute('href')]).toEqual(['Zu- und Absagen ansehen', '/events/h']);
  });

  it('am Tag: Training in den Live-Modus (mit Weg zum Termin), Spiel zur Anwesenheit', async () => {
    at('12:00');
    const training = await hero({});
    expect([training.action().textContent?.trim(), training.action().getAttribute('href')]).toEqual(['Live-Modus starten', '/events/h/live']);
    expect(training.el.querySelector('.next-details')?.getAttribute('href')).toBe('/events/h');
    TestBed.resetTestingModule();
    const match = await hero({ type: 'Spiel', matchDuration: 70 });
    expect([match.action().textContent?.trim(), match.action().getAttribute('href')]).toEqual(['Anwesenheit eintragen', '/events/h']);
  });

  it('danach: Bewerten mit Zahl der offenen; ein Tipp öffnet den Bereich „Bewertung“', async () => {
    at('20:00');
    const { action, words } = await hero({}, (fb) => fb.ratings.ratings.set('h', new Map([['p1', { attendance: 'present', effort: 2, technique: 2, tactics: 2, comprehension: 2, playerId: 'p1' }]])));
    expect(action().textContent?.trim()).toBe('Bewerten (1 offen)');
    expect(words()).toContain('1 bewertet');
    vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
    action().click();
    expect(TestBed.inject(EventAreaMemory).recall('h')).toBe('rating');
  });

  it('wechselt um Mitternacht in Berlin von allein', async () => {
    at('23:59');
    const { fixture, action } = await hero({ date: '2027-01-13' });
    expect(action().textContent?.trim()).toBe('Zu- und Absagen ansehen');
    expect(root(fixture).querySelector('.date')?.textContent).toBe('Dienstag, 12. Januar');
    vi.setSystemTime(new Date('2027-01-12T23:00:00Z'));
    document.dispatchEvent(new Event('visibilitychange'));
    fixture.detectChanges();
    expect(action().textContent?.trim()).toBe('Live-Modus starten');
    expect(root(fixture).querySelector('.date')?.textContent).toBe('Mittwoch, 13. Januar');
  });

  it('kein Termin: kompakt mit „Termin anlegen“; in einer Pause steht sie dabei und nur einmal', async () => {
    at('12:00');
    const { fixture, el, action, words } = await hero(null);
    expect(words()).toContain('Kein Termin geplant');
    expect(action().getAttribute('href')).toBe('/events?neu=1');
    expect(el.querySelector('tk-coach-backdrop')?.getAttribute('data-size')).toBe('compact');
    fixture.firebase.planning.breaksDoc = { breaks: { b1: { name: 'Winterpause', startDate: '2027-01-02', endDate: '2027-01-20' } } };
    fixture.firebase.planning.emitBreaks();
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(words()).toContain('Winterpause bis 20.01.');
    });
    expect(root(fixture).querySelector('[data-testid="break-notice"]')).toBeNull();
  });

  it('Pause: der erste Termin danach steht nur klein in der Karte', async () => {
    at('12:00');
    const { fixture, el, words } = await hero({ date: '2027-01-25' });
    fixture.firebase.planning.breaksDoc = { breaks: { b1: { name: 'Winterpause', startDate: '2027-01-02', endDate: '2027-01-20' } } };
    fixture.firebase.planning.emitBreaks();
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(words()).toContain('Winterpause bis 20.01.');
    });
    expect(words()).toContain('Passspiel');
    expect(el.querySelector('tk-coach-backdrop')?.getAttribute('data-size')).toBe('compact');
    expect(el.querySelector('tk-status-bar')).toBeNull();
  });

  it('Termine nicht geladen: Fehler mit „Erneut versuchen“ statt „Kein Termin geplant“', async () => {
    at('12:00');
    const fixture = await renderHome();
    await ready(fixture);
    const events = TestBed.inject(EventsService);
    events.error.set('Keine Verbindung.');
    events.load.set('error');
    fixture.detectChanges();
    const el = root(fixture).querySelector('app-home-next')!;
    expect(el.textContent).toContain('Keine Verbindung.');
    expect(el.textContent).not.toContain('Kein Termin geplant');
    expect(el.querySelector('button')?.textContent).toContain('Erneut versuchen');
  });
});

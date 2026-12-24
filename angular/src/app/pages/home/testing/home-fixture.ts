import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { SessionService } from '../../../core/auth/session.service';
import { todayIso } from '../../../core/shared/dates';
import { LayoutService } from '../../../core/shell/layout.service';
import { FakeFirebase, provideFakeFirebase } from '../../../core/testing/fake-firebase';
import { Home } from '../home';

/** Gemeinsamer Aufbau der Tests zur Seite „Heute“: zwei Spieler, ein vergangenes und ein kommendes Spiel. */
export const isMobile = signal(false);
export const day = (offset: number) => {
  const date = new Date();
  date.setDate(date.getDate() + offset);
  return todayIso(date);
};
interface Fixture { nativeElement: unknown; detectChanges: () => void }
export const root = (fixture: { nativeElement: unknown }) => fixture.nativeElement as HTMLElement;
export const text = (fixture: { nativeElement: unknown }) => root(fixture).textContent?.replace(/\s+/g, ' ') ?? '';
export const ready = (fixture: Fixture) =>
  vi.waitFor(() => {
    fixture.detectChanges();
    expect(root(fixture).querySelector('.others .figures')).not.toBeNull();
  });

export async function renderHome(role: 'trainer' | 'player' = 'trainer', mobile = false, lineup: Record<string, unknown> | null = null, mutate?: (firebase: FakeFirebase) => void) {
  isMobile.set(mobile);
  const firebase = new FakeFirebase();
  firebase.lineup.lineup = lineup;
  firebase.players.players.set('p1', { name: 'Ali Adler', positions: ['ST'], number: 9, birthdate: '2012-05-05', status: 'Fit' });
  firebase.players.players.set('p2', { name: '<b>Ben</b>', positions: ['IV'], number: 4, birthdate: '2012-06-06', status: 'Verletzt' });
  firebase.events.events.set('e1', { type: 'Spiel', title: 'Heimspiel', date: day(-3), goalsFor: 3, goalsAgainst: 1, matchDuration: 70 });
  firebase.events.events.set('e2', { type: 'Spiel', title: '<img src=x onerror=alert(1)>', date: day(4), opponent: 'SV Nord', location: 'Kunstrasen' });
  firebase.ratings.ratings.set('e1', new Map([['p1', { attendance: 'present', effort: 2, technique: 2, tactics: 2, comprehension: 2, playerId: 'p1' }]]));
  mutate?.(firebase);
  TestBed.configureTestingModule({
    providers: [provideRouter([]), ...provideFakeFirebase(firebase), { provide: LayoutService, useValue: { isMobile } }],
  });
  TestBed.inject(SessionService).role.set(role);
  const fixture = TestBed.createComponent(Home);
  await fixture.whenStable();
  return Object.assign(fixture, { firebase });
}

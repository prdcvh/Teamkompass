import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { LayoutService } from '../../../core/shell/layout.service';
import { SessionService } from '../../../core/auth/session.service';
import { FakeFirebase, provideFakeFirebase } from '../../../core/testing/fake-firebase';
import { Squad } from '../squad';
import { CurrentTeam } from '../../../core/team/current-team.service';

/** Test-Aufbau der Kaderseite: drei Spieler, einer davon verletzt. */

/** Datenbank-Attrappe des letzten `render()`. */
export let firebase: FakeFirebase;
export const isMobile = signal(false);

export async function render(role: 'trainer' | 'physio' = 'trainer', mobile = false, team = 'U14') {
  isMobile.set(mobile);
  firebase = new FakeFirebase();
  firebase.players.players.set('p1', { name: 'Jonas Keller', positions: ['TW'], number: 1, birthdate: '2012-05-05', status: 'Fit', consentStatus: 'pending' });
  firebase.players.players.set('p2', { name: 'Elias Wagner', positions: ['RV'], number: 2, birthdate: '2012-06-06', status: 'Fit', consentStatus: 'pending' });
  firebase.players.players.set('p3', { name: 'Jan Braun', positions: ['RA'], number: 17, birthdate: '2013-01-01', status: 'Verletzt', consentStatus: 'pending' });
  TestBed.configureTestingModule({
    providers: [provideRouter([]), ...provideFakeFirebase(firebase), { provide: LayoutService, useValue: { isMobile } }],
  });
  TestBed.inject(CurrentTeam).id.set(team);
  TestBed.inject(SessionService).role.set(role);
  const fixture = TestBed.createComponent(Squad);
  await fixture.whenStable();
  await vi.waitFor(() => {
    fixture.detectChanges();
    expect(root(fixture).querySelector('tk-hero')).not.toBeNull();
  });
  return fixture;
}

export const root = (fixture: { nativeElement: unknown }) => fixture.nativeElement as HTMLElement;
export const q = <T extends Element>(fixture: { nativeElement: unknown }, selector: string) => root(fixture).querySelector<T>(selector);
export const qa = <T extends Element>(fixture: { nativeElement: unknown }, selector: string) => [...root(fixture).querySelectorAll<T>(selector)];
export const type = (input: HTMLInputElement | HTMLSelectElement, value: string, event = 'input') => {
  input.value = value;
  input.dispatchEvent(new Event(event));
};
export const rowAction = (fixture: { nativeElement: unknown }, row: number, label: string) => [...qa(fixture, 'tk-swipe-row')[row].querySelectorAll<HTMLButtonElement>('.swipe-actions button')].find((b) => text(b) === label)!;
export const choice = (fixture: { nativeElement: unknown }, label: string) => qa<HTMLButtonElement>(fixture, 'tk-squad-filter tk-filter-chips button').find((b) => text(b) === label)!;
export const text = (element: Element | null | undefined) => element?.textContent?.replace(/\s+/g, ' ').trim() ?? '';

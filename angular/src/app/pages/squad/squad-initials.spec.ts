import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { SessionService } from '../../core/auth/session.service';
import { LayoutService } from '../../core/shell/layout.service';
import { CurrentTeam } from '../../core/team/current-team.service';
import { FakeFirebase, provideFakeFirebase } from '../../core/testing/fake-firebase';
import { Squad } from './squad';

/** SCRUM-488: Platzhalter mit Kürzel in der Kaderliste (Tabelle und Handy-Karten). */
describe('Squad: Spieler-Platzhalter', () => {
  async function render(mobile: boolean): Promise<HTMLElement> {
    const firebase = new FakeFirebase();
    firebase.players.players.set('p1', { name: 'Jonas Keller', positions: ['TW'], number: 1, birthdate: '2012-05-05', status: 'Fit', consentStatus: 'pending' });
    firebase.players.players.set('p2', { name: 'Jan van der Berg', positions: ['RA'], number: 17, birthdate: '2013-01-01', status: 'Fit', consentStatus: 'pending' });
    TestBed.configureTestingModule({
      providers: [provideRouter([]), ...provideFakeFirebase(firebase), { provide: LayoutService, useValue: { isMobile: signal(mobile) } }],
    });
    TestBed.inject(CurrentTeam).id.set('U14');
    TestBed.inject(SessionService).role.set('trainer');
    const fixture = TestBed.createComponent(Squad);
    const root = fixture.nativeElement as HTMLElement;
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(root.querySelector('tk-player-initials')).not.toBeNull();
    });
    return root;
  }

  const texts = (root: HTMLElement, selector: string) => [...root.querySelectorAll(selector)].map((el) => el.textContent?.trim());

  it('steht in der Tabelle dekorativ vor dem Namen, außerhalb des Links', async () => {
    const root = await render(false);
    expect(texts(root, 'tbody tr tk-player-initials[aria-hidden="true"]').sort()).toEqual(['JaBer', 'JoKel']);
    expect(root.querySelectorAll('a.name-link tk-player-initials')).toHaveLength(0);
    expect(texts(root, 'tbody a.name-link').sort()).toEqual(['1 · Jonas Keller', '17 · Jan van der Berg']);
  });

  it('zeigt am Handy in jeder Karte Kürzel und Rückennummer', async () => {
    const root = await render(true);
    expect(texts(root, '.cards .badge-col tk-player-initials').sort()).toEqual(['JaBer', 'JoKel']);
    expect(texts(root, '.cards .badge-col .number').sort()).toEqual(['1', '17']);
  });
});

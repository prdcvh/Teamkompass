import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, Router, convertToParamMap, provideRouter } from '@angular/router';
import { of } from 'rxjs';
import { SessionService } from '../../core/auth/session.service';
import { LayoutService } from '../../core/shell/layout.service';
import { FakeFirebase, provideFakeFirebase } from '../../core/testing/fake-firebase';
import { EventRating } from './event-rating';

@Component({ template: '' })
class EventList {}

describe('Hinweis bei unterbrochenem Löschen (SCRUM-513)', () => {
  let firebase: FakeFirebase;

  async function render(role: 'trainer' | 'physio' = 'trainer') {
    firebase = new FakeFirebase();
    firebase.events.events.set('e1', { type: 'Training', title: 'Training Mo', date: '2026-10-05', deleting: 'lauf' });
    firebase.players.players.set('p1', { name: 'Jonas Keller', positions: ['TW'], number: 1, birthdate: '2012-05-05', status: 'Fit' });
    TestBed.configureTestingModule({
      providers: [
        provideRouter([{ path: 'events', component: EventList }]),
        ...provideFakeFirebase(firebase),
        { provide: LayoutService, useValue: { isMobile: signal(false) } },
        { provide: ActivatedRoute, useValue: { paramMap: of(convertToParamMap({ id: 'e1' })) } },
      ],
    });
    TestBed.inject(SessionService).role.set(role);
    const fixture = TestBed.createComponent(EventRating);
    const element = fixture.nativeElement as HTMLElement;
    const settle = async (check: () => void) => vi.waitFor(() => (fixture.detectChanges(), check()));
    await settle(() => expect(element.querySelector('[data-testid="deleting-notice"]')).not.toBeNull());
    const button = (text: string) => [...element.querySelectorAll('button')].find((entry) => entry.textContent?.includes(text));
    return { element, settle, button };
  }

  it('sperrt die Bewertung und lässt den Trainer den Termin behalten', async () => {
    const { element, settle, button } = await render();
    expect(element.querySelector('.toolbar')).toBeNull();
    button('Termin behalten')!.click();
    await settle(() => expect(element.querySelector('.toolbar')).not.toBeNull());
    expect(firebase.calls).toContain('keepEvent:e1');
  });

  it('meldet, wenn das Freigeben nicht klappt', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const { element, settle, button } = await render();
    firebase.events.keepEventError = { code: 'unavailable' };
    button('Termin behalten')!.click();
    await settle(() => expect(element.querySelector('[role="alert"]')?.textContent).toContain('nicht geklappt'));
  });

  it('setzt das Löschen über dieselbe Rückfrage fort', async () => {
    const { settle, button } = await render();
    button('Löschen fortsetzen')!.click();
    await settle(() => expect(button('Endgültig löschen')).toBeDefined());
    button('Endgültig löschen')!.click();
    await settle(() => expect(firebase.events.events.has('e1')).toBe(false));
    // Danach geht es zurück zur Eventliste.
    await settle(() => expect(TestBed.inject(Router).url).toBe('/events'));
  });

  it('zeigt anderen Rollen nur den Hinweis', async () => {
    const { button } = await render('physio');
    expect(button('Termin behalten')).toBeUndefined();
    expect(button('Löschen fortsetzen')).toBeUndefined();
  });
});

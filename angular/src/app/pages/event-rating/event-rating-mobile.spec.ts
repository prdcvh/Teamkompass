import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap } from '@angular/router';
import { BehaviorSubject } from 'rxjs';
import { SessionService } from '../../core/auth/session.service';
import { LayoutService } from '../../core/shell/layout.service';
import { FakeFirebase, provideFakeFirebase } from '../../core/testing/fake-firebase';
import { EventRating } from './event-rating';

/** Kompakte Einzelkarte am Handy (SCRUM-425): sieben Schaltflächen je Kriterium, schneller Spielerwechsel. */
describe('Spielerbewertung am Handy (SCRUM-425)', () => {
  let firebase: FakeFirebase;

  async function render() {
    firebase = new FakeFirebase();
    firebase.events.events.set('e1', { type: 'Training', title: 'Training Montag', date: '2026-10-05', intensity: 2 });
    firebase.players.players.set('p1', { name: 'Jonas Keller', positions: ['TW'], number: 1, birthdate: '2012-05-05', status: 'Fit' });
    firebase.players.players.set('p2', { name: 'Elias Wagner', positions: ['RV'], number: 2, birthdate: '2012-06-06', status: 'Fit' });
    firebase.ratings.ratings.set('e1', new Map([['p1', { attendance: 'present', effort: 1, technique: 2, tactics: 3, comprehension: 4, grade: 2.3, playerId: 'p1' }]]));
    TestBed.configureTestingModule({
      providers: [
        ...provideFakeFirebase(firebase),
        { provide: LayoutService, useValue: { isMobile: signal(true) } },
        { provide: ActivatedRoute, useValue: { paramMap: new BehaviorSubject(convertToParamMap({ id: 'e1' })) } },
      ],
    });
    TestBed.inject(SessionService).role.set('trainer');
    const fixture = TestBed.createComponent(EventRating);
    await fixture.whenStable();
    const root = fixture.nativeElement as HTMLElement;
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(root.querySelector('.rating-card')).not.toBeNull();
    });
    return { fixture, root };
  }

  const text = (element: Element | null | undefined) => element?.textContent?.replace(/\s+/g, ' ').trim() ?? '';

  it('bietet je Kriterium „–“ und alle sechs Stufen als ausgeschriebene Schaltflächen', async () => {
    const { root } = await render();
    const groups = [...root.querySelectorAll('.rating-card [role="group"]')];
    expect(groups).toHaveLength(4);
    for (const group of groups) {
      const buttons = [...group.querySelectorAll('button')];
      expect(buttons.map(text)).toEqual(['–', 'sehr gut', 'gut', 'befriedigend', 'ausreichend', 'mangelhaft', 'ungenügend']);
      expect(buttons[0].classList.contains('none')).toBe(true);
    }
  });

  // Dieselben DOM-Elemente zeigen nacheinander verschiedene Spieler – nichts darf beim Nächsten landen.
  it('behält beim schnellen Spielerwechsel jede Auswahl beim richtigen Spieler', async () => {
    const { fixture, root } = await render();
    const click = (selector: string, index = 0) => {
      root.querySelectorAll<HTMLButtonElement>(selector)[index].click();
      fixture.detectChanges();
    };
    const tap = (label: string) => click(`button[aria-label="${label}"]`);
    const back = () => click('.stepper-nav button', 0);
    const forward = () => click('.stepper-nav button', 1);
    const pressed = (field: string) => [...root.querySelectorAll(`[aria-label^="${field}:"] .chip[aria-pressed="true"]`)].map(text);

    tap('Einsatz sehr gut, Note 1');
    forward(); // Elias, noch ohne Bewertung: „–“ gewählt, nichts von Jonas übernommen.
    expect(pressed('Einsatz')).toEqual(['–']);
    tap('Einsatz mangelhaft, Note 5');
    tap('Fehlerquote ausreichend, Note 4');
    back();
    expect(text(root.querySelector('.card-head'))).toContain('Jonas Keller');
    expect(pressed('Einsatz')).toEqual(['sehr gut']);
    expect(pressed('Fehlerquote')).toEqual(['gut']);
    forward();
    expect(pressed('Einsatz')).toEqual(['mangelhaft']);
    expect(pressed('Fehlerquote')).toEqual(['ausreichend']);

    await vi.waitFor(() => {
      expect(firebase.ratings.ratings.get('e1')?.get('p1')).toMatchObject({ effort: 1, technique: 2, tactics: 3, comprehension: 4 });
      expect(firebase.ratings.ratings.get('e1')?.get('p2')).toMatchObject({ effort: 5, technique: 4 });
    });
  });
});

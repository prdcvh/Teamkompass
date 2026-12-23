import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap } from '@angular/router';
import { BehaviorSubject } from 'rxjs';
import { SessionService } from '../../core/auth/session.service';
import { LayoutService } from '../../core/shell/layout.service';
import { FakeFirebase, provideFakeFirebase } from '../../core/testing/fake-firebase';
import { EventRating } from './event-rating';

describe('EventRating: tatsächliche Trainingsminuten (SCRUM-271)', () => {
  const isMobile = signal(false);
  const text = (element: Element | null | undefined) => element?.textContent?.replace(/\s+/g, ' ').trim() ?? '';

  /** Training (Dauer `duration`, ohne = nicht eingetragen); Spieler 1 „Teilweise“ mit 70 eingetragenen Minuten. */
  async function render(options: { mobile?: boolean; duration?: number } = {}) {
    const { mobile = false, duration } = options;
    isMobile.set(mobile);
    const firebase = new FakeFirebase();
    firebase.events.events.set('e1', { type: 'Training', title: 'Training Montag', date: '2026-10-05', intensity: 2, ...(duration ? { durationMinutes: duration } : {}) });
    firebase.players.players.set('p1', { name: 'Jonas Keller', positions: ['TW'], number: 1, birthdate: '2012-05-05', status: 'Fit' });
    firebase.ratings.ratings.set('e1', new Map([['p1', { attendance: 'limited', minutes: 70, goals: '', assists: '', note: '', playerId: 'p1' }]]));
    TestBed.configureTestingModule({
      providers: [
        ...provideFakeFirebase(firebase),
        { provide: LayoutService, useValue: { isMobile } },
        { provide: ActivatedRoute, useValue: { paramMap: new BehaviorSubject(convertToParamMap({ id: 'e1' })) } },
      ],
    });
    TestBed.inject(SessionService).role.set('trainer');
    const fixture = TestBed.createComponent(EventRating);
    await fixture.whenStable();
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(fixture.nativeElement.querySelector('.toolbar, .notice, .empty')).not.toBeNull();
    });
    const root = fixture.nativeElement as HTMLElement;
    if (!mobile) root.querySelectorAll<HTMLButtonElement>('.columns button')[1].click();
    fixture.detectChanges();
    const enter = (field: HTMLInputElement, value: string) => {
      field.value = value;
      field.dispatchEvent(new Event('change'));
      fixture.detectChanges();
    };
    return { firebase, root, enter };
  }

  it('Matrix: Minutenspalte beim Training; gespeichert wird der eingetragene Wert, ein Wert über der Dauer nicht', async () => {
    const { firebase, root, enter } = await render({ duration: 90 }); // Spalten „Minuten & Punkte“ gewählt (SCRUM-480)
    expect([...root.querySelectorAll('th')].map(text)).toContain('Min.');
    const input = root.querySelector<HTMLInputElement>('input[aria-label="Trainingsminuten: Jonas Keller"]')!;
    expect(input.value).toBe('70');
    expect(input.max).toBe('90');
    enter(input, '25');
    await vi.waitFor(() => expect(firebase.ratings.ratings.get('e1')?.get('p1')).toMatchObject({ minutes: 25 }));
    enter(input, '250');
    expect(input.value).toBe('25'); // zurückgesetzt, nichts gespeichert
    expect(firebase.ratings.ratings.get('e1')?.get('p1')).toMatchObject({ minutes: 25 });
    enter(input, '');
    await vi.waitFor(() => expect(firebase.ratings.ratings.get('e1')?.get('p1')).toMatchObject({ minutes: '' }));
  });

  it('Handy: Minutenfeld beim Training; ohne eingetragene Dauer gilt die größtmögliche (300) als Obergrenze', async () => {
    const { root } = await render({ mobile: true });
    expect([...root.querySelectorAll('.numbers .label')].map(text)).toEqual(['Minuten']);
    const input = root.querySelector<HTMLInputElement>('.numbers input')!;
    expect(input.max).toBe('300');
    expect(input.title).toContain('geschätzt');
  });
});

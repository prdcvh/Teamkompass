import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { duplicatesOf } from '../../core/analysis/counted-sessions';
import { SessionService } from '../../core/auth/session.service';
import { eventFromDoc } from '../../core/events/event';
import { EventsService } from '../../core/events/events.service';
import { RatingsService } from '../../core/ratings/ratings.service';
import { todayIso } from '../../core/shared/dates';
import { LayoutService } from '../../core/shell/layout.service';
import { FakeFirebase, provideFakeFirebase } from '../../core/testing/fake-firebase';
import { EventDeleteDialog } from './event-delete-dialog';

/** Rückfrage beim Löschen mit und ohne Doppeleintrag (SCRUM-544). */
describe('Termin löschen: Warnung bei Doppeleintrag (SCRUM-544)', () => {
  const data = (title: string, extra: Record<string, unknown> = {}) => ({ type: 'Training', title, date: todayIso(), startTime: '17:30', durationMinutes: 90, intensity: 2, ...extra });

  async function render(entries: Record<string, Record<string, unknown>>, ratedId?: string) {
    const firebase = new FakeFirebase();
    for (const [id, doc] of Object.entries(entries)) firebase.events.events.set(id, doc);
    if (ratedId) firebase.ratings.ratings.set(ratedId, new Map([['p1', { attendance: 'present' }]]));
    TestBed.configureTestingModule({
      providers: [provideRouter([]), ...provideFakeFirebase(firebase), { provide: LayoutService, useValue: { isMobile: signal(false) } }],
    });
    TestBed.inject(SessionService).role.set('trainer');
    const events = await TestBed.inject(EventsService).whenLoaded();
    if (ratedId) {
      const ratings = TestBed.inject(RatingsService);
      ratings.start(ratedId);
      await vi.waitFor(() => expect(ratings.load()).toBe('ready'));
    }
    const fixture = TestBed.createComponent(EventDeleteDialog);
    fixture.componentRef.setInput('event', events.find((event) => event.id === 'e1'));
    await fixture.whenStable();
    fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;
    return { text: root.textContent!.replace(/\s+/g, ' '), hint: root.querySelector('[data-testid="delete-duplicate"]')?.textContent?.replace(/\s+/g, ' ').trim() ?? null };
  }

  it('nennt ohne Doppeleintrag alle Datenarten und warnt nicht', async () => {
    const { text, hint } = await render({ e1: data('Training A'), e2: data('Später', { startTime: '19:00' }) });
    expect(text).toContain('Anwesenheit, Bewertungen, internen Notizen, Zu-/Absagen und eigenen Angaben der Spieler (Anstrengung, Befinden) gelöscht.');
    expect(hint).toBeNull();
  });

  it('weist auf den zweiten Eintrag hin und behauptet nichts über Bewertungen, wenn sie nicht geladen sind', async () => {
    const { hint } = await render({ e1: data('Training A'), e2: data('Training B') });
    expect(hint).toBe('Zur selben Zeit gibt es noch einen Eintrag („Training B“). Zuerst prüfen, welcher der beiden die Bewertungen enthält. Beim Löschen wird nichts übertragen.');
  });

  it('nennt geladene Bewertungen des geöffneten Eintrags', async () => {
    const { hint } = await render({ e1: data('Training A'), e2: data('Training B') }, 'e1');
    expect(hint).toContain('Dieser Eintrag hat schon Anwesenheit oder Bewertungen.');
  });

  it('nennt geladene Bewertungen des anderen Eintrags', async () => {
    const { hint } = await render({ e1: data('Training A'), e2: data('Training B') }, 'e2');
    expect(hint).toContain('Der Eintrag „Training B“ hat schon Anwesenheit oder Bewertungen.');
  });

  it('nutzt die Doppel-Regel: verschiedene Gegner sind kein Doppeleintrag, ein Spiel ohne Gegner gehört zu beiden', () => {
    const game = (id: string, opponent: string) => eventFromDoc(id, data(id, { type: 'Spiel', opponent }));
    const events = [game('a', 'FC Rot'), game('b', 'SV Blau'), game('n', '')];
    expect(duplicatesOf(events[0], events.slice(0, 2))).toEqual([]);
    expect(duplicatesOf(events[0], events).map((event) => event.id)).toEqual(['n']);
    expect(duplicatesOf(events[2], events).map((event) => event.id)).toEqual(['a', 'b']);
  });
});

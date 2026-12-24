import { TestBed } from '@angular/core/testing';
import { SessionService } from '../../../core/auth/session.service';
import { CurrentTeam } from '../../../core/team/current-team.service';
import type { FakeFirebase } from '../../../core/testing/fake-firebase';
import { Home } from '../home';
import { day, isMobile, renderHome, root } from '../testing/home-fixture';

describe('Heute, „Zu erledigen“ (SCRUM-319)', () => {
  const rows = (fixture: { nativeElement: unknown }) => [...root(fixture).querySelectorAll<HTMLAnchorElement>('app-home-tasks .task')].map((a) => [a.textContent?.replace(/\s+/g, ' ').trim(), a.getAttribute('href')]);
  const tasksReady = (fixture: { detectChanges: () => void; nativeElement: unknown }) =>
    vi.waitFor(() => {
      fixture.detectChanges();
      expect(root(fixture).querySelector('app-home-tasks tk-skeleton')).toBeNull();
    });
  /** Vier Termine der letzten Tage ohne Bewertung ergeben vier Hinweise. */
  const many = (fb: FakeFirebase) => {
    for (const offset of [-2, -4, -5]) fb.events.events.set(`o${offset}`, { type: 'Training', title: `Training ${offset}`, date: day(offset) });
  };

  it('zeigt höchstens drei Aufgaben (Handy zwei), die Zahl nennt alle; jede Zeile führt direkt ans Ziel', async () => {
    const fixture = await renderHome('trainer', false, null, many);
    await tasksReady(fixture);
    expect(rows(fixture)).toHaveLength(3);
    expect(rows(fixture)[0][0]).toMatch(/^Offene Bewertungen /);
    expect(rows(fixture)[0][1]).toMatch(/^\/events\/(o-|e1)/);
    const all = root(fixture).querySelector('app-home-tasks .all')!;
    expect([all.textContent?.replace(/\s+/g, ' ').trim(), all.getAttribute('href')]).toEqual(['Alle 4 Aufgaben anzeigen', '/aufgaben']);
    isMobile.set(true);
    fixture.detectChanges();
    expect(rows(fixture)).toHaveLength(2);
  });

  it('ohne Aufgaben ein Satz; vor dem Laden wird nichts behauptet', async () => {
    const fixture = await renderHome('trainer', false, null, (fb) => {
      fb.events.events.clear();
      fb.players.players.clear();
    });
    await tasksReady(fixture);
    expect(rows(fixture)).toEqual([]);
    expect(root(fixture).querySelector('.tasks-card')?.textContent).toContain('Gerade keine Aufgaben');
  });

  it('anderes Team: die Aufgaben wechseln mit', async () => {
    const fixture = await renderHome('trainer', false, null, many);
    await tasksReady(fixture);
    expect(rows(fixture)).toHaveLength(3);
    const session = TestBed.inject(SessionService);
    session.role.set(null);
    await fixture.whenStable();
    fixture.firebase.events.events.clear();
    fixture.firebase.events.events.set('neu', { type: 'Training', title: 'Anderes Team', date: day(-1) });
    TestBed.inject(CurrentTeam).id.set('U99');
    session.role.set('trainer');
    const other = TestBed.createComponent(Home);
    await tasksReady(other);
    expect(rows(other).map(([, href]) => href)).toEqual(['/events/neu']);
  });
});

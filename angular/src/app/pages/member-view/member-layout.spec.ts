import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import type { Role } from '../../core/auth/role';
import { SessionService } from '../../core/auth/session.service';
import { eventFromDoc } from '../../core/events/event';
import { playerFromDoc } from '../../core/player/player';
import { ratingFromDoc } from '../../core/ratings/rating';
import { buildScoutProfiles } from '../../core/scout/scout-profile';
import { LayoutService } from '../../core/shell/layout.service';
import { FakeFirebase, provideFakeFirebase } from '../../core/testing/fake-firebase';
import { MemberView } from './member-view';
import { ANY_ROUTE, openAllTabs } from './testing/member-tabs';

/** Aufgeräumte Spieleransicht (SCRUM-403), seit SCRUM-328 auf fünf Tabs verteilt; Medizin und Scout behalten ihre eine Seite. */
async function render(role: Role) {
  const firebase = new FakeFirebase();
  firebase.players.players.set('p1', { name: 'Jonas Keller', positions: ['TW'], number: 1, birthdate: '2012-05-05', status: 'Fit', consentStatus: 'granted' });
  firebase.events.events.set('e1', { type: 'Spiel', title: 'Heimspiel', date: '2026-09-08', goalsFor: 3, goalsAgainst: 1 });
  firebase.events.events.set('n1', { type: 'Training', title: 'Kommt noch', date: '2999-01-01' });
  firebase.ratings.ratings.set('e1', new Map([['p1', { attendance: 'present', effort: 2, technique: 2, tactics: 2, comprehension: 2, playerId: 'p1' }]]));
  firebase.records.playerRecords.set('p1/developmentPlans', new Map([['dp1', { focus: 'Orientierung', goal: 'Blick heben', status: 'In Arbeit', createdAt: '2026-09-01', selfReflection: '', coachReview: '' }]]));
  firebase.records.playerRecords.set('p1/absences', new Map([['ab1', { kind: 'absence', label: 'Schule', from: '2026-09-01', to: '2026-09-02', playerId: 'p1' }]]));
  if (role === 'player' || role === 'parent') firebase.players.readablePlayerDocs = new Set(['p1']);
  if (role === 'scout') {
    const players = [...firebase.players.players].map(([id, data]) => playerFromDoc(id, data));
    const events = [...firebase.events.events].map(([id, data]) => eventFromDoc(id, data));
    const ratings = new Map([...firebase.ratings.ratings].map(([eventId, byPlayer]) => [eventId, new Map([...byPlayer].map(([playerId, data]) => [playerId, ratingFromDoc(data)]))]));
    for (const [id, doc] of buildScoutProfiles(players, events, ratings)) firebase.scout.profiles.set(id, JSON.parse(JSON.stringify(doc)) as Record<string, unknown>);
  }
  TestBed.configureTestingModule({
    providers: [provideRouter(ANY_ROUTE), ...provideFakeFirebase(firebase), { provide: LayoutService, useValue: { isMobile: signal(true) } }],
  });
  const session = TestBed.inject(SessionService);
  session.role.set(role);
  session.playerId.set(role === 'player' || role === 'parent' ? 'p1' : null);
  const fixture = TestBed.createComponent(MemberView);
  const root = fixture.nativeElement as HTMLElement;
  await fixture.whenStable();
  const settled = (check: () => void) =>
    vi.waitFor(() => {
      TestBed.tick();
      fixture.detectChanges();
      check();
    });
  await settled(() => expect(root.querySelector('tk-member-next, .header')).not.toBeNull());
  return { root, settled };
}

const groupIds = (root: HTMLElement) => [...root.querySelectorAll<HTMLElement>('section.group')].map((group) => group.dataset['group']);
const group = (root: HTMLElement, name: string) => root.querySelector<HTMLElement>(`section.group[data-group="${name}"]`);
/** Text ohne weiche Trennstellen (SCRUM-560). */
const textOf = (element: Element | null | undefined) => element?.textContent?.replaceAll('\u00ad', '').replace(/\s+/g, ' ').trim() ?? '';
/** `a` steht im Dokument vor `b`. */
const before = (a: Element | null, b: Element | null) => !!a && !!b && (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0;

describe('Spieleransicht aufgeräumt (SCRUM-403)', () => {
  it.each(['player', 'parent'] as const)('%s: jeder Inhalt steht in seinem Tab und nur dort (SCRUM-328)', async (role) => {
    const { root, settled } = await render(role);
    await openAllTabs();
    await settled(() => expect(textOf(root)).toContain('Orientierung'));
    const tab = (name: string) => root.querySelector<HTMLElement>(`[data-tab="${name}"]`)!;
    const only = (name: string, selector: string, count = 1) => {
      expect(root.querySelectorAll(selector), selector).toHaveLength(count);
      expect(tab(name).querySelectorAll(selector), `${name}: ${selector}`).toHaveLength(count);
    };
    // Heute: der nächste Termin und die Selbstauskunft. Die ganze Terminliste steht unter „Termine“.
    expect(tab('heute').querySelectorAll('tk-rsvp-panel')).toHaveLength(1);
    // Heute beginnt mit der großen Terminkarte, darunter steht nur, was zu tun ist (SCRUM-558).
    expect(tab('heute').firstElementChild!.tagName).toBe('TK-MEMBER-NEXT');
    expect(before(tab('heute').querySelector('tk-hero'), tab('heute').querySelector('tk-rsvp-panel'))).toBe(true);
    expect(before(tab('heute'), root.querySelector('tk-member-hints'))).toBe(true);
    only('heute', 'tk-self-report-panel');
    only('ich', 'tk-member-load-card');
    expect(tab('termine').querySelectorAll('tk-rsvp-panel')).toHaveLength(1);
    expect(textOf(tab('termine').querySelector('tk-rsvp-panel h2'))).toBe('Nächste Termine');
    only('termine', '[data-testid="history-toggle"]');
    only('termine', 'tk-extra-sessions-card');
    only('wissen', 'tk-learning-panel');
    only('wissen', 'tk-puzzle-panel');
    expect(root.querySelectorAll('tk-member-ranking')).toHaveLength(1);
    expect(tab('rangliste').tagName).toBe('TK-MEMBER-RANKING');
    // Ich: Profilkopf und Kennzahlen offen, alles Weitere eine Zeile zum Aufklappen, gruppiert statt je einer Karte.
    const me = tab('ich');
    expect(me.firstElementChild!.tagName).toBe('TK-MEMBER-HERO');
    expect(textOf(me.querySelector('tk-member-hero'))).toMatch(/Rückennummer #1.*Fit.*Jonas Keller.*TW · \d+ Jahre.*Geboren am 05\.05\.2012/);
    expect([...me.children].filter((element) => element.tagName === 'TK-CARD')).toEqual([]);
    expect([...me.querySelectorAll('tk-list-group > .heading')].map(textOf)).toEqual(['Leistung', 'Entwicklung', 'Belastung und Gesundheit']);
    expect(before(me.querySelector('tk-member-hero'), me.querySelector('[data-testid="figures"]'))).toBe(true);
    const folds = [...me.querySelectorAll<HTMLElement>('.folds > .rows > tk-disclosure')].map((fold) => [textOf(fold.querySelector('.toggle .head')), fold.querySelector('.toggle')?.getAttribute('aria-expanded')]);
    expect(folds).toEqual([
      ['Verfügbarkeit', 'false'],
      ['Förderpläne 1', 'false'],
      ...(role === 'player' ? [['So sehe ich mich', 'false']] : []),
      [role === 'player' ? 'Deine Belastung' : 'Belastung', 'false'],
      [role === 'player' ? 'Deine Angaben nach den Terminen' : 'Angaben nach den Terminen', 'false'],
      ['Abwesenheiten und Messwerte', 'false'],
    ]);
    // Nichts geht verloren: Abwesenheit und Messwerte stehen im eingeklappten Teil, getrennt von den Förderplänen.
    const health = me.querySelector('[data-testid="fold-health"]')!;
    await settled(() => expect(textOf(health)).toContain('Schule'));
    expect(textOf(health)).toContain('Messwerte');
    expect(textOf(health)).not.toContain('Förderpläne');
    expect(root.querySelectorAll('#absences-title')).toHaveLength(1);
    expect(root.querySelectorAll('#plans-title')).toHaveLength(1);
    // Zugang und Abmelden gehören zu „Ich“, die Serien bleiben als Flamme in der Kopfzeile (SCRUM-556).
    expect(textOf(root.querySelector('tk-member-access a[href="/abmelden"]'))).toBe('Abmelden');
    expect(root.querySelectorAll('a[href="/abmelden"]')).toHaveLength(1);
    expect(root.querySelectorAll('tk-streak-panel')).toHaveLength(1);
    expect(root.querySelector('.head-tools > tk-streak-panel .flame')).not.toBeNull();
    // Keine Kennung doppelt, obwohl zwei Terminlisten da sind: sonst zeigt ein Vorlesegerät den falschen Titel an.
    const ids = [...root.querySelectorAll('[id]')].map((element) => element.id);
    expect(ids.filter((id, index) => ids.indexOf(id) !== index)).toEqual([]);
  });

  it('die frühere Sprungleiste und ihre Bereiche gibt es nicht mehr', async () => {
    const { root } = await render('player');
    await openAllTabs();
    expect(root.querySelector('[data-testid="jump-nav"]')).toBeNull();
    expect(groupIds(root)).toEqual([]);
  });

  it('Medizin: keine Bereiche und nichts eingeklappt – Abwesenheiten direkt sichtbar', async () => {
    const { root, settled } = await render('physio');
    await settled(() => expect(textOf(root)).toContain('Schule'));
    expect(groupIds(root)).toEqual([]);
    expect(root.querySelector('[data-testid="jump-nav"]')).toBeNull();
    expect(root.querySelector('[data-testid^="fold-"]')).toBeNull();
    expect(root.querySelector('tk-self-report-history')).not.toBeNull();
    expect(root.querySelector('tk-streak-panel')).toBeNull();
    expect(textOf(root)).not.toContain('Förderpläne');
  });

  it('Scout: nur die Entwicklung mit Kennzahlen und Events, ohne Wochen-, Mitmach- und Rückblick-Bereich', async () => {
    const { root, settled } = await render('scout');
    await settled(() => expect(textOf(root)).toContain('Kompetenzprofil'));
    expect(groupIds(root)).toEqual(['entwicklung']);
    const development = group(root, 'entwicklung')!;
    expect(development.querySelector('.group-title')).toBeNull();
    expect(textOf(development)).toContain('Heimspiel');
    expect(before(development.querySelector('.cards'), development.querySelector('.columns'))).toBe(true);
    expect(root.querySelector('[data-testid="jump-nav"]')).toBeNull();
    expect(root.querySelector('tk-profile-extras')).toBeNull();
    expect(root.querySelector('tk-streak-panel')).toBeNull();
  });
});

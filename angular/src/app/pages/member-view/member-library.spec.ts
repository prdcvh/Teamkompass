import { TestBed } from '@angular/core/testing';
import type { Role } from '../../core/auth/role';
import { SessionService } from '../../core/auth/session.service';
import { LearningService } from '../../core/learning/learning.service';
import type { Player } from '../../core/player/player';
import { PuzzleService } from '../../core/puzzles/puzzle.service';
import { addDays, todayIso } from '../../core/shared/dates';
import { FakeFirebase, provideFakeFirebase } from '../../core/testing/fake-firebase';
import { MemberKnowledge } from './member-knowledge';
import { MemberLibrary } from './member-library';

describe('Wissen für Spieler und Eltern (SCRUM-366)', () => {
  let firebase: FakeFirebase;

  const entry = (patch: Record<string, unknown>) => ({
    type: 'link', title: '', url: 'https://example.com/x', description: '', category: '', audience: 'members', releasedOn: addDays(todayIso(), -30), ...patch,
  });

  async function render(role: Role = 'player', seed = true) {
    firebase = new FakeFirebase();
    firebase.knowledge.doc = { knowledge: { intern: { type: 'link', title: 'GEHEIM Trainerplan', url: 'https://example.com/i' } } };
    if (seed) {
      firebase.knowledge.shared.set('a', entry({ title: 'Hallenplan', category: 'Termine', releasedOn: todayIso() }));
      firebase.knowledge.shared.set('b', entry({ title: 'Technik-Video', url: 'https://www.youtube.com/watch?v=1', category: 'Technik' }));
      firebase.knowledge.shared.set('c', entry({ type: 'glossary', title: 'Abseits', url: null, description: 'Regel 11', category: 'Regeln' }));
      // Unbekannte Zielgruppe: liest die Abfrage nie mit.
      firebase.knowledge.shared.set('e', entry({ title: 'Unbekannt', audience: 'parents', category: 'Termine' }));
    }
    TestBed.configureTestingModule({ providers: [...provideFakeFirebase(firebase)] });
    const session = TestBed.inject(SessionService);
    session.role.set(role);
    session.playerId.set('p1');
    const fixture = TestBed.createComponent(MemberLibrary);
    await fixture.whenStable();
    fixture.detectChanges();
    return { fixture, root: fixture.nativeElement as HTMLElement };
  }
  const titles = (root: HTMLElement) => [...root.querySelectorAll('.entries strong')].map((e) => e.textContent?.trim());
  const text = (root: HTMLElement) => root.textContent?.replace(/\s+/g, ' ') ?? '';

  it('Spieler: nur Freigegebenes, neue Links zuerst, „Neu“ nur 14 Tage, Glossar eigens', async () => {
    const { root } = await render('player');
    expect(titles(root)).toEqual(['Hallenplan', 'Technik-Video', 'Abseits']);
    expect(text(root)).not.toContain('GEHEIM');
    expect(text(root)).not.toContain('Unbekannt');
    expect(firebase.calls).toEqual(['watchShared:members']);
    expect([...root.querySelectorAll('tk-chip[data-tone="green"]')]).toHaveLength(1);
    expect(root.querySelector('[data-testid="library-links"] li tk-chip[data-tone="green"]')?.textContent?.trim()).toBe('Neu');
    expect(root.querySelector('[data-testid="library-terms"]')?.textContent).toContain('Regel 11');
    for (const link of root.querySelectorAll<HTMLAnchorElement>('a.link')) {
      expect(link.target).toBe('_blank');
      expect(link.rel).toBe('noopener noreferrer');
      expect(link.getAttribute('href')).toMatch(/^https:\/\//);
    }
  });

  it('zugeklappt mit Anzahl und „neu“, damit der Tab kurz bleibt; offen, wenn sonst nichts im Tab steht', async () => {
    const { fixture, root } = await render('player');
    const toggle = () => root.querySelector<HTMLButtonElement>('tk-disclosure > .toggle')!;
    expect(toggle().textContent?.replace(/\s+/g, ' ').trim()).toBe('Material und Glossar 3 1 neu');
    expect(toggle().getAttribute('aria-expanded')).toBe('false');
    toggle().click();
    await fixture.whenStable();
    expect(toggle().getAttribute('aria-expanded')).toBe('true');
    fixture.componentRef.setInput('alone', true);
    await fixture.whenStable();
    expect(toggle().getAttribute('aria-expanded')).toBe('true');
  });

  it('Eltern-Zugang sieht dasselbe wie der Spieler', async () => {
    const { root } = await render('parent');
    expect(titles(root)).toEqual(['Hallenplan', 'Technik-Video', 'Abseits']);
    expect(firebase.calls).toEqual(['watchShared:members']);
  });

  it('Suche und Kategorie-Filter; „Filter zurücksetzen“ zeigt wieder alles', async () => {
    const { fixture, root } = await render('player');
    const search = root.querySelector<HTMLInputElement>('input[name="library-query"]')!;
    const find = async (value: string) => {
      search.value = value;
      search.dispatchEvent(new Event('input'));
      await fixture.whenStable();
    };
    await find('video');
    expect(titles(root)).toEqual(['Technik-Video']);
    await find('regel 11');
    expect(titles(root)).toEqual(['Abseits']);
    await find('gibtesnicht');
    expect(text(root)).toContain('Kein Eintrag passt.');
    root.querySelector<HTMLButtonElement>('.reset')!.click();
    await fixture.whenStable();
    expect(titles(root)).toHaveLength(3);

    const chip = (name: string) => [...root.querySelectorAll<HTMLButtonElement>('tk-filter-chips button')].find((b) => b.textContent?.trim() === name)!;
    chip('Termine').click();
    await fixture.whenStable();
    expect(titles(root)).toEqual(['Hallenplan']);
    chip('Regeln').click();
    await fixture.whenStable();
    expect(titles(root)).toEqual(['Hallenplan', 'Abseits']);
  });

  it('Zurücknehmen, Ändern und Löschen wirken sofort, auch bei gewählter Kategorie', async () => {
    const { fixture, root } = await render('player');
    [...root.querySelectorAll<HTMLButtonElement>('tk-filter-chips button')].find((b) => b.textContent?.trim() === 'Termine')!.click();
    await fixture.whenStable();
    firebase.knowledge.shared.delete('a');
    firebase.knowledge.shared.set('b', entry({ title: 'Technik-Video neu', category: 'Technik' }));
    firebase.knowledge.emitShared();
    await fixture.whenStable();
    expect(titles(root)).toEqual(['Technik-Video neu', 'Abseits']);
    firebase.knowledge.shared.clear();
    firebase.knowledge.emitShared();
    await fixture.whenStable();
    expect(root.textContent?.trim()).toBe('');
  });

  it('ohne Freigegebenes bleibt der Bereich leer', async () => {
    const { root } = await render('player', false);
    expect(root.textContent?.trim()).toBe('');
  });

  it.each(['trainer', 'physio', 'scout'] as const)('als %s zeigt der Baustein nichts', async (role) => {
    const { root } = await render(role);
    expect(root.textContent?.trim()).toBe('');
  });

  it.each([true, false])('im Tab „Wissen“ auch dann ohne Fehler, wenn Lernpfad und Rätsel schon geladen sind (mit Lernpfad: %s)', async (withPath) => {
    firebase = new FakeFirebase();
    firebase.knowledge.shared.set('a', entry({ title: 'Hallenplan' }));
    if (withPath) firebase.learning.paths.set('lp', { title: 'Erster Kontakt', position: '', ageGroup: '', levels: [{ id: 'l1', title: 'Annahme', unit: '', minutes: 3, url: null, homeTask: '' }] });
    const errors = vi.spyOn(console, 'error');
    TestBed.configureTestingModule({ providers: [...provideFakeFirebase(firebase)] });
    const session = TestBed.inject(SessionService);
    session.role.set('player');
    session.playerId.set('p1');
    const player = { id: 'p1', name: 'Jonas Keller', positions: ['TW'], birthdate: '2012-05-05' } as unknown as Player;
    // Schon vorher geladen, z. B. beim zweiten Öffnen der Ansicht.
    TestBed.inject(LearningService).start();
    TestBed.inject(PuzzleService).start();
    await vi.waitFor(() => expect([TestBed.inject(LearningService).load(), TestBed.inject(PuzzleService).load()]).toEqual(['ready', 'ready']));
    const fixture = TestBed.createComponent(MemberKnowledge);
    fixture.componentRef.setInput('player', player);
    await fixture.whenStable();
    fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;
    expect(root.querySelector('tk-member-library tk-disclosure > .toggle')?.getAttribute('aria-expanded')).toBe(String(!withPath));
    expect(errors).not.toHaveBeenCalled();
    errors.mockRestore();
  });
});

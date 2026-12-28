import { TestBed } from '@angular/core/testing';
import type { Role } from '../../core/auth/role';
import { SessionService } from '../../core/auth/session.service';
import { addDays, todayIso } from '../../core/shared/dates';
import { FakeFirebase, provideFakeFirebase } from '../../core/testing/fake-firebase';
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
      firebase.knowledge.shared.set('e', entry({ title: 'Elterninfo', audience: 'parents', category: 'Termine' }));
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
    expect(text(root)).not.toContain('Elterninfo');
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

  it('Eltern-Zugang sieht auch „Nur Eltern“, gekennzeichnet', async () => {
    const { root } = await render('parent');
    expect(titles(root)).toContain('Elterninfo');
    expect(root.querySelector('tk-chip[data-tone="amber"]')?.textContent?.trim()).toBe('Nur Eltern');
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
});

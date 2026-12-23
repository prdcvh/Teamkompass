import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import type { Role } from '../../core/auth/role';
import { SessionService } from '../../core/auth/session.service';
import { LayoutService } from '../../core/shell/layout.service';
import { FakeFirebase, provideFakeFirebase } from '../../core/testing/fake-firebase';
import { MemberView } from './member-view';
import { visibleText } from '../../core/testing/visible-text';

const text = (element: Element | null | undefined) => element?.textContent?.replace(/\s+/g, ' ').trim() ?? '';

/** Selbsteinschätzung in „Mein Profil“ (SCRUM-406). */
describe('Spieleransicht: „So sehe ich mich“', () => {
  async function render(role: Role, player: Record<string, unknown> = {}, setup?: (firebase: FakeFirebase) => void) {
    const firebase = new FakeFirebase();
    firebase.players.players.set('p1', { name: 'Jonas Keller', positions: ['TW'], number: 1, birthdate: '2012-05-05', status: 'Fit', consentStatus: 'granted', ...player });
    firebase.selfAssessments.docs.set('p1', new Map([['learning', { playerId: 'p1', framework: 'selbst-1', answer: 'often', byUid: 'u1', updatedAt: new Date('2026-12-01T12:00:00') }]]));
    setup?.(firebase);
    TestBed.configureTestingModule({
      providers: [provideRouter([]), ...provideFakeFirebase(firebase), { provide: LayoutService, useValue: { isMobile: signal(false) } }],
    });
    const session = TestBed.inject(SessionService);
    session.role.set(role);
    session.uid.set('u1');
    if (role !== 'physio') session.playerId.set('p1');
    const fixture = TestBed.createComponent(MemberView);
    const root = fixture.nativeElement as HTMLElement;
    const until = (check: () => void) =>
      vi.waitFor(() => {
        fixture.detectChanges();
        check();
      });
    await until(() => expect(root.querySelector('.header')).not.toBeNull());
    await fixture.whenStable();
    fixture.detectChanges();
    return { firebase, root, until, panel: () => root.querySelector('[data-testid="self-assessment"]') };
  }
  const choose = (root: HTMLElement, name: string, value: string) => root.querySelector<HTMLInputElement>(`input[name="${name}"][value="${value}"]`)!.click();
  const save = (root: HTMLElement) => root.querySelector<HTMLButtonElement>('[data-testid="self-assessment"] button[type="submit"]')!;

  it('Spieler sieht die eigenen Antworten mit Datum und wer sie sieht', async () => {
    const { root, until, panel } = await render('player');
    await until(() => expect(root.querySelector('[data-testid="self-learning"]')).not.toBeNull());
    expect(root.querySelector<HTMLInputElement>('input[name="learning"][value="often"]')!.checked).toBe(true);
    expect(text(root.querySelector('[data-testid="self-learning"]'))).toContain('Deine Antwort vom 01.12.2026');
    expect(root.querySelector<HTMLInputElement>('input[name="afterMistake"][value=""]')!.checked).toBe(true);
    expect(text(root.querySelector('[data-testid="self-assessment-visibility"]'))).toContain('du und deine Trainer');
    expect(text(root.querySelector('[data-testid="self-assessment-visibility"]'))).toContain('deine Eltern');
    // Auskunft für Kinder und Eltern, was gespeichert wird (SCRUM-406, SCRUM-339).
    expect(visibleText(panel()!)).toContain('Gespeichert ist immer nur deine letzte Antwort.');
    expect(panel()!.querySelector('textarea, input[type="text"]')).toBeNull();
    expect(save(root).disabled).toBe(true);
  });

  it('speichert nur Geändertes mit eigenem Konto; „keine Antwort“ löscht', async () => {
    const { root, until, firebase } = await render('player');
    await until(() => expect(root.querySelector('[data-testid="self-learning"]')).not.toBeNull());
    choose(root, 'communication', 'sometimes');
    choose(root, 'learning', '');
    await until(() => expect(save(root).disabled).toBe(false));
    save(root).click();
    await until(() => expect(text(root.querySelector('[data-testid="self-assessment"]'))).toContain('Gespeichert.'));
    expect(firebase.selfAssessments.calls).toEqual(['read:p1', 'write:p1:communication=sometimes,learning=-']);
    expect([...firebase.selfAssessments.docs.get('p1')!.keys()]).toEqual(['communication']);
    expect(firebase.selfAssessments.docs.get('p1')!.get('communication')).toMatchObject({ playerId: 'p1', framework: 'selbst-1', answer: 'sometimes', byUid: 'u1' });
    expect(save(root).disabled).toBe(true);
  });

  it('Fehler beim Speichern: Meldung, Auswahl bleibt stehen', async () => {
    const { root, until, firebase } = await render('player');
    await until(() => expect(root.querySelector('[data-testid="self-learning"]')).not.toBeNull());
    firebase.selfAssessments.saveError = Object.assign(new Error('nein'), { code: 'permission-denied' });
    choose(root, 'afterMistake', 'rarely');
    await until(() => expect(save(root).disabled).toBe(false));
    save(root).click();
    await until(() => expect(text(root.querySelector('[data-testid="self-assessment"] [role="alert"]'))).toContain('konnten nicht gespeichert werden'));
    expect(root.querySelector<HTMLInputElement>('input[name="afterMistake"][value="rarely"]')!.checked).toBe(true);
    expect(save(root).disabled).toBe(false);
  });

  it.each([
    ['Eltern', 'parent', {}],
    ['Medizin', 'physio', {}],
    ['Einwilligung offen', 'player', { consentStatus: 'pending' }],
    ['unter 12', 'player', { birthdate: `${new Date().getFullYear() - 11}-01-01` }],
    ['ohne Geburtsdatum', 'player', { birthdate: '' }],
  ] as const)('%s: erscheint nicht und lädt nichts', async (_name, role, player) => {
    const { firebase, panel } = await render(role, player);
    expect(panel()).toBeNull();
    expect(firebase.selfAssessments.calls).toEqual([]);
  });

  it('Einwilligung widerrufen: erscheint nicht und lädt nichts', async () => {
    const { firebase, panel } = await render('player', { consentStatus: 'revoked' }, (fb) => {
      fb.players.readablePlayerDocs = new Set();
      fb.players.cards.set('p1', { playerId: 'p1', name: 'Jonas Keller', number: 1, positions: ['TW'], birthdate: '2012-05-05', consentStatus: 'revoked' });
    });
    expect(panel()).toBeNull();
    expect(firebase.selfAssessments.calls).toEqual([]);
  });
});

import { TestBed } from '@angular/core/testing';
import { SessionService } from '../auth/session.service';
import type { Role } from '../auth/role';
import { SyncService } from '../shell/sync.service';
import { FakeFirebase, provideFakeFirebase } from '../testing/fake-firebase';
import { docFromPuzzle, docFromSolution, emptyPuzzleDraft } from './puzzle';
import { PuzzleService } from './puzzle.service';

describe('PuzzleService (SCRUM-419)', () => {
  let firebase: FakeFirebase;

  async function setup(role: Role, playerId: string | null = null) {
    firebase = new FakeFirebase();
    firebase.puzzles.puzzles.set('r1', docFromPuzzle({
      id: 'r1',
      title: 'Szene eins',
      question: 'Wohin passt du?',
      media: 'image',
      mediaUrl: 'https://example.org/szene.jpg',
      videoStart: null,
      answers: ['Kurz', 'Lang'],
      level: 1,
    }));
    firebase.puzzles.solutions.set('r1', docFromSolution({ correct: 0, explanation: 'Weil das passt.' }));
    TestBed.configureTestingModule({ providers: [...provideFakeFirebase(firebase)] });
    const session = TestBed.inject(SessionService);
    session.role.set(role);
    session.playerId.set(playerId);
    const service = TestBed.inject(PuzzleService);
    service.start();
    await vi.waitFor(() => expect(service.load()).toBe('ready'));
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    return service;
  }

  const validDraft = () => ({
    ...emptyPuzzleDraft(),
    title: 'Neu',
    mediaUrl: 'https://example.org/neu.jpg',
    answers: ['A', 'B'],
    explanation: 'Weil.',
  });

  it('zeigt dem Trainer beim Speichern eines Rätsels ohne Zugriff den technischen Hinweis (SCRUM-419)', async () => {
    const service = await setup('trainer');
    firebase.puzzles.saveError = { code: 'permission-denied' };
    expect(service.savePuzzle(validDraft())).toEqual({});
    await vi.waitFor(() => expect(TestBed.inject(SyncService).state()).toBe('error'));
    expect(TestBed.inject(SyncService).detail()).toContain('Fehlercode: permission-denied');
    expect(TestBed.inject(SyncService).detail()).not.toContain('Bitte melde dich bei deinem Trainer');
  });

  it('zeigt dem Trainer beim Löschen ohne Zugriff den technischen Hinweis (SCRUM-419)', async () => {
    const service = await setup('trainer');
    firebase.puzzles.saveError = { code: 'permission-denied' };
    expect(service.deletePuzzle('r1')).toBe(true);
    await vi.waitFor(() => expect(TestBed.inject(SyncService).state()).toBe('error'));
    expect(TestBed.inject(SyncService).detail()).toContain('Fehlercode: permission-denied');
    expect(TestBed.inject(SyncService).detail()).not.toContain('Bitte melde dich bei deinem Trainer');
  });

  it('Spieler bekommen beim Beantworten ohne Zugriff weiter den Text ohne Technik (SCRUM-419)', async () => {
    const service = await setup('player', 'p1');
    firebase.puzzles.saveError = { code: 'permission-denied' };
    expect(service.answer('r1', 0)).toBe(true);
    await vi.waitFor(() => expect(service.answerError()).not.toBeNull());
    expect(service.answerError()).toContain('Bitte melde dich bei deinem Trainer');
    expect(service.answerError()).not.toContain('Fehlercode: permission-denied');
  });
});

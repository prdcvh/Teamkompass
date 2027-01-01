import { TestBed } from '@angular/core/testing';
import { BackupApi, type WriteOperation } from '../../core/firebase/backup.api';
import { FileOutput } from '../../core/export/file-output';
import { SessionService } from '../../core/auth/session.service';
import { FakeFirebase, provideFakeFirebase } from '../../core/testing/fake-firebase';
import { Export } from './export';

/** SCRUM-576: Wissen, Lernpfade und Rätsel in der Sicherung, Ende-zu-Ende mit Ersatz-Firebase. */
describe('Export: Wissen, Lernpfade und Rätsel', () => {
  let firebase: FakeFirebase;
  let saved: string[];
  let writes: WriteOperation[][];

  const root = (fixture: { nativeElement: unknown }) => fixture.nativeElement as HTMLElement;
  const button = (fixture: { nativeElement: unknown }, label: string) =>
    [...root(fixture).querySelectorAll<HTMLButtonElement>('button')].find((entry) => entry.textContent?.trim() === label)!;

  async function render() {
    firebase = new FakeFirebase();
    saved = [];
    writes = [];
    firebase.players.players.set('p1', { name: 'Ali Adler', positions: ['ST'], number: 9, birthdate: '2012-02-05', status: 'Fit', consentStatus: 'granted' });
    TestBed.configureTestingModule({
      providers: [
        ...provideFakeFirebase(firebase),
        { provide: BackupApi, useValue: { writeAll: async (ops: WriteOperation[]) => void writes.push(ops) } },
        { provide: FileOutput, useValue: { saveText: (_name: string, text: string) => saved.push(text), print: () => undefined } },
      ],
    });
    TestBed.inject(SessionService).role.set('trainer');
    TestBed.inject(SessionService).uid.set('uid-trainer');
    const fixture = TestBed.createComponent(Export);
    await fixture.whenStable();
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(root(fixture).querySelector('input[type="file"]')).toBeTruthy();
    });
    return fixture;
  }

  it('die heruntergeladene Datei enthält Wissen (auch freigegebenes), Lernpfade, bestätigte Stufen und Rätsel', async () => {
    const fixture = await render();
    firebase.knowledge.doc = { knowledge: { k1: { type: 'glossary', title: 'Pressing', url: null, description: 'Früh stören', category: '' } } };
    firebase.knowledge.shared.set('k2', { type: 'link', title: 'Video', url: 'https://example.org/v', description: '', category: '', audience: 'members', releasedOn: '2026-11-01' });
    firebase.learning.paths.set('pf1', { title: 'Flügel', position: '', ageGroup: '', levels: [{ id: 'l1', title: 'Flanke', unit: 'Üben', minutes: 5, url: null, homeTask: '' }] });
    firebase.learning.progress.set('p1', { playerId: 'p1', paths: { pf1: { l1: '2026-11-02' } } });
    firebase.puzzles.puzzles.set('r1', { title: 'Ecke', question: 'Wohin?', media: 'image', mediaUrl: 'https://example.org/e.png', videoStart: null, answers: ['A', 'B'], level: 2 });
    firebase.puzzles.solutions.set('r1', { correct: 1, explanation: 'Darum' });
    button(fixture, 'Sicherung herunterladen').click();
    await vi.waitFor(() => expect(saved).toHaveLength(1));
    const data = JSON.parse(saved[0]);
    expect(data.knowledge.map((item: { title: string; audience: string }) => [item.title, item.audience])).toEqual([['Pressing', 'trainer'], ['Video', 'members']]);
    expect(data.learningPaths[0].levels[0].title).toBe('Flanke');
    expect(data.learningProgress.p1.pf1.l1).toBe('2026-11-02');
    expect(data.puzzles[0]).toMatchObject({ id: 'r1', solution: { correct: 1, explanation: 'Darum' } });
  });

  it('Einspielen holt sie zurück; eine inzwischen zurückgenommene Freigabe bleibt zurückgenommen', async () => {
    const fixture = await render();
    firebase.knowledge.doc = { knowledge: { k1: { type: 'glossary', title: 'Zurückgenommen', url: null, description: 'x', category: '' } } };
    const knowledge = (id: string) => ({ id, type: 'glossary', title: id, url: null, description: 'y', category: '', audience: 'members', releasedOn: '2026-11-01' });
    const content = JSON.stringify({
      players: [{ id: 'p1', name: 'Ali', consentStatus: 'granted' }],
      events: [],
      knowledge: [knowledge('k1'), knowledge('k2')],
      puzzles: [{ id: 'r1', title: 'Ecke', question: 'Wohin?', media: 'image', mediaUrl: 'https://example.org/e.png', videoStart: null, answers: ['A', 'B'], level: 2, solution: { correct: 0, explanation: 'Darum' } }],
    });
    const input = root(fixture).querySelector<HTMLInputElement>('input[type="file"]')!;
    Object.defineProperty(input, 'files', { value: [{ name: 'sicherung.json', size: content.length, text: async () => content }], configurable: true });
    input.dispatchEvent(new Event('change'));
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(root(fixture).querySelector('.backup-dialog li')).toBeTruthy();
    });
    const dialog = root(fixture).querySelector('.backup-dialog')!;
    expect(dialog.textContent).toContain('Wissen-Einträge: 1 neu, 0 werden aktualisiert');
    expect(dialog.textContent).toContain('1 bleiben unverändert, weil ihre Freigabe inzwischen anders ist');
    expect(dialog.textContent).toContain('Rätsel: 1 neu');
    [...dialog.querySelectorAll<HTMLButtonElement>('button')].find((entry) => entry.textContent?.trim() === 'Sicherung einspielen')!.click();
    await vi.waitFor(() => expect(writes).toHaveLength(1));
    expect(writes[0].map((op) => op.path.join('/')).filter((path) => !path.startsWith('players'))).toEqual(['sharedKnowledge/k2', 'puzzles/r1', 'puzzleSolutions/r1']);
  });
});

import { TestBed } from '@angular/core/testing';
import { BackupApi, type WriteOperation } from '../../core/firebase/backup.api';
import { FileOutput } from '../../core/export/file-output';
import { SessionService } from '../../core/auth/session.service';
import { FakeFirebase, provideFakeFirebase } from '../../core/testing/fake-firebase';
import { Export } from './export';

/** Sicherung einspielen: Anstrengung und Befinden (SCRUM-280), Ende-zu-Ende mit Ersatz-Firebase. */
describe('Export: Anstrengung und Befinden einspielen (SCRUM-280)', () => {
  let firebase: FakeFirebase;
  let writes: WriteOperation[][];

  async function render() {
    firebase = new FakeFirebase();
    writes = [];
    firebase.players.players.set('p1', { name: 'Ali Adler', positions: ['ST'], number: 9, birthdate: '2012-02-05', status: 'Fit', consentStatus: 'granted' });
    firebase.players.players.set('p2', { name: 'Ben', positions: ['IV'], number: 4, birthdate: '2012-11-06', status: 'Fit', consentStatus: 'revoked' });
    TestBed.configureTestingModule({
      providers: [
        ...provideFakeFirebase(firebase),
        { provide: BackupApi, useValue: { writeAll: async (ops: WriteOperation[]) => void writes.push(ops) } },
        { provide: FileOutput, useValue: { saveText: () => undefined, print: () => undefined } },
      ],
    });
    TestBed.inject(SessionService).role.set('trainer');
    const fixture = TestBed.createComponent(Export);
    await fixture.whenStable();
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(root(fixture).querySelector('input[type="file"]')).toBeTruthy();
    });
    return fixture;
  }

  const root = (fixture: { nativeElement: unknown }) => fixture.nativeElement as HTMLElement;
  const choose = async (fixture: { nativeElement: unknown; detectChanges: () => void }, content: string) => {
    const input = root(fixture).querySelector<HTMLInputElement>('input[type="file"]')!;
    Object.defineProperty(input, 'files', { value: [{ name: 'sicherung.json', size: content.length, text: async () => content }], configurable: true });
    input.dispatchEvent(new Event('change'));
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(root(fixture).querySelector('.backup-dialog li')).toBeTruthy();
    });
  };
  const dialogButton = (fixture: { nativeElement: unknown }, label: string) =>
    [...root(fixture).querySelectorAll<HTMLButtonElement>('.backup-dialog button')].find((button) => button.textContent?.trim() === label)!;

  it('SCRUM-280: Anstrengung und Befinden – fehlende werden wiederhergestellt, bestehende bleiben, Widerruf gilt', async () => {
    const fixture = await render();
    TestBed.inject(SessionService).uid.set('uid-trainer');
    // p1: Anstrengung gibt es schon (bleibt), Befinden fehlt (kommt zurück). p2: Einwilligung in der Datenbank widerrufen.
    firebase.selfReports.set('p1', 'selfReports', 'e1', { playerId: 'p1', eventId: 'e1', date: '2026-09-01', exertion: 9, by: 'player' });
    const at = '2026-09-01T19:00:00.000Z';
    const report = (playerId: string, extra: Record<string, unknown>) => [{ id: 'e1', playerId, eventId: 'e1', date: '2026-09-01', by: 'player', updatedAt: at, ...extra }];
    await choose(
      fixture,
      JSON.stringify({
        players: [{ id: 'p1', name: 'Ali', consentStatus: 'granted' }, { id: 'p2', name: 'Ben', consentStatus: 'granted' }],
        events: [{ id: 'e1', type: 'Training', title: 'Neu', date: '2026-09-01', ratings: { p1: { attendance: 'present' }, p2: { attendance: 'present' } } }],
        selfReports: { p1: report('p1', { exertion: 6 }), p2: report('p2', { exertion: 5 }) },
        wellness: { p1: report('p1', { fatigue: 3, sleep: 4, soreness: 5, stress: 6 }), p2: report('p2', { fatigue: 3, sleep: 4, soreness: 5, stress: 6 }) },
      }),
    );
    const dialog = root(fixture).querySelector('.backup-dialog')!;
    expect(dialog.textContent).toContain('Anstrengung nach Terminen: 1 fehlende Angaben werden wiederhergestellt');
    expect(dialog.textContent).toContain('Befinden nach Terminen: 1 fehlende Angaben werden wiederhergestellt');
    expect(dialog.textContent).toContain('1 Angaben gibt es schon');
    expect(dialog.textContent).toContain('Befinden: 1 Angaben werden nicht eingespielt');
    dialogButton(fixture, 'Sicherung einspielen').click();
    await vi.waitFor(() => expect(writes).toHaveLength(1));
    const reports = writes[0].filter((op) => op.alone);
    expect(reports.map((op) => op.path.join('/')).sort()).toEqual(['players/p1/wellness/e1', 'players/p2/selfReports/e1']);
    expect(reports.every((op) => op.data['restoredBy'] === 'uid-trainer')).toBe(true);
  });
});

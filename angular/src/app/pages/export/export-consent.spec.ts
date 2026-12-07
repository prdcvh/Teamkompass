import { TestBed } from '@angular/core/testing';
import { BackupApi, type WriteOperation } from '../../core/firebase/backup.api';
import { FileOutput } from '../../core/export/file-output';
import { SessionService } from '../../core/auth/session.service';
import { FakeFirebase, provideFakeFirebase } from '../../core/testing/fake-firebase';
import { Export } from './export';

/** Sicherung einspielen: ein Widerruf der Einwilligung in der Datenbank bleibt bestehen (SCRUM-416, mit SCRUM-280). */
describe('Export – Sicherung einspielen bei widerrufener Einwilligung (SCRUM-416)', () => {
  let firebase: FakeFirebase;
  let writes: WriteOperation[][];

  async function render(consent2 = 'granted') {
    firebase = new FakeFirebase();
    writes = [];
    firebase.players.players.set('p1', { name: 'Ali Adler', positions: ['ST'], number: 9, birthdate: '2012-02-05', status: 'Fit', consentStatus: 'granted' });
    firebase.players.players.set('p2', { name: 'Ben', positions: ['IV'], number: 4, birthdate: '2012-11-06', status: 'Fit', consentStatus: consent2 });
    firebase.events.events.set('e1', { type: 'Spiel', title: 'Spiel gegen Eppstein', date: '2026-09-01', intensity: 3 });
    TestBed.configureTestingModule({
      providers: [
        ...provideFakeFirebase(firebase),
        { provide: BackupApi, useValue: { writeAll: async (ops: WriteOperation[]) => void writes.push(ops) } },
        { provide: FileOutput, useValue: { saveText: () => undefined, print: () => undefined } },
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
  const confirm = async (fixture: { nativeElement: unknown }) => {
    [...root(fixture).querySelectorAll<HTMLButtonElement>('.backup-dialog button')].find((button) => button.textContent?.trim() === 'Sicherung einspielen')!.click();
    await vi.waitFor(() => expect(writes).toHaveLength(1));
  };
  const backupFile = (extra: Record<string, unknown> = {}) =>
    JSON.stringify({ players: [{ id: 'p1', name: 'Ali Neu', positions: ['ST'], number: 9 }], events: [{ id: 'e1', type: 'Training', title: 'Neu', date: '2026-09-01' }], ...extra });
  const write = (path: string) => writes[0].find((op) => op.path.join('/') === path)!;
  const dialogText = (fixture: { nativeElement: unknown }) => root(fixture).querySelector('.backup-dialog')!.textContent;

  it('eine ältere Sicherung macht einen Widerruf der Einwilligung nicht rückgängig und nennt den Spieler', async () => {
    const fixture = await render('revoked');
    const granted = { consentStatus: 'granted', consentDate: '2026-09-01', consentBy: 'alt@example.org' };
    await choose(fixture, backupFile({ players: [{ id: 'p1', name: 'Ali Neu', positions: ['ST'], number: 9, ...granted }, { id: 'p2', name: 'Ben', positions: ['IV'], number: 4, ...granted }] }));
    expect(dialogText(fixture)).toContain('Einwilligung widerrufen – bleibt widerrufen: Ben');
    await confirm(fixture);
    const p2 = write('players/p2');
    expect([p2.merge, 'consentStatus' in p2.data, 'consentByUid' in p2.data]).toEqual([true, false, false]);
    expect(write('players/p1').data['consentStatus']).toBe('granted');
  });

  it('mit SCRUM-280: Reife-Angaben eines in der Datenbank widerrufenen Spielers kommen ohne Größen der Eltern an', async () => {
    const fixture = await render('revoked');
    const maturity = { sex: 'f', parentsConsent: true, motherHeight: 170, fatherHeight: 182, motherHeightSource: 'measured', parentsConsentDate: '2026-09-01', updatedAt: '2026-09-02T08:00:00.000Z' };
    await choose(fixture, backupFile({ players: [{ id: 'p2', name: 'Ben', positions: ['IV'], number: 4, consentStatus: 'granted', consentDate: '2026-09-01' }], maturity: { p2: maturity } }));
    expect(dialogText(fixture)).toContain('Reife-Angaben von Spielern mit widerrufener Einwilligung: 1 Spieler ohne Größen der Eltern');
    await confirm(fixture);
    const data = write('players/p2/maturity/parents').data;
    expect([data['motherHeight'], data['fatherHeight'], data['motherHeightSource'] ?? null, data['sex'], data['parentsConsent']]).toEqual([null, null, null, 'f', true]);
  });

  it('ein Widerruf zwischen Zusammenfassung und Bestätigung gilt trotzdem (vor dem Schreiben neu gelesen)', async () => {
    const fixture = await render();
    await choose(fixture, backupFile({ players: [{ id: 'p1', name: 'Ali Neu', positions: ['ST'], number: 9, consentStatus: 'granted', consentDate: '2026-09-01' }] }));
    firebase.players.players.set('p1', { ...firebase.players.players.get('p1'), consentStatus: 'revoked' });
    await confirm(fixture);
    expect(write('players/p1').data).not.toHaveProperty('consentStatus');
  });
});

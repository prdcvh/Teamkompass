import { TestBed } from '@angular/core/testing';
import { SessionService } from '../../core/auth/session.service';
import { FileOutput } from '../../core/export/file-output';
import { todayIso } from '../../core/shared/dates';
import { FakeFirebase, provideFakeFirebase } from '../../core/testing/fake-firebase';
import { Export } from './export';

describe('Export: Spielerprofil-PDF mit Einheiten außerhalb des Teams', () => {
  let firebase: FakeFirebase;
  let printed: string[];

  async function render(consent2 = 'granted') {
    firebase = new FakeFirebase();
    printed = [];
    firebase.players.players.set('p1', { name: 'Ali Adler', positions: ['ST'], number: 9, birthdate: '2012-02-05', status: 'Fit', consentStatus: 'granted' });
    firebase.players.players.set('p2', { name: 'Ben Berg', positions: ['IV'], number: 4, birthdate: '2012-11-06', status: 'Fit', consentStatus: consent2 });
    TestBed.configureTestingModule({
      providers: [...provideFakeFirebase(firebase), { provide: FileOutput, useValue: { saveText: () => undefined, print: (html: string) => printed.push(html) } }],
    });
    TestBed.inject(SessionService).role.set('trainer');
    const fixture = TestBed.createComponent(Export);
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(byText(fixture, 'Bericht erstellen')).toBeDefined();
    });
    return fixture;
  }

  const root = (fixture: { nativeElement: unknown }) => fixture.nativeElement as HTMLElement;
  const byText = (fixture: { nativeElement: unknown }, label: string) =>
    [...root(fixture).querySelectorAll<HTMLButtonElement>('button')].find((button) => button.textContent?.includes(label));
  const settle = async (fixture: { detectChanges: () => void; whenStable: () => Promise<unknown> }) => {
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  };

  it('das PDF rechnet mit den Einheiten außerhalb des Teams; nicht lesbar → nur dieses Team, Widerruf → nichts gelesen (SCRUM-463)', async () => {
    let fixture = await render();
    const today = todayIso();
    firebase.extraSessions.set('p1', 'x1', { playerId: 'p1', date: today, kind: 'match', minutes: 60, exertion: 8, setting: 'school', originTeamId: null, originEventId: null, by: 'player', byUid: 'u1' });
    byText(fixture, 'Bericht erstellen')!.click();
    await settle(fixture);
    await vi.waitFor(() => expect(printed).toHaveLength(1));
    expect(printed[0]).toContain('Belastung letzte 7 Tage (alles Bekannte)');
    expect(printed[0]).toContain('außerhalb des Teams 480');

    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    vi.spyOn(firebase.extraSessions, 'readExtraSessions').mockRejectedValue({ code: 'unavailable' });
    byText(fixture, 'Bericht erstellen')!.click();
    await settle(fixture);
    await vi.waitFor(() => expect(printed).toHaveLength(2));
    expect(printed[1]).toContain('Belastung letzte 7 Tage (nur dieses Team)');
    expect(printed[1]).toContain('hier nicht einbezogen');

    TestBed.resetTestingModule();
    fixture = await render('revoked');
    const read = vi.spyOn(firebase.extraSessions, 'readExtraSessions');
    const select = root(fixture).querySelector('select') as HTMLSelectElement;
    select.value = 'p2';
    select.dispatchEvent(new Event('change'));
    await settle(fixture);
    byText(fixture, 'Bericht erstellen')!.click();
    await settle(fixture);
    byText(fixture, 'Trotzdem exportieren')!.click();
    await settle(fixture);
    await vi.waitFor(() => expect(printed).toHaveLength(1));
    expect(read).not.toHaveBeenCalled();
    expect(printed[0]).toContain('die Einwilligung ist widerrufen');
  });
});

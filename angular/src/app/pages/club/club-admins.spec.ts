import { TestBed } from '@angular/core/testing';
import { SessionService } from '../../core/auth/session.service';
import { ClubAdminsService } from '../../core/club/club-admins.service';
import { FakeFirebase, provideFakeFirebase } from '../../core/testing/fake-firebase';
import { ClubAdmins } from './club-admins';

describe('Vereinsadmins in der Vereinsübersicht (SCRUM-289)', () => {
  let firebase: FakeFirebase;

  async function render() {
    firebase = new FakeFirebase();
    firebase.clubAdmins.admins.set('A', [
      { uid: 'zweit', email: 'jugendleiter@verein.de' },
      { uid: 'adminA', email: null },
    ]);
    await TestBed.configureTestingModule({ imports: [ClubAdmins], providers: [...provideFakeFirebase(firebase)] }).compileComponents();
    TestBed.inject(SessionService).uid.set('adminA');
    const fixture = TestBed.createComponent(ClubAdmins);
    fixture.componentRef.setInput('clubId', 'A');
    fixture.detectChanges();
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(text(fixture)).toContain('jugendleiter@verein.de');
    });
    return fixture;
  }

  const text = (fixture: { nativeElement: HTMLElement }) => fixture.nativeElement.textContent ?? '';
  const button = (fixture: { nativeElement: HTMLElement }, label: string) =>
    [...fixture.nativeElement.querySelectorAll('button')].find((entry) => entry.textContent?.trim() === label);

  it('listet die Admins, sich selbst zuerst und ohne „Entfernen“', async () => {
    const fixture = await render();
    const items = [...(fixture.nativeElement as HTMLElement).querySelectorAll('.people li')];
    expect(items.map((item) => item.querySelector('.email')?.textContent)).toEqual(['Vereinsadmin (du)', 'jugendleiter@verein.de']);
    expect(items[0].querySelector('button')).toBeNull();
    expect(items[1].querySelector('button')?.textContent).toContain('Entfernen');
  });

  it('entfernt einen anderen Admin erst nach Rückfrage', async () => {
    const fixture = await render();
    button(fixture, 'Entfernen')!.click();
    fixture.detectChanges();
    expect(firebase.clubAdmins.calls).toEqual([]);
    button(fixture, 'Ja, entfernen')!.click();
    await vi.waitFor(() => expect(firebase.clubAdmins.calls).toEqual(['removeAdmin:A:zweit']));
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(text(fixture)).not.toContain('jugendleiter@verein.de');
    });
  });

  it('sich selbst entfernen geht auch über den Dienst nicht', async () => {
    await render();
    expect(await TestBed.inject(ClubAdminsService).remove('A', 'adminA')).toBe(false);
    expect(firebase.clubAdmins.calls).toEqual([]);
  });

  it('lädt per Admincode ein: Link zur Registrierung, gebunden an die E-Mail, und der Code erscheint als offen', async () => {
    const fixture = await render();
    button(fixture, 'Vereinsadmin einladen')!.click();
    fixture.detectChanges();
    const input = (fixture.nativeElement as HTMLElement).querySelector('input[type="email"]') as HTMLInputElement;
    input.value = ' Neu@Verein.de ';
    input.dispatchEvent(new Event('input'));
    button(fixture, 'Einladung erstellen')!.click();
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(text(fixture)).toContain('Einladung erstellt');
    });
    expect(firebase.clubAdmins.calls).toEqual(['createAdminInvite:A:neu@verein.de:adminA']);
    const code = firebase.clubAdmins.invites[0].code;
    expect(code).toMatch(/^[A-HJ-NP-Z2-9]{16}$/);
    expect(text(fixture)).toContain(`/registrieren?code=${code}`);
    expect(text(fixture)).toContain('neu@verein.de');
    button(fixture, 'Zurückziehen')!.click();
    await vi.waitFor(() => expect(firebase.clubAdmins.calls).toContain(`deleteInvite:${code}`));
  });

  it('ungültige E-Mail: keine Einladung', async () => {
    await render();
    expect(await TestBed.inject(ClubAdminsService).invite('A', 'kein-at', 'https://x')).toBe(false);
    expect(TestBed.inject(ClubAdminsService).error()).toContain('gültige E-Mail');
    expect(firebase.clubAdmins.calls).toEqual([]);
  });
});

import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, Router, convertToParamMap, provideRouter } from '@angular/router';
import { AuthService } from '../../core/auth/auth.service';
import { LAST_TEAM_KEY } from '../../core/team/current-team.service';
import { FakeFirebase, provideFakeFirebase } from '../../core/testing/fake-firebase';
import { Register } from './register';

describe('Register (Seite)', () => {
  let firebase: FakeFirebase;

  async function render(query: Record<string, string> = {}, options: { signedIn?: boolean } = {}) {
    localStorage.removeItem(LAST_TEAM_KEY);
    firebase = new FakeFirebase();
    await TestBed.configureTestingModule({
      imports: [Register],
      providers: [
        provideRouter([]),
        ...provideFakeFirebase(firebase),
        { provide: ActivatedRoute, useValue: { snapshot: { queryParamMap: convertToParamMap(query) } } },
      ],
    }).compileComponents();
    const auth = TestBed.inject(AuthService);
    auth.start(0);
    if (options.signedIn) {
      firebase.teams.memberships.set('uid-1', [{ teamId: 'A', role: 'trainer', playerId: null, expiresAt: null }]);
      localStorage.setItem(LAST_TEAM_KEY, 'A');
      await auth.signInTrainer('coach@verein.de', 'x');
      await vi.waitFor(() => expect(auth.status()).toBe('ready'));
    } else {
      firebase.auth.emit(null);
    }
    await auth.whenResolved();
    const fixture = TestBed.createComponent(Register);
    await fixture.whenStable();
    return fixture;
  }

  const root = (fixture: { nativeElement: unknown }) => fixture.nativeElement as HTMLElement;

  function type(fixture: { nativeElement: unknown }, name: string, value: string): void {
    const input = root(fixture).querySelector<HTMLInputElement>(`input[name="${name}"]`)!;
    input.value = value;
    input.dispatchEvent(new Event('input'));
  }

  it('übernimmt den Code aus dem Link und zeigt die Passwortregel', async () => {
    const fixture = await render({ code: 'abcdefghjklmnpqr' });
    expect(root(fixture).querySelector<HTMLInputElement>('input[name="code"]')?.value).toBe('ABCD-EFGH-JKLM-NPQR');
    expect(root(fixture).textContent).toContain('Mindestens 12 Zeichen');
    expect(root(fixture).querySelector('input[name="repeat"]')).not.toBeNull();
  });

  it('Rücksprung aus der Bestätigungsmail (?weiter=1): Anmelden statt neues Konto', async () => {
    const fixture = await render({ code: 'ABCDEFGHJKLMNPQR', weiter: '1' });
    expect(root(fixture).querySelector('input[name="repeat"]')).toBeNull();
    expect(root(fixture).querySelector('button[type="submit"]')?.textContent).toContain('Anmelden und weitermachen');
  });

  it('SCRUM-421: Überschrift, Schrittanzeige und Hauptaktion folgen dem gewählten Weg – auch beim Zurückwechseln', async () => {
    const fixture = await render({ code: 'ABCDEFGHJKLMNPQR' });
    const h1 = () => root(fixture).querySelector('h1')!.textContent!.trim();
    const steps = () => Array.from(root(fixture).querySelectorAll('.steps li')).map((li) => li.textContent!.trim());
    const submit = () => root(fixture).querySelector('button[type="submit"]')!.textContent!.trim();
    const toggle = () => root(fixture).querySelector<HTMLButtonElement>('button.linklike')!;

    expect(h1()).toBe('Konto anlegen');
    expect(steps()).toEqual(['1Konto', '2E-Mail', '3Team']);
    expect(submit()).toBe('Konto anlegen');
    expect(root(fixture).querySelector('[data-testid="existing-hint"]')).toBeNull();

    toggle().click();
    await fixture.whenStable();
    expect(h1()).toBe('Mit bestehendem Konto anmelden');
    expect(steps()).toEqual(['1Anmelden', '2E-Mail', '3Team']);
    expect(submit()).toBe('Anmelden und weitermachen');
    expect(root(fixture).querySelector('input[name="repeat"]')).toBeNull();
    expect(root(fixture).querySelector('[data-testid="existing-hint"]')).not.toBeNull();

    toggle().click();
    await fixture.whenStable();
    expect(h1()).toBe('Konto anlegen');
    expect(steps()).toEqual(['1Konto', '2E-Mail', '3Team']);
    expect(submit()).toBe('Konto anlegen');
    expect(root(fixture).querySelector('input[name="repeat"]')).not.toBeNull();
  });

<<<<<<< ours
  it('SCRUM-423: Wahl „bestehendes Konto“ bleibt beim Neuaufbau (Browser-Zurück) erhalten', async () => {
    const first = await render({ code: 'ABCDEFGHJKLMNPQR' });
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigate');
    root(first).querySelector<HTMLButtonElement>('button.linklike')!.click();
    await first.whenStable();
    const [, extras] = navigate.mock.calls[0];
    expect(extras?.queryParams).toMatchObject({ konto: 'bestehend' });
    expect(extras?.replaceUrl).toBe(true);
    first.destroy();
    TestBed.resetTestingModule();

    // Zurück: Komponente wird mit derselben Adresse neu erzeugt.
    const again = await render({ code: 'ABCDEFGHJKLMNPQR', konto: 'bestehend' });
    expect(root(again).querySelector('button[type="submit"]')?.textContent).toContain('Anmelden und weitermachen');
    expect(root(again).querySelector<HTMLInputElement>('input[name="code"]')?.value).toBe('ABCD-EFGH-JKLM-NPQR');
    expect(root(again).querySelector('input[name="repeat"]')).toBeNull();
  });

  it('SCRUM-423: gewöhnlicher Einladungslink ohne Parameter zeigt „Konto anlegen“', async () => {
    const fixture = await render({ code: 'ABCDEFGHJKLMNPQR' });
    expect(root(fixture).querySelector('button[type="submit"]')?.textContent).toContain('Konto anlegen');
    expect(root(fixture).querySelector('input[name="repeat"]')).not.toBeNull();
  });

=======
>>>>>>> theirs
  it('zeigt Fehler direkt am Feld', async () => {
    const fixture = await render();
    (root(fixture).querySelector('form') as HTMLFormElement).dispatchEvent(new Event('submit'));
    await fixture.whenStable();
    expect(root(fixture).querySelectorAll('.field .error').length).toBeGreaterThanOrEqual(2);
    expect(firebase.registration.calls).toEqual([]);
  });

  it('kompletter Weg: Konto → Bestätigung → Verein und Team → Einstieg', async () => {
    const fixture = await render({ code: 'ABCDEFGHJKLMNPQR' });
    firebase.registration.invites.set('ABCDEFGHJKLMNPQR', {
      code: 'ABCDEFGHJKLMNPQR',
      kind: 'club',
      clubId: 'Club0000000000000001',
      teamId: 'Team0000000000000001',
      expiresAt: new Date(Date.now() + 86_400_000),
      email: null,
    });
    firebase.teams.memberships.set('new-coach', [{ teamId: 'Team0000000000000001', role: 'trainer', playerId: null, expiresAt: null }]);
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
    type(fixture, 'email', 'neu@verein.de');
    type(fixture, 'password', 'Sicher12345678');
    type(fixture, 'repeat', 'Sicher12345678');
    (root(fixture).querySelector('form') as HTMLFormElement).dispatchEvent(new Event('submit'));
    await vi.waitFor(() => expect(root(fixture).textContent).toContain('neu@verein.de'));
    expect(root(fixture).querySelector('h1')?.textContent).toContain('E-Mail bestätigen');

    firebase.registration.verified = true;
    (root(fixture).querySelector('.verify button') as HTMLButtonElement).click();
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(root(fixture).querySelector('input[name="clubName"]')).not.toBeNull();
    });
    type(fixture, 'clubName', 'SV Muster');
    const select = root(fixture).querySelector<HTMLSelectElement>('select[name="ageGroup"]')!;
    select.value = 'U11';
    select.dispatchEvent(new Event('change'));
    await fixture.whenStable();
    fixture.detectChanges();
    await fixture.whenStable();
    expect(root(fixture).querySelector<HTMLInputElement>('input[name="teamName"]')?.value).toBe('SV Muster U11');
    (root(fixture).querySelector('form') as HTMLFormElement).dispatchEvent(new Event('submit'));
    await vi.waitFor(() => expect(navigate).toHaveBeenCalledWith('/willkommen'));
    const writes = firebase.registration.committed[0];
    expect(writes.find((write) => write.path[0] === 'clubs' && write.path.length === 2)?.data?.['name']).toBe('SV Muster');
    expect(writes.find((write) => write.path.length === 2 && write.path[0] === 'teams')?.data?.['name']).toBe('SV Muster U11');
  });
  it('Trainercode (SCRUM-183): Beitritt ohne Eingaben, danach zur Übersicht des bestehenden Teams', async () => {
    const fixture = await render({ code: 'ABCDEFGHJKLMNPQR' });
    firebase.registration.invites.set('ABCDEFGHJKLMNPQR', {
      code: 'ABCDEFGHJKLMNPQR',
      kind: 'trainer',
      clubId: 'fc-x',
      teamId: 'U14',
      teamName: 'FC X U14',
      expiresAt: new Date(Date.now() + 86_400_000),
      email: null,
    });
    firebase.teams.memberships.set('new-coach', [{ teamId: 'U14', role: 'trainer', playerId: null, expiresAt: null }]);
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
    type(fixture, 'email', 'neu@verein.de');
    type(fixture, 'password', 'Sicher12345678');
    type(fixture, 'repeat', 'Sicher12345678');
    (root(fixture).querySelector('form') as HTMLFormElement).dispatchEvent(new Event('submit'));
    await vi.waitFor(() => expect(root(fixture).textContent).toContain('neu@verein.de'));
    firebase.registration.verified = true;
    (root(fixture).querySelector('.verify button') as HTMLButtonElement).click();
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(root(fixture).textContent).toContain('FC X U14');
    });
    expect(root(fixture).querySelector('h1')?.textContent).toContain('Team beitreten');
    expect(root(fixture).querySelector('input[name="teamName"]')).toBeNull();
    (root(fixture).querySelector('form') as HTMLFormElement).dispatchEvent(new Event('submit'));
    await vi.waitFor(() => expect(navigate).toHaveBeenCalledWith('/start'));
    expect(firebase.registration.committed[0].map((write) => write.path.join('/'))).toEqual(['clubInvites/ABCDEFGHJKLMNPQR', 'teams/U14/members/new-coach']);
  });

  it('angemeldet (SCRUM-290): „Mit deinem Konto beitreten“ ohne Konto-Felder, Beitritt ohne Abmelden', async () => {
    const fixture = await render({ code: 'ABCDEFGHJKLMNPQR' }, { signedIn: true });
    expect(root(fixture).querySelector('h1')?.textContent).toContain('Mit deinem Konto beitreten');
    expect(root(fixture).textContent).toContain('coach@verein.de');
    expect(root(fixture).querySelector('input[name="email"]')).toBeNull();
    expect(root(fixture).querySelector('input[name="password"]')).toBeNull();
    firebase.registration.invites.set('ABCDEFGHJKLMNPQR', {
      code: 'ABCDEFGHJKLMNPQR',
      kind: 'trainer',
      clubId: 'c1',
      teamId: 'U14',
      teamName: 'FC X U14',
      expiresAt: new Date(Date.now() + 86_400_000),
      email: null,
    });
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
    firebase.registration.verified = true;
    (root(fixture).querySelector('form') as HTMLFormElement).dispatchEvent(new Event('submit'));
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(root(fixture).textContent).toContain('FC X U14');
    });
    firebase.teams.memberships.set('uid-1', [
      { teamId: 'A', role: 'trainer', playerId: null, expiresAt: null },
      { teamId: 'U14', role: 'trainer', playerId: null, expiresAt: null },
    ]);
    (root(fixture).querySelector('form') as HTMLFormElement).dispatchEvent(new Event('submit'));
    await vi.waitFor(() => expect(navigate).toHaveBeenCalledWith('/start'));
    expect(firebase.calls).not.toContain('signOut');
  });
});

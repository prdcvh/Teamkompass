import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { AuthService } from '../../core/auth/auth.service';
import { LAST_TEAM_KEY } from '../../core/team/current-team.service';
import { FakeFirebase, provideFakeFirebase } from '../../core/testing/fake-firebase';
import { infoText } from '../../core/testing/info-text';
import { visibleText } from '../../core/testing/visible-text';
import { Register } from './register';

const CODE = 'ABCDEFGHJKLMNPQR';

// SCRUM-467: kurze Hinweise; Sichtbarkeitsregeln bleiben sichtbar, die Erklärung steht hinter dem „?“.
describe('Registrierung: kompakte Darstellung (SCRUM-467)', () => {
  async function render(options: { signedIn?: boolean } = {}) {
    localStorage.removeItem(LAST_TEAM_KEY);
    const firebase = new FakeFirebase();
    await TestBed.configureTestingModule({
      imports: [Register],
      providers: [provideRouter([]), ...provideFakeFirebase(firebase), { provide: ActivatedRoute, useValue: { snapshot: { queryParamMap: convertToParamMap({ code: CODE }) } } }],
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
    const page = fixture.nativeElement as HTMLElement;
    const card = () => page.querySelector('.card')!;
    return { firebase, fixture, page, card };
  }

  /** Konto anlegen → Bestätigung → Schritt „Team“ mit der gewünschten Codeart. */
  async function toTeamStep(kind: 'club' | 'admin' | 'trainer') {
    const view = await render();
    const { firebase, fixture, page } = view;
    firebase.registration.invites.set(CODE, { code: CODE, kind, clubId: 'c1', teamId: 'U14', teamName: 'FC X U14', expiresAt: new Date(Date.now() + 86_400_000), email: null });
    firebase.registration.clubNames.set('c1', 'FC X');
    for (const [name, value] of [['email', 'neu@verein.de'], ['password', 'Sicher12345678'], ['repeat', 'Sicher12345678']]) {
      const input = page.querySelector<HTMLInputElement>(`input[name="${name}"]`)!;
      input.value = value;
      input.dispatchEvent(new Event('input'));
    }
    page.querySelector('form')!.dispatchEvent(new Event('submit'));
    await vi.waitFor(() => expect(page.querySelector('.verify')).not.toBeNull());
    const verify = visibleText(page.querySelector('.verify')!);
    firebase.registration.verified = true;
    page.querySelector<HTMLButtonElement>('.verify button')!.click();
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(page.querySelector('.verify')).toBeNull();
    });
    return { ...view, verify };
  }

  it('Konto und Bestätigung: kurze Sätze mit nächstem Schritt, Spam-Hinweis bleibt sichtbar', async () => {
    const { card, verify } = await toTeamStep('trainer');
    expect(verify).toContain('Klicke auf den Link in der Mail an neu@verein.de. Dann geht es hier weiter.');
    expect(verify).toContain('Sieh im Spam-Ordner nach.');
    // Trainercode: die Sichtbarkeit steht direkt da.
    expect(visibleText(card())).toContain('siehst dort alle Daten wie die anderen Trainer');
  });

  it('Vereinsadmin: „nur zum Lesen, ohne Gesundheitsdaten“ bleibt sichtbar, Einladen steht hinter dem Info-Knopf', async () => {
    const { card } = await toTeamStep('admin');
    expect(visibleText(card())).toContain('Du wirst Vereinsadmin im Verein FC X und siehst alle Teams nur zum Lesen, ohne Gesundheitsdaten.');
    expect(visibleText(card())).not.toContain('einladen');
    expect(infoText(card())).toContain('kein eigenes Team');
    expect(infoText(card())).toContain('weitere Vereinsadmins einladen');
  });

  it('neuer Verein: Folge sichtbar, der Code steht hinter dem Info-Knopf', async () => {
    const { card } = await toTeamStep('club');
    expect(visibleText(card())).toContain('Du legst einen Verein an und wirst Vereinsadmin und Trainer.');
    expect(visibleText(card())).not.toContain('ABCD-EFGH');
    expect(infoText(card())).toContain('Dein Code ABCD-EFGH-JKLM-NPQR legt einen neuen Verein an.');
  });

  it('angemeldet: Konto sichtbar, „nicht abmelden“ und „Team wechseln“ hinter dem Info-Knopf', async () => {
    const { card } = await render({ signedIn: true });
    expect(visibleText(card())).toContain('Du trittst mit deinem Konto coach@verein.de bei.');
    expect(visibleText(card())).not.toContain('Team wechseln');
    expect(infoText(card())).toContain('nicht abmelden');
    expect(infoText(card())).toContain('unter „Team wechseln“');
  });
});

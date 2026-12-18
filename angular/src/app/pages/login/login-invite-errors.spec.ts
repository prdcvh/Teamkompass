import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { AuthService } from '../../core/auth/auth.service';
import { FakeFirebase, provideFakeFirebase } from '../../core/testing/fake-firebase';
import { Login } from './login';

/** Einladung für Eltern und Spieler: Fehlerhinweise folgen der Eingabe und hängen am Feld (SCRUM-422). */
describe('Login – Einladung, Fehlerhinweise', () => {
  let firebase: FakeFirebase;
  let signIn: ReturnType<typeof vi.spyOn>;

  async function render() {
    firebase = new FakeFirebase();
    await TestBed.configureTestingModule({
      imports: [Login],
      providers: [provideRouter([]), ...provideFakeFirebase(firebase)],
    }).compileComponents();
    const auth = TestBed.inject(AuthService);
    auth.start(0);
    signIn = vi.spyOn(auth, 'signInWithCode').mockResolvedValue(undefined as never);
    const fixture = TestBed.createComponent(Login);
    await fixture.whenStable();
    (fixture.nativeElement as HTMLElement).querySelector<HTMLButtonElement>('#tab-code')!.click();
    fixture.detectChanges();
    await fixture.whenStable();
    return fixture;
  }

  const root = (f: { nativeElement: unknown }) => f.nativeElement as HTMLElement;
  const field = (f: { nativeElement: unknown }, name: string) => root(f).querySelector<HTMLInputElement>(`input[name="${name}"]`)!;
  const type = (f: { nativeElement: unknown }, name: string, value: string) => {
    const input = field(f, name);
    input.value = value;
    input.dispatchEvent(new Event('input'));
  };
  const submit = (f: { nativeElement: unknown }) => root(f).querySelector('form')!.dispatchEvent(new Event('submit'));
  const ids = (el: HTMLElement) => (el.getAttribute('aria-describedby') ?? '').split(' ').filter(Boolean);

  it('verknüpft Passwortfehler mit dem Feld und lässt die E-Mail nach Korrektur sofort los', async () => {
    const fixture = await render();
    type(fixture, 'code', 'PLATZHALTER');
    type(fixture, 'newEmail', 'ohne-at');
    submit(fixture);
    await fixture.whenStable();
    fixture.detectChanges();

    const email = field(fixture, 'newEmail');
    const password = field(fixture, 'newPassword');
    expect(email.getAttribute('aria-invalid')).toBe('true');
    expect(root(fixture).querySelector('#new-email-error')).not.toBeNull();
    const passwordError = root(fixture).querySelector('#new-password-error') as HTMLElement;
    expect(passwordError.textContent).toContain('Zeichen');
    expect(password.getAttribute('aria-invalid')).toBe('true');
    expect(ids(password)).toEqual(['new-password-error', 'new-password-hint']);
    expect(root(fixture).querySelector('#new-password-hint')).not.toBeNull();

    // E-Mail korrigieren, ohne erneut abzusenden.
    type(fixture, 'newEmail', 'eltern@beispiel.invalid');
    fixture.detectChanges();
    expect(email.getAttribute('aria-invalid')).toBeNull();
    expect(email.getAttribute('aria-describedby')).toBeNull();
    expect(root(fixture).querySelector('#new-email-error')).toBeNull();
    // Passwortfehler bleibt, bis das Passwort passt.
    expect(root(fixture).querySelector('#new-password-error')).not.toBeNull();

    type(fixture, 'newPassword', 'Sicher123456!x');
    fixture.detectChanges();
    expect(root(fixture).querySelector('#new-password-error')).toBeNull();
    expect(password.getAttribute('aria-invalid')).toBeNull();
    expect(ids(password)).toEqual(['new-password-hint']);

    expect(signIn).not.toHaveBeenCalled();
    expect(firebase.calls.some((c) => c === 'anonymous' || c.startsWith('invite:') || c.startsWith('claim:'))).toBe(false);
  });

  it('verknüpft den Wiederholungsfehler und entfernt ihn bei passender Eingabe', async () => {
    const fixture = await render();
    type(fixture, 'code', 'PLATZHALTER');
    type(fixture, 'newEmail', 'eltern@beispiel.invalid');
    type(fixture, 'newPassword', 'Sicher123456!x');
    type(fixture, 'newRepeat', 'anders');
    submit(fixture);
    await fixture.whenStable();
    fixture.detectChanges();

    const repeat = field(fixture, 'newRepeat');
    expect(repeat.getAttribute('aria-invalid')).toBe('true');
    expect(ids(repeat)).toEqual(['new-repeat-error']);
    expect(root(fixture).querySelector('#new-repeat-error')?.getAttribute('role')).toBe('alert');

    type(fixture, 'newRepeat', 'Sicher123456!x');
    fixture.detectChanges();
    expect(root(fixture).querySelector('#new-repeat-error')).toBeNull();
    expect(repeat.getAttribute('aria-invalid')).toBeNull();
    expect(repeat.getAttribute('aria-describedby')).toBeNull();
    expect(signIn).not.toHaveBeenCalled();
  });

  it('zeigt Hinweise erst nach dem Absenden und behält das Verhalten bei leerem Code (SCRUM-414)', async () => {
    const fixture = await render();
    type(fixture, 'newEmail', 'ohne-at');
    fixture.detectChanges();
    expect(root(fixture).querySelector('#new-email-error')).toBeNull();

    submit(fixture);
    await fixture.whenStable();
    fixture.detectChanges();
    expect(root(fixture).querySelector('#code-error')).not.toBeNull();
    expect(root(fixture).querySelector('#new-email-error')).toBeNull();
    expect(signIn).not.toHaveBeenCalled();
  });
});

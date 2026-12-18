import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { AuthService } from '../../core/auth/auth.service';
import { FakeFirebase, provideFakeFirebase } from '../../core/testing/fake-firebase';
import { Login } from './login';

/** Passwortfeld: der Anzeigen-Schalter gehört nicht zum Feldnamen (SCRUM-424). */
describe('Login – Passwortfeld-Name', () => {
  async function render() {
    const firebase = new FakeFirebase();
    await TestBed.configureTestingModule({
      imports: [Login],
      providers: [provideRouter([]), ...provideFakeFirebase(firebase)],
    }).compileComponents();
    TestBed.inject(AuthService).start(0);
    const fixture = TestBed.createComponent(Login);
    await fixture.whenStable();
    return fixture;
  }

  const root = (fixture: { nativeElement: unknown }) => fixture.nativeElement as HTMLElement;
  /** Name des Feldes wie ihn Hilfstechnologien aus dem Label ableiten. */
  const labelText = (input: HTMLInputElement) => Array.from(input.labels ?? []).map((label) => label.textContent?.trim()).join(' ');

  it('nennt das Passwortfeld „Passwort“, auch nachdem der Schalter umgeschaltet wurde', async () => {
    const fixture = await render();
    const input = root(fixture).querySelector('input[name="password"]') as HTMLInputElement;
    expect(labelText(input)).toBe('Passwort');
    expect(input.labels?.[0].querySelector('.reveal')).toBeNull();

    const reveal = root(fixture).querySelector('.reveal') as HTMLButtonElement;
    expect(reveal.getAttribute('aria-label')).toBe('Passwort anzeigen');
    reveal.click();
    fixture.detectChanges();
    expect(input.getAttribute('type')).toBe('text');
    expect(labelText(input)).toBe('Passwort');
    expect(reveal.getAttribute('aria-label')).toBe('Passwort verbergen');
  });

  it('nennt das neue Passwortfeld „Passwort festlegen“ und den Schalter eigenständig', async () => {
    const fixture = await render();
    (root(fixture).querySelector('#tab-code') as HTMLButtonElement).click();
    fixture.detectChanges();
    await fixture.whenStable();
    const input = root(fixture).querySelector('input[name="newPassword"]') as HTMLInputElement;
    expect(labelText(input)).toBe('Passwort festlegen');
    expect(input.labels?.[0].querySelector('.reveal')).toBeNull();

    const reveal = root(fixture).querySelector('.reveal') as HTMLButtonElement;
    reveal.click();
    fixture.detectChanges();
    expect(labelText(input)).toBe('Passwort festlegen');
    expect(reveal.getAttribute('aria-label')).toBe('Passwort verbergen');
  });
});

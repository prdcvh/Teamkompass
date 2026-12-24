import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { AuthService } from '../../core/auth/auth.service';
import { LAST_TEAM_KEY } from '../../core/team/current-team.service';
import { FakeFirebase, provideFakeFirebase } from '../../core/testing/fake-firebase';
import { Register } from './register';

const CODE = 'ABCDEFGHJKLMNPQR';

/** Passwortfeld: der Anzeigen-Schalter gehört nicht zum Feldnamen (SCRUM-475, wie SCRUM-424). */
describe('Registrierung – Passwortfeld-Name', () => {
  async function render() {
    localStorage.removeItem(LAST_TEAM_KEY);
    const firebase = new FakeFirebase();
    await TestBed.configureTestingModule({
      imports: [Register],
      providers: [provideRouter([]), ...provideFakeFirebase(firebase), { provide: ActivatedRoute, useValue: { snapshot: { queryParamMap: convertToParamMap({ code: CODE }) } } }],
    }).compileComponents();
    TestBed.inject(AuthService).start(0);
    firebase.auth.emit(null);
    await TestBed.inject(AuthService).whenResolved();
    const fixture = TestBed.createComponent(Register);
    await fixture.whenStable();
    fixture.detectChanges();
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
});

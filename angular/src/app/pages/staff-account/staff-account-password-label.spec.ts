import { TestBed } from '@angular/core/testing';
import { ActivatedRoute } from '@angular/router';
import { SessionService } from '../../core/auth/session.service';
import { FakeFirebase, provideFakeFirebase } from '../../core/testing/fake-firebase';
import { StaffAccount } from './staff-account';

/** Passwortfeld: der Anzeigen-Schalter gehört nicht zum Feldnamen (SCRUM-475, wie SCRUM-424). */
describe('StaffAccount – Passwortfeld-Name', () => {
  async function render() {
    const firebase = new FakeFirebase();
    TestBed.configureTestingModule({
      providers: [...provideFakeFirebase(firebase), { provide: ActivatedRoute, useValue: { snapshot: { data: { role: 'trainer' } } } }],
    });
    TestBed.inject(SessionService).role.set('trainer');
    const fixture = TestBed.createComponent(StaffAccount);
    await fixture.whenStable();
    fixture.detectChanges();
    return fixture;
  }

  const root = (fixture: { nativeElement: unknown }) => fixture.nativeElement as HTMLElement;
  /** Name des Feldes wie ihn Hilfstechnologien aus dem Label ableiten. */
  const labelText = (input: HTMLInputElement) => Array.from(input.labels ?? []).map((label) => label.textContent?.replace(/\s+/g, ' ').trim()).join(' ');

  it('nennt das Passwortfeld nur nach seinem Feldtext, auch nachdem der Schalter umgeschaltet wurde', async () => {
    const fixture = await render();
    const input = root(fixture).querySelector('input[name="password"]') as HTMLInputElement;
    expect(labelText(input)).toBe('Passwort (mind. 12 Zeichen, Groß-/Kleinbuchstaben und Ziffer)');
    expect(input.labels?.[0].querySelector('.reveal')).toBeNull();

    const reveal = root(fixture).querySelector('.reveal') as HTMLButtonElement;
    expect(reveal.getAttribute('aria-label')).toBe('Passwort anzeigen');
    reveal.click();
    fixture.detectChanges();
    expect(input.getAttribute('type')).toBe('text');
    expect(labelText(input)).toBe('Passwort (mind. 12 Zeichen, Groß-/Kleinbuchstaben und Ziffer)');
    expect(reveal.getAttribute('aria-label')).toBe('Passwort verbergen');
  });
});

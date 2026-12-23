import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { AuthService } from '../../core/auth/auth.service';
import { FakeFirebase, provideFakeFirebase } from '../../core/testing/fake-firebase';
import { infoText } from '../../core/testing/info-text';
import { visibleText } from '../../core/testing/visible-text';
import { Login } from './login';

// SCRUM-467: Auf der Anmeldeseite steht nur, was jetzt zu tun ist; die Erklärung zum Code liegt hinter dem „?“.
describe('Anmeldung: kompakte Darstellung (SCRUM-467)', () => {
  async function render() {
    await TestBed.configureTestingModule({ imports: [Login], providers: [provideRouter([]), ...provideFakeFirebase(new FakeFirebase())] }).compileComponents();
    TestBed.inject(AuthService).start(0);
    const fixture = TestBed.createComponent(Login);
    await fixture.whenStable();
    const page = fixture.nativeElement as HTMLElement;
    const click = async (selector: string) => {
      page.querySelector<HTMLButtonElement>(selector)!.click();
      fixture.detectChanges();
      await fixture.whenStable();
    };
    return { page, click };
  }

  it('Einladungscode: nächster Schritt und Passwortregel sichtbar, Gerätewechsel und geteilter Zugang hinter dem Info-Knopf', async () => {
    const { page, click } = await render();
    await click('#tab-code');
    const form = page.querySelector('form')!;
    expect(visibleText(form)).toContain('Gib den Code von deinem Trainer ein und lege E-Mail und Passwort fest.');
    expect(visibleText(form)).toContain('Mindestens 12 Zeichen');
    expect(visibleText(form)).not.toContain('jedem Gerät');
    expect(infoText(form)).toContain('auf jedem Gerät unter „Anmelden“');
    expect(infoText(form)).toContain('Eltern und Spieler können sich einen Zugang teilen.');
  });

  it('Passwort vergessen: ein kurzer Satz', async () => {
    const { page, click } = await render();
    await click('#reset-open');
    expect(page.querySelector('form .hint')?.textContent?.trim()).toBe('Gib deine E-Mail-Adresse ein. Du bekommst einen Link für ein neues Passwort.');
  });
});

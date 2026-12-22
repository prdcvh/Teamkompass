import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { App } from './app';
import { routes } from './app.routes';
import { AuthService } from './core/auth/auth.service';
import { AppUpdateService } from './core/device/app-update.service';
import { FakeFirebase, provideFakeFirebase } from './core/testing/fake-firebase';

describe('App', () => {
  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [App],
      providers: [provideRouter(routes)],
    }).compileComponents();
  });

  it('should create the app', () => {
    const fixture = TestBed.createComponent(App);
    expect(fixture.componentInstance).toBeTruthy();
  });
});

/** SCRUM-498: Die mobile Anmeldeseite erhält den Hinweis außerhalb der überlagernden Karte. */
describe('App – Versionshinweis', () => {
  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [App],
      providers: [provideRouter([]), ...provideFakeFirebase(new FakeFirebase())],
    }).compileComponents();
  });

  it('stellt den Hinweis bei abgemeldetem Nutzer vor die Seite und nutzt nach der Anmeldung wieder die schwebende Karte', () => {
    const fixture = TestBed.createComponent(App);
    const auth = TestBed.inject(AuthService);
    const update = TestBed.inject(AppUpdateService);
    auth.status.set('signedOut');
    update.ready.set(true);
    fixture.detectChanges();

    const root = fixture.nativeElement as HTMLElement;
    const banner = root.querySelector('.update')!;
    expect(banner.classList.contains('signed-out')).toBe(true);
    expect(banner.nextElementSibling?.tagName).toBe('ROUTER-OUTLET');
    expect(banner.textContent).toContain('Neue Version verfügbar');

    auth.status.set('ready');
    fixture.detectChanges();
    expect(root.querySelector('.update')?.classList.contains('signed-out')).toBe(false);
    const reload = vi.spyOn(update, 'reload').mockImplementation(() => undefined);
    root.querySelector<HTMLButtonElement>('.update button')?.click();
    expect(reload).toHaveBeenCalledOnce();
  });
});

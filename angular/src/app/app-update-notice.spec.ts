import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { App } from './app';
import { AuthService, type AuthStatus } from './core/auth/auth.service';
import { AppUpdateService } from './core/device/app-update.service';
import { provideFakeFirebase, FakeFirebase } from './core/testing/fake-firebase';

/** SCRUM-498: Vor der Anmeldung darf „Neue Version verfügbar“ nicht über Links und Knöpfen schweben. */
describe('App – Hinweis auf eine neue Version', () => {
  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [App],
      providers: [provideRouter([]), ...provideFakeFirebase(new FakeFirebase())],
    }).compileComponents();
  });

  async function render(status: AuthStatus) {
    const fixture = TestBed.createComponent(App);
    TestBed.inject(AppUpdateService).ready.set(true);
    TestBed.inject(AuthService).status.set(status);
    await fixture.whenStable();
    const root = fixture.nativeElement as HTMLElement;
    const notices = root.querySelectorAll('.update');
    expect(notices.length).toBe(1);
    return { notice: notices[0], outlet: root.querySelector('router-outlet')! };
  }

  const before = (a: Node, b: Node) => !!(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);

  it('steht ohne Anmeldung im Seitenfluss vor der Seite', async () => {
    const { notice, outlet } = await render('signedOut');
    expect(notice.classList).toContain('in-flow');
    expect(before(notice, outlet)).toBe(true);
  });

  it('schwebt nach der Anmeldung wie bisher', async () => {
    const { notice, outlet } = await render('ready');
    expect(notice.classList).not.toContain('in-flow');
    expect(before(outlet, notice)).toBe(true);
  });
});

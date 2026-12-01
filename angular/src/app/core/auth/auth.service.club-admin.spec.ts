import { TestBed } from '@angular/core/testing';
import { LAST_TEAM_KEY } from '../team/current-team.service';
import { FakeFirebase, provideFakeFirebase } from '../testing/fake-firebase';
import { AuthService } from './auth.service';
import { SessionService } from './session.service';

/** Vereinsadmin ohne eigenes Team (SCRUM-289): angemeldet bleiben, nur die Vereinsübersicht. */
describe('AuthService – Vereinsadmin ohne Team', () => {
  let firebase: FakeFirebase;
  let auth: AuthService;
  let session: SessionService;

  beforeEach(() => {
    localStorage.removeItem(LAST_TEAM_KEY);
    firebase = new FakeFirebase();
    TestBed.configureTestingModule({ providers: [...provideFakeFirebase(firebase)] });
    auth = TestBed.inject(AuthService);
    session = TestBed.inject(SessionService);
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
  });
  afterEach(() => vi.restoreAllMocks());

  it('ohne Team, aber Vereinsadmin: angemeldet im Zustand „clubAdmin“, ohne Rolle und ohne Fehlermeldung', async () => {
    firebase.registration.adminClubs = [{ clubId: 'A', name: 'Verein A', logoUrl: null }];
    auth.start(0);
    await auth.signInTrainer('jugendleiter@verein.de', 'x');
    await vi.waitFor(() => expect(auth.status()).toBe('clubAdmin'));
    expect(auth.error()).toBe('');
    expect(session.role()).toBeNull();
    expect(session.uid()).toBe('uid-1');
    expect(session.email()).toBe('jugendleiter@verein.de');
    // Kein Team geöffnet: das Konto des „geöffneten Teams“ gibt es nicht.
    expect(auth.user).toBeNull();
    expect(firebase.calls.filter((call) => call === 'signOut')).toHaveLength(0);
  });

  it('ohne Team und ohne Adminrecht bleibt es bei „kein Zugang“ (Abmeldung)', async () => {
    auth.start(0);
    await auth.signInTrainer('fremd@verein.de', 'x');
    await vi.waitFor(() => expect(auth.status()).toBe('signedOut'));
    expect(auth.error()).toContain('keinen gültigen Zugang');
  });

  it('Vereinsadmin MIT Team öffnet wie bisher sein Team', async () => {
    firebase.registration.adminClubs = [{ clubId: 'A', name: 'Verein A', logoUrl: null }];
    firebase.access.members.set('uid-1', { role: 'trainer', playerId: null });
    auth.start(0);
    await auth.signInTrainer('coach@verein.de', 'x');
    await vi.waitFor(() => expect(auth.status()).toBe('ready'));
    expect(session.role()).toBe('trainer');
  });

  it('nach dem Einlösen eines Admincodes: Zugang neu geprüft, ohne Team', async () => {
    auth.start(0);
    auth.beginRegistration();
    await auth.signInTrainer('neu@verein.de', 'x');
    firebase.registration.adminClubs = [{ clubId: 'A', name: 'Verein A', logoUrl: null }];
    await auth.completeRegistration({ uid: 'uid-1', isAnonymous: false, email: 'neu@verein.de' }, null);
    expect(auth.status()).toBe('clubAdmin');
  });

  it('Abmelden aus dem Zustand „clubAdmin“ leert alles', async () => {
    firebase.registration.adminClubs = [{ clubId: 'A', name: 'Verein A', logoUrl: null }];
    auth.start(0);
    await auth.signInTrainer('jugendleiter@verein.de', 'x');
    await vi.waitFor(() => expect(auth.status()).toBe('clubAdmin'));
    await auth.signOut();
    expect(auth.status()).toBe('signedOut');
    expect(session.uid()).toBeNull();
  });
});

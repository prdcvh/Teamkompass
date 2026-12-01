import { TestBed } from '@angular/core/testing';
import { AuthService } from '../auth/auth.service';
import { SessionService } from '../auth/session.service';
import { CurrentTeam, LAST_TEAM_KEY } from '../team/current-team.service';
import { FakeFirebase, provideFakeFirebase } from '../testing/fake-firebase';
import type { ClubInvite } from './registration';
import { RegistrationService } from './registration.service';

const CODE = 'ABCDEFGHJKLMNPQR';
const invite = (extra: Partial<ClubInvite> = {}): ClubInvite => ({
  code: CODE,
  kind: 'club',
  clubId: 'Club0000000000000001',
  teamId: 'Team0000000000000001',
  expiresAt: new Date(Date.now() + 86_400_000),
  email: null,
  ...extra,
});
const account = { code: 'abcd-efgh-jklm-npqr', email: 'neu@verein.de', password: 'Sicher12345678', repeat: 'Sicher12345678' };
const team = { clubName: 'SV Muster', ageGroup: 'U11', teamName: 'SV Muster U11' };

describe('RegistrationService', () => {
  let firebase: FakeFirebase;
  let reg: RegistrationService;
  let auth: AuthService;

  beforeEach(async () => {
    localStorage.removeItem(LAST_TEAM_KEY);
    firebase = new FakeFirebase();
    TestBed.configureTestingModule({ providers: [...provideFakeFirebase(firebase)] });
    auth = TestBed.inject(AuthService);
    reg = TestBed.inject(RegistrationService);
    auth.start(0);
    firebase.auth.emit(null);
    await auth.whenResolved();
    reg.begin('https://app.example');
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  });
  afterEach(() => vi.restoreAllMocks());

  it('legt das Konto an, schickt die Bestätigungsmail mit Rücksprung und meldet das neue Konto NICHT gleich wieder ab', async () => {
    await reg.createAccount(account);
    expect(reg.step()).toBe('verify');
    expect(firebase.registration.calls).toContain(`create:neu@verein.de:https://app.example/registrieren?code=${CODE}&weiter=1`);
    expect(firebase.calls).not.toContain('signOut');
    expect(auth.status()).toBe('signedOut');
  });

  it('lehnt ungültige Eingaben ab, ohne ein Konto anzulegen', async () => {
    await reg.createAccount({ ...account, code: 'falsch', password: 'kurz', repeat: 'kurz' });
    expect(reg.step()).toBe('account');
    expect(reg.accountErrors().code).toBeTruthy();
    expect(reg.accountErrors().password).toBeTruthy();
    expect(firebase.registration.calls).toEqual([]);
  });

  it('geht ohne bestätigte E-Mail nicht weiter', async () => {
    firebase.registration.invites.set(CODE, invite());
    await reg.createAccount(account);
    await reg.checkVerified();
    expect(reg.step()).toBe('verify');
    expect(reg.error()).toContain('noch nicht bestätigt');
    expect(firebase.registration.calls).not.toContain(`invite:${CODE}`);
  });

  it('Vereinscode: nach Bestätigung Verein und Team anlegen, danach direkt im neuen Team als Trainer', async () => {
    firebase.registration.invites.set(CODE, invite());
    firebase.teams.memberships.set('new-coach', [{ teamId: 'Team0000000000000001', role: 'trainer', playerId: null, expiresAt: null }]);
    await reg.createAccount(account);
    firebase.registration.verified = true;
    await reg.checkVerified();
    expect(reg.step()).toBe('team');
    expect(reg.invite()?.kind).toBe('club');
    expect(await reg.createTeam(team)).toBe(true);
    const writes = firebase.registration.committed[0];
    expect(writes[0]).toEqual({ kind: 'delete', path: ['clubInvites', CODE] });
    expect(writes.map((write) => write.path.join('/'))).toContain('clubs/Club0000000000000001/admins/new-coach');
    await vi.waitFor(() => expect(auth.status()).toBe('ready'));
    expect(TestBed.inject(SessionService).role()).toBe('trainer');
    expect(TestBed.inject(CurrentTeam).id()).toBe('Team0000000000000001');
    expect(localStorage.getItem(LAST_TEAM_KEY)).toBe('Team0000000000000001');
  });

  it('Beitrittscode: zeigt den Vereinsnamen und legt nur das Team an', async () => {
    firebase.registration.invites.set(CODE, invite({ kind: 'team', clubId: 'fc-x' }));
    firebase.registration.clubNames.set('fc-x', 'FC X');
    firebase.registration.verified = true;
    await reg.createAccount(account);
    await reg.checkVerified();
    expect(reg.clubName()).toBe('FC X');
    expect(await reg.createTeam({ ...team, clubName: '' })).toBe(true);
    expect(firebase.registration.committed[0].map((write) => write.path[0])).toEqual(['clubInvites', 'teams', 'teams']);
  });

  it('Trainercode (SCRUM-183): ohne Eingaben dem bestehenden Team beitreten', async () => {
    firebase.registration.invites.set(CODE, invite({ kind: 'trainer', clubId: 'fc-x', teamId: 'U14', teamName: 'FC X U14' }));
    firebase.registration.clubNames.set('fc-x', 'FC X');
    firebase.registration.verified = true;
    await reg.createAccount(account);
    await reg.checkVerified();
    expect(reg.step()).toBe('team');
    expect(reg.clubName()).toBe('FC X');
    expect(reg.invite()?.teamName).toBe('FC X U14');
    expect(await reg.createTeam({ clubName: '', ageGroup: '', teamName: '' })).toBe(true);
    expect(firebase.registration.committed[0].map((write) => write.path.join('/'))).toEqual([`clubInvites/${CODE}`, 'teams/U14/members/new-coach']);
  });

  it('Admincode (SCRUM-289): ohne Eingaben Vereinsadmin werden, danach ohne Team in der Vereinsübersicht', async () => {
    firebase.registration.invites.set(CODE, invite({ kind: 'admin', clubId: 'fc-x', teamId: '' }));
    firebase.registration.clubNames.set('fc-x', 'FC X');
    firebase.registration.verified = true;
    await reg.createAccount(account);
    await reg.checkVerified();
    expect(reg.step()).toBe('team');
    expect(reg.clubName()).toBe('FC X');
    firebase.registration.adminClubs = [{ clubId: 'fc-x', name: 'FC X', logoUrl: null }];
    expect(await reg.createTeam({ clubName: '', ageGroup: '', teamName: '' })).toBe(true);
    expect(firebase.registration.committed[0].map((write) => write.path.join('/'))).toEqual([`clubInvites/${CODE}`, 'clubs/fc-x/admins/new-coach']);
    expect(auth.status()).toBe('clubAdmin');
    expect(TestBed.inject(SessionService).role()).toBeNull();
  });

  it('meldet benutzte, abgelaufene oder fremd gebundene Codes verständlich und bleibt im ersten Schritt', async () => {
    firebase.registration.verified = true;
    await reg.createAccount(account);
    await reg.checkVerified();
    expect(reg.step()).toBe('account');
    expect(reg.error()).toContain('gibt es nicht');

    firebase.registration.invites.set(CODE, invite({ email: 'chef@verein.de' }));
    await reg.checkVerified();
    expect(reg.error()).toContain('andere E-Mail');

    firebase.registration.invites.set(CODE, invite({ expiresAt: new Date(Date.now() - 1000) }));
    await reg.checkVerified();
    expect(reg.error()).toContain('abgelaufen');
  });

  it('verweigern die Regeln das Anlegen, gibt es eine klare Meldung und kein Team', async () => {
    firebase.registration.invites.set(CODE, invite());
    firebase.registration.verified = true;
    await reg.createAccount(account);
    await reg.checkVerified();
    firebase.registration.commitError = Object.assign(new Error('denied'), { code: 'permission-denied' });
    expect(await reg.createTeam(team)).toBe(false);
    expect(reg.error()).toContain('Code ist inzwischen benutzt');
    expect(reg.step()).toBe('team');
    expect(auth.status()).toBe('signedOut');
  });

  it('bestehendes Konto: anmelden und mit bestätigter E-Mail direkt zum Team-Schritt', async () => {
    firebase.registration.invites.set(CODE, invite());
    firebase.registration.verified = true;
    await reg.signIn({ code: CODE, email: 'neu@verein.de', password: 'egal' });
    expect(reg.step()).toBe('verify');
    await reg.checkVerified();
    expect(reg.step()).toBe('team');
    // Die Anmeldung allein meldet das teamlose Konto nicht ab.
    expect(firebase.calls.filter((call) => call === 'signOut')).toEqual([]);
  });

  it('Seite verlassen ohne fertige Registrierung meldet das angefangene Konto ab', async () => {
    await reg.createAccount(account);
    await reg.leave();
    expect(firebase.calls).toContain('signOut');
  });
});

/** SCRUM-290: Code mit dem schon angemeldeten Konto einlösen (ohne Abmelden). */
describe('RegistrationService – schon angemeldet (SCRUM-290)', () => {
  let firebase: FakeFirebase;
  let reg: RegistrationService;
  let auth: AuthService;
  const trainerA = { teamId: 'A', role: 'trainer', playerId: null, expiresAt: null };

  async function setup(memberships: unknown[]): Promise<void> {
    localStorage.clear();
    localStorage.setItem(LAST_TEAM_KEY, 'A');
    firebase = new FakeFirebase();
    firebase.teams.memberships.set('uid-1', memberships as never);
    firebase.teams.metas.set('A', { name: 'SV Muster U11', label: 'U11', clubId: 'c1', clubName: 'SV Muster', logoUrl: null });
    firebase.teams.metas.set('U14', { name: 'SV Muster U14', label: 'U14', clubId: 'c1', clubName: 'SV Muster', logoUrl: null });
    firebase.registration.verified = true;
    TestBed.configureTestingModule({ providers: [...provideFakeFirebase(firebase)] });
    auth = TestBed.inject(AuthService);
    reg = TestBed.inject(RegistrationService);
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    auth.start(0);
    await auth.signInTrainer('coach@verein.de', 'x');
    await vi.waitFor(() => expect(auth.status()).toBe('ready'));
    reg.begin('https://app.example');
  }
  afterEach(() => {
    vi.restoreAllMocks();
    localStorage.clear();
  });

  it('Trainer löst einen Trainercode ein, bleibt angemeldet und landet im neuen Team', async () => {
    await setup([trainerA]);
    firebase.registration.invites.set(CODE, invite({ kind: 'trainer', clubId: 'c1', teamId: 'U14', teamName: 'SV Muster U14' }));
    expect(reg.useSignedInAccount()).toBe(true);
    await reg.joinWithSignedInAccount('abcd-efgh-jklm-npqr');
    expect(reg.step()).toBe('team');
    // Erst der Beitritt legt den Zugang an.
    firebase.teams.memberships.set('uid-1', [trainerA, { teamId: 'U14', role: 'trainer', playerId: null, expiresAt: null }]);
    expect(await reg.createTeam({ clubName: '', ageGroup: '', teamName: '' })).toBe(true);
    expect(firebase.registration.committed[0].map((write) => write.path.join('/'))).toEqual([`clubInvites/${CODE}`, 'teams/U14/members/uid-1']);
    expect(reg.opened()).toBe(true);
    expect(auth.status()).toBe('ready');
    expect(TestBed.inject(CurrentTeam).id()).toBe('U14');
    expect(TestBed.inject(CurrentTeam).choices().map((choice) => choice.teamId).sort()).toEqual(['A', 'U14']);
    await reg.leave();
    expect(firebase.calls).not.toContain('signOut');
  });

  it('Trainer löst einen Admincode ein (SCRUM-289): wird Vereinsadmin, bleibt angemeldet und behält sein Team', async () => {
    await setup([trainerA]);
    firebase.registration.invites.set(CODE, invite({ kind: 'admin', clubId: 'c1', teamId: '' }));
    expect(reg.useSignedInAccount()).toBe(true);
    await reg.joinWithSignedInAccount(CODE);
    expect(reg.step()).toBe('team');
    firebase.registration.adminClubs = [{ clubId: 'c1', name: 'SV Muster', logoUrl: null }];
    expect(await reg.createTeam({ clubName: '', ageGroup: '', teamName: '' })).toBe(true);
    expect(firebase.registration.committed[0].map((write) => write.path.join('/'))).toEqual([`clubInvites/${CODE}`, 'clubs/c1/admins/uid-1']);
    expect(reg.opened()).toBe(true);
    expect(reg.error()).toBe('');
    expect(auth.status()).toBe('ready');
    expect(TestBed.inject(CurrentTeam).id()).toBe('A');
    await reg.leave();
    expect(firebase.calls).not.toContain('signOut');
  });

  it('ein Code für ein Team, in dem man schon Mitglied ist, wird nicht eingelöst', async () => {
    await setup([trainerA]);
    firebase.registration.invites.set(CODE, invite({ kind: 'trainer', clubId: 'c1', teamId: 'A', teamName: 'SV Muster U11' }));
    reg.useSignedInAccount();
    await reg.joinWithSignedInAccount(CODE);
    expect(reg.step()).toBe('account');
    expect(reg.error()).toContain('schon Mitglied');
    expect(firebase.registration.committed).toEqual([]);
  });

  it('ein Spieler- oder Eltern-Konto bekommt keinen Trainercode, und der Code bleibt unberührt', async () => {
    await setup([{ teamId: 'A', role: 'parent', playerId: 'p7', expiresAt: null }]);
    firebase.registration.invites.set(CODE, invite({ kind: 'trainer', clubId: 'c1', teamId: 'U14' }));
    reg.useSignedInAccount();
    await reg.joinWithSignedInAccount(CODE);
    expect(reg.error()).toContain('Spieler oder Elternteil');
    expect(reg.step()).toBe('account');
    expect(firebase.registration.calls).not.toContain(`invite:${CODE}`);
  });

  it('prüft das Format des Codes, ohne ihn anzufassen', async () => {
    await setup([trainerA]);
    reg.useSignedInAccount();
    await reg.joinWithSignedInAccount('falsch');
    expect(reg.accountErrors().code).toBeTruthy();
    expect(firebase.registration.calls).toEqual([]);
  });

  it('ohne Anmeldung gibt es kein Konto zum Verwenden', async () => {
    await setup([trainerA]);
    firebase.auth.emit(null);
    await vi.waitFor(() => expect(auth.status()).toBe('signedOut'));
    reg.begin('https://app.example');
    expect(reg.useSignedInAccount()).toBe(false);
  });
});

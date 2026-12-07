import { TestBed } from '@angular/core/testing';
import { type CanActivateChildFn, type CanActivateFn, Router, UrlTree, convertToParamMap } from '@angular/router';
import { AuthService } from './auth.service';
import { authGuard, guestGuard, memberViewGuard, registerGuard, teamChoiceGuard, trainerGuard } from './auth.guard';
import type { Role } from './role';
import { SessionService } from './session.service';

describe('Guards', () => {
  let resolve: () => void;
  const status = { value: 'loading' as string };

  beforeEach(() => {
    status.value = 'loading';
    const resolved = new Promise<void>((r) => (resolve = r));
    TestBed.configureTestingModule({
      providers: [{ provide: AuthService, useValue: { whenResolved: () => resolved, status: () => status.value } }],
    });
  });

  const run = (guard: CanActivateFn) => TestBed.runInInjectionContext(() => guard({} as never, {} as never));
  const path = (result: unknown) => TestBed.inject(Router).serializeUrl(result as UrlTree);

  it('authGuard wartet auf den Anmeldezustand, statt vorher etwas freizugeben', async () => {
    let settled = false;
    const pending = Promise.resolve(run(authGuard)).then((value) => {
      settled = true;
      return value;
    });
    await Promise.resolve();
    expect(settled).toBe(false);
    status.value = 'signedOut';
    resolve();
    expect(path(await pending)).toBe('/anmelden');
  });

  it('authGuard behält den Code eines Einladungslinks der bisherigen App beim Weiterleiten (SCRUM-169)', async () => {
    status.value = 'signedOut';
    resolve();
    const code = 'ab'.repeat(24);
    const route = (invite: string) => ({ queryParamMap: convertToParamMap({ invite }) }) as never;
    const withInvite = (invite: string) => TestBed.runInInjectionContext(() => authGuard(route(invite), {} as never));
    expect(path(await withInvite(code.toUpperCase()))).toBe(`/anmelden?invite=${code}`);
    // Ungültige Werte werden nicht weitergereicht.
    expect(path(await withInvite('<b>x</b>'))).toBe('/anmelden');
  });

  it('authGuard lässt Angemeldete durch', async () => {
    status.value = 'ready';
    resolve();
    expect(await run(authGuard)).toBe(true);
  });

  it('authGuard sperrt auch, wenn Firebase nicht erreichbar ist', async () => {
    status.value = 'unavailable';
    resolve();
    expect(path(await run(authGuard))).toBe('/anmelden');
  });

  it('registerGuard lässt auch Angemeldete auf die Seite zum Code-Einlösen (SCRUM-290)', async () => {
    for (const value of ['signedOut', 'ready', 'chooseTeam']) {
      status.value = value;
      resolve();
      expect(await run(registerGuard)).toBe(true);
    }
  });

  it('guestGuard schickt Angemeldete von der Anmeldeseite weg', async () => {
    status.value = 'ready';
    resolve();
    expect(path(await run(guestGuard))).toBe('/');
    TestBed.inject(SessionService).role.set('player');
    expect(path(await run(guestGuard))).toBe('/ansicht');
    status.value = 'signedOut';
    expect(await run(guestGuard)).toBe(true);
  });

  it.each<[Role | null, boolean]>([
    ['trainer', true],
    ['player', false],
    ['parent', false],
    ['physio', false],
    ['scout', false],
    [null, false],
  ])('trainerGuard für %s: %s', (role, allowed) => {
    TestBed.inject(SessionService).role.set(role);
    const result = TestBed.runInInjectionContext(() => (trainerGuard as CanActivateChildFn)({} as never, {} as never));
    if (allowed) expect(result).toBe(true);
    else expect(path(result)).toBe('/ansicht');
  });

  it.each<[Role | null, string | true]>([
    ['player', true],
    ['parent', true],
    ['physio', true],
    ['scout', true],
    ['trainer', '/start'],
    [null, '/start'],
  ])('memberViewGuard (/ansicht) für %s: %s', (role, expected) => {
    TestBed.inject(SessionService).role.set(role);
    const result = TestBed.runInInjectionContext(() => memberViewGuard({} as never, {} as never));
    if (expected === true) expect(result).toBe(true);
    else expect(path(result)).toBe(expected);
  });

  it('Vereinsadmin ohne Team (SCRUM-289): nur die Vereinsübersicht, alles andere führt dorthin', async () => {
    status.value = 'clubAdmin';
    resolve();
    const to = (url: string) => TestBed.runInInjectionContext(() => authGuard({} as never, { url } as never));
    expect(await to('/verein')).toBe(true);
    expect(await to('/verein/T1?x=1')).toBe(true);
    for (const url of ['/', '/start', '/kader', '/ansicht', '/vereinsfremd', '/events/e1/live']) expect(path(await to(url))).toBe('/verein');
    expect(path(await run(guestGuard))).toBe('/verein');
    expect(path(await run(teamChoiceGuard))).toBe('/verein');
    expect(path(TestBed.runInInjectionContext(() => (trainerGuard as CanActivateChildFn)({} as never, {} as never)))).toBe('/verein');
    expect(path(TestBed.runInInjectionContext(() => memberViewGuard({} as never, {} as never)))).toBe('/verein');
  });
});

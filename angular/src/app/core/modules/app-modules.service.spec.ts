import { TestBed } from '@angular/core/testing';
import type { Role } from '../auth/role';
import { SessionService } from '../auth/session.service';
import { MORE_GROUPS, NAV_ITEMS, TAB_ITEMS } from '../shell/navigation';
import { CurrentTeam } from '../team/current-team.service';
import { FakeFirebase, provideFakeFirebase } from '../testing/fake-firebase';
import { APP_MODULES, MODULE_IDS, groupsWithoutHidden, hiddenModulesFromDoc, withoutHidden } from './app-modules';
import { AppModulesService } from './app-modules.service';

describe('AppModulesService (persönliche Modulauswahl, SCRUM-479)', () => {
  let firebase: FakeFirebase;
  let session: SessionService;
  let team: CurrentTeam;
  let service: AppModulesService;

  function setup(configure?: (firebase: FakeFirebase) => void) {
    firebase = new FakeFirebase();
    configure?.(firebase);
    TestBed.configureTestingModule({ providers: provideFakeFirebase(firebase) });
    session = TestBed.inject(SessionService);
    team = TestBed.inject(CurrentTeam);
    service = TestBed.inject(AppModulesService);
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
  }
  afterEach(() => vi.restoreAllMocks());

  /** Wie AuthService: erst Team, dann Rolle und Konto. */
  async function signIn(uid = 'u1', teamId = 'U14', role: Role = 'trainer') {
    team.select(teamId);
    session.role.set(role);
    session.uid.set(uid);
    await service.whenReady();
    TestBed.tick();
  }
  const leave = () => {
    session.clear();
    TestBed.tick();
  };
  const hidden = () => [...service.hidden()];
  const gate = () => {
    let open!: () => void;
    const promise = new Promise<void>((resolve) => (open = resolve));
    return { promise, open: () => open() };
  };

  it('Standard: ohne gespeicherte Auswahl sind alle Module sichtbar und nichts wird geschrieben', async () => {
    setup();
    await signIn();
    expect(service.load()).toBe('ready');
    expect(MODULE_IDS.every((id) => service.isVisible(id))).toBe(true);
    expect(firebase.modules.calls).toEqual(['watch:U14/u1']);
  });

  it('blendet aus, speichert je Trainer und Team und behält die Auswahl nach erneuter Anmeldung', async () => {
    setup();
    await signIn();
    await service.setVisible('knowledge', false);
    await service.setVisible('reifekompass', false);
    expect(hidden().sort()).toEqual(['knowledge', 'reifekompass']);
    expect(service.isVisible('opponents')).toBe(true);
    expect(firebase.modules.docs.get('U14/u1')).toEqual({ hidden: ['reifekompass', 'knowledge'] });

    leave();
    expect(hidden()).toEqual([]);
    await signIn();
    expect(hidden().sort()).toEqual(['knowledge', 'reifekompass']);
    await service.setVisible('knowledge', true);
    expect(hidden()).toEqual(['reifekompass']);
  });

  it('zwei Teams und zwei Trainer haben getrennte Auswahlen', async () => {
    setup();
    await signIn('u1', 'U14');
    await service.setVisible('knowledge', false);
    leave();
    await signIn('u1', 'U19');
    expect(hidden()).toEqual([]);
    await service.setVisible('reifekompass', false);
    leave();
    await signIn('u2', 'U14');
    expect(hidden()).toEqual([]);
    leave();
    await signIn('u1', 'U14');
    expect(hidden()).toEqual(['knowledge']);
    expect(firebase.modules.docs.get('U19/u1')).toEqual({ hidden: ['reifekompass'] });
    expect(firebase.modules.docs.has('U14/u2')).toBe(false);
  });

  it('Teamwechsel: der alte Stand gilt sofort nicht mehr, und eine späte Antwort zum alten Team ändert nichts', async () => {
    const slow = gate();
    setup((fake) => {
      fake.modules.docs.set('U14/u1', { hidden: ['opponents'] });
      fake.modules.watchGate = slow.promise;
    });
    team.select('U14');
    session.role.set('trainer');
    session.uid.set('u1');
    TestBed.tick();
    expect(service.load()).toBe('loading');
    leave();
    firebase.modules.watchGate = null;
    await signIn('u1', 'U15');
    slow.open();
    await new Promise((resolve) => setTimeout(resolve));
    TestBed.tick();
    expect(hidden()).toEqual([]);
    expect([...firebase.modules.listeners.keys()]).toEqual(['U15/u1']);
  });

  it('Teamwechsel während des Speicherns: geschrieben wird nur ins Team beim Klick, das neue Team bleibt unberührt', async () => {
    setup();
    await signIn('u1', 'U14');
    const slow = gate();
    firebase.modules.saveGate = slow.promise;
    const saving = service.setVisible('knowledge', false);
    leave();
    await signIn('u1', 'U15');
    slow.open();
    await saving;
    expect(firebase.modules.docs.get('U14/u1')).toEqual({ hidden: ['knowledge'] });
    expect(firebase.modules.docs.has('U15/u1')).toBe(false);
    expect(hidden()).toEqual([]);
    expect(service.saveState()).toBe('idle');
  });

  it('Hin- und Rückwechsel: ein Speicherfehler von vorher meldet sich nicht im neu geöffneten Team', async () => {
    setup();
    await signIn('u1', 'U14');
    const slow = gate();
    firebase.modules.saveGate = slow.promise;
    firebase.modules.saveError = { code: 'permission-denied' };
    const saving = service.setVisible('knowledge', false);
    leave();
    await signIn('u1', 'U14');
    slow.open();
    await saving;
    expect(service.saveState()).toBe('idle');
  });

  it('Lesen verweigert (Regel noch nicht veröffentlicht): alle Module sichtbar, kein Schreiben, erneuter Versuch möglich', async () => {
    setup((fake) => {
      fake.modules.docs.set('U14/u1', { hidden: ['knowledge'] });
      fake.modules.watchError = { code: 'permission-denied' };
    });
    await signIn();
    expect(service.load()).toBe('error');
    expect(hidden()).toEqual([]);
    await service.setVisible('reifekompass', false);
    expect(firebase.modules.docs.get('U14/u1')).toEqual({ hidden: ['knowledge'] });
    firebase.modules.watchError = null;
    service.retry();
    await service.whenReady();
    expect(hidden()).toEqual(['knowledge']);
  });

  it('Speichern fehlgeschlagen: der gespeicherte Stand bleibt, ein neuer Versuch geht', async () => {
    setup((fake) => fake.modules.docs.set('U14/u1', { hidden: ['opponents'] }));
    await signIn();
    firebase.modules.saveError = { code: 'permission-denied' };
    await service.setVisible('knowledge', false);
    expect(service.saveState()).toBe('failed');
    expect(hidden()).toEqual(['opponents']);
    firebase.modules.saveError = null;
    await service.setVisible('knowledge', false);
    expect(service.saveState()).toBe('saved');
    expect(hidden().sort()).toEqual(['knowledge', 'opponents']);
  });

  it('schnelle Klicks hintereinander gehen nicht verloren', async () => {
    setup();
    await signIn();
    const slow = gate();
    firebase.modules.saveGate = slow.promise;
    const saves = [service.setVisible('knowledge', false), service.setVisible('reifekompass', false), service.setVisible('knowledge', true)];
    expect(hidden()).toEqual(['reifekompass']);
    slow.open();
    await Promise.all(saves);
    expect(hidden()).toEqual(['reifekompass']);
    expect(firebase.modules.docs.get('U14/u1')).toEqual({ hidden: ['reifekompass'] });
  });

  it('Zurücksetzen blendet alles wieder ein', async () => {
    setup((fake) => fake.modules.docs.set('U14/u1', { hidden: [...MODULE_IDS] }));
    await signIn();
    expect(service.hidden().size).toBe(MODULE_IDS.length);
    await service.reset();
    expect(hidden()).toEqual([]);
    expect(firebase.modules.docs.get('U14/u1')).toEqual({ hidden: [] });
  });

  it('andere Rollen: nichts wird gelesen, geschrieben oder ausgeblendet, auch wenn ein Dokument existiert', async () => {
    for (const role of ['player', 'parent', 'physio', 'scout'] as const) {
      TestBed.resetTestingModule();
      setup((fake) => fake.modules.docs.set('U14/u1', { hidden: [...MODULE_IDS] }));
      await signIn('u1', 'U14', role);
      expect(MODULE_IDS.every((id) => service.isVisible(id))).toBe(true);
      await service.setVisible('knowledge', false);
      expect(firebase.modules.calls).toEqual([]);
    }
  });

  it('wartet höchstens die vorgegebene Zeit; die Seiten erscheinen dann mit allen Modulen', async () => {
    setup((fake) => (fake.modules.watchGate = new Promise(() => undefined)));
    team.select('U14');
    session.role.set('trainer');
    session.uid.set('u1');
    await service.whenReady(5);
    expect(service.load()).toBe('loading');
    expect(hidden()).toEqual([]);
  });

  it('liest nur bekannte Kennungen; ein unlesbares Dokument blendet nichts aus', () => {
    expect([...hiddenModulesFromDoc({ hidden: ['knowledge', 'settings', 7] })]).toEqual(['knowledge']);
    for (const data of [null, {}, { hidden: 'knowledge' }, { hidden: null }]) expect(hiddenModulesFromDoc(data).size).toBe(0);
  });

  it('Navigation: nur die gewählten Module fallen weg, Pflichtbereiche nie, leere Gruppen verschwinden', () => {
    const all = new Set(MODULE_IDS);
    expect(withoutHidden(NAV_ITEMS, new Set())).toBe(NAV_ITEMS);
    expect(withoutHidden(TAB_ITEMS, all).map((item) => item.path)).toEqual(['/start', '/events', '/kader']);
    const groups = groupsWithoutHidden(MORE_GROUPS, all);
    expect(groups.map((group) => group.title)).toEqual(['Training und Wissen', 'Mannschaft', 'Verwaltung']);
    expect(groups.slice(0, 2).flatMap((group) => group.items.map((item) => item.path))).toEqual(['/planung', '/aufstellung', '/messplan']);
    expect(groups[2]).toEqual(MORE_GROUPS[3]);
    expect(groupsWithoutHidden([{ title: 'Nur Wissen', items: [{ path: '/wissen' }] }, { title: 'Rest', items: [{ path: '/kader' }] }], all).map((group) => group.title)).toEqual(['Rest']);
    // Jede Moduladresse gibt es wirklich in der Navigation.
    for (const { path } of APP_MODULES) if (path) expect(NAV_ITEMS.some((item) => item.path === path)).toBe(true);
  });
});

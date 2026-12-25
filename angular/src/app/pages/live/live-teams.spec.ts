import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { BehaviorSubject } from 'rxjs';
import { SessionService } from '../../core/auth/session.service';
import { WakeLockService } from '../../core/device/wake-lock.service';
import { OUTBOX_STORAGE_KEY, loadOutbox } from '../../core/live/live-outbox';
import { pointsFromDoc } from '../../core/points/points';
import { FakeFirebase, provideFakeFirebase } from '../../core/testing/fake-firebase';
import { Live } from './live';

/** Teams im Live-Modus (SCRUM-561): einteilen, gemeinsam Punkte geben, zurücknehmen, löschen. */
describe('Live: Teams (SCRUM-561)', () => {
  let clock = 3_000_000;
  let firebase: FakeFirebase;
  let route: BehaviorSubject<ReturnType<typeof convertToParamMap>>;

  beforeEach(() => {
    localStorage.removeItem('teamkompass-live-step');
    localStorage.removeItem(OUTBOX_STORAGE_KEY);
    clock = 3_000_000;
    vi.spyOn(Date, 'now').mockImplementation(() => clock);
  });
  afterEach(() => {
    localStorage.removeItem(OUTBOX_STORAGE_KEY);
    vi.restoreAllMocks();
  });

  async function render(prepare: () => void = () => undefined) {
    firebase = new FakeFirebase();
    for (const id of ['e1', 'e2']) firebase.events.events.set(id, { type: 'Training', title: `Training ${id}`, date: '2026-10-05', intensity: 2 });
    ['Anna', 'Ben', 'Cem', 'Dana', 'Eli'].forEach((name, index) => {
      firebase.players.players.set(`p${index + 1}`, { name: `${name} Muster`, positions: ['ST'], number: index + 1, birthdate: '2012-05-05', status: 'Fit' });
    });
    firebase.ratings.privateNotes.set('e1', new Map([['p1', { playerId: 'p1', note: 'Notiz', points: 2 }]]));
    prepare();
    route = new BehaviorSubject(convertToParamMap({ id: 'e1' }));
    TestBed.configureTestingModule({
      providers: [
        ...provideFakeFirebase(firebase),
        provideRouter([]),
        { provide: ActivatedRoute, useValue: { paramMap: route } },
        { provide: WakeLockService, useValue: { keepAwake: () => Promise.resolve(true), release: () => undefined } },
      ],
    });
    TestBed.inject(SessionService).role.set('trainer');
    TestBed.inject(SessionService).uid.set('uid-trainer');
    const fixture = TestBed.createComponent(Live);
    await fixture.whenStable();
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(find(fixture, '.players li')).not.toBeNull();
    });
    return fixture;
  }

  type Fixture = Awaited<ReturnType<typeof render>>;
  const root = (fixture: Fixture) => fixture.nativeElement as HTMLElement;
  const find = <T extends Element>(fixture: Fixture, selector: string) => root(fixture).querySelector<T>(selector);
  const all = <T extends Element>(fixture: Fixture, selector: string) => [...root(fixture).querySelectorAll<T>(selector)];
  const text = (element: Element | null | undefined) => element?.textContent?.replace(/\s+/g, ' ').trim() ?? '';
  const button = (fixture: Fixture, name: string) => {
    const found = all<HTMLButtonElement>(fixture, 'button').find((entry) => (entry.getAttribute('aria-label') ?? text(entry)) === name);
    if (!found) throw new Error(`Knopf „${name}“ fehlt`);
    return found;
  };
  const refresh = async (fixture: Fixture) => {
    fixture.detectChanges();
    await Promise.resolve();
    fixture.detectChanges();
  };
  const click = async (fixture: Fixture, name: string, afterMs = 400) => {
    clock += afterMs;
    button(fixture, name).click();
    await refresh(fixture);
  };
  const pick = async (fixture: Fixture, name: string) => {
    all<HTMLButtonElement>(fixture, '.pick').find((entry) => text(entry).startsWith(name))!.click();
    await refresh(fixture);
  };
  const submit = async (fixture: Fixture) => {
    clock += 400;
    find<HTMLFormElement>(fixture, '.team-form')!.dispatchEvent(new Event('submit', { cancelable: true }));
    await refresh(fixture);
  };
  const cards = (fixture: Fixture) => all(fixture, 'li.team').map((card) => `${text(card.querySelector('h3'))}: ${text(card.querySelector('.members'))}`);
  const points = (id: string) => pointsFromDoc(firebase.ratings.privateNotes.get('e1')?.get(id));
  const scores = () => ['p1', 'p2', 'p3', 'p4', 'p5'].map(points);
  const seed = () => {
    firebase.liveTeams.put('e1', 'rot', { name: 'Team Rot', color: 'red', order: 1 }, ['p1', 'p2']);
    firebase.liveTeams.put('e1', 'blau', { name: 'Team Blau', color: 'blue', order: 2 }, ['p3']);
  };
  const teamsView = async (prepare: () => void = seed) => {
    const fixture = await render(prepare);
    await click(fixture, 'Teams');
    clock += 400;
    return fixture;
  };

  it('öffnet mit der Spielerliste; der Umschalter zeigt die Teams und zurück', async () => {
    const fixture = await render();
    expect(all(fixture, 'li.player')).toHaveLength(5);
    expect(find(fixture, 'app-live-teams')).toBeNull();
    expect(text(find(fixture, 'h1'))).toBe('Training e1');
    await click(fixture, 'Teams');
    expect(all(fixture, 'li.player')).toHaveLength(0);
    expect(text(find(fixture, 'app-live-teams'))).toContain('Noch keine Teams');
    await click(fixture, 'Spieler');
    expect(all(fixture, 'li.player')).toHaveLength(5);
  });

  it('beim Suchen steht der Titel statt des Umschalters im Kopf (Platz für den Treffer), danach wieder der Umschalter', async () => {
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue({ bottom: 2000, height: 56 } as DOMRect);
    const fixture = await render(seed);
    window.dispatchEvent(new Event('resize'));
    await refresh(fixture);
    await click(fixture, 'Spieler suchen');
    expect(find(fixture, 'tk-segmented')).toBeNull();
    expect(find(fixture, 'h1')?.classList.contains('tk-sr-only')).toBe(false);
    await click(fixture, 'Alle anzeigen');
    expect(find(fixture, 'tk-segmented')).not.toBeNull();
  });

  it('Team anlegen: Farbe wählen, Spieler antippen, fertig; nur Kennungen werden gespeichert, die übrigen stehen unter „Ohne Team“', async () => {
    const fixture = await teamsView(() => undefined);
    await click(fixture, 'Team anlegen');
    const name = () => find<HTMLInputElement>(fixture, '.team-form input[type=text]')!;
    expect(name().value).toBe('Team Rot');
    find<HTMLInputElement>(fixture, '.color input[value=green]')!.dispatchEvent(new Event('change'));
    await refresh(fixture);
    expect(name().value).toBe('Team Grün');
    await pick(fixture, 'Anna');
    await pick(fixture, 'Cem');
    await submit(fixture);
    expect(cards(fixture)).toEqual(['Team Grün: Anna, Cem']);
    expect(text(find(fixture, '.without'))).toBe('Ohne Team (3): Ben, Dana, Eli');
    const [[id, saved]] = [...firebase.liveTeams.store('liveTeams', 'e1')];
    expect(saved).toEqual({ name: 'Team Grün', color: 'green', order: expect.any(Number) });
    expect([...firebase.liveTeams.store('liveTeamPlayers', 'e1').values()]).toEqual([{ playerId: 'p1', team: id }, { playerId: 'p3', team: id }]);
  });

  it('ein selbst geschriebener Name bleibt beim Farbwechsel; ein leerer wird zum Namen der Farbe', async () => {
    const fixture = await teamsView(() => undefined);
    await click(fixture, 'Team anlegen');
    const name = find<HTMLInputElement>(fixture, '.team-form input[type=text]')!;
    const type = async (value: string) => {
      name.value = value;
      name.dispatchEvent(new Event('input'));
      await refresh(fixture);
    };
    await type('Füchse');
    find<HTMLInputElement>(fixture, '.color input[value=blue]')!.dispatchEvent(new Event('change'));
    await refresh(fixture);
    expect(name.value).toBe('Füchse');
    await type('   ');
    await submit(fixture);
    expect(cards(fixture)).toEqual(['Team Blau: Noch keine Spieler']);
  });

  it('in einem anderen Team antippen setzt den Spieler um; Bearbeiten ändert nur, was geändert wurde', async () => {
    const fixture = await teamsView();
    expect(cards(fixture)).toEqual(['Team Rot: Anna, Ben', 'Team Blau: Cem']);
    await click(fixture, 'Team Blau bearbeiten');
    // Während das Blatt offen ist, benennt ein anderer Trainer das Team um und setzt Eli hinein: beides bleibt.
    await firebase.liveTeams.save('e1', { id: 'blau', update: { name: 'Haie' }, assign: ['p5'], release: [] });
    await refresh(fixture);
    await pick(fixture, 'Ben');
    await submit(fixture);
    expect(cards(fixture)).toEqual(['Team Rot: Anna', 'Haie: Ben, Cem, Eli']);
  });

  it('ein Tipp gibt allen im Team die Punkte; Rückgängig nimmt ihn als einen Schritt von genau diesen Spielern zurück', async () => {
    const fixture = await teamsView();
    await click(fixture, 'Schrittweite 3');
    await click(fixture, 'Plus 3 für Team Rot');
    expect(text(find(fixture, '.feedback'))).toBe('Team Rot +3 (2 Spieler)');
    expect(text(find(fixture, '.undo'))).toBe('+3 Team Rot (2 Spieler) – Rückgängig');
    await vi.waitFor(() => expect(scores()).toEqual([5, 3, 0, 0, 0]));
    // Danach: anderer Trainer gibt Anna 4 Punkte, setzt sie nach Blau und Dana nach Rot, löscht dann Rot.
    await firebase.ratings.addPoints('e1', 'p1', 'andererTrainer01', 4);
    await firebase.liveTeams.save('e1', { id: 'blau', assign: ['p1'], release: [] });
    await firebase.liveTeams.save('e1', { id: 'rot', assign: ['p4'], release: [] });
    await firebase.liveTeams.deleteTeams('e1', ['rot']);
    await refresh(fixture);
    await click(fixture, '+3 Team Rot (2 Spieler) – Rückgängig');
    await vi.waitFor(() => expect(scores()).toEqual([6, 0, 0, 0, 0]));
    expect(text(find(fixture, '.feedback'))).toBe('Zurückgenommen: Team Rot +3 (2 Spieler)');
  });

  it('Doppeltipp zählt einmal, auch als Rückgängig; Minus geht unter 0', async () => {
    const fixture = await teamsView();
    await click(fixture, 'Minus 1 für Team Rot');
    await click(fixture, 'Minus 1 für Team Rot', 100);
    await vi.waitFor(() => expect(scores()).toEqual([1, -1, 0, 0, 0]));
    await click(fixture, 'Minus 1 für Team Blau', 10); // anderer Knopf
    await vi.waitFor(() => expect(points('p3')).toBe(-1));
  });

  it('wer auf „Fehlt“ gesetzt wird, fällt aus der Karte und bekommt nichts mehr; ein leeres Team ist nicht antippbar', async () => {
    const fixture = await teamsView();
    await firebase.ratings.saveRating('e1', 'p2', { attendance: 'absent', note: '', playerId: 'p2' });
    await refresh(fixture);
    expect(cards(fixture)[0]).toBe('Team Rot: Anna');
    await click(fixture, 'Plus 1 für Team Rot');
    await vi.waitFor(() => expect(scores()).toEqual([3, 0, 0, 0, 0]));
    await firebase.ratings.saveRating('e1', 'p1', { attendance: 'absent', note: '', playerId: 'p1' });
    await refresh(fixture);
    expect(button(fixture, 'Plus 1 für Team Rot').disabled).toBe(true);
    expect(button(fixture, 'Minus 1 für Team Rot').disabled).toBe(true);
  });

  it('ändert ein anderer Trainer die Teams genau beim Tippen, zählt der Tipp nicht auf der verrutschten Karte', async () => {
    const fixture = await teamsView();
    await firebase.liveTeams.deleteTeams('e1', ['rot']);
    await refresh(fixture);
    await click(fixture, 'Plus 1 für Team Blau', 50);
    expect(points('p3')).toBe(0);
    await click(fixture, 'Plus 1 für Team Blau');
    await vi.waitFor(() => expect(points('p3')).toBe(1));
  });

  it('„Team löschen“ und „Alle Teams löschen“ (mit Rückfrage) lassen die Punkte stehen', async () => {
    const fixture = await teamsView();
    await click(fixture, 'Plus 1 für Team Rot');
    await vi.waitFor(() => expect(scores()).toEqual([3, 1, 0, 0, 0]));
    await click(fixture, 'Team Rot bearbeiten');
    await click(fixture, 'Team löschen');
    expect(cards(fixture)).toEqual(['Team Blau: Cem']);
    await click(fixture, 'Alle Teams löschen');
    expect(cards(fixture)).toHaveLength(1);
    expect(text(all(fixture, 'tk-dialog').at(-1))).toContain('Die Teams verschwinden bei allen Trainern. Die vergebenen Punkte bleiben.');
    all<HTMLButtonElement>(fixture, 'tk-dialog .confirm-actions button').at(-1)!.click();
    await refresh(fixture);
    expect(cards(fixture)).toEqual([]);
    expect(firebase.liveTeams.store('liveTeams', 'e1').size).toBe(0);
    expect(scores()).toEqual([3, 1, 0, 0, 0]);
  });

  it('Team wird gelöscht, während das Blatt offen ist: Hinweis statt Speichern', async () => {
    const fixture = await teamsView();
    await click(fixture, 'Team Rot bearbeiten');
    await firebase.liveTeams.deleteTeams('e1', ['rot']);
    await refresh(fixture);
    expect(find(fixture, '.team-form')).toBeNull();
    expect(text(find(fixture, 'app-live-team-dialog'))).toContain('Ein anderer Trainer hat dieses Team gelöscht. Die vergebenen Punkte bleiben.');
  });

  it('ohne Netz: Punkte stehen sofort da, warten je Spieler im Postausgang und zählen danach genau einmal', async () => {
    const fixture = await teamsView();
    firebase.ratings.goOffline();
    firebase.liveTeams.goOffline();
    await click(fixture, 'Plus 1 für Team Rot');
    await click(fixture, 'Plus 1 für Team Rot');
    expect(loadOutbox(localStorage).map((entry) => entry.playerId)).toEqual(['p1', 'p2', 'p1', 'p2']);
    expect(text(find(fixture, '.save'))).toContain('Offline');
    firebase.ratings.goOnline();
    firebase.liveTeams.goOnline();
    await vi.waitFor(() => expect(loadOutbox(localStorage)).toEqual([]));
    window.dispatchEvent(new Event('online'));
    await refresh(fixture);
    expect(scores()).toEqual([4, 2, 0, 0, 0]);
  });

  it('Teampunkte stehen in der Spielerliste und in der Zusammenfassung', async () => {
    const fixture = await teamsView();
    await click(fixture, 'Plus 1 für Team Rot');
    await click(fixture, 'Spieler');
    await click(fixture, 'Plus 1 für Ben');
    expect(all(fixture, 'li.player .score').map(text)).toEqual(['3', '2', '0', '0', '0']);
    await click(fixture, 'Beenden');
    expect(find(fixture, 'tk-segmented')).toBeNull();
    expect(text(find(fixture, 'main'))).toMatch(/Ben.*\+2.*Anna.*\+1/);
  });

  it('Teams nicht ladbar (Regeln noch nicht live): Spielerliste geht weiter, in „Teams“ steht der Grund', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const fixture = await teamsView(() => void (firebase.liveTeams.watchError = { code: 'permission-denied' }));
    expect(text(find(fixture, 'app-live-teams [role=alert]'))).toContain('Die Teams konnten nicht geladen werden.');
    await click(fixture, 'Spieler');
    await click(fixture, 'Plus 1 für Ben');
    await vi.waitFor(() => expect(points('p2')).toBe(1));
  });

  it('anderer Termin: wieder die Spielerliste, eigene Teams, kein Rückgängig vom alten', async () => {
    const fixture = await teamsView();
    await click(fixture, 'Plus 1 für Team Rot');
    route.next(convertToParamMap({ id: 'e2' }));
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(all(fixture, 'li.player')).toHaveLength(5);
    });
    expect(find(fixture, '.undo')).toBeNull();
    await click(fixture, 'Teams');
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(text(find(fixture, 'app-live-teams'))).toContain('Noch keine Teams');
    });
  });
});

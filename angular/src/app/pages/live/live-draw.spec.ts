import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { BehaviorSubject } from 'rxjs';
import { SessionService } from '../../core/auth/session.service';
import { WakeLockService } from '../../core/device/wake-lock.service';
import { pointsFromDoc } from '../../core/points/points';
import { FakeFirebase, provideFakeFirebase } from '../../core/testing/fake-firebase';
import { Live } from './live';

/** „Teams auslosen“ (SCRUM-563): Vorschau nur auf diesem Gerät, „Übernehmen“ ersetzt die Teams in einem Schritt. */
describe('Live: Teams auslosen (SCRUM-563)', () => {
  let clock = 4_000_000;
  let firebase: FakeFirebase;

  beforeEach(() => {
    localStorage.clear();
    clock = 4_000_000;
    vi.spyOn(Date, 'now').mockImplementation(() => clock);
  });
  afterEach(() => vi.restoreAllMocks());

  /** Fünf Spieler, Eli fehlt; `seed` legt vorab zwei Teams an. */
  async function teamsView({ seed = false, players = 5 } = {}) {
    firebase = new FakeFirebase();
    firebase.events.events.set('e1', { type: 'Training', title: 'Training', date: '2026-10-05', intensity: 2 });
    ['Anna', 'Ben', 'Cem', 'Dana', 'Eli'].slice(0, players).forEach((name, index) => {
      firebase.players.players.set(`p${index + 1}`, { name: `${name} Muster`, positions: ['ST'], number: index + 1, birthdate: '2012-05-05', status: 'Fit' });
    });
    firebase.ratings.ratings.set('e1', new Map([['p5', { playerId: 'p5', attendance: 'absent' }]]));
    firebase.ratings.privateNotes.set('e1', new Map([['p1', { playerId: 'p1', points: 2 }]]));
    if (seed) {
      firebase.liveTeams.put('e1', 'alt1', { name: 'Füchse', color: 'green', order: 1 }, ['p1', 'p2']);
      firebase.liveTeams.put('e1', 'alt2', { name: 'Bären', color: 'black', order: 2 }, ['p3']);
    }
    TestBed.configureTestingModule({
      providers: [
        ...provideFakeFirebase(firebase),
        provideRouter([]),
        { provide: ActivatedRoute, useValue: { paramMap: new BehaviorSubject(convertToParamMap({ id: 'e1' })) } },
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
    await click(fixture, 'Teams');
    return fixture;
  }

  type Fixture = ReturnType<typeof TestBed.createComponent<Live>>;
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
  const preview = (fixture: Fixture) => all(fixture, '.draw-teams li').map((item) => ({ name: text(item.querySelector('h3')), members: text(item.querySelector('.members')).split(', ') }));
  const stored = () => [...firebase.liveTeams.store('liveTeams', 'e1').values()].map((team) => `${String(team['name'])}:${String(team['color'])}`);
  const writes = () => firebase.liveTeams.calls.filter((call) => !call.startsWith('watch:'));
  const open = (fixture: Fixture) => click(fixture, 'Teams auslosen');
  const sheet = (fixture: Fixture) => text(find(fixture, 'app-live-draw-dialog'));

  it('zeigt eine Vorschau nur der Anwesenden, gleichmäßig verteilt, und speichert dabei nichts', async () => {
    const fixture = await teamsView();
    await open(fixture);
    expect(preview(fixture).map((team) => team.name)).toEqual(['Team Rot (2)', 'Team Blau (2)']);
    expect(preview(fixture).flatMap((team) => team.members).sort()).toEqual(['Anna', 'Ben', 'Cem', 'Dana']);
    expect(sheet(fixture)).not.toContain('Ersetzt');
    await click(fixture, 'Neu losen');
    await click(fixture, '3');
    expect(preview(fixture).map((team) => team.members.length)).toEqual([2, 1, 1]);
    await click(fixture, '4');
    expect(preview(fixture).map((team) => team.members.length)).toEqual([1, 1, 1, 1]);
    expect(writes()).toEqual([]);
  });

  it('mehr Teams als Anwesende sind nicht wählbar; mit nur einem Spieler gar nichts', async () => {
    const three = await teamsView({ players: 3 });
    await open(three);
    expect([button(three, '2').disabled, button(three, '3').disabled, button(three, '4').disabled]).toEqual([false, false, true]);
    TestBed.resetTestingModule();
    const one = await teamsView({ players: 1 });
    await open(one);
    expect(sheet(one)).toContain('mindestens 2 Spieler');
    expect(button(one, 'Übernehmen').disabled).toBe(true);
    expect(button(one, 'Neu losen').disabled).toBe(true);
  });

  it('„Übernehmen“ ersetzt alle Teams in einem Schreibvorgang, Punkte bleiben, doppeltes Tippen zählt einmal', async () => {
    const fixture = await teamsView({ seed: true });
    await open(fixture);
    expect(sheet(fixture)).toContain('Ersetzt die jetzigen Teams bei allen Trainern. Punkte bleiben.');
    const drawn = preview(fixture);
    clock += 400;
    const apply = button(fixture, 'Übernehmen');
    apply.click();
    apply.click();
    await refresh(fixture);
    expect(writes()).toEqual(['replaceTeams:e1:alt1,alt2']);
    expect(stored()).toEqual(['Team Rot:red', 'Team Blau:blue']);
    expect(all(fixture, 'li.team .members').map((item) => text(item).split(', ').sort())).toEqual(drawn.map((team) => team.members.sort()));
    expect(find(fixture, '.draw-teams')).toBeNull();
    expect(pointsFromDoc(firebase.ratings.privateNotes.get('e1')?.get('p1'))).toBe(2);
    await click(fixture, 'Team Rot bearbeiten');
    expect(find(fixture, '.team-form')).not.toBeNull();
  });

  it('ein nachprellender Tipp direkt nach dem Öffnen übernimmt nichts Ungesehenes', async () => {
    const fixture = await teamsView();
    await open(fixture);
    await click(fixture, 'Übernehmen', 100);
    expect(writes()).toEqual([]);
    expect(preview(fixture)).toHaveLength(2);
  });

  it('ändert ein anderer Trainer die Teams, steht es im Blatt und bleibt nach „Neu losen“ stehen', async () => {
    const fixture = await teamsView({ seed: true });
    await open(fixture);
    clock += 400;
    firebase.liveTeams.put('e1', 'neu', { name: 'Team Lila', color: 'purple', order: 3 }, ['p4']);
    firebase.liveTeams.emit();
    await refresh(fixture);
    expect(sheet(fixture)).toContain('Ein anderer Trainer hat die Teams geändert.');
    await click(fixture, 'Trotzdem übernehmen', 100); // Tipp im selben Moment zählt nicht
    expect(writes()).toEqual([]);
    await click(fixture, 'Neu losen');
    expect(sheet(fixture)).toContain('Ein anderer Trainer hat die Teams geändert.');
    await click(fixture, 'Trotzdem übernehmen');
    expect(writes()).toEqual(['replaceTeams:e1:alt1,alt2,neu']);
    expect(stored()).toEqual(['Team Rot:red', 'Team Blau:blue']);
  });

  it('ändert sich, wer da ist, wird erst nach „Neu losen“ übernommen; Abwesende werden nicht zugeordnet', async () => {
    const fixture = await teamsView();
    await open(fixture);
    await firebase.ratings.saveRating('e1', 'p2', { attendance: 'absent' }); // wie von einem anderen Trainer
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(sheet(fixture)).toContain('Die Anwesenheit hat sich geändert.');
    });
    expect(button(fixture, 'Übernehmen').disabled).toBe(true);
    await click(fixture, 'Neu losen');
    expect(preview(fixture).flatMap((team) => team.members).sort()).toEqual(['Anna', 'Cem', 'Dana']);
    await click(fixture, 'Übernehmen');
    expect([...firebase.liveTeams.store('liveTeamPlayers', 'e1').keys()].sort()).toEqual(['p1', 'p3', 'p4']);
  });
});

import { TestBed } from '@angular/core/testing';
import type { FakeFirebase } from '../testing/fake-firebase';
import { ProfileService } from '../profile/profile.service';
import { SquadService } from '../player/squad.service';
import { hold, hows, leave, settled, signInTwoTeams } from '../testing/team-switch-setup';
import { HealthReasonsService } from './health-reasons.service';

/** SCRUM-523: „Gründe entfernen“ hört nach Teamwechsel oder Abmelden auf und meldet sich nie als erledigt. */
describe('Gesundheitsgründe entfernen: Teamwechsel und Abmelden', () => {
  let firebase: FakeFirebase;
  let service: HealthReasonsService;
  const changes = () => firebase.calls.filter((call) => /^(saveRating|clearReason)/.test(call));

  beforeEach(async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    firebase = await signInTwoTeams();
    firebase.players.players.set('p1', { name: 'Jonas Keller', positions: ['TW'], number: 1, birthdate: '2012-05-05', status: 'Fit', consentStatus: 'revoked' });
    for (const id of ['e1', 'e2']) {
      firebase.events.events.set(id, { type: 'Training', title: 'Training', date: '2026-09-01' });
      firebase.ratings.ratings.set(id, new Map([['p1', { attendance: 'absent', note: 'Verletzt (ca. bis 12.12.2026)', playerId: 'p1' }]]));
      firebase.rsvp.set(id, 'p1', { playerId: 'p1', status: 'no', reason: 'krank', by: 'parent' });
      firebase.ratings.privateNotes.set(id, new Map([['p1', { playerId: 'p1', note: 'Asthma' }]]));
    }
    service = TestBed.inject(HealthReasonsService);
    await open();
  });
  afterEach(() => {
    vi.restoreAllMocks();
    localStorage.clear();
  });

  /** Profil von p1 öffnen; auch das neue Team hat (wie die Testkopie U14) einen Spieler mit dieser Kennung. */
  async function open() {
    await TestBed.inject(SquadService).whenLoaded();
    TestBed.inject(ProfileService).start('p1');
    await service.load('p1');
    await vi.waitFor(() => {
      TestBed.tick();
      expect(service.ready()).toBe(true);
      expect(service.ratings()).toHaveLength(2);
    });
    expect(service.responses()).toHaveLength(2);
  }

  it('ohne Wechsel wird alles entfernt und als erledigt gemeldet', async () => {
    expect(await service.removeAll('p1')).toBe(true);
    expect(changes()).toHaveLength(4);
    expect(service.responses()).toEqual([]);
  });

  const steps = [
    ['Bewertung 1', 'saveRating', 1],
    ['Bewertung 2', 'saveRating', 2],
    ['Absage 1', 'clearReason', 1],
    ['Absage 2', 'clearReason', 2],
  ] as const;
  it.each(hows.flatMap((how) => steps.map((step) => [how, ...step] as const)))('%s bei %s: kein weiterer Schritt, nicht als erledigt gemeldet', async (how, _step, method, call) => {
    const held = method === 'saveRating' ? hold(firebase.ratings, method, { call }) : hold(firebase.rsvp, method, { call });
    const pending = service.removeAll('p1');
    await held.reached();
    await leave[how]();
    if (how === 'Teamwechsel' || how === 'Wechsel hin und zurück') {
      // Im neuen Team steht derselbe Spieler offen, dort gibt es (wieder) Gründe.
      for (const id of ['e1', 'e2']) {
        firebase.ratings.ratings.set(id, new Map([['p1', { attendance: 'absent', note: 'Verletzt (ca. bis 12.12.2026)', playerId: 'p1' }]]));
        firebase.rsvp.set(id, 'p1', { playerId: 'p1', status: 'no', reason: 'krank', by: 'parent' });
      }
      await open();
    }
    firebase.calls.length = 0;
    held.release();
    expect(await pending).toBe(false);
    expect(changes()).toEqual([]);
    if (how === 'Teamwechsel' || how === 'Wechsel hin und zurück') expect(service.responses()).toHaveLength(2);
  });

  it.each(hows)('%s, während ein Kommentar geleert wird: nicht als erledigt gemeldet (SCRUM-536)', async (how) => {
    const note = 'Verletzt (ca. bis 12.12.2026)';
    const held = hold(firebase.ratings, 'clearNote');
    const pending = service.removeComment('p1', 'e1', note);
    await held.reached();
    const current = (vi.mocked(firebase.ratings.clearNote).mock.calls[0] as unknown[])[3] as () => boolean;
    await leave[how]();
    held.release();
    expect(await pending).toBe('failed');
    // Die Prüfung, die die Schreibklasse unmittelbar vor dem Schreiben fragt, sagt danach nein.
    expect(current()).toBe(false);
  });

  it.each(hows)('%s, während eine interne Notiz geleert wird: nicht als erledigt gemeldet (SCRUM-542)', async (how) => {
    const held = hold(firebase.ratings, 'clearPrivateNote');
    const pending = service.removePrivateNote('p1', 'e1', 'Asthma');
    await held.reached();
    const current = (vi.mocked(firebase.ratings.clearPrivateNote).mock.calls[0] as unknown[])[3] as () => boolean;
    await leave[how]();
    held.release();
    expect(await pending).toBe('failed');
    expect(current()).toBe(false);
  });

  it.each(hows)('%s: eine verspätete Antwort mit der alten Notiz erscheint nicht (SCRUM-542)', async (how) => {
    const watch = vi.spyOn(firebase.ratings, 'watchPrivateDoc').mockImplementation(async () => () => undefined);
    TestBed.inject(ProfileService).retry();
    TestBed.tick();
    await vi.waitFor(() => expect(watch).toHaveBeenCalled());
    const late = watch.mock.calls[0][2];
    await leave[how]();
    late({ playerId: 'p1', note: 'Asthma' }, { fromCache: false, hasPendingWrites: false });
    TestBed.tick();
    await settled();
    expect(service.privateNotes()).toEqual([]);
  });

  it.each(['Teamwechsel', 'Abmelden'] as const)('%s: gelesene Notizen bleiben nicht im Speicher (SCRUM-542)', async (how) => {
    expect(service.privateNotes()).toHaveLength(2);
    await leave[how]();
    expect(service.privateNotes()).toEqual([]);
    expect(await service.removePrivateNote('p1', 'e1', 'Asthma')).toBe('failed');
    expect(firebase.calls.filter((call) => call.startsWith('clearPrivateNote'))).toEqual([]);
  });

  it('gibt der Bewertung die Prüfung unmittelbar vor dem Schreiben mit', async () => {
    const save = vi.spyOn(firebase.ratings, 'saveRating');
    await service.removeAll('p1');
    const current = (save.mock.calls[0] as unknown[])[4] as () => boolean;
    expect(current()).toBe(true);
    await leave.Teamwechsel();
    expect(current()).toBe(false);
  });

  it.each(['Teamwechsel', 'Abmelden'] as const)('%s: gelesene Absagen bleiben nicht im Speicher', async (how) => {
    await leave[how]();
    expect(service.responses()).toEqual([]);
    expect(service.responseState()).toBe('idle');
    expect(await service.removeAll('p1')).toBe(false);
  });

  it.each(hows)('%s, während die Absagen gelesen werden: das Ergebnis erscheint nicht', async (how) => {
    const held = hold(firebase.rsvp, 'readResponse');
    const pending = service.load('p1', true);
    await held.reached();
    await leave[how]();
    held.release();
    await pending;
    await settled();
    expect(service.responses()).toEqual([]);
  });

  /** Ein Termin vor der laufenden Saison, nach dem Öffnen des Profils nicht in der Terminliste (SCRUM-546). */
  function olderEvent() {
    firebase.events.filterByDate = true;
    firebase.events.events.set('alt', { type: 'Training', title: 'Training', date: '2020-10-01' });
    firebase.ratings.ratings.set('alt', new Map([['p1', { attendance: 'absent', note: 'Verletzt (ca. bis 12.12.2020)', playerId: 'p1' }]]));
    firebase.rsvp.set('alt', 'p1', { playerId: 'p1', status: 'no', reason: 'Fieber', by: 'parent' });
    firebase.ratings.privateNotes.set('alt', new Map([['p1', { playerId: 'p1', note: 'Allergie' }]]));
    firebase.events.emitEvents();
    TestBed.tick();
  }
  const oldTexts = () => [...service.ratings(), ...service.comments(), ...service.privateNotes(), ...service.responses()].filter(({ event }) => event.id === 'alt');

  it.each(['Teamwechsel', 'Abmelden'] as const)('%s: Einträge aus früheren Saisons bleiben nicht im Speicher (SCRUM-546)', async (how) => {
    olderEvent();
    await service.checkOlder('p1');
    expect(oldTexts()).toHaveLength(3);
    await leave[how]();
    TestBed.tick();
    expect(oldTexts()).toEqual([]);
    expect(service.olderChecked()).toBe(false);
    firebase.calls.length = 0;
    await service.checkOlder('p1');
    expect(firebase.calls).toEqual([]);
  });

  it.each(hows)('%s, während die früheren Saisons gelesen werden: nichts weiter gelesen, nichts erscheint (SCRUM-546)', async (how) => {
    olderEvent();
    const held = hold(firebase.events, 'readEventsBetween');
    const pending = service.checkOlder('p1');
    await held.reached();
    await leave[how]();
    firebase.calls.length = 0;
    held.release();
    await pending;
    await settled();
    expect(oldTexts()).toEqual([]);
    expect(service.olderChecked()).toBe(false);
    expect(firebase.calls.filter((call) => /^(readFromServer|readResponse:alt)/.test(call))).toEqual([]);
  });

  it.each(hows)('%s, während ein alter Grund entfernt wird: nichts geschrieben (SCRUM-546)', async (how) => {
    olderEvent();
    await service.checkOlder('p1');
    const held = hold(firebase.ratings, 'readFromServer');
    // Nur der alte Eintrag: die beiden der laufenden Saison sind schon entfernt.
    for (const id of ['e1', 'e2']) firebase.ratings.pushRatingDoc(id, 'p1', { attendance: 'absent', note: 'Fehlt', playerId: 'p1' });
    TestBed.tick();
    const pending = service.removeAll('p1');
    await held.reached();
    await leave[how]();
    firebase.calls.length = 0;
    held.release();
    expect(await pending).toBe(false);
    expect(changes()).toEqual([]);
  });

  it('Teamwechsel, während ein geänderter alter Text nachgelesen wird: er landet nicht in der Liste des neuen Teams (SCRUM-546)', async () => {
    olderEvent();
    await service.checkOlder('p1');
    firebase.ratings.privateNotes.get('alt')!.set('p1', { playerId: 'p1', note: 'nur im alten Team' });
    const held = hold(firebase.ratings, 'readFromServer');
    const pending = service.removePrivateNote('p1', 'alt', 'Allergie');
    await held.reached();
    await leave.Teamwechsel();
    // Im neuen Team steht derselbe Spieler offen und ist auch für frühere Saisons geprüft.
    firebase.ratings.privateNotes.get('alt')!.set('p1', { playerId: 'p1', note: 'Allergie' });
    await open();
    olderEvent();
    await service.checkOlder('p1');
    held.release();
    await pending;
    expect(oldTexts().map((entry) => ('note' in entry ? entry.note : entry.reason))).not.toContain('nur im alten Team');
    expect(service.privateNotes().filter(({ event }) => event.id === 'alt').map((entry) => entry.note)).toEqual(['Allergie']);
  });
});

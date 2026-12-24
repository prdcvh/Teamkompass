import { TestBed } from '@angular/core/testing';
import { HEALTH_CHECK_WAIT_MS } from './health-reasons-task';
import { EventsService } from '../../core/events/events.service';
import { ProfileService } from '../../core/profile/profile.service';
import { HealthReasonsService } from '../../core/records/health-reasons.service';
import { formatDate } from '../../core/events/event';
import { seasonStartIso } from '../../core/shared/season';
import type { FakeFirebase } from '../../core/testing/fake-firebase';
import { hold } from '../../core/testing/team-switch-setup';
import { clickByText, q, qa, renderProfile, text } from './testing/profile-fixture';

/** SCRUM-546: Gründe, Kommentare, Absagen und Notizen aus früheren Saisons – nur auf Knopfdruck. */
describe('Profil: Gründe aus früheren Saisons', () => {
  const TASK = 'tk-health-reasons-task';
  const NONE = 'Keine Gründe in Bewertungen oder Absagen gespeichert.';
  const BUTTON = 'Ältere Saisons prüfen';
  const LOADING = 'Ältere Saisons werden geprüft …';
  const INCOMPLETE = 'Nicht vollständig geprüft – es können Einträge fehlen. Bitte Verbindung prüfen.';
  const since = `seit ${formatDate(seasonStartIso())}`;

  const absent = (note: string, extra: Record<string, unknown> = {}) => ({ attendance: 'absent', note, playerId: 'p2', ...extra });
  /** Je eine Art von Eintrag an einem eigenen Termin der Vorsaison. */
  function oldEntries(fb: FakeFirebase) {
    for (const [id, date] of [['grund', '2020-10-01'], ['text', '2020-09-01'], ['absage', '2020-08-01'], ['notiz', '2019-10-01']]) {
      fb.events.events.set(id, { type: 'Training', title: `Alt ${id}`, date });
    }
    fb.ratings.ratings.set('grund', new Map([['p2', absent('Verletzt (ca. bis 12.12.2020)')]]));
    fb.ratings.ratings.set('text', new Map([['p2', absent('beim Arzt')]]));
    fb.rsvp.set('absage', 'p2', { playerId: 'p2', status: 'no', reason: 'Fieber', by: 'parent' });
    fb.ratings.privateNotes.set('notiz', new Map([['p2', { playerId: 'p2', note: 'Asthma' }]]));
  }

  async function revoked(setup: (fb: FakeFirebase) => void = oldEntries, wait = 0) {
    TestBed.overrideProvider(HEALTH_CHECK_WAIT_MS, { useValue: wait });
    const context = await renderProfile({
      view: 'verwaltung',
      id: 'p2',
      consent: 'revoked',
      withData: false,
      setup: (fb) => {
        fb.events.filterByDate = true;
        fb.events.events.set('neu', { type: 'Training', title: 'Training neu', date: seasonStartIso() });
        setup(fb);
      },
    });
    await until(context, () => expect(TestBed.inject(HealthReasonsService).ready()).toBe(true));
    return context;
  }
  type Context = Awaited<ReturnType<typeof renderProfile>>;
  const task = ({ fixture }: Context) => text(q(fixture, TASK));
  const buttons = ({ fixture }: Context) => qa(fixture, `${TASK} button`).map((button) => text(button));
  const until = ({ fixture }: Context, check: () => void) =>
    vi.waitFor(() => {
      fixture.detectChanges();
      check();
    });
  const oldReads = (context: Context) => context.firebase.calls.filter((call) => /^(readEventsBetween|readFromServer)/.test(call));
  const check = async (context: Context) => {
    clickByText(context.fixture, `${TASK} button`, BUTTON);
    await until(context, () => expect(TestBed.inject(HealthReasonsService).seasonOnly()).toBe(false));
    await until(context, () => expect(TestBed.inject(HealthReasonsService).olderLoading()).toBe(false));
  };

  beforeEach(() => vi.spyOn(console, 'error').mockImplementation(() => undefined));
  afterEach(() => vi.restoreAllMocks());

  it('vorher: sagt, dass nur die laufende Saison geprüft ist, und liest nichts Älteres', async () => {
    const context = await revoked();
    await until(context, () => expect(task(context)).toContain(`Laufende Saison (${since}): keine Gründe in Bewertungen oder Absagen gespeichert. Ältere Saisons sind nicht geprüft.`));
    expect(task(context)).not.toContain(NONE);
    expect(task(context)).not.toContain(INCOMPLETE);
    expect(buttons(context)).toContain(BUTTON);
    expect(oldReads(context)).toEqual([]);
  });

  it('mit Einträgen in der laufenden Saison: Hinweis und Knopf stehen trotzdem da', async () => {
    const context = await revoked((fb) => fb.rsvp.set('neu', 'p2', { playerId: 'p2', status: 'no', reason: 'krank', by: 'parent' }));
    await until(context, () => expect(task(context)).toContain('Absage: „krank“'));
    expect(task(context)).toContain(`Nur laufende Saison (${since}) – ältere nicht geprüft.`);
    expect(buttons(context)).toContain(BUTTON);
  });

  it('auf Knopfdruck: alle vier Arten in denselben Listen; Profilzahlen und geladene Termine bleiben', async () => {
    const context = await revoked();
    const items = TestBed.inject(ProfileService).items();
    await check(context);
    await until(context, () => expect(task(context)).toContain('Alle Saisons geprüft.'));
    for (const entry of ['Bewertung: „Verletzt (ca. bis 12.12.2020)“', 'Absage: „Fieber“', '„beim Arzt“', '„Asthma“']) expect(task(context)).toContain(entry);
    expect(buttons(context)).not.toContain(BUTTON);
    expect(task(context)).not.toContain('nicht geprüft');
    expect(TestBed.inject(EventsService).scope()).toBe('season');
    expect(TestBed.inject(ProfileService).items()).toEqual(items);
    // Eine Abfrage der älteren Termine, je Termin Bewertung, Notiz und Absage einmal.
    expect(oldReads(context)).toHaveLength(1 + 4 * 2);
    expect(context.firebase.calls.filter((call) => /^readResponse:(grund|text|absage|notiz):/.test(call))).toHaveLength(4);
  });

  it('nichts Älteres gespeichert: erst jetzt „Keine Gründe gespeichert“', async () => {
    const context = await revoked((fb) => fb.events.events.set('alt', { type: 'Training', title: 'Alt', date: '2020-10-01' }));
    await check(context);
    await until(context, () => expect(task(context)).toContain(NONE));
    expect(task(context)).not.toContain('Saison');
  });

  it('während des Lesens steht „werden geprüft“ da, ohne Ergebnis und ohne Warnung', async () => {
    const context = await revoked();
    const held = hold(context.firebase.events, 'readEventsBetween');
    clickByText(context.fixture, `${TASK} button`, BUTTON);
    await held.reached();
    await until(context, () => expect(task(context)).toContain(LOADING));
    expect(task(context)).not.toMatch(/keine Gründe/i);
    expect(task(context)).not.toContain(INCOMPLETE);
    expect(buttons(context)).not.toContain(BUTTON);
    held.release();
    await until(context, () => expect(task(context)).toContain('Absage: „Fieber“'));
    expect(task(context)).not.toContain(LOADING);
  });

  it.each([
    ['die Terminliste', (fb: FakeFirebase) => (fb.events.readBetweenError = { code: 'unavailable' })],
    ['eine Bewertung oder Notiz', (fb: FakeFirebase) => (fb.ratings.offline = true)],
    ['eine Absage', (fb: FakeFirebase) => (fb.rsvp.readError = { eventId: 'text', error: { code: 'permission-denied' } })],
  ])('lässt sich %s nicht lesen: gemeinsame Meldung, nicht „keine Gründe“; „Erneut versuchen“ holt es nach', async (_what, fail) => {
    const context = await revoked();
    fail(context.firebase);
    await check(context);
    await until(context, () => expect(task(context)).toContain(INCOMPLETE));
    expect(task(context)).not.toMatch(/keine Gründe/i);
    expect(task(context)).not.toContain('Alle Saisons geprüft.');
    expect(qa(context.fixture, `${TASK} [role=alert]`)).toHaveLength(1);
    context.firebase.events.readBetweenError = null;
    context.firebase.ratings.offline = false;
    context.firebase.rsvp.readError = null;
    clickByText(context.fixture, `${TASK} button`, 'Erneut versuchen');
    await until(context, () => expect(task(context)).toContain('Alle Saisons geprüft.'));
    expect(task(context)).toContain('„Asthma“');
    expect(task(context)).not.toContain(INCOMPLETE);
  });

  it('Absage nur aus dem Zwischenspeicher: sichtbar, aber nicht als vollständig geprüft', async () => {
    const context = await revoked((fb) => {
      fb.events.events.set('absage', { type: 'Training', title: 'Alt', date: '2020-08-01' });
      fb.rsvp.set('absage', 'p2', { playerId: 'p2', status: 'no', reason: 'Fieber', by: 'parent' });
    });
    vi.spyOn(context.firebase.rsvp, 'readResponse').mockImplementation(async (eventId) => ({ data: context.firebase.rsvp.responses.get(eventId)?.get('p2') ?? null, confirmed: false }));
    await check(context);
    await until(context, () => expect(task(context)).toContain(INCOMPLETE));
    expect(task(context)).toContain('Absage: „Fieber“');
  });

  it('alte Saisons geprüft, laufende aber unbestätigt: nicht „Alle Saisons geprüft“', async () => {
    const context = await revoked((fb) => {
      oldEntries(fb);
      fb.ratings.ratingDocFromCache = true;
    });
    await check(context);
    await until(context, () => expect(task(context)).toContain(INCOMPLETE));
    expect(task(context)).not.toContain('Alle Saisons geprüft.');
  });

  it('alle Saisons schon geladen: kein Knopf, kein Hinweis, nichts extra gelesen', async () => {
    const context = await revoked();
    TestBed.inject(EventsService).showAllSeasons();
    await until(context, () => expect(task(context)).toContain('Absage: „Fieber“'));
    expect(task(context)).toContain('„Asthma“');
    expect(buttons(context)).not.toContain(BUTTON);
    expect(task(context)).not.toContain('laufende Saison');
    expect(oldReads(context)).toEqual([]);
  });

  it('erst geprüft, dann alle Saisons geladen und wieder zurück: nichts doppelt', async () => {
    const context = await revoked();
    await check(context);
    const service = TestBed.inject(HealthReasonsService);
    TestBed.inject(EventsService).showAllSeasons();
    await until(context, () => expect(service.responses()).toHaveLength(1));
    await until(context, () => expect(service.ratings()).toHaveLength(1));
    expect(service.comments()).toHaveLength(1);
    expect(service.privateNotes()).toHaveLength(1);
    TestBed.inject(EventsService).showCurrentSeason();
    await until(context, () => expect(buttons(context)).toContain(BUTTON));
    expect(service.responses()).toEqual([]);
    await check(context);
    await until(context, () => expect(service.responses()).toHaveLength(1));
    expect(service.ratings()).toHaveLength(1);
  });

  it('alte Gründe lassen sich genauso entfernen – auf dem aktuellen Stand, ohne neuere Noten zu überschreiben', async () => {
    const context = await revoked();
    await check(context);
    const { firebase } = context;
    // Nach dem Prüfen ändert ein zweiter Trainer die alte Bewertung.
    firebase.ratings.ratings.get('grund')!.set('p2', absent('Verletzt (ca. bis 12.12.2020)', { effort: 2 }));
    expect(await TestBed.inject(HealthReasonsService).removeAll('p2')).toBe(true);
    expect(firebase.ratings.ratings.get('grund')!.get('p2')).toMatchObject({ note: 'Fehlt', effort: 2 });
    expect(firebase.rsvp.responses.get('absage')!.get('p2')).toMatchObject({ status: 'no', reason: '' });
    await until(context, () => expect(task(context)).not.toContain('Nur die Gründe entfernen'));
    expect(task(context)).toContain('„beim Arzt“');
  });

  it('beim Entfernen ohne Verbindung: nichts geschrieben, nicht als erledigt gemeldet', async () => {
    const context = await revoked();
    await check(context);
    context.firebase.ratings.offline = true;
    expect(await TestBed.inject(HealthReasonsService).removeAll('p2')).toBe(false);
    expect(context.firebase.calls.filter((call) => call.startsWith('saveRating'))).toEqual([]);
  });

  it('alter Kommentar und alte Notiz: einzeln entfernen, sie verschwinden aus der Liste', async () => {
    const context = await revoked();
    await check(context);
    const service = TestBed.inject(HealthReasonsService);
    expect(await service.removeComment('p2', 'text', 'beim Arzt')).toBe('removed');
    expect(await service.removePrivateNote('p2', 'notiz', 'Asthma')).toBe('removed');
    expect(service.comments()).toEqual([]);
    expect(service.privateNotes()).toEqual([]);
    expect(context.firebase.ratings.ratings.get('text')!.get('p2')).toMatchObject({ attendance: 'absent', note: '' });
  });

  it('inzwischen geänderter alter Text: nichts entfernt, die Liste zeigt den neuen', async () => {
    const context = await revoked();
    await check(context);
    const service = TestBed.inject(HealthReasonsService);
    context.firebase.ratings.ratings.get('text')!.set('p2', absent('wieder gesund'));
    context.firebase.ratings.privateNotes.get('notiz')!.set('p2', { playerId: 'p2', note: 'Allergie' });
    expect(await service.removeComment('p2', 'text', 'beim Arzt')).toBe('changed');
    expect(await service.removePrivateNote('p2', 'notiz', 'Asthma')).toBe('changed');
    expect(service.comments().map((entry) => entry.note)).toEqual(['wieder gesund']);
    expect(service.privateNotes().map((entry) => entry.note)).toEqual(['Allergie']);
  });

  it('Spielerwechsel nach dem Prüfen: nichts vom vorigen Spieler, der neue ist wieder ungeprüft', async () => {
    const context = await revoked();
    await check(context);
    const service = TestBed.inject(HealthReasonsService);
    TestBed.inject(ProfileService).start('p1');
    await service.load('p1');
    expect(service.seasonOnly()).toBe(true);
    expect([...service.ratings(), ...service.responses(), ...service.comments(), ...service.privateNotes()]).toEqual([]);
  });

  it('Spielerwechsel, während die alten Saisons noch gelesen werden: das Ergebnis erscheint nicht', async () => {
    const context = await revoked();
    const service = TestBed.inject(HealthReasonsService);
    const held = hold(context.firebase.events, 'readEventsBetween');
    const pending = service.checkOlder('p2');
    await held.reached();
    TestBed.inject(ProfileService).start('p1');
    await service.load('p1');
    held.release();
    await pending;
    expect(service.seasonOnly()).toBe(true);
    expect([...service.ratings(), ...service.responses(), ...service.comments(), ...service.privateNotes()]).toEqual([]);
    expect(context.firebase.calls.filter((call) => call.startsWith('readFromServer'))).toEqual([]);
  });
});

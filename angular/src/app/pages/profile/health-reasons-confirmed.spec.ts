import { TestBed } from '@angular/core/testing';
import { HEALTH_CHECK_WAIT_MS } from './health-reasons-task';
import type { FakeFirebase } from '../../core/testing/fake-firebase';
import { clickByText, q, qa, renderProfile, text } from './testing/profile-fixture';

/** SCRUM-525: „Keine Gründe gespeichert“ nur, wenn der Server alles bestätigt hat, woraus die Aussage besteht. */
describe('Profil: Gründe nur als „nicht gespeichert“ melden, wenn der Server es bestätigt hat', () => {
  const TASK = 'tk-health-reasons-task';
  const NONE = 'keine Gründe in Bewertungen oder Absagen gespeichert. Ältere Saisons sind nicht geprüft.';
  const INCOMPLETE = 'Nicht vollständig geprüft – es können Einträge fehlen. Bitte Verbindung prüfen.';
  const CHECKING = 'Bewertungen und Absagen werden geprüft …';

  async function revoked(setup: (fb: FakeFirebase) => void = () => undefined, wait = 0) {
    TestBed.overrideProvider(HEALTH_CHECK_WAIT_MS, { useValue: wait });
    return renderProfile({ view: 'verwaltung', id: 'p2', consent: 'revoked', setup });
  }
  type Context = Awaited<ReturnType<typeof revoked>>;
  const task = ({ fixture }: Context) => text(q(fixture, TASK));
  const until = ({ fixture }: Context, check: () => void) =>
    vi.waitFor(() => {
      fixture.detectChanges();
      check();
    });
  const incomplete = async (context: Context) => {
    await until(context, () => expect(task(context)).toContain(INCOMPLETE));
    expect(task(context)).not.toMatch(/keine Gründe/i);
    expect(qa(context.fixture, `${TASK} [role=alert]`)).toHaveLength(1);
  };

  beforeEach(() => vi.spyOn(console, 'error').mockImplementation(() => undefined));
  afterEach(() => vi.restoreAllMocks());

  it('alles vom Server bestätigt und leer: „Keine Gründe gespeichert“', async () => {
    const context = await revoked();
    await until(context, () => expect(task(context)).toContain(NONE));
    expect(qa(context.fixture, `${TASK} [role=alert]`)).toHaveLength(0);
  });

  it('ohne Internet (Terminliste, Bewertungen, Notizen aus dem Zwischenspeicher, Absagen nicht lesbar): eine Meldung', async () => {
    const context = await revoked((fb) => {
      fb.events.eventsMeta = { fromCache: true, hasPendingWrites: false };
      fb.ratings.ratingDocFromCache = true;
      fb.ratings.privateDocFromCache = true;
      fb.rsvp.offline = true;
    });
    await incomplete(context);
  });

  it('nur die Terminliste aus dem Zwischenspeicher: nicht „keine Gründe“', async () => {
    const context = await revoked((fb) => (fb.events.eventsMeta = { fromCache: true, hasPendingWrites: false }));
    await incomplete(context);
  });

  it('leere Terminliste nur aus dem Zwischenspeicher: nicht „keine Gründe“', async () => {
    const context = await revoked((fb) => {
      fb.events.events.clear();
      fb.events.eventsMeta = { fromCache: true, hasPendingWrites: false };
    });
    await incomplete(context);
  });

  it('nur die Bewertungen aus dem Zwischenspeicher: nicht „keine Gründe“', async () => {
    const context = await revoked((fb) => (fb.ratings.ratingDocFromCache = true));
    await incomplete(context);
  });

  it('Absagen nur aus dem Zwischenspeicher: nicht „keine Gründe“', async () => {
    const context = await revoked((fb) => {
      for (const id of ['e1', 'e2', 'e3']) fb.rsvp.set(id, 'p2', { playerId: 'p2', status: 'yes', reason: '', by: 'player' });
      fb.rsvp.offline = true;
    });
    await incomplete(context);
  });

  it('abgelehnter Zugriff auf eine Absage: Meldung, gefundene Einträge bleiben sichtbar', async () => {
    const context = await revoked((fb) => {
      fb.rsvp.set('e2', 'p2', { playerId: 'p2', status: 'no', reason: 'krank', by: 'parent' });
      fb.rsvp.readError = { eventId: 'e1', error: { code: 'permission-denied' } };
    });
    await incomplete(context);
    expect(task(context)).toContain('Absage: „krank“');
    expect(task(context)).toContain('Nur die Gründe entfernen');
  });

  it('„Erneut versuchen“ liest Absagen und Bewertungen neu', async () => {
    const context = await revoked((fb) => {
      fb.ratings.ratingDocFromCache = true;
      fb.rsvp.offline = true;
    });
    await incomplete(context);
    context.firebase.ratings.ratingDocFromCache = false;
    context.firebase.rsvp.offline = false;
    clickByText(context.fixture, `${TASK} button`, 'Erneut versuchen');
    await until(context, () => expect(task(context)).toContain(NONE));
    expect(task(context)).not.toContain(INCOMPLETE);
  });

  it('solange der Server noch antworten kann, steht „werden geprüft“ da statt der Warnung', async () => {
    const context = await revoked((fb) => (fb.events.eventsMeta = { fromCache: true, hasPendingWrites: false }), 60_000);
    await until(context, () => expect(task(context)).toContain(CHECKING));
    expect(task(context)).not.toContain(INCOMPLETE);
    expect(task(context)).not.toMatch(/keine Gründe/i);
    context.firebase.events.emitEvents({ fromCache: false, hasPendingWrites: false });
    await until(context, () => expect(task(context)).toContain(NONE));
  });

  it('nach „Erneut versuchen“ steht wieder „werden geprüft“ statt der alten Warnung', async () => {
    const context = await revoked((fb) => {
      fb.events.eventsMeta = { fromCache: true, hasPendingWrites: false };
      fb.rsvp.offline = true;
    }, 300);
    await incomplete(context);
    clickByText(context.fixture, `${TASK} button`, 'Erneut versuchen');
    await until(context, () => expect(task(context)).toContain(CHECKING));
    await new Promise((resolve) => setTimeout(resolve, 50));
    context.fixture.detectChanges();
    expect(task(context)).toContain(CHECKING);
    expect(task(context)).not.toContain(INCOMPLETE);
    await incomplete(context);
  });

  it('erst vom Server nachgelieferte Termine werden auch auf Absagen geprüft', async () => {
    let later: Record<string, unknown> | undefined;
    const context = await revoked((fb) => {
      later = fb.events.events.get('e2');
      fb.events.events.delete('e2');
      fb.events.eventsMeta = { fromCache: true, hasPendingWrites: false };
      fb.rsvp.set('e2', 'p2', { playerId: 'p2', status: 'no', reason: 'Fieber', by: 'parent' });
    }, 60_000);
    await until(context, () => expect(context.firebase.calls).toContain('readResponse:e1:p2'));
    context.firebase.events.events.set('e2', later!);
    context.firebase.events.emitEvents({ fromCache: false, hasPendingWrites: false });
    await until(context, () => expect(task(context)).toContain('Absage: „Fieber“'));
    expect(context.firebase.calls.filter((call) => call === 'readResponse:e1:p2')).toHaveLength(1);
  });
});

import { TestBed } from '@angular/core/testing';
import { SessionService } from '../auth/session.service';
import { type TeamEvent, draftFromEvent } from '../events/event';
import { EventsService } from '../events/events.service';
import { FakeFirebase, provideFakeFirebase } from '../testing/fake-firebase';
import { type BreakDraft, emptyBreakDraft } from './breaks';
import { type SeriesDraft, emptySeriesDraft } from './planning';
import { BreaksService } from './breaks.service';
import { PlanningService } from './planning.service';
import { parseSeriesEventId, seriesEventId } from './series-events';

/** Feste Uhr: Mittwoch, 14.10.2026. */
const NOW = new Date('2026-10-14T12:00:00Z');

describe('PlanningService: Pausen (SCRUM-148, SCRUM-474)', () => {
  let firebase: FakeFirebase;
  // Dienstage vom 06.10. bis 29.12.2026: künftig sind 20.10., 27.10., 03.11., 10.11., 17.11., 24.11., 01.12., 08.12., 15.12., 22.12., 29.12.
  const base: SeriesDraft = { ...emptySeriesDraft('2026-10-20', null), weekday: 2, startTime: '17:30', title: 'Training', startDate: '2026-10-06', endDate: '2026-12-29' };
  const herbst: BreakDraft = { ...emptyBreakDraft('2026-10-26'), name: 'Herbstferien', endDate: '2026-11-08' };
  const finished = (planning: PlanningService) => vi.waitFor(() => expect(['done', 'error']).toContain(planning.run().state));
  const idle = (planning: PlanningService) => planning.run.set({ state: 'idle', text: '' });

  async function setup() {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(NOW);
    firebase = new FakeFirebase();
    TestBed.configureTestingModule({ providers: [...provideFakeFirebase(firebase)] });
    TestBed.inject(SessionService).role.set('trainer');
    const planning = TestBed.inject(PlanningService);
    const svc = TestBed.inject(BreaksService);
    planning.start();
    await vi.waitFor(() => expect(planning.load()).toBe('ready'));
    const events = TestBed.inject(EventsService);
    await events.whenLoaded();
    planning.saveSeries(base);
    await finished(planning);
    idle(planning);
    return { planning, svc, events, saved: planning.series()[0] };
  }
  /** Prüfen und speichern wie der Dialog, nachdem der Trainer zugestimmt hat. */
  async function save(svc: BreaksService, draft: BreakDraft) {
    const impact = await svc.checkBreak(draft);
    if (!impact) throw new Error('Prüfung fehlgeschlagen');
    return svc.saveBreak(draft, impact);
  }
  const futureDates = (seriesId: string) =>
    [...firebase.events.events.keys()]
      .map((id) => parseSeriesEventId(id))
      .filter((parsed) => parsed !== null && parsed.seriesId === seriesId && parsed.date >= '2026-10-14')
      .map((parsed) => parsed?.date);
  const has = (seriesId: string, date: string) => firebase.events.events.has(seriesEventId(seriesId, date));

  afterEach(() => vi.useRealTimers());

  it('löscht alle Trainings in der Pause, auch bewertete, von Hand geänderte und einzelne; Spiele und Trainings daneben bleiben', async () => {
    const { planning, svc, events, saved } = await setup();
    const training = (date: string) => ({ type: 'Training', title: 'Extra', date });
    firebase.events.events.set('spiel1', { type: 'Spiel', title: 'Testspiel', date: '2026-10-31', opponent: 'SG Test' });
    for (const [id, date] of [['davor', '2026-10-25'], ['ersterTag', '2026-10-26'], ['letzterTag', '2026-11-08'], ['danach', '2026-11-09']]) firebase.events.events.set(id, training(date));
    firebase.events.emitEvents();
    const ratedId = seriesEventId(saved.id, '2026-11-03');
    firebase.ratings.ratings.set(ratedId, new Map([['p1', { attendance: 'present' }]]));
    const editedId = seriesEventId(saved.id, '2026-10-27');
    events.save({ ...draftFromEvent(events.events().find((event) => event.id === editedId) as TeamEvent), location: 'Halle' });
    await vi.waitFor(() => expect(firebase.events.events.get(editedId)).toMatchObject({ seriesEdited: true }));

    await svc.loadBreakCheck(herbst);
    expect(svc.previewBreak(herbst)).toBe('In der Pause „Herbstferien“: 4 Trainings werden gelöscht (1 davon mit Bewertungen, Anwesenheit oder Notizen).');
    expect(firebase.events.events.has(ratedId)).toBe(true); // die Vorschau ändert nichts
    expect(await save(svc, herbst)).toEqual({});
    await finished(planning);
    expect(planning.run()).toEqual({ state: 'done', text: '4 Trainings wurden gelöscht.' });
    expect(firebase.planning.breaks[planning.breaks()[0].id]).toEqual({ name: 'Herbstferien', startDate: '2026-10-26', endDate: '2026-11-08', cleanup: [] });
    for (const id of [editedId, ratedId, 'ersterTag', 'letzterTag']) expect(firebase.events.events.has(id)).toBe(false);
    for (const id of ['spiel1', 'davor', 'danach', seriesEventId(saved.id, '2026-10-20')]) expect(firebase.events.events.has(id)).toBe(true);
    // Derselbe Löschablauf wie beim einzelnen Termin (samt Bewertungen und Aufstellung), nicht das bloße Event-Dokument.
    expect(firebase.calls).toContain(`deleteEvent:${ratedId}`);
    expect(firebase.calls).toContain(`deleteEventLineup:${ratedId}`);
    expect(firebase.calls.some((call) => call.startsWith('deleteEventsBatch'))).toBe(false);
    // Kein Merker „von Hand gelöscht“: Beim Löschen der Pause dürfen die Serien-Trainings wieder entstehen.
    expect(firebase.planning.skipped).toEqual({});
  });

  it('nachträglich eingetragene Pause: löscht auch vergangene, bewertete Trainings, auch aus einer früheren Saison', async () => {
    const { planning, svc } = await setup();
    firebase.events.filterByDate = true; // wie in echt: das Abo kennt nur die laufende Saison
    firebase.events.events.set('alt', { type: 'Training', title: 'Alt', date: '2025-12-30' });
    firebase.events.events.set('gestern', { type: 'Training', title: 'Gestern', date: '2026-10-13' });
    firebase.ratings.ratings.set('alt', new Map([['p1', { attendance: 'present' }]]));
    firebase.events.emitEvents();
    await save(svc, { ...emptyBreakDraft('2025-12-20'), name: 'Alte Winterpause', endDate: '2026-01-10' });
    await finished(planning);
    expect(firebase.events.events.has('alt')).toBe(false);
    idle(planning);
    await save(svc, { ...emptyBreakDraft('2026-10-12'), name: 'Kurz', endDate: '2026-10-13' });
    await finished(planning);
    expect(firebase.events.events.has('gestern')).toBe(false);
  });

  it('Winterpause über den Jahreswechsel: Serie legt danach dort nichts neu an', async () => {
    const { planning, svc, saved } = await setup();
    planning.saveSeries({ ...base, id: saved.id, endDate: '2027-01-26' });
    await finished(planning);
    idle(planning);
    await save(svc, { ...emptyBreakDraft('2026-12-22'), name: 'Winterpause', endDate: '2027-01-12' });
    await finished(planning);
    expect(planning.run().text).toBe('4 Trainings wurden gelöscht.');
    idle(planning);
    planning.saveSeries({ ...base, id: saved.id, endDate: '2027-01-26', location: 'Halle' });
    await finished(planning);
    expect(futureDates(saved.id).slice(-3)).toEqual(['2026-12-15', '2027-01-19', '2027-01-26']);
  });

  it('ein in die Pause verlegtes Serien-Training entsteht nach dem Löschen nicht an seinem alten Tag neu', async () => {
    const { planning, svc, saved } = await setup();
    const id = seriesEventId(saved.id, '2026-10-20');
    firebase.events.events.set(id, { ...firebase.events.events.get(id), date: '2026-10-28', seriesEdited: true });
    firebase.events.emitEvents();
    await save(svc, herbst);
    await finished(planning);
    idle(planning);
    planning.saveSeries({ ...base, id: saved.id });
    await finished(planning);
    expect(has(saved.id, '2026-10-20')).toBe(false);
  });

  it('nur umbenennen löscht nichts, verlängern nur an den neuen Tagen', async () => {
    const { planning, svc } = await setup();
    await save(svc, herbst);
    await finished(planning);
    idle(planning);
    // Nach dem Anlegen bewusst eingetragenes Training in der Pause.
    firebase.events.events.set('freiwillig', { type: 'Training', title: 'Freiwillig', date: '2026-10-28' });
    firebase.events.events.set('neu', { type: 'Training', title: 'Neu', date: '2026-11-09' });
    firebase.events.emitEvents();
    const id = planning.breaks()[0].id;
    await save(svc, { ...herbst, id, name: 'Ferien' });
    await finished(planning);
    expect(planning.run().text).toBe('Es mussten keine Trainings geändert werden.');
    idle(planning);
    await save(svc, { ...herbst, id, endDate: '2026-11-09' });
    await finished(planning);
    expect(firebase.events.events.has('freiwillig')).toBe(true);
    expect(firebase.events.events.has('neu')).toBe(false);
  });

  it('speichert nicht mit einer Prüfung, die zu einem anderen Zeitraum gehört', async () => {
    const { svc } = await setup();
    const impact = await svc.checkBreak(herbst);
    expect(svc.saveBreak({ ...herbst, endDate: '2026-12-31' }, impact!).startDate).toContain('erneut speichern');
    expect(firebase.calls).not.toContain('saveBreak');
  });

  it('verlängern entfernt weitere Termine, kürzen und Löschen lassen sie wieder entstehen', async () => {
    const { planning, svc, saved } = await setup();
    await save(svc, herbst);
    await finished(planning);
    idle(planning);
    const [entry] = planning.breaks();

    await save(svc, { ...herbst, id: entry.id, endDate: '2026-11-15' });
    await vi.waitFor(() => expect(planning.run().state).toBe('done'));
    expect(planning.run().text).toBe('1 Training wurde gelöscht.');
    expect(has(saved.id, '2026-11-10')).toBe(false);
    idle(planning);

    await save(svc, { ...herbst, id: entry.id, endDate: '2026-10-30' });
    await vi.waitFor(() => expect(planning.run().state).toBe('done'));
    expect(planning.run().text).toBe('2 Trainings wurden wieder angelegt.');
    expect(has(saved.id, '2026-11-03')).toBe(true);
    expect(has(saved.id, '2026-11-10')).toBe(true);
    expect(has(saved.id, '2026-10-27')).toBe(false);
    idle(planning);

    expect(svc.deleteBreakPreview(entry.id)).toBe('Pause „Herbstferien“ wird gelöscht: 1 Training entsteht wieder.');
    expect(svc.deleteBreak(entry.id)).toBe(true);
    await finished(planning);
    expect(planning.run().text).toBe('Die Pause „Herbstferien“ wurde gelöscht. 1 Training wurde wieder angelegt.');
    expect(planning.breaks()).toEqual([]);
    expect(has(saved.id, '2026-10-27')).toBe(true);
    expect(futureDates(saved.id)).toHaveLength(11);
  });

  it('von Hand gelöschte Serien-Trainings kommen auch nach dem Löschen der Pause nicht zurück', async () => {
    const { planning, svc, events, saved } = await setup();
    await events.remove(seriesEventId(saved.id, '2026-10-27'));
    await save(svc, herbst);
    await finished(planning);
    idle(planning);
    svc.deleteBreak(planning.breaks()[0].id);
    await finished(planning);
    expect(has(saved.id, '2026-10-27')).toBe(false);
    expect(has(saved.id, '2026-11-03')).toBe(true);
  });

  it('eine Serie, die später gespeichert wird, lässt Pausentage aus', async () => {
    const { planning, svc, saved } = await setup();
    await save(svc, herbst);
    await finished(planning);
    idle(planning);
    planning.saveSeries({ ...base, id: saved.id, endDate: '2027-01-12' });
    await finished(planning);
    expect(planning.run().text).toBe('2 Trainings wurden angelegt.');
    expect(has(saved.id, '2026-10-27')).toBe(false);
    expect(has(saved.id, '2026-11-03')).toBe(false);
    idle(planning);
    // Eine neue Serie legt in der Pause gar nichts an.
    planning.saveSeries({ ...base, id: null, weekday: 4, startDate: '2026-10-15', endDate: '2026-11-12' });
    await finished(planning);
    const donnerstag = planning.series().find((entry) => entry.weekday === 4) as { id: string };
    expect(futureDates(donnerstag.id)).toEqual(['2026-10-15', '2026-10-22', '2026-11-12']);
    expect(planning.run().text).toBe('3 Trainings wurden angelegt.');
  });

  it('Pausen wirken auf alle Serien', async () => {
    const { planning, svc, saved } = await setup();
    planning.saveSeries({ ...base, id: null, weekday: 4, startDate: '2026-10-15', endDate: '2026-11-12' });
    await finished(planning);
    idle(planning);
    const second = planning.series().find((entry) => entry.id !== saved.id) as { id: string };
    expect(futureDates(second.id)).toHaveLength(5);
    await save(svc, herbst);
    await finished(planning);
    expect(planning.run().text).toBe('4 Trainings wurden gelöscht.');
    expect(futureDates(second.id)).toEqual(['2026-10-15', '2026-10-22', '2026-11-12']);
  });

  it('Überlappende Pausen sind erlaubt: Tage bleiben frei, bis keine Pause sie mehr deckt', async () => {
    const { planning, svc, saved } = await setup();
    await save(svc, herbst);
    await finished(planning);
    idle(planning);
    await save(svc, { ...emptyBreakDraft('2026-11-01'), name: 'Zusatz', endDate: '2026-11-04' });
    await finished(planning);
    idle(planning);
    expect(planning.breaks()).toHaveLength(2);
    const herbstId = planning.breaks().find((entry) => entry.name === 'Herbstferien')?.id as string;
    svc.deleteBreak(herbstId);
    await finished(planning);
    // 27.10. kommt zurück, 03.11. liegt weiter in „Zusatz“.
    expect(has(saved.id, '2026-10-27')).toBe(true);
    expect(has(saved.id, '2026-11-03')).toBe(false);
  });

  it('prüft die Eingaben und speichert dann nichts', () => {
    return setup().then(async ({ planning, svc }) => {
      const impact = await svc.checkBreak(herbst);
      expect(svc.saveBreak({ ...herbst, name: '' }, impact!).name).toBeDefined();
      expect(svc.saveBreak({ ...herbst, endDate: '2026-10-01' }, impact!).endDate).toBeDefined();
      expect(planning.breaks()).toEqual([]);
      expect(firebase.calls).not.toContain('saveBreak');
    });
  });

  it('verlangt Trainer-Rolle und geladene Planung', async () => {
    const { planning, svc } = await setup();
    const impact = await svc.checkBreak(herbst);
    TestBed.inject(SessionService).role.set('player');
    expect(svc.saveBreak(herbst, impact!)).not.toEqual({});
    expect(planning.breaks()).toEqual([]);
    expect(svc.deleteBreak('x')).toBe(false);
  });

  it('speichert und ändert nichts, wenn nicht geprüft werden kann, was betroffen ist (z. B. offline)', async () => {
    const { svc, saved } = await setup();
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    for (const knob of ['findRecordsError', 'readBetweenError'] as const) {
      firebase.events[knob] = { code: 'unavailable' };
      expect(await svc.checkBreak(herbst)).toBeNull();
      expect(svc.shownImpact(herbst)).toBeNull();
      expect(svc.previewBreak(herbst)).toContain('nicht geprüft werden');
      firebase.events[knob] = null;
    }
    expect(firebase.calls).not.toContain('saveBreak');
    expect(futureDates(saved.id)).toHaveLength(11);
  });

  it('bricht das Löschen mittendrin ab, bleibt der Rest vorgemerkt und erneutes Speichern erledigt ihn', async () => {
    const { planning, svc, saved } = await setup();
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    firebase.events.failDeleteNumber = 2;
    await save(svc, herbst);
    await finished(planning);
    expect(planning.run().state).toBe('error');
    expect(planning.run().text).toContain('es wurden nur 1 von 2 Trainings gelöscht. Bitte die Pause „Herbstferien“ noch einmal bearbeiten und speichern');
    const [entry] = planning.breaks();
    expect(entry.cleanup).toEqual([{ from: '2026-10-26', to: '2026-11-08' }]);
    expect(has(saved.id, '2026-11-03')).toBe(true);
    firebase.events.failDeleteNumber = null;
    idle(planning);
    await save(svc, { ...herbst, id: entry.id });
    await finished(planning);
    expect(planning.run().text).toBe('1 Training wurde gelöscht.');
    expect(futureDates(saved.id)).toHaveLength(9);
    expect(planning.breaks()[0].cleanup).toBeUndefined();
  });

  it('nimmt keine zweite Änderung an, solange noch gelöscht wird', async () => {
    const { planning, svc } = await setup();
    const impact = await svc.checkBreak(herbst);
    planning.run.set({ state: 'running', text: '' });
    expect(svc.saveBreak(herbst, impact!).startDate).toContain('läuft noch');
    expect(svc.deleteBreak('x')).toBe(false);
  });

  it('meldet, wenn die Pause selbst nicht gespeichert werden kann, und ändert keine Termine', async () => {
    const { planning, svc, saved } = await setup();
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    firebase.planning.saveError = { code: 'permission-denied' };
    await save(svc, herbst);
    await finished(planning);
    expect(planning.run().text).toBe('Die Pause wurde nicht gespeichert, deshalb wurden keine Termine geändert.');
    expect(futureDates(saved.id)).toHaveLength(11);
  });

  it('zeigt dem Trainer bei fehlendem Zugriff beim Löschen den technischen Hinweis (SCRUM-238)', async () => {
    const { planning, svc } = await setup();
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    firebase.events.deleteEventError = { code: 'permission-denied' };
    await save(svc, herbst);
    await finished(planning);
    expect(planning.run().state).toBe('error');
    expect(planning.run().text).toContain('firestore.rules');
    expect(planning.run().text).not.toContain('Bitte melde dich bei deinem Trainer');
  });

  it('löscht die Pause nicht, wenn das Wiederanlegen scheitert', async () => {
    const { planning, svc, saved } = await setup();
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    await save(svc, herbst);
    await finished(planning);
    idle(planning);
    firebase.events.failBatchNumber = 2; // Block 1 war das Anlegen der Serie
    svc.deleteBreak(planning.breaks()[0].id);
    await finished(planning);
    expect(planning.run().state).toBe('error');
    expect(planning.run().text).toContain('Die Pause besteht noch');
    expect(planning.breaks()).toHaveLength(1);
    expect(has(saved.id, '2026-10-27')).toBe(false);
  });

  it('nennt Pausen auch in der Vorschau der Serie', async () => {
    const { planning, svc } = await setup();
    await save(svc, herbst);
    await finished(planning);
    const fresh = { ...base, id: null, weekday: 4, startDate: '2026-10-15', endDate: '2026-11-12' };
    expect(planning.preview(fresh)?.text).toBe('3 Trainings werden angelegt. (2 Termine fallen in eine Pause und werden nicht angelegt.)');
  });
});

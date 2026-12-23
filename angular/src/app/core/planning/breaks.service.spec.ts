import { type TeamEvent, draftFromEvent } from '../events/event';
import { base, finished, herbst, idle, saveBreak, setupBreaks } from '../testing/breaks-setup';
import { emptyBreakDraft } from './breaks';
import { seriesEventId } from './series-events';

describe('PlanningService: Pausen (SCRUM-148, SCRUM-474)', () => {
  afterEach(() => vi.useRealTimers());

  it('löscht alle Trainings in der Pause, auch bewertete, von Hand geänderte und einzelne; Spiele und Trainings daneben bleiben', async () => {
    const { planning, svc, events, saved, firebase } = await setupBreaks();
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
    expect(await saveBreak(svc, herbst)).toEqual({});
    await finished(planning);
    expect(planning.run()).toEqual({ state: 'done', text: '4 Trainings wurden gelöscht.' });
    expect(firebase.planning.breaks[planning.breaks()[0].id]).toEqual({ name: 'Herbstferien', startDate: '2026-10-26', endDate: '2026-11-08', cleanup: [] });
    for (const id of [editedId, ratedId, 'ersterTag', 'letzterTag']) expect(firebase.events.events.has(id)).toBe(false);
    for (const id of ['spiel1', 'davor', 'danach', seriesEventId(saved.id, '2026-10-20')]) expect(firebase.events.events.has(id)).toBe(true);
    // Derselbe Löschablauf wie beim einzelnen Termin (samt Bewertungen und Aufstellung), nicht das bloße Event-Dokument.
    expect(firebase.calls).toContain(`deleteEvent:${ratedId}`);
    expect(firebase.calls).toContain(`deleteEventLineup:${ratedId}`);
    expect(firebase.calls.some((call) => call.startsWith('deleteUnratedEvents'))).toBe(false);
    // Kein Merker „von Hand gelöscht“: Beim Löschen der Pause dürfen die Serien-Trainings wieder entstehen.
    expect(firebase.planning.skipped).toEqual({});
  });

  it('nachträglich eingetragene Pause: löscht auch vergangene, bewertete Trainings, auch aus einer früheren Saison', async () => {
    const { planning, svc, firebase } = await setupBreaks();
    firebase.events.filterByDate = true; // wie in echt: das Abo kennt nur die laufende Saison
    firebase.events.events.set('alt', { type: 'Training', title: 'Alt', date: '2025-12-30' });
    firebase.events.events.set('gestern', { type: 'Training', title: 'Gestern', date: '2026-10-13' });
    firebase.ratings.ratings.set('alt', new Map([['p1', { attendance: 'present' }]]));
    firebase.events.emitEvents();
    await saveBreak(svc, { ...emptyBreakDraft('2025-12-20'), name: 'Alte Winterpause', endDate: '2026-01-10' });
    await finished(planning);
    expect(firebase.events.events.has('alt')).toBe(false);
    idle(planning);
    await saveBreak(svc, { ...emptyBreakDraft('2026-10-12'), name: 'Kurz', endDate: '2026-10-13' });
    await finished(planning);
    expect(firebase.events.events.has('gestern')).toBe(false);
  });

  it('Winterpause über den Jahreswechsel: Serie legt danach dort nichts neu an', async () => {
    const { planning, svc, saved, futureDates } = await setupBreaks();
    planning.saveSeries({ ...base, id: saved.id, endDate: '2027-01-26' });
    await finished(planning);
    idle(planning);
    await saveBreak(svc, { ...emptyBreakDraft('2026-12-22'), name: 'Winterpause', endDate: '2027-01-12' });
    await finished(planning);
    expect(planning.run().text).toBe('4 Trainings wurden gelöscht.');
    idle(planning);
    planning.saveSeries({ ...base, id: saved.id, endDate: '2027-01-26', location: 'Halle' });
    await finished(planning);
    expect(futureDates(saved.id).slice(-3)).toEqual(['2026-12-15', '2027-01-19', '2027-01-26']);
  });

  it('ein in die Pause verlegtes Serien-Training entsteht nach dem Löschen nicht an seinem alten Tag neu', async () => {
    const { planning, svc, saved, firebase, has } = await setupBreaks();
    const id = seriesEventId(saved.id, '2026-10-20');
    firebase.events.events.set(id, { ...firebase.events.events.get(id), date: '2026-10-28', seriesEdited: true });
    firebase.events.emitEvents();
    await saveBreak(svc, herbst);
    await finished(planning);
    idle(planning);
    planning.saveSeries({ ...base, id: saved.id });
    await finished(planning);
    expect(has(saved.id, '2026-10-20')).toBe(false);
  });

  it('nur umbenennen löscht nichts, verlängern nur an den neuen Tagen', async () => {
    const { planning, svc, firebase } = await setupBreaks();
    await saveBreak(svc, herbst);
    await finished(planning);
    idle(planning);
    // Nach dem Anlegen bewusst eingetragenes Training in der Pause.
    firebase.events.events.set('freiwillig', { type: 'Training', title: 'Freiwillig', date: '2026-10-28' });
    firebase.events.events.set('neu', { type: 'Training', title: 'Neu', date: '2026-11-09' });
    firebase.events.emitEvents();
    const id = planning.breaks()[0].id;
    await saveBreak(svc, { ...herbst, id, name: 'Ferien' });
    await finished(planning);
    expect(planning.run().text).toBe('Es mussten keine Trainings geändert werden.');
    idle(planning);
    await saveBreak(svc, { ...herbst, id, endDate: '2026-11-09' });
    await finished(planning);
    expect(firebase.events.events.has('freiwillig')).toBe(true);
    expect(firebase.events.events.has('neu')).toBe(false);
  });

  it('speichert nicht mit einer Prüfung, die zu einem anderen Zeitraum gehört', async () => {
    const { svc, firebase } = await setupBreaks();
    const impact = await svc.checkBreak(herbst);
    expect(svc.saveBreak({ ...herbst, endDate: '2026-12-31' }, impact!).startDate).toContain('erneut speichern');
    expect(firebase.calls).not.toContain('saveBreak');
  });

  it('verlängern entfernt weitere Termine, kürzen und Löschen lassen sie wieder entstehen', async () => {
    const { planning, svc, saved, futureDates, has } = await setupBreaks();
    await saveBreak(svc, herbst);
    await finished(planning);
    idle(planning);
    const [entry] = planning.breaks();

    await saveBreak(svc, { ...herbst, id: entry.id, endDate: '2026-11-15' });
    await vi.waitFor(() => expect(planning.run().state).toBe('done'));
    expect(planning.run().text).toBe('1 Training wurde gelöscht.');
    expect(has(saved.id, '2026-11-10')).toBe(false);
    idle(planning);

    await saveBreak(svc, { ...herbst, id: entry.id, endDate: '2026-10-30' });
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
    const { planning, svc, events, saved, has } = await setupBreaks();
    await events.remove(seriesEventId(saved.id, '2026-10-27'));
    await saveBreak(svc, herbst);
    await finished(planning);
    idle(planning);
    svc.deleteBreak(planning.breaks()[0].id);
    await finished(planning);
    expect(has(saved.id, '2026-10-27')).toBe(false);
    expect(has(saved.id, '2026-11-03')).toBe(true);
  });

  it('eine Serie, die später gespeichert wird, lässt Pausentage aus', async () => {
    const { planning, svc, saved, futureDates, has } = await setupBreaks();
    await saveBreak(svc, herbst);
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
    const { planning, svc, saved, futureDates } = await setupBreaks();
    planning.saveSeries({ ...base, id: null, weekday: 4, startDate: '2026-10-15', endDate: '2026-11-12' });
    await finished(planning);
    idle(planning);
    const second = planning.series().find((entry) => entry.id !== saved.id) as { id: string };
    expect(futureDates(second.id)).toHaveLength(5);
    await saveBreak(svc, herbst);
    await finished(planning);
    expect(planning.run().text).toBe('4 Trainings wurden gelöscht.');
    expect(futureDates(second.id)).toEqual(['2026-10-15', '2026-10-22', '2026-11-12']);
  });

  it('Überlappende Pausen sind erlaubt: Tage bleiben frei, bis keine Pause sie mehr deckt', async () => {
    const { planning, svc, saved, has } = await setupBreaks();
    await saveBreak(svc, herbst);
    await finished(planning);
    idle(planning);
    await saveBreak(svc, { ...emptyBreakDraft('2026-11-01'), name: 'Zusatz', endDate: '2026-11-04' });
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

  it('nennt Pausen auch in der Vorschau der Serie', async () => {
    const { planning, svc } = await setupBreaks();
    await saveBreak(svc, herbst);
    await finished(planning);
    const fresh = { ...base, id: null, weekday: 4, startDate: '2026-10-15', endDate: '2026-11-12' };
    expect(planning.preview(fresh)?.text).toBe('3 Trainings werden angelegt. (2 Termine fallen in eine Pause und werden nicht angelegt.)');
  });
});

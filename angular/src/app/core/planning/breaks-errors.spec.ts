import { TestBed } from '@angular/core/testing';
import { SessionService } from '../auth/session.service';
import { finished, herbst, idle, saveBreak, setupBreaks } from '../testing/breaks-setup';

describe('PlanningService: Pausen – Prüfungen und Teilfehler (SCRUM-148, SCRUM-474)', () => {
  afterEach(() => vi.useRealTimers());

  it('prüft die Eingaben und speichert dann nichts', () => {
    return setupBreaks().then(async ({ planning, svc, firebase }) => {
      const impact = await svc.checkBreak(herbst);
      expect(svc.saveBreak({ ...herbst, name: '' }, impact!).name).toBeDefined();
      expect(svc.saveBreak({ ...herbst, endDate: '2026-10-01' }, impact!).endDate).toBeDefined();
      expect(planning.breaks()).toEqual([]);
      expect(firebase.calls).not.toContain('saveBreak');
    });
  });

  it('verlangt Trainer-Rolle und geladene Planung', async () => {
    const { planning, svc } = await setupBreaks();
    const impact = await svc.checkBreak(herbst);
    TestBed.inject(SessionService).role.set('player');
    expect(svc.saveBreak(herbst, impact!)).not.toEqual({});
    expect(planning.breaks()).toEqual([]);
    expect(svc.deleteBreak('x')).toBe(false);
  });

  it('speichert und ändert nichts, wenn nicht geprüft werden kann, was betroffen ist (z. B. offline)', async () => {
    const { svc, saved, firebase, futureDates } = await setupBreaks();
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
    const { planning, svc, saved, firebase, futureDates, has } = await setupBreaks();
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    firebase.events.failDeleteNumber = 2;
    await saveBreak(svc, herbst);
    await finished(planning);
    expect(planning.run().state).toBe('error');
    expect(planning.run().text).toContain('es wurden nur 1 von 2 Trainings gelöscht. Bitte die Pause „Herbstferien“ noch einmal bearbeiten und speichern');
    const [entry] = planning.breaks();
    expect(entry.cleanup).toEqual([{ from: '2026-10-26', to: '2026-11-08' }]);
    expect(has(saved.id, '2026-11-03')).toBe(true);
    firebase.events.failDeleteNumber = null;
    idle(planning);
    await saveBreak(svc, { ...herbst, id: entry.id });
    await finished(planning);
    expect(planning.run().text).toBe('1 Training wurde gelöscht.');
    expect(futureDates(saved.id)).toHaveLength(9);
    expect(planning.breaks()[0].cleanup).toBeUndefined();
  });

  it('nimmt keine zweite Änderung an, solange noch gelöscht wird', async () => {
    const { planning, svc } = await setupBreaks();
    const impact = await svc.checkBreak(herbst);
    planning.run.set({ state: 'running', text: '' });
    expect(svc.saveBreak(herbst, impact!).startDate).toContain('läuft noch');
    expect(svc.deleteBreak('x')).toBe(false);
  });

  it('meldet, wenn die Pause selbst nicht gespeichert werden kann, und ändert keine Termine', async () => {
    const { planning, svc, saved, firebase, futureDates } = await setupBreaks();
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    firebase.planning.saveError = { code: 'permission-denied' };
    await saveBreak(svc, herbst);
    await finished(planning);
    expect(planning.run().text).toBe('Die Pause wurde nicht gespeichert, deshalb wurden keine Termine geändert.');
    expect(futureDates(saved.id)).toHaveLength(11);
  });

  it('zeigt dem Trainer bei fehlendem Zugriff beim Löschen den technischen Hinweis (SCRUM-238)', async () => {
    const { planning, svc, firebase } = await setupBreaks();
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    firebase.events.deleteEventError = { code: 'permission-denied' };
    await saveBreak(svc, herbst);
    await finished(planning);
    expect(planning.run().state).toBe('error');
    expect(planning.run().text).toContain('Fehlercode: permission-denied');
    expect(planning.run().text).not.toContain('Bitte melde dich bei deinem Trainer');
  });

  it('löscht die Pause nicht, wenn das Wiederanlegen scheitert', async () => {
    const { planning, svc, saved, firebase, has } = await setupBreaks();
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    await saveBreak(svc, herbst);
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
});

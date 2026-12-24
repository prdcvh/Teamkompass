import { emptyPlanDraft, nextPlan, planFromDoc, planFromDraft, validatePlan } from './plan';

describe('Förderplan', () => {
  it('verlangt Schwerpunkt und Ziel und begrenzt die Längen', () => {
    expect(Object.keys(validatePlan(emptyPlanDraft())).sort()).toEqual(['focus', 'goal']);
    const ok = { ...emptyPlanDraft(), focus: 'Orientierung', goal: 'Blick vor dem Ball' };
    expect(validatePlan(ok)).toEqual({});
    expect(validatePlan({ ...ok, focus: 'x'.repeat(51) }).focus).toContain('50');
    expect(validatePlan({ ...ok, goal: 'x'.repeat(91) }).goal).toContain('90');
    expect(validatePlan({ ...ok, coachReview: 'x'.repeat(401) }).coachReview).toContain('400');
    expect(validatePlan({ ...ok, dueDate: '2026-13-01' }).dueDate).toBeTruthy();
  });

  it('behält beim Bearbeiten Selbstreflexion und Anlegedatum', () => {
    const existing = planFromDoc('dp1', { focus: 'a', goal: 'b', selfReflection: 'Lief gut', selfReflectionAt: '2026-10-01T10:00:00Z', createdAt: '2026-09-01', status: 'In Arbeit' }, '2026-10-10');
    const next = planFromDraft({ ...emptyPlanDraft(), id: 'dp1', focus: ' Neu ', goal: 'Ziel', status: 'Erreicht' }, 'dp1', existing, '2026-10-10');
    expect(next).toMatchObject({ focus: 'Neu', selfReflection: 'Lief gut', selfReflectionAt: '2026-10-01T10:00:00Z', createdAt: '2026-09-01', status: 'Erreicht' });
    expect(planFromDraft({ ...emptyPlanDraft(), focus: 'a', goal: 'b' }, 'dp2', undefined, '2026-10-10').createdAt).toBe('2026-10-10');
  });

  it('liest unvollständige Dokumente mit Standardwerten', () => {
    expect(planFromDoc('x', { status: 'unbekannt' }, '2026-10-10')).toMatchObject({ status: 'Offen', createdAt: '2026-10-10', focus: '', selfReflection: '' });
  });

  it('nächster Förderplan: offen, frühestes Zieldatum zuerst, ohne Datum der jüngste; erreichte zählen nicht (SCRUM-326)', () => {
    const plan = (id: string, change: Record<string, unknown>) => planFromDoc(id, { focus: id, goal: 'g', status: 'Offen', createdAt: '2026-09-01', ...change }, '2026-10-10');
    const early = plan('early', { dueDate: '2026-11-01' });
    const late = plan('late', { dueDate: '2026-12-01', status: 'In Arbeit' });
    const done = plan('done', { dueDate: '2026-10-01', status: 'Erreicht' });
    const plans = [plan('old', {}), plan('new', { createdAt: '2026-10-01' }), late, done, early];
    expect(nextPlan(plans)?.id).toBe('early');
    expect(nextPlan(plans.slice(0, 2))?.id).toBe('new');
    expect(nextPlan([done])).toBeNull();
    expect(plans[0].id).toBe('old'); // Liste bleibt unverändert
  });
});

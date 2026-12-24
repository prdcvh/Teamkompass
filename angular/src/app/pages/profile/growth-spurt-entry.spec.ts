import { TestBed } from '@angular/core/testing';
import { SessionService } from '../../core/auth/session.service';
import { growthSpurtFromDoc, validateGrowthSpurt } from '../../core/records/growth-spurt';
import { docFromMaturityInputs, hasMaturityData, hasStoredMaturityData, maturityInputsFromDoc } from '../../core/records/maturity';
import type { FakeFirebase } from '../../core/testing/fake-firebase';
import { clickByText, q, renderProfile, renderProfileExtras, settle, text, typeInto } from './testing/profile-fixture';

/** Wachstumsspitze von Hand einordnen (SCRUM-388). p1 ist am 05.05.2012 geboren, heute = 03.11.2026. */
describe('Profil: Wachstumsspitze von Hand', () => {
  beforeEach(() => vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-11-03T12:00:00') }));
  afterEach(() => vi.useRealTimers());

  const parents = { playerId: 'p1', sex: 'm', parentsConsent: true, motherHeight: 168, fatherHeight: 182, updatedAt: '2026-11-01T10:00:00.000Z' };
  const existing = { status: 'pre', reason: 'Wachstumskurve angesehen', by: 'coach', byUid: 'uid-coach', at: '2026-10-20T10:00:00.000Z' };
  const element = <T extends Element>(fixture: { nativeElement: unknown }, name: string) => q<T>(fixture, `[data-test="${name}"]`);
  const shown = async (fixture: { nativeElement: unknown; detectChanges: () => void }, name: string) => {
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(element(fixture, name)).not.toBeNull();
    });
  };
  const submit = (fixture: { nativeElement: unknown }) => q<HTMLFormElement>(fixture, '.growth-spurt-form')!.dispatchEvent(new Event('submit'));

  it('Trainer: Begründung ist Pflicht; Speichern zeigt Name und Datum und ändert die Berechnung nicht', async () => {
    const { fixture, firebase } = await renderProfile({ view: 'reife', setup: (fb) => fb.maturity.docs.set('p1', parents) });
    await shown(fixture, 'growth-spurt-none');
    const before = text(q(fixture, 'tk-maturity-explanation'));
    element<HTMLButtonElement>(fixture, 'growth-spurt-edit')!.click();
    await settle(fixture);
    // Tastatur: der Fokus springt ins Formular.
    expect(document.activeElement).toBe(q(fixture, 'select[name="growthSpurtStatus"]'));
    submit(fixture);
    await settle(fixture);
    expect(text(q(fixture, '.growth-spurt-form'))).toContain('Bitte „vor“, „um“ oder „nach“ wählen.');
    expect(text(q(fixture, '.growth-spurt-form'))).toContain('Bitte eine Begründung eintragen');
    typeInto(q<HTMLSelectElement>(fixture, 'select[name="growthSpurtStatus"]')!, 'mid', 'change');
    typeInto(q<HTMLTextAreaElement>(fixture, 'textarea[name="growthSpurtReason"]')!, '   ');
    submit(fixture);
    await settle(fixture);
    expect(firebase.maturity.calls.filter((call) => call.startsWith('saveGrowthSpurt'))).toEqual([]);
    typeInto(q<HTMLTextAreaElement>(fixture, 'textarea[name="growthSpurtReason"]')!, '  Kurve steigt steil  ');
    submit(fixture);
    await shown(fixture, 'growth-spurt-status');
    expect(text(element(fixture, 'growth-spurt-status'))).toBe('eher um die Wachstumsspitze');
    expect(text(element(fixture, 'growth-spurt-by'))).toBe('von Hand eingeordnet von trainer am 03.11.2026');
    expect(text(element(fixture, 'growth-spurt-reason'))).toBe('Begründung: Kurve steigt steil');
    // Angaben für die Berechnung bleiben, der Reifestand ändert sich nicht.
    expect(firebase.maturity.docs.get('p1')).toMatchObject({ ...parents, growthSpurt: { status: 'mid', reason: 'Kurve steigt steil', by: 'trainer', byUid: 'uid-trainer' } });
    expect(text(q(fixture, 'tk-maturity-explanation'))).toBe(before);
  });

  it('Speichern der Elterngrößen lässt die Einordnung stehen; die Einordnung lässt ungespeicherte Eingaben stehen', async () => {
    const { fixture, firebase } = await renderProfile({ view: 'reife', setup: (fb) => fb.maturity.docs.set('p1', { ...parents, growthSpurt: existing }) });
    await shown(fixture, 'growth-spurt-status');
    const mother = () => q<HTMLInputElement>(fixture, 'input[name="motherHeight"]')!;
    typeInto(mother(), '170');
    element<HTMLButtonElement>(fixture, 'growth-spurt-edit')!.click();
    await settle(fixture);
    // Das Formular ist mit dem bisherigen Eintrag gefüllt.
    expect(q<HTMLTextAreaElement>(fixture, 'textarea[name="growthSpurtReason"]')!.value).toBe('Wachstumskurve angesehen');
    typeInto(q<HTMLSelectElement>(fixture, 'select[name="growthSpurtStatus"]')!, 'post', 'change');
    submit(fixture);
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(text(element(fixture, 'growth-spurt-status'))).toBe('eher nach der Wachstumsspitze');
    });
    expect(mother().value).toBe('170');
    q<HTMLFormElement>(fixture, 'form.maturity-form')!.dispatchEvent(new Event('submit'));
    await vi.waitFor(() => expect(firebase.maturity.docs.get('p1')).toMatchObject({ motherHeight: 170 }));
    expect(firebase.maturity.docs.get('p1')!['growthSpurt']).toMatchObject({ status: 'post', by: 'trainer' });
  });

  it('Medizin: ordnet ein, ändert den Eintrag des Trainers und entfernt ihn nach Rückfrage – ohne die übrigen Angaben', async () => {
    const { fixture, firebase } = await renderProfileExtras('physio', undefined, 'reife');
    TestBed.inject(SessionService).uid.set('uid-medic');
    TestBed.inject(SessionService).email.set('doc.muster@example.test');
    firebase.maturity.set('p1', { ...parents, growthSpurt: existing });
    await shown(fixture, 'growth-spurt-status');
    expect(q(fixture, 'form.maturity-form')).toBeNull();
    expect(text(element(fixture, 'growth-spurt-by'))).toBe('von Hand eingeordnet von coach am 20.10.2026');
    element<HTMLButtonElement>(fixture, 'growth-spurt-edit')!.click();
    await settle(fixture);
    typeInto(q<HTMLSelectElement>(fixture, 'select[name="growthSpurtStatus"]')!, 'mid', 'change');
    submit(fixture);
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(text(element(fixture, 'growth-spurt-by'))).toBe('von Hand eingeordnet von doc.muster am 03.11.2026');
    });
    await shown(fixture, 'growth-spurt-remove');
    element<HTMLButtonElement>(fixture, 'growth-spurt-remove')!.click();
    await settle(fixture);
    expect(firebase.maturity.docs.get('p1')!['growthSpurt']).not.toBeNull();
    clickByText(fixture, 'tk-dialog button', 'Entfernen');
    await shown(fixture, 'growth-spurt-none');
    expect(firebase.maturity.docs.get('p1')).toEqual({ ...parents, growthSpurt: null });
  });

  it('Speichern scheitert: Meldung, Eingaben bleiben', async () => {
    const { fixture, firebase } = await renderProfile({ view: 'reife', setup: (fb) => (fb.maturity.saveError = Object.assign(new Error('denied'), { code: 'permission-denied' })) });
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    await shown(fixture, 'growth-spurt-none');
    element<HTMLButtonElement>(fixture, 'growth-spurt-edit')!.click();
    await settle(fixture);
    typeInto(q<HTMLSelectElement>(fixture, 'select[name="growthSpurtStatus"]')!, 'pre', 'change');
    typeInto(q<HTMLTextAreaElement>(fixture, 'textarea[name="growthSpurtReason"]')!, 'Beobachtung');
    submit(fixture);
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(text(q(fixture, '.growth-spurt-form'))).toContain('Speichern fehlgeschlagen');
    });
    expect(q<HTMLTextAreaElement>(fixture, 'textarea[name="growthSpurtReason"]')!.value).toBe('Beobachtung');
    expect(firebase.maturity.docs.has('p1')).toBe(false);
    error.mockRestore();
  });

  it('widerrufene Einwilligung: nichts anzeigen, nichts eintragen', async () => {
    const { fixture } = await renderProfile({ view: 'reife', id: 'p2', consent: 'revoked', setup: (fb: FakeFirebase) => fb.maturity.docs.set('p2', { ...parents, playerId: 'p2', growthSpurt: existing }) });
    await shown(fixture, 'maturity-stopped');
    expect(element(fixture, 'growth-spurt')).toBeNull();
    expect(text(q(fixture, 'tk-maturity-card'))).not.toContain('Wachstumskurve angesehen');
  });

  it('fremder Verein ohne dokumentierte Einwilligung: eintragen gesperrt', async () => {
    const { fixture } = await renderProfile({ view: 'reife', id: 'p2', team: 'Xy7Fremd0000Verein01' });
    await shown(fixture, 'growth-spurt-locked');
    expect(element<HTMLButtonElement>(fixture, 'growth-spurt-edit')!.disabled).toBe(true);
  });
});

describe('Wachstumsspitze: Daten', () => {
  const stamp = { toDate: () => new Date('2026-12-22T08:30:00.000Z') };
  const entry = { status: 'mid', reason: 'Kurve', by: 'coach', byUid: 'u1', at: stamp };

  it('liest Server-Zeitstempel und Text; Unbekanntes und Entferntes gelten als nicht erfasst', () => {
    expect(growthSpurtFromDoc(entry)).toEqual({ ...entry, at: '2026-12-22T08:30:00.000Z' });
    expect(growthSpurtFromDoc({ ...entry, at: '2026-12-22T08:30:00.000Z' })?.at).toBe('2026-12-22T08:30:00.000Z');
    expect(growthSpurtFromDoc({ ...entry, at: null })?.at).toBe('');
    for (const value of [null, undefined, 'mid', { ...entry, status: 'during' }, { ...entry, reason: 3 }]) expect(growthSpurtFromDoc(value)).toBeNull();
    expect(validateGrowthSpurt('pre', 'x'.repeat(301))['reason']).toContain('höchstens 300');
    expect(validateGrowthSpurt('pre', 'x'.repeat(300))).toEqual({});
  });

  it('gehört nicht zu den Angaben für die Berechnung, zählt aber als gespeicherte Angabe', () => {
    const inputs = maturityInputsFromDoc({ playerId: 'p1', growthSpurt: entry });
    expect(hasMaturityData(inputs)).toBe(false);
    expect(hasStoredMaturityData(inputs)).toBe(true);
    expect(docFromMaturityInputs('p1', inputs, 'x')).not.toHaveProperty('growthSpurt');
    expect(hasStoredMaturityData(maturityInputsFromDoc({ playerId: 'p1', growthSpurt: null }))).toBe(false);
  });
});

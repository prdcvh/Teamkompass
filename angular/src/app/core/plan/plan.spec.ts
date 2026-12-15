import { TestBed } from '@angular/core/testing';
import { CurrentTeam } from '../team/current-team.service';
import { DEFAULT_PLAN, FEATURE_LABELS, FEATURE_TIERS, type PlanFeature, effectiveTier, featureAllowed, planFromDoc } from './plan';
import { PlanService } from './plan.service';

describe('Plan Gratis/Premium (SCRUM-431)', () => {
  const now = new Date('2026-12-15T12:00:00Z');
  const past = new Date('2026-12-01T00:00:00Z');
  const future = new Date('2027-01-15T00:00:00Z');
  const ALL = Object.keys(FEATURE_TIERS) as PlanFeature[];
  const PREMIUM: PlanFeature[] = ['load', 'teamAnalysis', 'opponentAnalysis', 'reports', 'maturityCompass'];

  it('ohne gespeicherten Plan gilt Premium (bestehende Teams laufen unverändert weiter)', () => {
    expect(planFromDoc(null)).toEqual(DEFAULT_PLAN);
    expect(planFromDoc({ name: 'U17' })).toEqual(DEFAULT_PLAN);
    // Unbekannte Werte sperren nichts.
    expect(planFromDoc({ plan: 'gold' })).toEqual(DEFAULT_PLAN);
    expect(planFromDoc({ plan: 42 })).toEqual(DEFAULT_PLAN);
    expect(effectiveTier(DEFAULT_PLAN, now)).toBe('premium');
    for (const feature of ALL) expect(featureAllowed(feature, DEFAULT_PLAN, now)).toBe(true);
  });

  it('liest Plan und Ablaufdatum aus dem Team-Dokument (Timestamp oder Date)', () => {
    expect(planFromDoc({ plan: 'free' })).toEqual({ id: 'free', until: null });
    expect(planFromDoc({ plan: 'trial', planUntil: { toDate: () => future } })).toEqual({ id: 'trial', until: future });
    expect(planFromDoc({ plan: 'premium', planUntil: future })).toEqual({ id: 'premium', until: future });
    expect(planFromDoc({ plan: 'premium', planUntil: 'kein Datum' })).toEqual({ id: 'premium', until: null });
  });

  it('Aufteilung nach dem Vorschlag aus SCRUM-185: Kader, Termine, Zu-/Absagen gratis; der Rest Premium', () => {
    expect(ALL.filter((feature) => FEATURE_TIERS[feature] === 'free').sort()).toEqual(['events', 'rsvp', 'squad']);
    expect(ALL.filter((feature) => FEATURE_TIERS[feature] === 'premium').sort()).toEqual([...PREMIUM].sort());
    for (const feature of ALL) expect(FEATURE_LABELS[feature]).toBeTruthy();
  });

  it('Gratis sperrt nur die Premium-Funktionen', () => {
    const free = planFromDoc({ plan: 'free' });
    expect(effectiveTier(free, now)).toBe('free');
    for (const feature of ALL) expect(featureAllowed(feature, free, now)).toBe(!PREMIUM.includes(feature));
  });

  it('Premium und Testphase schalten alles frei, bis das Ablaufdatum erreicht ist', () => {
    for (const id of ['premium', 'trial'] as const) {
      expect(effectiveTier({ id, until: null }, now)).toBe('premium');
      expect(effectiveTier({ id, until: future }, now)).toBe('premium');
      expect(effectiveTier({ id, until: past }, now)).toBe('free');
      expect(effectiveTier({ id, until: now }, now)).toBe('free');
      expect(featureAllowed('load', { id, until: past }, now)).toBe(false);
      expect(featureAllowed('squad', { id, until: past }, now)).toBe(true);
    }
  });

  it('PlanService folgt dem Plan des geöffneten Teams; Teamwechsel ohne Angaben fällt auf Premium zurück', () => {
    const team = TestBed.inject(CurrentTeam);
    const plan = TestBed.inject(PlanService);
    plan.clock = () => now;
    expect(plan.allows('load')).toBe(true);
    team.applyMeta({ name: 'SV Muster U11', label: 'U11', clubId: 'C1', clubName: 'SV Muster', logoUrl: null, plan: { id: 'free', until: null } });
    expect(plan.tier()).toBe('free');
    expect(plan.allows('load')).toBe(false);
    expect(plan.allows('events')).toBe(true);
    // Wechsel auf Premium: alles wieder da (gelöscht wurde nie etwas).
    team.applyMeta({ name: 'SV Muster U11', label: 'U11', clubId: 'C1', clubName: 'SV Muster', logoUrl: null, plan: { id: 'premium', until: null } });
    expect(plan.allows('load')).toBe(true);
    team.applyMeta({ name: 'SV Muster U11', label: 'U11', clubId: 'C1', clubName: 'SV Muster', logoUrl: null, plan: { id: 'free', until: null } });
    team.select('Team0000000000000002');
    expect(plan.plan()).toEqual(DEFAULT_PLAN);
    team.applyMeta({ name: 'Altteam', label: '', clubId: null, clubName: '', logoUrl: null });
    expect(plan.allows('maturityCompass')).toBe(true);
    team.reset();
  });
});

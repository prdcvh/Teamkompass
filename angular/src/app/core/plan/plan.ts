/**
 * Plan eines Teams: Gratis, Premium oder Testphase (SCRUM-431, Teil 1 von SCRUM-185).
 *
 * DIE zentrale Stelle für „welche Funktion gehört zu welchem Plan“ ist {@link FEATURE_TIERS} unten. Wer die Aufteilung
 * ändern will (PO-Entscheidung), ändert nur diese Tabelle – App-Seiten fragen ausschließlich über
 * {@link featureAllowed} bzw. `PlanService.allows()`.
 *
 * Gespeichert ist der Plan im Team-Dokument `teams/{teamId}`:
 * - `plan`: 'free' | 'premium' | 'trial'
 * - `planUntil`: Timestamp oder fehlt (unbefristet)
 * Schreiben darf beides nur das Backend (Admin-Skript scripts/set-team-plan.mjs, später der Stripe-Abgleich) –
 * firestore.rules lässt Trainer und Vereinsadmins am Team-Dokument nur Name/Bezeichnung ändern.
 *
 * Standard ist Premium: Teams ohne gespeicherten Plan (U14, U15, U17, Hauptteam, Altteams ohne Team-Dokument) und
 * unbekannte Werte laufen unverändert weiter. Im Gratis-Plan wird nur AUSGEBLENDET – gelöscht wird nichts, beim
 * Wechsel auf Premium ist alles wieder da.
 */

/** Gespeicherte Plan-Kennung. */
export type PlanId = 'free' | 'premium' | 'trial';

/** Was ein Plan gerade freischaltet: Gratis-Umfang oder alles. */
export type PlanTier = 'free' | 'premium';

export interface TeamPlan {
  readonly id: PlanId;
  /** Ablauf (Premium bzw. Testphase), null = unbefristet. */
  readonly until: Date | null;
}

/** Ohne gespeicherten Plan: Premium, unbefristet (bestehende Teams laufen unverändert weiter). */
export const DEFAULT_PLAN: TeamPlan = { id: 'premium', until: null };

/** Bereiche, die je nach Plan gesperrt sein können. */
export type PlanFeature = 'squad' | 'events' | 'rsvp' | 'load' | 'teamAnalysis' | 'opponentAnalysis' | 'reports' | 'maturityCompass';

/**
 * Aufteilung Gratis/Premium – Platzhalter nach dem Vorschlag aus SCRUM-185, bis der PO entscheidet:
 * Gratis = Kader, Termine, Zu- und Absagen; Premium = Belastung, Analysen, Berichte, Reife-Kompass.
 * Bereiche, die hier nicht stehen (z. B. Bewertungen, Planung, Aufstellung), sind in jedem Plan frei.
 */
export const FEATURE_TIERS: Readonly<Record<PlanFeature, PlanTier>> = {
  squad: 'free',
  events: 'free',
  rsvp: 'free',
  load: 'premium',
  teamAnalysis: 'premium',
  opponentAnalysis: 'premium',
  reports: 'premium',
  maturityCompass: 'premium',
};

/** Anzeigenamen für den Hinweis „… gehört zu Premium“. */
export const FEATURE_LABELS: Readonly<Record<PlanFeature, string>> = {
  squad: 'Kader',
  events: 'Termine',
  rsvp: 'Zu- und Absagen',
  load: 'Belastung',
  teamAnalysis: 'Teamanalyse',
  opponentAnalysis: 'Gegneranalyse',
  reports: 'Berichte',
  maturityCompass: 'Reife-Kompass',
};

export const PLAN_LABELS: Readonly<Record<PlanId, string>> = { free: 'Gratis', premium: 'Premium', trial: 'Testphase' };

function dateOf(value: unknown): Date | null {
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value;
  const date = (value as { toDate?: () => Date } | null | undefined)?.toDate?.();
  return date instanceof Date && !Number.isNaN(date.getTime()) ? date : null;
}

/** Plan aus den Feldern des Team-Dokuments. Fehlt `plan` oder ist er unbekannt: Premium (Standard). */
export function planFromDoc(data: Readonly<Record<string, unknown>> | null | undefined): TeamPlan {
  const id = data?.['plan'];
  if (id !== 'free' && id !== 'premium' && id !== 'trial') return DEFAULT_PLAN;
  return { id, until: id === 'free' ? null : dateOf(data?.['planUntil']) };
}

/** Freigeschalteter Umfang zum Zeitpunkt `now`: abgelaufene Premium- oder Testphase fällt auf Gratis zurück. */
export function effectiveTier(plan: TeamPlan, now: Date): PlanTier {
  if (plan.id === 'free') return 'free';
  if (plan.until && plan.until.getTime() <= now.getTime()) return 'free';
  return 'premium';
}

/** Ist die Funktion im Plan zum Zeitpunkt `now` freigeschaltet? */
export function featureAllowed(feature: PlanFeature, plan: TeamPlan, now: Date): boolean {
  return FEATURE_TIERS[feature] === 'free' || effectiveTier(plan, now) === 'premium';
}

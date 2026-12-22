/**
 * Wachstumsspitze von Hand einordnen (SCRUM-388, PO-Antwort „Trainer und Medizin tragen ein“): eher vor / um / nach,
 * immer mit Begründung. Die App leitet das nie selbst ab (docs/reife-kompass-methoden.md §6) und rechnet nirgends damit –
 * weder Reifestand noch Belastungsstufe noch Bio-Banding.
 *
 * Gespeichert als Feld `growthSpurt` in `players/{id}/maturity/parents` (gleiche Lese-, Widerrufs- und Löschregeln wie
 * die übrigen Reife-Angaben). Es gilt der letzte Eintrag. Name, Konto und Zeitpunkt prüfen die Regeln; der Zeitpunkt
 * kommt vom Server. Entfernen setzt das Feld auf `null` (einmal vorhanden, verschwindet es nie stillschweigend).
 */
export type GrowthSpurtStatus = 'pre' | 'mid' | 'post';

export const GROWTH_SPURT_STATUSES: readonly GrowthSpurtStatus[] = ['pre', 'mid', 'post'];

export const GROWTH_SPURT_LABELS: Readonly<Record<GrowthSpurtStatus, string>> = {
  pre: 'eher vor der Wachstumsspitze',
  mid: 'eher um die Wachstumsspitze',
  post: 'eher nach der Wachstumsspitze',
};

/** Kurz für die Auswahlliste (auf schmalen Handys bliebe der volle Text abgeschnitten). */
export const GROWTH_SPURT_OPTION_LABELS: Readonly<Record<GrowthSpurtStatus, string>> = {
  pre: 'eher vor der Spitze',
  mid: 'eher um die Spitze',
  post: 'eher nach der Spitze',
};

/** Höchstlänge der Begründung; gleiche Grenze in firestore.rules (maturity). */
export const MAX_GROWTH_SPURT_REASON = 300;

/** Das, was Trainer oder Medizin eingeben. */
export interface GrowthSpurtChoice {
  readonly status: GrowthSpurtStatus;
  readonly reason: string;
}

export interface GrowthSpurtEntry extends GrowthSpurtChoice {
  /** Name des Kontos (siehe accountName). */
  readonly by: string;
  readonly byUid: string;
  /** Zeitpunkt des Speicherns (ISO-Text, vom Server); leer, solange er noch nicht vergeben ist. */
  readonly at: string;
}

export type GrowthSpurtErrors = Partial<Record<'status' | 'reason', string>>;

export function validateGrowthSpurt(status: GrowthSpurtStatus | '', reason: string): GrowthSpurtErrors {
  const errors: GrowthSpurtErrors = {};
  if (!status) errors.status = 'Bitte „vor“, „um“ oder „nach“ wählen.';
  const text = reason.trim();
  if (!text) errors.reason = 'Bitte eine Begründung eintragen (z. B. „Wachstumskurve angesehen“).';
  else if (text.length > MAX_GROWTH_SPURT_REASON) errors.reason = `Die Begründung darf höchstens ${MAX_GROWTH_SPURT_REASON} Zeichen lang sein.`;
  return errors;
}

/** Feld aus dem Dokument (Server-Zeitstempel) oder aus einer Sicherung (ISO-Text); Unvollständiges gilt als nicht erfasst. */
export function growthSpurtFromDoc(value: unknown): GrowthSpurtEntry | null {
  if (!value || typeof value !== 'object') return null;
  const data = value as Record<string, unknown>;
  const status = GROWTH_SPURT_STATUSES.find((entry) => entry === data['status']);
  if (!status || typeof data['reason'] !== 'string') return null;
  const text = (field: unknown) => (typeof field === 'string' ? field : '');
  const at = data['at'];
  const date = typeof at === 'string' ? new Date(at) : (at as { toDate?: () => Date } | null | undefined)?.toDate?.();
  return { status, reason: data['reason'], by: text(data['by']), byUid: text(data['byUid']), at: date && !Number.isNaN(date.getTime()) ? date.toISOString() : '' };
}

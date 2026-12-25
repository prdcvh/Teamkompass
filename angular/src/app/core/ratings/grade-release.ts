/**
 * Freigabe der Noten eines Spielers (SCRUM-115): `teams/{teamId}/gradeReleases/{playerId}`.
 * - `publishedUntil`: Zeitpunkt des Klicks auf „Bewertung veröffentlichen“ (Server-Zeit). Freigegeben sind nur Noten,
 *   die bis dahin vergeben wurden; neuere bleiben bis zur nächsten Veröffentlichung verborgen.
 * - `expiresAt`: Ende der Freigabe (null = unbefristet), Dauer wie bei Einladungscodes in Tagen.
 * Zurücknehmen = Dokument löschen. Durchgesetzt wird das in `firestore.rules`; die App blendet zusätzlich aus.
 */
export interface GradeRelease {
  readonly publishedUntil: Date;
  readonly expiresAt: Date | null;
}

function toDate(value: unknown): Date | null {
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value;
  if (value && typeof value === 'object' && 'toDate' in value && typeof (value as { toDate: unknown }).toDate === 'function') {
    const date = (value as { toDate: () => Date }).toDate();
    return date instanceof Date && !Number.isNaN(date.getTime()) ? date : null;
  }
  return null;
}

/** Dokument → Freigabe; ohne gültigen Veröffentlichungszeitpunkt (z. B. Server-Zeit noch ausstehend) keine. */
export function releaseFromDoc(data: Readonly<Record<string, unknown>> | null): GradeRelease | null {
  if (!data) return null;
  const publishedUntil = toDate(data['publishedUntil']);
  if (!publishedUntil) return null;
  return { publishedUntil, expiresAt: toDate(data['expiresAt']) };
}

/** Gilt die Freigabe gerade? */
export function isReleaseActive(release: GradeRelease | null, now: Date = new Date()): release is GradeRelease {
  return release !== null && (release.expiresAt === null || release.expiresAt.getTime() > now.getTime());
}

function dateLabel(value: Date): string {
  return value.toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric' });
}

function dateTimeLabel(value: Date): string {
  return `${dateLabel(value)}, ${value.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' })} Uhr`;
}

/** Kurztext für Trainer und Spieler: was ist freigegeben und wie lange. */
export function releaseText(release: GradeRelease | null, now: Date = new Date()): string {
  if (!release) return 'Noten sind nicht veröffentlicht.';
  const expiresAt = release.expiresAt;
  if (expiresAt && expiresAt.getTime() <= now.getTime()) return `Freigabe abgelaufen am ${dateLabel(expiresAt)}.`;
  const until = expiresAt ? `sichtbar bis ${dateLabel(expiresAt)}` : 'unbefristet sichtbar';
  return `Noten bis ${dateTimeLabel(release.publishedUntil)} veröffentlicht, ${until}.`;
}

/**
 * Stand der Freigabe für die Statuszeile der Spieleransicht (SCRUM-557). `loading`/`error` = noch nicht bzw. nicht
 * prüfbar, dann nie „nicht freigegeben“ behaupten. `revoked` nur, wenn eine gültige Freigabe bei offener Ansicht
 * verschwunden ist – nach dem Neuladen ist das nicht mehr von „nie freigegeben“ zu unterscheiden (`none`).
 */
export type ReleaseStatus = 'loading' | 'error' | 'active' | 'expired' | 'revoked' | 'none';

/** Zeitpunkt, bis zu dem vergebene Bewertungen zur Freigabe gehören. */
export function releaseCutoffText(release: GradeRelease): string {
  return dateTimeLabel(release.publishedUntil);
}

/** Kurze Statuszeile für Spieler und Eltern; „Bewertungen“, weil die Skala auch Stufen sein können. */
export function releaseStatusText(status: ReleaseStatus, release: GradeRelease | null): string {
  if (status === 'loading') return 'Freigabe wird geprüft …';
  if (status === 'error') return 'Freigabe konnte nicht geprüft werden';
  if (status === 'revoked') return 'Freigabe zurückgenommen';
  if (status === 'expired' && release?.expiresAt) return `Freigabe abgelaufen am ${dateLabel(release.expiresAt)}`;
  if (status === 'active' && release) {
    const until = release.expiresAt ? `sichtbar bis ${dateLabel(release.expiresAt)}` : 'unbefristet sichtbar';
    return `Bewertungen bis ${dateLabel(release.publishedUntil)} freigegeben · ${until}`;
  }
  return 'Bewertungen noch nicht freigegeben';
}

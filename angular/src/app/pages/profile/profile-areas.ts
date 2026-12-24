import type { SegmentOption } from '../../ui/segmented/segmented';

/** Die drei Reiter des Profils (SCRUM-326). */
export type ProfileTab = 'uebersicht' | 'entwicklung' | 'belastung';

/** Unteransichten: Jede öffnet sich mit einem Tipp und führt mit „‹“ zurück. So bleibt kein Bereich länger als nötig. */
export type ProfileView =
  | ProfileTab
  | 'leistung'
  | 'historie'
  | 'verwaltung'
  | 'lernpfade'
  | 'raster'
  | 'taktik'
  | 'beobachtungen'
  | 'selbsteinschaetzung'
  | 'punkte'
  | 'abwesenheiten'
  | 'befinden'
  | 'messwerte'
  | 'wachstumstempo'
  | 'reife'
  | 'feldtests'
  | 'einheiten'
  | 'kurve'
  | 'wachstum';

export const PROFILE_TABS: readonly SegmentOption<ProfileTab>[] = [
  { value: 'uebersicht', label: 'Übersicht' },
  { value: 'entwicklung', label: 'Entwicklung' },
  { value: 'belastung', label: 'Belastung' },
];

/** Name der Ansicht (Zeile, die sie öffnet, und „‹ …“) und die Ansicht darüber; Reiter haben keine. */
export const PROFILE_VIEWS: Readonly<Record<ProfileView, { readonly label: string; readonly parent?: ProfileView }>> = {
  uebersicht: { label: 'Übersicht' },
  leistung: { label: 'Leistung und Statistik', parent: 'uebersicht' },
  historie: { label: 'Eventhistorie', parent: 'leistung' },
  verwaltung: { label: 'Verwaltung', parent: 'uebersicht' },
  entwicklung: { label: 'Entwicklung' },
  lernpfade: { label: 'Lernpfade', parent: 'entwicklung' },
  raster: { label: 'Entwicklungsraster', parent: 'entwicklung' },
  taktik: { label: 'Taktikdiagnostik', parent: 'entwicklung' },
  beobachtungen: { label: 'Beobachtungen mit Verhaltensankern', parent: 'entwicklung' },
  selbsteinschaetzung: { label: 'Selbsteinschätzung des Spielers', parent: 'entwicklung' },
  punkte: { label: 'Trainingspunkte', parent: 'entwicklung' },
  belastung: { label: 'Belastung' },
  abwesenheiten: { label: 'Abwesenheiten und Verletzungen', parent: 'belastung' },
  befinden: { label: 'Anstrengung und Befinden', parent: 'belastung' },
  messwerte: { label: 'Messwerte', parent: 'belastung' },
  wachstumstempo: { label: 'Wachstumsgeschwindigkeit', parent: 'belastung' },
  reife: { label: 'Reife-Kompass', parent: 'belastung' },
  feldtests: { label: 'Feldtests', parent: 'belastung' },
  einheiten: { label: 'Einheiten außerhalb des Teams', parent: 'belastung' },
  kurve: { label: 'Belastungskurve', parent: 'belastung' },
  wachstum: { label: 'Wachstum, Belastung und Befinden', parent: 'belastung' },
};

/** Sprungziele (`#…`) und die Ansicht, in der sie jetzt stehen. Links von außen wie `/profile/p1#einwilligung` bleiben gültig. */
const TARGET_VIEWS: Readonly<Record<string, ProfileView>> = {
  einwilligung: 'verwaltung',
  'gl-title': 'wachstum',
  'plans-title': 'entwicklung',
  'absences-title': 'abwesenheiten',
  'measurements-title': 'messwerte',
};

export const isJumpTarget = (fragment: string | null): fragment is string => !!fragment && Object.hasOwn(TARGET_VIEWS, fragment);

/** Ansicht zur Adresse: Ein Sprungziel geht vor, dann `?bereich=`; Unbekanntes führt zur Übersicht. */
export function viewFromAddress(area: string | null, fragment: string | null): ProfileView {
  if (isJumpTarget(fragment)) return TARGET_VIEWS[fragment];
  return area !== null && Object.hasOwn(PROFILE_VIEWS, area) ? (area as ProfileView) : 'uebersicht';
}

/** Der Reiter, unter dem eine Ansicht liegt. */
export function tabOf(view: ProfileView): ProfileTab {
  const parent = PROFILE_VIEWS[view].parent;
  return parent ? tabOf(parent) : (view as ProfileTab);
}

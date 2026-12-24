/**
 * Optionale App-Module (SCRUM-479): Bereiche, die ein Trainer für sich ausblenden kann. Das ist nur eine Anzeigewahl –
 * Rollen, Zugriffsrechte und gespeicherte Daten bleiben unverändert.
 *
 * Bewusst NICHT abwählbar (immer sichtbar): Heute, Termine mit Bewertung, Kader mit Spielerprofilen, Planung, Aufstellung,
 * Messplan (seine Termine speisen die Wachstums- und Belastungshinweise), Belastung und automatische Hinweise,
 * Einwilligungen, Suche, Zugänge, Export, Einstellungen und die Seite „Anpassung“ selbst.
 *
 * Die Kennungen sind reine Anzeigenamen; „reifekompass“ heißt bewusst anders als die Sammlung der Reifedaten, auf die die
 * Modulauswahl nie zugreift (tests/maturity-privacy.test.mjs).
 * Die Kennungen stehen auch in firestore.rules (`modulePreferences`); tests/module-preferences.test.mjs hält beide gleich.
 */
export const MODULE_IDS = ['reifekompass', 'opponents', 'knowledge', 'teamAnalysis', 'fieldTests'] as const;
export type ModuleId = (typeof MODULE_IDS)[number];

export interface AppModule {
  readonly id: ModuleId;
  readonly label: string;
  /** Eigene Seite des Moduls; der Reife-Kompass hat keine, er steht im Profil, in der Teamanalyse und beim Training. */
  readonly path?: string;
}

export const APP_MODULES: readonly AppModule[] = [
  { id: 'reifekompass', label: 'Reife-Kompass' },
  { id: 'opponents', label: 'Gegneranalyse', path: '/gegneranalyse' },
  { id: 'knowledge', label: 'Wissen', path: '/wissen' },
  { id: 'teamAnalysis', label: 'Teamanalyse', path: '/teamanalyse' },
  { id: 'fieldTests', label: 'Feldtests', path: '/feldtests' },
];

/** Seite, auf der die Module gewählt werden. */
export const CUSTOMIZE_PATH = '/anpassung';
/** Adresszusatz, wenn jemand ein ausgeblendetes Modul direkt aufruft: `/anpassung?modul=wissen`. */
export const MODULE_PARAM = 'modul';

/** Gespeicherte Auswahl lesen: nur bekannte Kennungen, alles andere zählt als „nichts ausgeblendet“. */
export function hiddenModulesFromDoc(data: Readonly<Record<string, unknown>> | null): ReadonlySet<ModuleId> {
  const stored = data?.['hidden'];
  return new Set(Array.isArray(stored) ? MODULE_IDS.filter((id) => stored.includes(id)) : []);
}

/** Einträge (Navigation, Suche) ohne die Seiten ausgeblendeter Module. */
export function withoutHidden<T extends { readonly path: string }>(items: readonly T[], hidden: ReadonlySet<ModuleId>): readonly T[] {
  if (hidden.size === 0) return items;
  return items.filter((item) => !APP_MODULES.some((module) => module.path === item.path && hidden.has(module.id)));
}

/** Wie {@link withoutHidden} für Gruppen; Gruppen ohne Eintrag fallen ganz weg. */
export function groupsWithoutHidden<T extends { readonly path: string }, G extends { readonly items: readonly T[] }>(
  groups: readonly G[],
  hidden: ReadonlySet<ModuleId>,
): readonly G[] {
  if (hidden.size === 0) return groups;
  return groups.map((group) => ({ ...group, items: withoutHidden(group.items, hidden) })).filter((group) => group.items.length > 0);
}

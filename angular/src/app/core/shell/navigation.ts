import type { IconName } from '../../ui/icon/icon';

/**
 * Die eine Quelle für alle Menüs (SCRUM-318): Leiste unten und „Mehr“ am Handy, Seitenleiste am Computer, Suche und
 * „‹ …“ in der Kopfzeile. Was hier steht, heißt überall gleich. Was davon gerade sichtbar ist, entscheidet `AppMenu`.
 */
export interface NavItem {
  readonly path: string;
  readonly label: string;
  readonly icon: IconName;
  /** Überschrift der Seite, wenn sie anders heißt als der Menüeintrag; unter diesem Namen findet sie auch die Suche. */
  readonly title?: string;
}

export interface NavGroup {
  readonly title: string;
  readonly items: readonly NavItem[];
}

export const MORE_PATH = '/mehr';
export const SEARCH_PATH = '/suche';
/** Nur für Vereinsadmins im Menü. */
export const CLUB_PATH = '/verein';

/** Hauptbereiche: Leiste unten am Handy (dazu „Mehr“) und oben in der Seitenleiste. */
export const TAB_ITEMS: readonly NavItem[] = [
  { path: '/start', label: 'Heute', icon: 'grid' },
  { path: '/events', label: 'Termine', icon: 'calendar' },
  { path: '/kader', label: 'Kader', icon: 'users' },
  { path: '/teamanalyse', label: 'Analyse', icon: 'chart', title: 'Teamanalyse' },
];

/**
 * Die fünf Bereiche von Spielern und Eltern (SCRUM-328): Leiste unten am Handy, Seitenleiste am Computer. Alle liegen auf
 * derselben Seite (`pages/member-view`); `/ansicht` selbst ist „Heute“.
 */
export const MEMBER_TABS = [
  { path: '/ansicht', label: 'Heute', icon: 'grid' },
  { path: '/ansicht/termine', label: 'Termine', icon: 'calendar' },
  { path: '/ansicht/wissen', label: 'Wissen', icon: 'book' },
  { path: '/ansicht/rangliste', label: 'Rangliste', icon: 'trophy' },
  { path: '/ansicht/ich', label: 'Ich', icon: 'user' },
] as const satisfies readonly NavItem[];
export type MemberTabPath = (typeof MEMBER_TABS)[number]['path'];

/** Geräte-Einstellungen von Spielern und Eltern, eine Unterseite von „Ich“ (SCRUM-572). */
export const MEMBER_SETTINGS_PATH = '/ansicht/ich/einstellungen';

/** Sprungmarken der früheren langen Seite → Bereich, in dem ihr Inhalt jetzt steht. */
export const MEMBER_ANCHORS: Readonly<Record<string, MemberTabPath>> = {
  'bereich-entwicklung': '/ansicht/ich',
  'bereich-mitmachen': '/ansicht/wissen',
  'bereich-rueckblick': '/ansicht/termine',
};

/** Offener Bereich (Unterseiten zählen zu ihrem Tab); alles andere unter `/ansicht` ist „Heute“. */
export function memberTab(url: string): MemberTabPath {
  const path = activePath(url);
  return MEMBER_TABS.find((item) => item.path === path)?.path ?? '/ansicht';
}

/** Alles Weitere, am Handy auf der Seite „Mehr“, am Computer in der Seitenleiste. */
export const MORE_GROUPS: readonly NavGroup[] = [
  {
    title: 'Training und Wissen',
    items: [
      { path: '/planung', label: 'Planung', icon: 'calendar' },
      { path: '/wissen', label: 'Wissen', icon: 'book' },
    ],
  },
  {
    title: 'Mannschaft',
    items: [
      { path: '/aufstellung', label: 'Aufstellung', icon: 'diamond' },
      { path: '/messplan', label: 'Messplan', icon: 'calendar' },
      { path: '/feldtests', label: 'Feldtests', icon: 'chart' },
    ],
  },
  { title: 'Analyse', items: [{ path: '/gegneranalyse', label: 'Gegneranalyse', icon: 'target' }] },
  {
    title: 'Verwaltung',
    items: [
      { path: '/zugaenge', label: 'Zugänge', icon: 'key' },
      { path: '/trainer-konto', label: 'Trainer-Konto anlegen', icon: 'user-plus' },
      { path: '/scout-zugang', label: 'Scout-Zugang anlegen', icon: 'user-plus' },
      { path: '/medizin-zugang', label: 'Medizin-Zugang anlegen', icon: 'medical' },
      { path: '/export', label: 'Daten exportieren', icon: 'download' },
      { path: CLUB_PATH, label: 'Verein', icon: 'shield', title: 'Vereinsübersicht' },
    ],
  },
];

/** Gruppe „App“; „Team wechseln“, Dunkelmodus und „Abmelden“ kommen in den Vorlagen dazu. Nie ausblendbar (SCRUM-479). */
export const APP_ITEMS: readonly NavItem[] = [
  { path: '/einstellungen', label: 'Einstellungen', icon: 'shield', title: 'Einstellungen & Datenschutz' },
  { path: '/anpassung', label: 'Anpassung', icon: 'edit' },
];

/** Alle Menüeinträge in der Reihenfolge der Menüs. */
export const NAV_ITEMS: readonly NavItem[] = [...TAB_ITEMS, ...MORE_GROUPS.flatMap((group) => group.items), ...APP_ITEMS];

/** Kurze Namen für „‹ …“ in der Kopfzeile, wo der Menüname zu lang wäre oder die Seite nicht im Menü steht. */
const SHORT_LABELS: Readonly<Record<string, string>> = {
  [MORE_PATH]: 'Mehr',
  [SEARCH_PATH]: 'Suche',
  '/aufgaben': 'Zu erledigen',
  '/profile': 'Profil',
  '/trainer-konto': 'Trainer-Konto',
  '/scout-zugang': 'Scout-Zugang',
  '/medizin-zugang': 'Medizin-Zugang',
  '/export': 'Export',
  '/ansicht': 'Ansicht',
  [MEMBER_SETTINGS_PATH]: 'Einstellungen',
  '/willkommen': 'Willkommen',
};

export const pathOf = (url: string): string => url.split(/[?#]/)[0];

/** Seiten ohne den App-Rahmen: keine Herkunft, sie werden übersprungen. */
export const isOutside = (path: string): boolean => path === '/abmelden' || path === '/styleguide' || /^\/events\/[^/]+\/live$/.test(path);

/** Anmeldung und Teamwechsel: Was davor war, gehört vielleicht zu einem anderen Konto oder Team. */
export const isBarrier = (path: string): boolean => /^\/(anmelden|registrieren|team-waehlen)$/.test(path);

/** Gleiche Seite mit anderem Inhalt (Spieler, Event, Team) zählt als eine Seite. */
export const pageOf = (url: string): string => pathOf(url).replace(/^\/(events|profile|verein)\/[^/]+$/, '/$1/:id');

/** Hauptbereich am Handy: ein Tab, auch „Mehr“ und die Tabs von Spielern und Eltern. */
export const isTabPath = (path: string): boolean => path === MORE_PATH || [...TAB_ITEMS, ...MEMBER_TABS].some((item) => item.path === path);

/** Seite mit eigenem Menüeintrag. */
export const isMenuPath = (path: string): boolean => NAV_ITEMS.some((item) => item.path === path);

const isWithin = (path: string, parent: string): boolean => path === parent || path.startsWith(`${parent}/`);

/** Name einer Seite für „‹ …“ (SCRUM-317); `path` ohne Parameter. */
export function pageLabel(path: string): string {
  if (path.startsWith('/events/')) return 'Termin';
  if (path.startsWith('/profile/')) return 'Profil';
  if (path.startsWith('/verein/')) return 'Team';
  return SHORT_LABELS[path] ?? [...NAV_ITEMS, ...MEMBER_TABS].find((item) => item.path === path)?.label ?? 'Zurück';
}

/** Seiten ohne eigenen Menüeintrag, die zu einem anderen gehören. */
const BELONGS_TO: Readonly<Record<string, string>> = { '/profile': '/kader', '/aufgaben': '/start', '/willkommen': '/start', [MEMBER_SETTINGS_PATH]: '/ansicht/ich' };

/** Menüeintrag, zu dem eine Adresse gehört (Profil → Kader, Event → Termine); ohne Eintrag die Seite selbst. */
export function activePath(url: string): string {
  const path = pathOf(url);
  const owner = Object.keys(BELONGS_TO).find((page) => isWithin(path, page));
  return owner ? BELONGS_TO[owner] : (NAV_ITEMS.find((item) => isWithin(path, item.path))?.path ?? path);
}

/** Markierter Tab am Handy: einer der Hauptbereiche, sonst „Mehr“. */
export function activeTab(url: string): string {
  const path = activePath(url);
  return TAB_ITEMS.some((item) => item.path === path) ? path : MORE_PATH;
}

import type { IconName } from '../../ui/icon/icon';

export interface NavItem {
  readonly path: string;
  readonly label: string;
  readonly icon: IconName;
  readonly hint?: string;
}

/** Hauptnavigation des Trainers (Desktop: Sidebar „Mannschaft“). */
export const SIDEBAR_ITEMS: readonly NavItem[] = [
  { path: '/start', label: 'Start', icon: 'grid' },
  { path: '/kader', label: 'Kader', icon: 'users' },
  { path: '/events', label: 'Events', icon: 'calendar' },
  { path: '/planung', label: 'Planung', icon: 'calendar' },
  { path: '/wissen', label: 'Wissen', icon: 'book' },
  { path: '/profile', label: 'Spielerprofile', icon: 'user' },
  { path: '/teamanalyse', label: 'Teamanalyse', icon: 'chart' },
  { path: '/gegneranalyse', label: 'Gegneranalyse', icon: 'target' },
  { path: '/aufstellung', label: 'Aufstellung', icon: 'diamond' },
  { path: '/messplan', label: 'Messplan', icon: 'calendar' },
  { path: '/feldtests', label: 'Feldtests', icon: 'chart' },
];

/** Tab-Leiste am Handy: vier feste Bereiche, „Mehr“ öffnet das Sheet. */
export const TAB_ITEMS: readonly NavItem[] = [
  { path: '/start', label: 'Start', icon: 'grid' },
  { path: '/kader', label: 'Kader', icon: 'users' },
  { path: '/events', label: 'Events', icon: 'calendar' },
  { path: '/profile', label: 'Profile', icon: 'user' },
];

/** Verwaltungsbereiche: Quelle für Handy-„Mehr“-Blatt und Desktop-Sidebar, damit beide nicht auseinanderlaufen. */
export const ADMIN_ITEMS: readonly NavItem[] = [
  { path: '/suche', label: 'Suche', icon: 'search', hint: 'Spieler, Events, Bereiche' },
  { path: '/zugaenge', label: 'Spieler-Zugänge', icon: 'key', hint: 'Einladungscodes verwalten' },
  { path: '/trainer-konto', label: 'Trainer-Konto anlegen', icon: 'user-plus' },
  { path: '/scout-zugang', label: 'Scout-Zugang anlegen', icon: 'user-plus', hint: 'Leistungsdaten, keine Gesundheitsdaten' },
  { path: '/medizin-zugang', label: 'Medizin-Zugang anlegen', icon: 'medical', hint: 'Status, Verletzungen, Messwerte' },
  { path: '/export', label: 'Daten exportieren', icon: 'download', hint: 'Sicherung als Datei' },
];

export interface MoreGroup {
  readonly title: string;
  readonly items: readonly NavItem[];
}

/** Inhalt des „Weitere Bereiche“-Sheets (Reihenfolge wie in Figma). */
export const MORE_GROUPS: readonly MoreGroup[] = [
  {
    title: 'Bereiche',
    items: [
      { path: '/planung', label: 'Planung', icon: 'calendar', hint: 'Trainingsserien verwalten' },
      { path: '/wissen', label: 'Wissen', icon: 'book', hint: 'Videos, Dokumente, Glossar' },
      { path: '/gegneranalyse', label: 'Gegneranalyse', icon: 'target', hint: 'Matchplan & Gegnerprofile' },
      { path: '/teamanalyse', label: 'Teamanalyse', icon: 'chart', hint: 'Form, Kennzahlen, Positionen' },
      { path: '/aufstellung', label: 'Aufstellung', icon: 'diamond', hint: 'Startelf & Formation planen' },
      { path: '/messplan', label: 'Messplan', icon: 'calendar', hint: 'Wer wann wieder gemessen wird' },
      { path: '/feldtests', label: 'Feldtests', icon: 'chart', hint: 'Sprint, Sprung, Ausdauer, Technik' },
    ],
  },
  {
    title: 'Verwaltung',
    items: ADMIN_ITEMS,
  },
];

/** Eigene Seite zum Ein- und Ausblenden optionaler Module (SCRUM-479); selbst nie ausblendbar. */
export const CUSTOMIZE_ITEM: NavItem = { path: '/anpassung', label: 'Anpassung', icon: 'edit' };

export const PRIVACY_ITEM: NavItem = { path: '/einstellungen', label: 'Einstellungen & Datenschutz', icon: 'shield' };

/** Kurze Namen für „‹ …“ in der Kopfzeile, wo der Name aus der Navigation zu lang wäre oder die Seite dort nicht steht. */
const SHORT_LABELS: Readonly<Record<string, string>> = {
  '/profile': 'Profile',
  '/zugaenge': 'Zugänge',
  '/trainer-konto': 'Trainer-Konto',
  '/scout-zugang': 'Scout-Zugang',
  '/medizin-zugang': 'Medizin-Zugang',
  '/export': 'Export',
  '/einstellungen': 'Einstellungen',
  '/verein': 'Verein',
  '/ansicht': 'Ansicht',
  '/willkommen': 'Willkommen',
};

/** Name einer Seite für „‹ …“ (SCRUM-317); `path` ohne Parameter. */
export function pageLabel(path: string): string {
  if (path.startsWith('/events/')) return 'Event';
  if (path.startsWith('/profile/')) return 'Profil';
  if (path.startsWith('/verein/')) return 'Team';
  const items = [...SIDEBAR_ITEMS, ...ADMIN_ITEMS, CUSTOMIZE_ITEM];
  return SHORT_LABELS[path] ?? items.find((item) => item.path === path)?.label ?? 'Zurück';
}

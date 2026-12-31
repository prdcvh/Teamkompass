import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';

/** Linien-Icons (24 × 24), eigene Zeichnung im Stil der Figma-Symbole. */
const ICONS = {
  grid: ['M4 4h6v6H4z', 'M14 4h6v6h-6z', 'M4 14h6v6H4z', 'M14 14h6v6h-6z'],
  users: ['M9 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6z', 'M3 19c0-3 2.7-5 6-5s6 2 6 5', 'M16 5.2a3 3 0 0 1 0 5.6', 'M17.5 14.3c2 .6 3.5 2.2 3.5 4.7'],
  calendar: ['M5 6h14v14H5z', 'M5 10h14', 'M9 3v4', 'M15 3v4'],
  // Rangliste (SCRUM-328).
  trophy: ['M8 4h8v6a4 4 0 0 1-8 0z', 'M8 6H4v1a4 4 0 0 0 4 4', 'M16 6h4v1a4 4 0 0 1-4 4', 'M12 14v5', 'M8 20h8'],
  user: ['M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8z', 'M4 20c0-3.5 3.6-6 8-6s8 2.5 8 6'],
  more: ['M6 12h.01', 'M12 12h.01', 'M18 12h.01'],
  // Einstellungen von Spielern und Eltern (SCRUM-572).
  gear: ['M10.5 3h3l.5 2.6 1.7.7 2.1-1.4 1.3 1.3-1.4 2.1.7 1.7 2.6.5v3l-2.6.5-.7 1.7 1.4 2.1-1.3 1.3-2.1-1.4-1.7.7-.5 2.6h-3l-.5-2.6-1.7-.7-2.1 1.4-1.3-1.3 1.4-2.1-.7-1.7-2.6-.5v-3l2.6-.5.7-1.7-1.4-2.1 1.3-1.3 2.1 1.4 1.7-.7z', 'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z'],
  target: ['M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z', 'M12 16a4 4 0 1 0 0-8 4 4 0 0 0 0 8z', 'M12 12h.01'],
  chart: ['M3 20h18', 'M6 20v-7', 'M12 20V6', 'M18 20v-10'],
  diamond: ['M12 3l9 9-9 9-9-9z'],
  filter: ['M4 7h9', 'M17 7h3', 'M15 9a2 2 0 1 0 0-4 2 2 0 0 0 0 4z', 'M4 17h3', 'M11 17h9', 'M9 19a2 2 0 1 0 0-4 2 2 0 0 0 0 4z'],
  search: ['M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14z', 'M20 20l-4-4'],
  key: ['M8 15a4 4 0 1 0 0-8 4 4 0 0 0 0 8z', 'M11 12h9', 'M17 12v3', 'M20 12v2'],
  'user-plus': ['M10 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8z', 'M3 20c0-3.5 3.2-6 7-6', 'M18 8v6', 'M15 11h6'],
  medical: ['M5 4h14v16H5z', 'M12 8v8', 'M8 12h8'],
  download: ['M12 4v11', 'M7 11l5 5 5-5', 'M5 20h14'],
  moon: ['M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z'],
  book: ['M5 4h11a3 3 0 0 1 3 3v13H8a3 3 0 0 1-3-3z', 'M5 17a3 3 0 0 1 3-3h11', 'M9 8h6'],
  shield: ['M12 3l7 3v5c0 4.5-3 8-7 10-4-2-7-5.5-7-10V6z'],
  logout: ['M10 5H5v14h5', 'M15 8l4 4-4 4', 'M19 12H9'],
  'chevron-right': ['M9 6l6 6-6 6'],
  close: ['M6 6l12 12', 'M18 6L6 18'],
  trash: ['M4 7h16', 'M9 7V4h6v3', 'M6 7l1 13h10l1-13', 'M10 11v5', 'M14 11v5'],
  edit: ['M4 20h4L19 9l-4-4L4 16z', 'M13 7l4 4'],
  plus: ['M12 5v14', 'M5 12h14'],
  share: ['M12 15V4', 'M8 8l4-4 4 4', 'M6 11H5v9h14v-9h-1'],
  // Check-in-Serie (SCRUM-556).
  flame: ['M12 3c.6 3.6 6 5.8 6 11.2A6 6 0 0 1 6 14.4c0-2.2 1-3.9 2.4-5.2.3 1.5 1 2.4 1.9 2.8C10 8.6 10.6 5.4 12 3z', 'M12 20.3c-1.7 0-2.8-1.1-2.8-2.7 0-1.500 1.200-2.300 2.8-4.200 1.600 1.900 2.8 2.7 2.8 4.200 0 1.600-1.1 2.7-2.8 2.7z'],
  pause: ['M9 6v12', 'M15 6v12'],
  check: ['M5 12.5l4.5 4.5L19 7.5'],
  // Zu- und Absage (SCRUM-329) und „noch offen“.
  'thumb-up': ['M4 11h3v9H4z', 'M7 11l4-7c1.4 0 2.3 1 2.3 2.4V10h5.2a1.6 1.6 0 0 1 1.6 1.9l-1.3 6.7a1.6 1.6 0 0 1-1.6 1.4H7'],
  'thumb-down': ['M4 4h3v9H4z', 'M7 13l4 7c1.4 0 2.3-1 2.3-2.4V14h5.2a1.6 1.6 0 0 0 1.6-1.9l-1.3-6.7A1.6 1.6 0 0 0 17.2 4H7'],
  question: ['M9 9.2a3 3 0 1 1 4.3 2.7c-.8.4-1.3 1-1.3 1.9v.7', 'M12 18h.01'],
  // Anwesenheit (SCRUM-322): halb gefüllt = „Teilweise“, durchgestrichener Kreis = „Nicht im Kader“.
  partial: ['M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z', 'M12 3v18', 'M12 8h7', 'M12 12h9', 'M12 16h7'],
  ban: ['M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z', 'M5.6 5.6l12.8 12.8'],
  'more-vertical': ['M12 6h.01', 'M12 12h.01', 'M12 18h.01'],
  repeat: ['M17 3l3 3-3 3', 'M4 11V9a3 3 0 0 1 3-3h13', 'M7 21l-3-3 3-3', 'M20 13v2a3 3 0 0 1-3 3H4'],
  'weather-sun': ['M12 16a4 4 0 1 0 0-8 4 4 0 0 0 0 8z', 'M12 2v2', 'M12 20v2', 'M2 12h2', 'M20 12h2', 'M5 5l1.4 1.4', 'M17.6 17.6L19 19', 'M19 5l-1.4 1.4', 'M6.4 17.6L5 19'],
  'weather-cloud': ['M7 18h10a4 4 0 0 0 .5-8A5.5 5.5 0 0 0 7 8.5 4.8 4.8 0 0 0 7 18z'],
  'weather-rain': ['M7 15h10a4 4 0 0 0 .5-8A5.5 5.5 0 0 0 7 5.5 4.8 4.8 0 0 0 7 15z', 'M8 18l-1 3', 'M12 18l-1 3', 'M16 18l-1 3'],
  'weather-snow': ['M7 15h10a4 4 0 0 0 .5-8A5.5 5.5 0 0 0 7 5.5 4.8 4.8 0 0 0 7 15z', 'M8 19h.01', 'M12 20h.01', 'M16 19h.01'],
  'weather-storm': ['M7 14h10a4 4 0 0 0 .5-8A5.5 5.5 0 0 0 7 4.5 4.8 4.8 0 0 0 7 14z', 'M12 14l-2 4h4l-2 4'],
} as const satisfies Record<string, readonly string[]>;

export type IconName = keyof typeof ICONS;

@Component({
  selector: 'tk-icon',
  template: `
    <svg viewBox="0 0 24 24" width="100%" height="100%" aria-hidden="true" focusable="false">
      @for (d of paths(); track d) {
        <path [attr.d]="d" />
      }
    </svg>
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '[attr.data-icon]': 'name()' },
})
export class Icon {
  readonly name = input.required<IconName>();
  protected readonly paths = computed(() => ICONS[this.name()]);
}

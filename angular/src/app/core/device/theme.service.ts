import { Injectable, signal } from '@angular/core';

const STORAGE_KEY = 'teamkompass-theme';

/** Hintergrund der App (`--tk-bg`) für die Browser-/Statusleiste; ein Test hält beide Stellen und index.html gleich. */
export const BAR_COLORS = { light: '#f7f7f5', dark: '#111615' } as const;

/** Dunkles Design: Auswahl wird pro Gerät gemerkt; ohne Auswahl gilt die Systemeinstellung. */
@Injectable({ providedIn: 'root' })
export class ThemeService {
  /** Es wurde selbst gewählt; sonst folgt der Stand der Systemeinstellung. */
  private chosen = false;
  readonly dark = signal(this.initial());

  constructor() {
    if (typeof matchMedia !== 'function') return;
    // Ohne Auswahl wechselt das Design mit dem Gerät (z. B. abends): Der Schalter muss mitgehen (SCRUM-572).
    matchMedia('(prefers-color-scheme: dark)').addEventListener?.('change', (event) => {
      if (!this.chosen) this.dark.set(event.matches);
    });
  }

  toggle(): void {
    this.set(!this.dark());
  }

  set(dark: boolean): void {
    this.chosen = true;
    this.dark.set(dark);
    this.apply(dark ? 'dark' : 'light');
    try {
      localStorage.setItem(STORAGE_KEY, dark ? 'dark' : 'light');
    } catch {
      // Speicher gesperrt (privater Modus): Auswahl gilt nur für diese Sitzung.
    }
  }

  /**
   * Gewähltes Design auf die Seite anwenden. Ohne Auswahl bleiben die beiden theme-color-Angaben aus index.html stehen
   * (hell und dunkel nach Systemeinstellung); mit Auswahl zeigen beide die gewählte Farbe.
   */
  private apply(theme: keyof typeof BAR_COLORS): void {
    document.documentElement.dataset['theme'] = theme;
    document.querySelectorAll('meta[name="theme-color"]').forEach((meta) => meta.setAttribute('content', BAR_COLORS[theme]));
  }

  private initial(): boolean {
    let stored: string | null = null;
    try {
      stored = localStorage.getItem(STORAGE_KEY);
    } catch {
      // siehe oben
    }
    const dark =
      stored === 'dark' ||
      (stored === null && typeof matchMedia === 'function' && matchMedia('(prefers-color-scheme: dark)').matches);
    if (stored === 'dark' || stored === 'light') {
      this.chosen = true;
      this.apply(stored);
    }
    return dark;
  }
}

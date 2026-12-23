import { DestroyRef, Injectable, inject } from '@angular/core';

/** Passen weniger Zeichenbreiten (rem) nebeneinander, gilt die Schrift als groß. 320 px bei normaler Schrift sind 20 rem. */
export const LARGE_TEXT_BELOW_REM = 19.5;

/**
 * Merkt sich am `<html>`, ob die eingestellte Schrift im Verhältnis zum Bildschirm groß ist (SCRUM-313): `data-large-text`.
 * styles/large-text.css stellt dann Nebeneinander auf Untereinander. Gemessen statt per Media-Query, weil iPhones die
 * Schriftgröße aus den Einstellungen an die Seite geben, Media-Queries davon aber nichts erfahren.
 */
@Injectable({ providedIn: 'root' })
export class TextSizeService {
  constructor() {
    this.measure();
    const measure = () => this.measure();
    // Rückkehr aus den Einstellungen des Geräts: dort kann die Schriftgröße geändert worden sein.
    addEventListener('resize', measure);
    document.addEventListener('visibilitychange', measure);
    inject(DestroyRef).onDestroy(() => {
      removeEventListener('resize', measure);
      document.removeEventListener('visibilitychange', measure);
    });
  }

  measure(): void {
    const root = document.documentElement;
    const rem = parseFloat(getComputedStyle(root).fontSize) || 16;
    root.toggleAttribute('data-large-text', root.clientWidth > 0 && root.clientWidth / rem < LARGE_TEXT_BELOW_REM);
  }
}

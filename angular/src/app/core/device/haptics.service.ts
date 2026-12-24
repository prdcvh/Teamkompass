import { Injectable, signal } from '@angular/core';

const STORAGE_KEY = 'teamkompass-vibration';

/** Dauer in Millisekunden, bei mehreren Werten im Wechsel Vibration und Pause. */
const PATTERNS = {
  /** Punkt vergeben im Live-Modus. */
  tap: 30,
  /** Gespeichert. */
  saved: 30,
  /** Spieler in der Aufstellung abgelegt. */
  drop: 15,
  /** Nicht gespeichert: zweimal, damit es sich deutlich anders anfühlt. */
  error: [50, 60, 50],
} as const;

/** Meldungen zum selben Ereignis (Fehler in der Kopfzeile und als Kurzmeldung) vibrieren nur einmal. */
const SAME_MOMENT_MS = 500;

/**
 * Kurze Vibration bei wichtigen Momenten (SCRUM-315). Nur Android kann das; Browser auf dem iPhone kennen es nicht, und am
 * Computer nimmt der Browser den Aufruf an, ohne dass etwas passiert. Die Auswahl gilt nur für dieses Gerät.
 */
@Injectable({ providedIn: 'root' })
export class HapticsService {
  /** Kann dieses Gerät vibrieren? Finger als Hauptzeiger schließt Computer aus. */
  readonly supported = typeof navigator.vibrate === 'function' && typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
  readonly enabled = signal(this.supported && read() !== 'off');
  private last = -Infinity;

  set(enabled: boolean): void {
    if (!this.supported) return;
    this.enabled.set(enabled);
    try {
      localStorage.setItem(STORAGE_KEY, enabled ? 'on' : 'off');
    } catch {
      // Speicher gesperrt (privater Modus): Auswahl gilt nur für diese Sitzung.
    }
    // Beim Einschalten gleich spüren, was man bekommt.
    if (enabled) this.play('tap');
  }

  play(moment: keyof typeof PATTERNS): void {
    if (!this.enabled() || document.visibilityState === 'hidden') return;
    const now = performance.now();
    // Tippen und Ablegen antworten immer sofort auf den Finger.
    if ((moment === 'saved' || moment === 'error') && now - this.last < SAME_MOMENT_MS) return;
    if (moment === 'saved' || moment === 'error') this.last = now;
    try {
      const pattern = PATTERNS[moment];
      navigator.vibrate(typeof pattern === 'number' ? pattern : [...pattern]);
    } catch {
      // Vom Browser gesperrt: Die sichtbare Rückmeldung reicht.
    }
  }
}

function read(): string | null {
  try {
    return localStorage.getItem(STORAGE_KEY);
  } catch {
    return null;
  }
}

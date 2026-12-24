import { DOCUMENT, DestroyRef, Injectable, inject, signal } from '@angular/core';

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

/** Derselbe Fehler in der Kopfzeile und als Kurzmeldung vibriert nur einmal. */
const SAME_MOMENT_MS = 500;

/** So lange nach „Speichern“ gehört eine Bestätigung der Datenbank noch zu diesem Tipp; später käme sie aus heiterem Himmel. */
const CONFIRM_WITHIN_MS = 5000;

/**
 * Kurze Vibration bei wichtigen Momenten (SCRUM-315). Nur Android kann das; Browser auf dem iPhone kennen es nicht, und am
 * Computer nimmt der Browser den Aufruf an, ohne dass etwas passiert. Die Auswahl gilt nur für dieses Gerät.
 */
@Injectable({ providedIn: 'root' })
export class HapticsService {
  /** Kann dieses Gerät vibrieren? Finger als Hauptzeiger schließt Computer aus. */
  readonly supported = typeof navigator.vibrate === 'function' && typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
  readonly enabled = signal(this.supported && read() !== 'off');
  private lastError = -Infinity;
  /** Zeitpunkt des letzten abgeschickten Formulars, dessen Ergebnis noch aussteht. */
  private submittedAt = -Infinity;

  constructor() {
    const submitted = (event: Event) => {
      // Nur in der App: Anmeldung und Registrierung speichern keine Teamdaten.
      if (event.target instanceof Element && event.target.closest('tk-shell')) this.submittedAt = performance.now();
    };
    const page = inject(DOCUMENT);
    page.addEventListener('submit', submitted, { capture: true });
    inject(DestroyRef).onDestroy(() => page.removeEventListener('submit', submitted, { capture: true }));
  }

  /**
   * Die Datenbank hat einen Schreibvorgang bestätigt. Vibriert nur als Antwort auf „Speichern“: nicht bei Suche oder Filter
   * (dort wird nichts geschrieben), nicht bei Fehlern und nicht bei dem, was die App von sich aus speichert.
   */
  confirmSaved(): void {
    if (performance.now() - this.submittedAt > CONFIRM_WITHIN_MS) return;
    this.submittedAt = -Infinity;
    this.play('saved');
  }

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
    if (moment === 'error') this.submittedAt = -Infinity;
    if (!this.enabled() || document.visibilityState === 'hidden') return;
    if (moment === 'error') {
      const now = performance.now();
      if (now - this.lastError < SAME_MOMENT_MS) return;
      this.lastError = now;
    }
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

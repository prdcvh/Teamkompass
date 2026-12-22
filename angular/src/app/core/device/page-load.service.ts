import { DOCUMENT, Injectable, inject, signal } from '@angular/core';
import { NavigationEnd, NavigationError, Router } from '@angular/router';

/** Wie lange die Verbindungsprüfung höchstens wartet. */
const PROBE_TIMEOUT_MS = 8000;

/**
 * Seiten werden erst beim ersten Öffnen nachgeladen (SCRUM-457). Scheitert das (kein Netz, oder nach einer neuen
 * Version fehlt die alte Datei), verwirft der Router die Navigation und man bleibt wortlos auf der alten Seite.
 * Hier wird das gemerkt, damit die App einen Hinweis mit „Erneut versuchen“ zeigen kann.
 */
@Injectable({ providedIn: 'root' })
export class PageLoadService {
  private readonly router = inject(Router);
  private readonly document = inject(DOCUMENT);

  /** Adresse der Seite, die sich nicht öffnen ließ; `null` = alles gut. */
  readonly failedUrl = signal<string | null>(null);
  readonly retrying = signal(false);
  /** Der letzte „Erneut versuchen“-Klick kam nicht durch. */
  readonly stillOffline = signal(false);

  constructor() {
    this.router.events.subscribe((event) => {
      if (event instanceof NavigationError) this.failedUrl.set(event.url);
      if (event instanceof NavigationEnd) {
        this.failedUrl.set(null);
        this.stillOffline.set(false);
      }
    });
  }

  async retry(): Promise<void> {
    const url = this.failedUrl();
    if (url === null || this.retrying()) return;
    this.retrying.set(true);
    this.stillOffline.set(false);
    try {
      // Zuerst ohne neu zu laden: Eingaben und Anmeldung bleiben, wie sie sind.
      await this.router.navigateByUrl(url);
    } catch {
      // Manche Browser merken sich die gescheiterte Datei, oder es gibt eine neue Version: dann hilft nur volles
      // Laden. Aber nur mit Verbindung – sonst ersetzt die Fehlerseite des Browsers die App.
      const reachable = await this.reachable();
      // Inzwischen woanders hin: nicht zur alten Seite zurückspringen.
      if (this.failedUrl() !== url) return;
      if (reachable) this.loadFresh(url);
      else this.stillOffline.set(true);
    } finally {
      this.retrying.set(false);
    }
  }

  loadFresh(url: string): void {
    this.document.location.assign(url);
  }

  /** `ngsw-bypass`: am Service Worker vorbei, sonst antwortet er auch ohne Netz aus seinem Speicher. */
  private async reachable(): Promise<boolean> {
    try {
      const response = await fetch(`/index.html?ngsw-bypass&t=${Date.now()}`, {
        method: 'HEAD',
        cache: 'no-store',
        signal: AbortSignal.timeout(PROBE_TIMEOUT_MS),
      });
      return response.ok;
    } catch {
      return false;
    }
  }
}

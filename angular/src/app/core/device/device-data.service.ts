import { Injectable, Injector, inject, signal } from '@angular/core';
import { purgeLocalCaches } from '../auth/auth-helpers';
import { AuthApi } from '../firebase/auth.api';
import { AppUpdateService } from './app-update.service';
import { clearLocalTeamData } from './local-data';
import { announceCleared } from './other-tabs';
import { WorkspaceService } from './workspace.service';

/** Merkt sich über das Neuladen hinweg, dass gelöscht wurde. */
export const CLEARED_KEY = 'teamkompass-device-cleared';

/**
 * „Daten auf diesem Gerät löschen“ (SCRUM-573): leert auf demselben Weg wie das Abmelden den Firestore-Speicher samt noch
 * nicht gesendeter Änderungen, dazu Einträge der alten App und den Verlauf. Die Anmeldung und die Daten des Teams bleiben.
 * Danach muss die App neu laden, auch nach einem Fehler: Die laufenden Abos hängen an der beendeten Verbindung.
 */
@Injectable({ providedIn: 'root' })
export class DeviceDataService {
  private readonly authApi = inject(AuthApi);
  private readonly injector = inject(Injector);
  private readonly workspace = inject(WorkspaceService);
  private readonly app = inject(AppUpdateService);

  /** Vor dem letzten Neuladen wurde gelöscht. */
  readonly justCleared = signal(takeCleared());

  /**
   * Lädt nach dem Löschen selbst neu. false = nicht (vollständig) gelöscht; dann nicht von selbst neu laden: Solange ein
   * anderer Tab den Speicher festhält, bliebe der Start hängen und niemand sähe die Fehlermeldung.
   */
  async clear(): Promise<boolean> {
    clearLocalTeamData();
    this.workspace.clearActivity();
    const cleared = await purgeLocalCaches(this.authApi, this.injector);
    announceCleared();
    if (!cleared) return false;
    this.workspace.record('Daten auf diesem Gerät gelöscht');
    try {
      sessionStorage.setItem(CLEARED_KEY, '1');
    } catch {
      // Speicher gesperrt: Die Meldung nach dem Neuladen entfällt.
    }
    this.app.reload();
    return true;
  }

  reload(): void {
    this.app.reload();
  }
}

function takeCleared(): boolean {
  try {
    const stored = sessionStorage.getItem(CLEARED_KEY);
    sessionStorage.removeItem(CLEARED_KEY);
    return stored === '1';
  } catch {
    return false;
  }
}

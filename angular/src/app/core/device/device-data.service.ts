import { Injectable, Injector, inject, signal } from '@angular/core';
import { purgeLocalCaches } from '../auth/auth-helpers';
import { AuthApi } from '../firebase/auth.api';
import { AppUpdateService } from './app-update.service';
import { clearLocalTeamData } from './local-data';
import { announceCleared } from './other-tabs';
import { WorkspaceService } from './workspace.service';

/** Ergebnis des Löschens, nur bis nach dem Neuladen gemerkt. */
export const CLEAR_RESULT_KEY = 'teamkompass-device-clear-result';
export type ClearResult = 'cleared' | 'failed';

/**
 * „Daten auf diesem Gerät löschen“ (SCRUM-573): leert auf demselben Weg wie das Abmelden den Firestore-Speicher samt noch
 * nicht gesendeter Änderungen, dazu Einträge der alten App und den Verlauf. Die Anmeldung und die Daten des Teams bleiben.
 * Danach wird immer neu geladen, auch nach einem Fehler: Die laufenden Abos hängen an der beendeten Verbindung.
 */
@Injectable({ providedIn: 'root' })
export class DeviceDataService {
  private readonly authApi = inject(AuthApi);
  private readonly injector = inject(Injector);
  private readonly workspace = inject(WorkspaceService);
  private readonly app = inject(AppUpdateService);

  /** Ergebnis des Löschens vor dem letzten Neuladen; null = es wurde nichts gelöscht. */
  readonly lastResult = signal<ClearResult | null>(takeResult());

  async clear(): Promise<void> {
    clearLocalTeamData();
    this.workspace.clearActivity();
    const cleared = await purgeLocalCaches(this.authApi, this.injector);
    if (cleared) this.workspace.record('Daten auf diesem Gerät gelöscht');
    try {
      sessionStorage.setItem(CLEAR_RESULT_KEY, cleared ? 'cleared' : 'failed');
    } catch {
      // Speicher gesperrt: Die Meldung nach dem Neuladen entfällt.
    }
    announceCleared();
    this.app.reload();
  }
}

function takeResult(): ClearResult | null {
  try {
    const stored = sessionStorage.getItem(CLEAR_RESULT_KEY);
    sessionStorage.removeItem(CLEAR_RESULT_KEY);
    return stored === 'cleared' || stored === 'failed' ? stored : null;
  } catch {
    return null;
  }
}

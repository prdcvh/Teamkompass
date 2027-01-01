import { ApplicationRef, type Injector, afterNextRender } from '@angular/core';
import type { AccessApi } from '../firebase/access.api';
import type { AuthApi } from '../firebase/auth.api';
import type { InviteRecord } from '../firebase/types';
import { WorkspaceService } from '../device/workspace.service';
import { authErrorMessage, errorCode } from './auth-errors';
import { LiveOutboxService } from '../live/live-outbox.service';
import type { Role } from './role';

/** Wartezeit vor dem zweiten Versuch, den lokalen Firestore-Speicher zu leeren (ein anderer Tab hält ihn evtl. noch kurz offen). */
export const CACHE_CLEAR_RETRY_MS = 1000;

/**
 * Leert den lokalen Firestore-Speicher (SCRUM-199), die Warteschlange ungesendeter Live-Punkte und den Aktivitätsverlauf
 * dieses Geräts (er nennt Spieler beim Namen, SCRUM-573). Ein Fehler darf das Abmelden nie aufhalten. Gibt zurück, ob der
 * Firestore-Speicher geleert ist (für „Daten auf diesem Gerät löschen“).
 */
export async function purgeLocalCaches(authApi: Pick<AuthApi, 'clearLocalCache'>, injector: Injector): Promise<boolean> {
  // Wie die Firestore-Warteschlange: ungesendete Live-Punkte (SCRUM-216) bleiben nicht liegen. Erst hier geholt (keine Startabhängigkeit).
  try { injector.get(LiveOutboxService).clear(); } catch (error) { console.error(error); }
  try { injector.get(WorkspaceService).clearActivity(); } catch (error) { console.error(error); }
  try {
    if (await authApi.clearLocalCache()) return true;
    await new Promise((resolve) => setTimeout(resolve, CACHE_CLEAR_RETRY_MS));
    return await authApi.clearLocalCache();
  } catch (error) {
    console.error(error);
    return false;
  }
}

/**
 * Führt sofort einen Durchlauf der Oberfläche aus (Teamwechsel, SCRUM-182): Dienste, die auf die geleerte Rolle
 * reagieren, räumen dabei auf (Abos beenden, Daten verwerfen), und die Seiten des alten Teams werden entfernt. Bewusst
 * ein direkter Durchlauf statt „irgendwann“: ohne ihn sähen diese Dienste die leere Rolle nie, wenn gleich danach die
 * neue gesetzt wird.
 */
export async function flushTeardown(injector: Injector): Promise<void> {
  try {
    injector.get(ApplicationRef).tick();
  } catch (error) {
    // Läuft gerade schon ein Durchlauf (sollte nach einem await nie passieren): auf den nächsten warten.
    console.warn(error);
    await new Promise<void>((resolve) => afterNextRender(() => resolve(), { injector }));
  }
}

/** Firestore meldet `unavailable`, wenn keine Verbindung besteht und die Daten nicht im lokalen Speicher liegen (SCRUM-39). */
export function isOfflineError(error: unknown): boolean {
  const code = typeof error === 'object' && error !== null && 'code' in error ? String((error as { code: unknown }).code) : '';
  return code.includes('unavailable') || code.includes('network-request-failed');
}

export const OFFLINE_VERIFY_MESSAGE =
  'Ohne Internet kann dein Zugang auf diesem Gerät noch nicht geprüft werden (die App wurde hier noch nicht online geöffnet). ' +
  'Es werden keine Teamdaten angezeigt. Bitte mit Internet verbinden und die Seite neu laden.';

export function displayNameFor(role: Role, email: string | null): string {
  if (role === 'player') return 'Spieler';
  if (role === 'parent') return 'Eltern';
  if (email) return email.split('@')[0];
  if (role === 'scout') return 'Scout';
  return role === 'physio' ? 'Medizin' : 'Trainer';
}

/**
 * Spieler-Code einlösen (aus dem AuthService ausgelagert, Verhalten unverändert). Gibt eine Fehlermeldung zurück, leer =
 * geklappt. Direkt nach der Anmeldung kommt es manchmal kurz zu permission-denied, weil der frische Token noch nicht
 * überall angekommen ist – ein zweiter Versuch behebt das meist von selbst.
 */
export async function claimInvite(api: Pick<AccessApi, 'claimInvite'>, uid: string, code: string, invite: InviteRecord, retryDelayMs: number): Promise<string> {
  try {
    await api.claimInvite(uid, code, invite);
    return '';
  } catch (first) {
    if (!errorCode(first).includes('permission-denied')) {
      console.error(first);
      return `Zugang konnte nicht angelegt werden. ${authErrorMessage(errorCode(first))}`;
    }
  }
  await new Promise((resolve) => setTimeout(resolve, retryDelayMs));
  try {
    await api.claimInvite(uid, code, invite);
    return '';
  } catch (second) {
    console.error(second);
    return `Zugang konnte nicht angelegt werden. ${authErrorMessage(errorCode(second))}`;
  }
}

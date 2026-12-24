import { DestroyRef, Injectable, computed, inject, signal } from '@angular/core';
import { HapticsService } from '../device/haptics.service';
import type { SnapshotMeta } from '../firebase/types';

/**
 * idle: noch nichts geladen
 * saved: Stand ist mit der Datenbank abgeglichen
 * syncing: lokale Änderungen warten auf Bestätigung
 * offline: Stand stammt aus dem Zwischenspeicher des Geräts
 * error: Laden oder Speichern ist fehlgeschlagen
 */
export type SyncState = 'idle' | 'saved' | 'syncing' | 'offline' | 'error';

/** So lange darf der Stand aus dem Zwischenspeicher kommen, bevor „Offline“ erscheint. */
export const OFFLINE_AFTER_MS = 2000;

/** Sichtbarer Synchronisierungsstatus (Wortlaut: docs/wortliste.md, SCRUM-339). */
@Injectable({ providedIn: 'root' })
export class SyncService {
  readonly state = signal<SyncState>('idle');
  readonly detail = signal('');
  /** Woran der Fehler lag: Laden (z. B. Zugriff verweigert) oder Speichern. */
  readonly failKind = signal<'load' | 'save'>('save');
  private readonly haptics = inject(HapticsService);
  /** Ein Fehler bleibt stehen, bis ein späterer Schreibvorgang gelingt: ein Snapshot nach dem Zurückrollen darf ihn nicht überdecken. */
  private sticky = false;

  readonly label = computed(() => {
    switch (this.state()) {
      case 'saved':
        return 'Gespeichert';
      case 'syncing':
        return 'Wird gespeichert …';
      case 'offline':
        return 'Offline – Änderungen werden erst gespeichert, wenn du wieder Netz hast';
      case 'error':
        return this.failKind() === 'load' ? 'Laden fehlgeschlagen – bitte erneut versuchen' : 'Nicht gespeichert – bitte erneut versuchen';
      default:
        return 'Verbinde …';
    }
  });

  /** Kurzer Text für die Kopfzeile (SCRUM-317): leer, solange nichts zu melden ist. */
  readonly short = computed(() => {
    switch (this.shown()) {
      case 'syncing':
        return 'Speichert …';
      case 'offline':
        return 'Offline';
      case 'error':
        return this.failKind() === 'load' ? 'Laden fehlgeschlagen' : 'Nicht gespeichert';
      default:
        return '';
    }
  });

  /**
   * Zustand für die Anzeige. Beim Öffnen einer Seite kommt der Stand immer kurz aus dem Zwischenspeicher; „Offline“ erscheint
   * deshalb erst, wenn es {@link OFFLINE_AFTER_MS} dabei bleibt – sofort, wenn das Gerät selbst kein Netz meldet.
   */
  readonly shown = computed<SyncState>(() => (this.state() === 'offline' && !this.offlineSettled() ? 'idle' : this.state()));
  private readonly offlineSettled = signal(false);
  private offlineTimer: ReturnType<typeof setTimeout> | undefined;

  constructor() {
    inject(DestroyRef).onDestroy(() => clearTimeout(this.offlineTimer));
  }

  private setOffline(offline: boolean): void {
    if (offline && navigator.onLine === false) this.offlineSettled.set(true);
    else if (offline) this.offlineTimer ??= setTimeout(() => this.offlineSettled.set(true), OFFLINE_AFTER_MS);
    if (offline) return;
    clearTimeout(this.offlineTimer);
    this.offlineTimer = undefined;
    this.offlineSettled.set(false);
  }

  /** Übernimmt den Zustand eines Echtzeit-Snapshots. Ein Fehler bleibt sichtbar, bis ein Snapshot ohne Fehler folgt. */
  applySnapshot(meta: SnapshotMeta): void {
    if (this.sticky) return;
    this.detail.set('');
    this.setOffline(meta.fromCache);
    if (meta.fromCache) this.state.set('offline');
    else if (meta.hasPendingWrites) this.state.set('syncing');
    else this.state.set('saved');
  }

  isFailed(): boolean {
    return this.sticky;
  }

  fail(detail: string, kind: 'load' | 'save' = 'save'): void {
    this.sticky = true;
    this.failKind.set(kind);
    this.state.set('error');
    this.detail.set(detail);
    if (kind === 'save') this.haptics.play('error');
  }

  /** Nach einem erfolgreichen Schreibvorgang (`written`) oder neuem Laden: Fehleranzeige zurücknehmen. */
  clearError(written = true): void {
    if (written) this.haptics.confirmSaved();
    if (!this.sticky) return;
    this.sticky = false;
    this.detail.set('');
    this.state.set('saved');
  }

  reset(): void {
    this.setOffline(false);
    this.sticky = false;
    this.failKind.set('save');
    this.state.set('idle');
    this.detail.set('');
  }
}

import { Injectable, inject, signal } from '@angular/core';
import { ListFilters } from '../shell/list-filters';
import type { Role } from './role';

/**
 * Angemeldeter Zustand für die Oberfläche: Rolle, Anzeigename, Spielerprofil. Gesetzt wird er
 * ausschließlich vom AuthService; ohne Anmeldung ist die Rolle leer und die App zeigt nichts.
 */
@Injectable({ providedIn: 'root' })
export class SessionService {
  private readonly listFilters = inject(ListFilters);
  readonly role = signal<Role | null>(null);
  readonly displayName = signal('');
  /** Spielerprofil, auf das sich Spieler/Eltern beschränken (leer bei Trainer/Medizin). */
  readonly playerId = signal<string | null>(null);
  /** Kennung des angemeldeten Kontos (Firebase Auth); Schlüssel für kontobezogene Cloud-Einstellungen. */
  readonly uid = signal<string | null>(null);
  /** E-Mail-Adresse des Kontos (nur bei E-Mail-Konten, sonst null). Nur zur Anzeige; wird nirgends kopiert. */
  readonly email = signal<string | null>(null);

  /** Zählt jedes Leeren (Abmelden, Teamwechsel). Laufende Abläufe erkennen daran auch den Wechsel hin und zurück (SCRUM-520). */
  private clears = 0;
  get clearCount(): number {
    return this.clears;
  }

  /** Kürzel für das runde Namensschild, z. B. „Pascal von Hinueber“ → „PH“. */
  initials(): string {
    const parts = this.displayName().trim().split(/\s+/).filter(Boolean);
    if (parts.length === 0) return '?';
    const first = parts[0][0];
    const last = parts.length > 1 ? parts[parts.length - 1][0] : (parts[0][1] ?? '');
    return (first + last).toUpperCase();
  }

  clear(): void {
    this.clears += 1;
    this.role.set(null);
    this.displayName.set('');
    this.playerId.set(null);
    this.uid.set(null);
    this.email.set(null);
    // Kein Filterstand eines anderen Kontos/Teams stehen lassen (SCRUM-310).
    this.listFilters.reset();
  }
}

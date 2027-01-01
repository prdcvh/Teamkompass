import { Injectable, signal } from '@angular/core';
import { DEFAULT_WORKSPACE, type Workspace, WORKSPACE_KEY, parseWorkspace, withActivity } from './workspace';

/** Aktivitätsverlauf dieses Geräts aus dem Browser-Speicher; Änderungen werden sofort gespeichert. */
@Injectable({ providedIn: 'root' })
export class WorkspaceService {
  private readonly state = signal<Workspace>(parseWorkspace(read()));
  readonly activity = () => this.state().activity;

  /** Leert den Verlauf: Er nennt Spieler beim Namen (z. B. „Spielerprofil als PDF vorbereitet (…)“). */
  clearActivity(): void {
    this.state.set(DEFAULT_WORKSPACE);
    try {
      localStorage.removeItem(WORKSPACE_KEY);
    } catch {
      // Speicher gesperrt: es kann dann auch nichts darin liegen.
    }
  }

  /** Vermerkt eine Aktion im lokalen Aktivitätsverlauf (z. B. einen Export). */
  record(action: string): void {
    this.save(withActivity(this.state(), action, new Date(), crypto.randomUUID()));
  }

  private save(workspace: Workspace): void {
    this.state.set(workspace);
    try {
      localStorage.setItem(WORKSPACE_KEY, JSON.stringify(workspace));
    } catch {
      // Speicher gesperrt: der Verlauf gilt nur für diese Sitzung.
    }
  }
}

function read(): string | null {
  try {
    return localStorage.getItem(WORKSPACE_KEY);
  } catch {
    return null;
  }
}

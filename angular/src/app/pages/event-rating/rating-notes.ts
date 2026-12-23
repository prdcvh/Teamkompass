import { Injectable, inject, signal } from '@angular/core';
import { RatingsService } from '../../core/ratings/ratings.service';

export type NoteKind = 'note' | 'private';

export const NOTE_KINDS: readonly { readonly key: NoteKind; readonly label: string; readonly aria: string; readonly placeholder: string; readonly marker: string }[] = [
  { key: 'note', label: 'Kommentar (nur Trainer)', aria: 'Kommentar zu', placeholder: 'Kommentar (nur für Trainer)', marker: 'Kommentar vorhanden' },
  { key: 'private', label: 'Interne Notiz (nur Trainer)', aria: 'Interne Notiz für', placeholder: 'Nur für Trainer', marker: 'interne Notiz vorhanden' },
];

/**
 * Kommentar und interne Notiz je Tabellenzeile (Desktop, SCRUM-480): was aufgeklappt ist und was getippt, aber noch
 * nicht gespeichert wurde. Gespeichert wird wie bisher beim Verlassen des Felds; bis dahin übersteht der Entwurf
 * Zuklappen, Filtern und neue Live-Daten. Lebt mit der Bewertungsseite (dort unter `providers`).
 */
@Injectable()
export class RatingNotes {
  private readonly ratings = inject(RatingsService);
  private readonly drafts = signal<ReadonlyMap<string, Readonly<Partial<Record<NoteKind, string>>>>>(new Map());
  /** Spieler, deren Felder gerade aufgeklappt sind. */
  readonly open = signal<ReadonlySet<string>>(new Set());

  hasDraft(playerId: string): boolean {
    return this.drafts().has(playerId);
  }

  text(playerId: string, kind: NoteKind): string {
    return this.drafts().get(playerId)?.[kind] ?? this.stored(playerId, kind);
  }

  /** Was schon eingetragen ist, z. B. „Kommentar vorhanden“; Kommentare und interne Notizen gehen nur Trainer etwas an. */
  marker(playerId: string): string {
    if (!this.ratings.canWrite()) return '';
    return NOTE_KINDS.filter((kind) => this.stored(playerId, kind.key).trim() !== '')
      .map((kind) => kind.marker)
      .join(', ');
  }

  show(playerId: string): void {
    this.open.update((open) => new Set(open).add(playerId));
  }

  /** Zuklappen speichert Getipptes. */
  hide(playerId: string): void {
    for (const { key } of NOTE_KINDS) this.save(playerId, key);
    this.open.update((open) => new Set([...open].filter((id) => id !== playerId)));
  }

  draft(playerId: string, kind: NoteKind, value: string): void {
    this.drafts.update((drafts) => new Map(drafts).set(playerId, { ...drafts.get(playerId), [kind]: value }));
  }

  /** Speichert einen Entwurf. Kann gerade nicht gespeichert werden (z. B. Ladefehler), bleibt er stehen. */
  save(playerId: string, kind: NoteKind): void {
    const draft = this.drafts().get(playerId);
    const value = draft?.[kind];
    if (value === undefined || this.ratings.load() !== 'ready' || this.ratings.event()?.deleting) return;
    // Getippt und wieder zurückgenommen: nichts schreiben (eine Handänderung nähme z. B. die Markierung der Abwesenheits-Automatik weg).
    if (value !== this.stored(playerId, kind)) {
      if (kind === 'note') this.ratings.setField(playerId, 'note', value);
      else this.ratings.setPrivateNote(playerId, value);
    }
    const rest = { ...draft };
    delete rest[kind];
    this.drafts.update((drafts) => {
      const next = new Map(drafts);
      if (Object.keys(rest).length) next.set(playerId, rest);
      else next.delete(playerId);
      return next;
    });
  }

  saveAll(): void {
    for (const playerId of this.drafts().keys()) for (const { key } of NOTE_KINDS) this.save(playerId, key);
  }

  /** Anderes Event: Entwürfe des bisherigen speichern, dann leer beginnen. */
  reset(): void {
    this.saveAll();
    this.drafts.set(new Map());
    this.open.set(new Set());
  }

  private stored(playerId: string, kind: NoteKind): string {
    return kind === 'note' ? this.ratings.ratingFor(playerId).note : this.ratings.noteFor(playerId);
  }
}

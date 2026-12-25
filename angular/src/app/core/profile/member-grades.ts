import { DOCUMENT } from '@angular/common';
import { DestroyRef, Injectable, computed, inject, signal } from '@angular/core';
import { EventsService } from '../events/events.service';
import { GradeReleasesApi } from '../firebase/grade-releases.api';
import { RatingsApi } from '../firebase/ratings.api';
import type { SnapshotMeta } from '../firebase/types';
import { type GradeRelease, type ReleaseStatus, isReleaseActive, releaseFromDoc } from '../ratings/grade-release';

type GradeDocs = ReadonlyMap<string, Readonly<Record<string, unknown>> | null>;

/**
 * Freigabe und Noten-Kopien EINES Spielers für die Spieler- und Elternsicht (SCRUM-115), Teil des
 * {@link ProfileService}: Noten werden nur abonniert, solange eine Freigabe gilt.
 */
@Injectable({ providedIn: 'root' })
export class MemberGrades {
  private readonly ratingsApi = inject(RatingsApi);
  private readonly releasesApi = inject(GradeReleasesApi);
  private readonly events = inject(EventsService);

  /** Noten-Kopie je Event-ID; fehlt/null = keine sichtbaren Noten. */
  readonly docs = signal<GradeDocs>(new Map());
  /** Freigabe der Noten; null = keine. */
  readonly release = signal<GradeRelease | null>(null);
  private readonly clock = signal(new Date());
  /** Läuft gerade eine Freigabe? Ohne sie sieht der Spieler nur seine Werte. */
  readonly released = computed(() => isReleaseActive(this.release(), this.clock()));
  /** Hat die Prüfung der Freigabe schon eine verlässliche Antwort (SCRUM-557)? */
  private readonly check = signal<'loading' | 'error' | 'ready'>('loading');
  private readonly revoked = signal(false);
  readonly status = computed<ReleaseStatus>(() => {
    const check = this.check();
    if (check !== 'ready') return check;
    if (this.released()) return 'active';
    if (this.release()) return 'expired';
    return this.revoked() ? 'revoked' : 'none';
  });

  private playerId: string | null = null;
  private generation = 0;
  private readonly unsubscribers = new Map<string, () => void>();
  private releaseUnsubscribe: (() => void) | null = null;
  private expiryTimer: ReturnType<typeof setTimeout> | null = null;
  /** Freigabe, für die die Noten-Abos laufen (Veröffentlichungszeitpunkt in ms; null = keine Abos). */
  private gradesFor: number | null = null;

  constructor() {
    // Im Standby laufen Timer nicht weiter: beim Zurückkehren zur App den Ablauf neu prüfen (SCRUM-557).
    const page = inject(DOCUMENT);
    const recheck = () => {
      if (this.playerId !== null && this.release() && page.visibilityState === 'visible') this.apply(this.playerId, this.generation);
    };
    page.addEventListener('visibilitychange', recheck);
    inject(DestroyRef).onDestroy(() => page.removeEventListener('visibilitychange', recheck));
  }

  /**
   * Abonniert die Freigabe. Ändert sie sich (neu veröffentlicht, zurückgenommen, abgelaufen), werden die Noten-Abos neu
   * aufgesetzt: Die Regeln entscheiden beim Abruf, welche Noten freigegeben sind.
   */
  start(playerId: string): void {
    this.stop();
    this.playerId = playerId;
    const generation = this.generation;
    const failed = (error: unknown) => {
      if (generation !== this.generation) return;
      console.error(error);
      this.check.set('error');
      this.release.set(null);
      this.apply(playerId, generation);
    };
    const answered = (data: Readonly<Record<string, unknown>> | null, meta: SnapshotMeta) => {
      if (generation !== this.generation) return;
      const release = releaseFromDoc(data);
      // „Keine Freigabe“ nur aus dem Zwischenspeicher ist noch keine Antwort (SCRUM-557).
      const confirmed = release !== null || !meta.fromCache;
      if (release) this.revoked.set(false);
      else if (confirmed && this.released()) this.revoked.set(true);
      this.check.set(confirmed ? 'ready' : 'loading');
      this.release.set(release);
      this.apply(playerId, generation);
    };
    this.releasesApi
      .watchRelease(playerId, answered, failed)
      .then((unsubscribe) => {
        if (generation !== this.generation) unsubscribe();
        else this.releaseUnsubscribe = unsubscribe;
      })
      .catch(failed);
  }

  stop(): void {
    this.generation += 1;
    this.playerId = null;
    this.unsubscribers.forEach((unsubscribe) => unsubscribe());
    this.unsubscribers.clear();
    this.releaseUnsubscribe?.();
    this.releaseUnsubscribe = null;
    if (this.expiryTimer) clearTimeout(this.expiryTimer);
    this.expiryTimer = null;
    this.gradesFor = null;
    this.release.set(null);
    this.check.set('loading');
    this.revoked.set(false);
    this.docs.set(new Map());
  }

  /** Folgt der Eventliste: gelöschte Events abmelden, neue abonnieren. */
  follow(ids: readonly string[]): void {
    const wanted = new Set(ids);
    for (const [eventId, unsubscribe] of [...this.unsubscribers]) {
      if (wanted.has(eventId)) continue;
      unsubscribe();
      this.unsubscribers.delete(eventId);
      this.docs.update((map) => new Map([...map].filter(([id]) => id !== eventId)));
    }
    if (this.playerId === null || this.gradesFor === null) return;
    for (const eventId of ids) if (!this.unsubscribers.has(eventId)) this.watchGrades(this.playerId, eventId, this.generation);
  }

  private apply(playerId: string, generation: number): void {
    const release = this.release();
    const now = new Date();
    this.clock.set(now);
    if (this.expiryTimer) clearTimeout(this.expiryTimer);
    this.expiryTimer = null;
    const active = isReleaseActive(release, now);
    // Ablauf: danach blendet die App die Noten aus (die Regeln geben sie dann ohnehin nicht mehr heraus).
    if (active && release.expiresAt) {
      const wait = Math.min(release.expiresAt.getTime() - now.getTime(), 2_000_000_000);
      this.expiryTimer = setTimeout(() => {
        if (generation === this.generation) this.apply(playerId, generation);
      }, wait + 50);
    }
    const key = active ? release.publishedUntil.getTime() : null;
    if (key === this.gradesFor) return;
    // Alte Noten-Abos beenden und Noten verwerfen.
    this.unsubscribers.forEach((unsubscribe) => unsubscribe());
    this.unsubscribers.clear();
    this.docs.set(new Map());
    this.gradesFor = key;
    if (key === null) return;
    for (const event of this.events.events()) this.watchGrades(playerId, event.id, generation);
  }

  /** Noten-Kopie eines Events. Verweigern die Regeln sie (nach dem Klick vergeben, Freigabe vorbei), bleibt sie leer. */
  private watchGrades(playerId: string, eventId: string, generation: number): void {
    const release = this.gradesFor;
    let active = true;
    const current = () => active && generation === this.generation && this.gradesFor === release;
    // permission-denied ist hier der Normalfall für nicht freigegebene Noten – kein Fehler fürs Profil.
    const none = () => {
      if (current()) this.docs.update((map) => new Map(map).set(eventId, null));
    };
    this.unsubscribers.set(eventId, () => (active = false)); // Platzhalter bis das Abo steht, verhindert doppeltes Abo
    this.ratingsApi
      .watchGradesDoc(
        eventId,
        playerId,
        (data) => {
          if (current()) this.docs.update((map) => new Map(map).set(eventId, data));
        },
        none,
      )
      .then((unsubscribe) => {
        if (current()) {
          this.unsubscribers.set(eventId, () => {
            active = false;
            unsubscribe();
          });
        } else unsubscribe();
      })
      .catch(none);
  }
}

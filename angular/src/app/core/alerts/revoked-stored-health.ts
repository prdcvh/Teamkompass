import { Injectable, type OnDestroy, inject, signal } from '@angular/core';
import { SessionService } from '../auth/session.service';
import { ExtraSessionsApi } from '../firebase/extra-sessions.api';
import { PlayerRecordsApi } from '../firebase/player-records.api';
import { SelfAssessmentsApi } from '../firebase/self-assessments.api';
import { SelfReportsApi } from '../firebase/self-reports.api';
import type { SnapshotMeta } from '../firebase/types';

export type StoredHealthKind = 'absences' | 'measurements' | 'wellness' | 'growthReviews' | 'extraSessions' | 'behaviorObservations' | 'competenceObservations' | 'selfAssessments';
/** `true` = gespeichert, `false` = vom Server bestätigt leer, `null` = nicht prüfbar. */
export type StoredHealthAnswer = boolean | null;

/** Von diesen Sammlungen lädt die Startseite sonst nur die letzten Monate. */
export const WINDOWED_KINDS: readonly StoredHealthKind[] = ['absences', 'measurements', 'wellness'];
/** Für den Hinweis: dazu die Beobachtungen zu Verhalten und Kompetenzen (SCRUM-579) und die Selbsteinschätzung (SCRUM-586), die die Startseite sonst nie lädt. */
export const HINT_KINDS: readonly StoredHealthKind[] = [...WINDOWED_KINDS, 'behaviorObservations', 'competenceObservations', 'selfAssessments'];
/** Die Aufgabe im Profil meldet „nichts mehr gespeichert“ erst, wenn alle diese leer sind (Reife-Angaben: MaturityService). */
export const PROFILE_KINDS: readonly StoredHealthKind[] = [...WINDOWED_KINDS, 'growthReviews', 'extraSessions', 'selfAssessments'];

const LABELS: Readonly<Record<StoredHealthKind, string>> = {
  absences: 'Abwesenheiten',
  measurements: 'Messwerte',
  wellness: 'Befinden-Angaben',
  growthReviews: 'Prüfungen „Wachstum und Belastung“',
  extraSessions: 'Einheiten außerhalb des Teams',
  behaviorObservations: 'Verhaltensbeobachtungen',
  competenceObservations: 'Kompetenzbeobachtungen',
  selfAssessments: 'Antworten der Selbsteinschätzung',
};

/**
 * Ist bei Spielern mit widerrufener Einwilligung noch etwas gespeichert? Ohne Zeitfenster, je Sammlung höchstens ein
 * Dokument (SCRUM-509, nur Trainer), denn die Übersichten laden nur die letzten Monate. Leer aus dem Zwischenspeicher
 * und ein abgelehnter Zugriff heißen nie „nichts gespeichert“. Behalten wird nur ja/nein, kein Inhalt.
 */
@Injectable({ providedIn: 'root' })
export class RevokedStoredHealth implements OnDestroy {
  private readonly session = inject(SessionService);
  private readonly records = inject(PlayerRecordsApi);
  private readonly selfReports = inject(SelfReportsApi);
  private readonly extraSessions = inject(ExtraSessionsApi);
  private readonly selfAssessments = inject(SelfAssessmentsApi);

  private readonly answers = signal<ReadonlyMap<string, StoredHealthAnswer>>(new Map());
  /** Laufende (oder gerade startende) Abos; `clears` erkennt Abmelden und Teamwechsel (SCRUM-520). */
  private readonly watches = new Map<string, { readonly clears: number; stop?: () => void }>();

  /** `undefined` = noch keine Antwort. */
  answer(playerId: string, kind: StoredHealthKind): StoredHealthAnswer | undefined {
    return this.answers().get(`${playerId}/${kind}`);
  }

  /** Alle Sammlungen haben geantwortet? */
  answered(playerId: string, kinds: readonly StoredHealthKind[]): boolean {
    return kinds.every((kind) => this.answer(playerId, kind) !== undefined);
  }

  /** In mindestens einer ist etwas gespeichert. */
  anyStored(playerId: string, kinds: readonly StoredHealthKind[]): boolean {
    return kinds.some((kind) => this.answer(playerId, kind) === true);
  }

  /** Alle vom Server bestätigt leer. */
  allEmpty(playerId: string, kinds: readonly StoredHealthKind[]): boolean {
    return kinds.every((kind) => this.answer(playerId, kind) === false);
  }

  /** Namen der nicht prüfbaren Sammlungen (für die Anzeige). */
  unchecked(playerId: string, kinds: readonly StoredHealthKind[]): string[] {
    return kinds.filter((kind) => this.answer(playerId, kind) === null).map((kind) => LABELS[kind]);
  }

  /** Genau diese Spieler und Sammlungen prüfen (keine Spieler = alles beenden und verwerfen). */
  reconcile(playerIds: readonly string[], kinds: readonly StoredHealthKind[]): void {
    const wanted = new Map<string, { id: string; kind: StoredHealthKind }>(playerIds.flatMap((id) => kinds.map((kind) => [`${id}/${kind}`, { id, kind }] as const)));
    for (const [key, watch] of this.watches) {
      if (wanted.has(key) && watch.clears === this.session.clearCount) continue;
      watch.stop?.();
      this.watches.delete(key);
      this.answers.update((map) => new Map([...map].filter(([entry]) => entry !== key)));
    }
    for (const [key, { id, kind }] of wanted) if (!this.watches.has(key)) this.watch(key, id, kind);
  }

  ngOnDestroy(): void {
    this.reconcile([], []);
  }

  private watch(key: string, playerId: string, kind: StoredHealthKind): void {
    const watch: { readonly clears: number; stop?: () => void } = { clears: this.session.clearCount };
    this.watches.set(key, watch);
    const current = () => this.watches.get(key) === watch && watch.clears === this.session.clearCount;
    const set = (answer: StoredHealthAnswer) => {
      if (current()) this.answers.update((map) => new Map(map).set(key, answer));
    };
    const report = (stored: boolean, meta: SnapshotMeta) => set(stored ? true : meta.fromCache ? null : false);
    const fail = (error: unknown) => {
      console.warn(`Gespeicherte Gesundheitsdaten (${kind}) nicht prüfbar`, error);
      set(null);
    };
    this.subscribe(playerId, kind, report, fail)
      .then((stop) => {
        if (current()) watch.stop = stop;
        else stop();
      })
      .catch(fail);
  }

  private subscribe(
    playerId: string,
    kind: StoredHealthKind,
    report: (stored: boolean, meta: SnapshotMeta) => void,
    fail: (error: unknown) => void,
  ): Promise<() => void> {
    const any = (docs: readonly unknown[], meta: SnapshotMeta) => report(docs.length > 0, meta);
    switch (kind) {
      case 'wellness':
        return this.selfReports.watchAnySelfReport(playerId, kind, any, fail);
      case 'extraSessions':
        return this.extraSessions.watchAnyExtraSession(playerId, any, fail);
      case 'selfAssessments':
        return this.selfAssessments.watchAnySelfAssessment(playerId, any, fail);
      default:
        return this.records.watchAnyRecord(playerId, kind, any, fail);
    }
  }
}

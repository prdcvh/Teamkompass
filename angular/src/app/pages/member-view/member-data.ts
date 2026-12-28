import { DestroyRef, Injectable, computed, inject, signal } from '@angular/core';
import { ExtraSessionsService } from '../../core/analysis/extra-sessions.service';
import { canCreateLoadReport } from '../../core/analysis/load-report';
import { SessionService } from '../../core/auth/session.service';
import type { TeamEvent } from '../../core/events/event';
import { type Player, isConsentRevoked } from '../../core/player/player';
import { SquadService } from '../../core/player/squad.service';
import { type EventRating, type GradedEvent, displayScaleFor, gradedEvents, profileFigures, skillAverages } from '../../core/profile/profile';
import { ProfileService } from '../../core/profile/profile.service';
import { type Rating, ratingScaleOf } from '../../core/ratings/rating';
import { type RatingScale, scoreLabel, scoreWithWord } from '../../core/ratings/rating-scale';
import { RatingScaleService } from '../../core/ratings/rating-scale.service';
import { effectiveStatus } from '../../core/records/availability';
import { RecordsStateService } from '../../core/records/records-state.service';
import { type RsvpStatus } from '../../core/rsvp/rsvp';
import { RsvpService } from '../../core/rsvp/rsvp.service';
import { ScoutViewService } from '../../core/scout/scout-view.service';
import { openReportItems } from '../../core/self-report/self-report';
import { SelfReportsService } from '../../core/self-report/self-reports.service';
import { todayIso } from '../../core/shared/dates';
import { pendingEvents } from '../../core/team/next-up';

/**
 * Was `<app-member-view>` und ihre Bereiche gemeinsam brauchen (SCRUM-328): welcher Spieler, welche Daten, was die Rolle
 * sehen darf. Einmal je geöffneter Ansicht, damit alle Tabs denselben Stand zeigen und kein Abo doppelt läuft.
 */
@Injectable()
export class MemberData {
  private readonly session = inject(SessionService);
  private readonly squad = inject(SquadService);
  readonly profile = inject(ProfileService);
  readonly records = inject(RecordsStateService);
  private readonly selfReports = inject(SelfReportsService);
  /** Zusätzliche Einheiten außerhalb des Teams (SCRUM-274): nur Spieler und Eltern, nur die eigenen. */
  private readonly extraSessions = inject(ExtraSessionsService);
  private readonly scoutView = inject(ScoutViewService);
  private readonly rsvp = inject(RsvpService);

  readonly today = todayIso();
  readonly role = this.session.role;
  /** Medizin-Zugang: Gesundheitsdaten, keine Noten. */
  readonly physio = computed(() => this.role() === 'physio');
  /** Scout-Zugang: Noten und Statistik, keine Gesundheitsdaten. */
  readonly scout = computed(() => this.role() === 'scout');
  readonly parent = computed(() => this.role() === 'parent');
  /** Medizin und Scout wählen unter allen Spielern; Spieler und Eltern sehen nur das verknüpfte Profil. */
  readonly picks = computed(() => this.physio() || this.scout());
  /** Spieler und Eltern: bekommen die fünf Bereiche (SCRUM-328). Auch ohne Rolle, damit beim Abmelden nichts umspringt. */
  readonly member = computed(() => !this.picks());
  /** Spieler und Eltern sind an ein Profil gebunden; ohne Verknüpfung gibt es nichts zu zeigen. */
  readonly unlinked = computed(() => !this.picks() && !this.session.playerId());

  readonly chosen = signal('');
  readonly players = computed<readonly Player[]>(() => (this.scout() ? this.scoutView.players() : [...this.squad.players()].sort((a, b) => a.number - b.number)));
  readonly player = computed<Player | null>(() => {
    if (this.unlinked()) return null;
    const list = this.players();
    // Spieler und Eltern: ausschließlich das verknüpfte Profil, nie eine Auswahl.
    if (!this.picks()) return list.find((entry) => entry.id === this.session.playerId()) ?? null;
    return list.find((entry) => entry.id === this.chosen()) ?? list.at(0) ?? null;
  });

  /** Alle Termine mit Bewertung des gewählten Spielers (Scout: aus der Scout-Sicht). */
  readonly items = computed<readonly EventRating[]>(() => {
    if (!this.scout()) return this.profile.items();
    const player = this.player();
    return player ? (this.scoutView.view().items.get(player.id) ?? []) : [];
  });
  private readonly teamScale = inject(RatingScaleService).scale;
  /**
   * Anzeige-Skala (SCRUM-188). Spieler und Eltern dürfen die Teameinstellungen nicht lesen: Es gilt die Skala ihrer
   * jüngsten Bewertung. Die Scout-Sicht trägt keine Skala je Bewertung, dort gilt der Standard der Altersklasse.
   */
  readonly scale = computed<RatingScale>(() => (this.scout() ? this.teamScale() : displayScaleFor(this.items(), this.teamScale(), this.today)));
  readonly graded = computed(() => gradedEvents(this.items(), this.today));
  /**
   * Noten anzeigen? Scout: immer (bereinigte Scout-Sicht). Spieler und Eltern nur, solange eine Freigabe gilt
   * (SCRUM-115) – sonst sehen sie nur ihre Werte.
   */
  readonly gradesShown = computed(() => this.scout() || this.profile.gradesReleased());
  readonly figures = computed(() => profileFigures(this.items(), this.today));
  readonly skills = computed(() => skillAverages(this.graded()));

  readonly status = computed(() => {
    const player = this.player();
    return player ? effectiveStatus(player, this.records.absences(), this.today) : 'Fit';
  });
  readonly loaded = computed(() => (this.scout() ? this.scoutView.load() === 'ready' : this.squad.load() === 'ready'));
  readonly ready = computed(() => this.loaded() && (this.picks() || !this.profile.loading()));
  readonly failed = computed(() =>
    this.scout() ? this.scoutView.load() === 'error' : this.squad.load() === 'error' || (!this.physio() && this.profile.error() !== ''),
  );
  readonly errorText = computed(() => (this.scout() ? this.scoutView.error() : this.squad.error() || this.profile.error()));

  /** Eigene Einheiten außerhalb des Teams für das Belastungsprotokoll (SCRUM-463); null = nicht geladen. */
  readonly extraSessionList = computed(() => {
    const player = this.player();
    return player ? this.extraSessions.sessionsFor(player.id) : null;
  });
  /** Belastungsprotokoll (SCRUM-139): nur der Spieler selbst, erst wenn Abwesenheiten und Messwerte geladen sind. */
  readonly reportAllowed = computed(() => {
    const player = this.player();
    return !!player && !player.healthHidden && this.records.ready() && canCreateLoadReport(this.role(), this.session.playerId(), player.id);
  });
  /** Überschrift der eigenen Angaben zu Anstrengung und Befinden. */
  readonly reportsHeading = computed(() => (this.physio() ? 'Anstrengung und Befinden' : this.parent() ? 'Angaben nach den Terminen' : 'Deine Angaben nach den Terminen'));

  /** Uhr der Anzeige; jede Minute neu, damit ein beendeter Termin verschwindet und sein Check-in erscheint. */
  readonly now = signal(new Date());
  /** Der nächste Termin, der noch läuft oder kommt: Nach dem Training steht abends schon der folgende da (SCRUM-558). */
  readonly nextEvent = computed<TeamEvent | null>(() => pendingEvents(this.rsvp.upcoming(), this.now()).at(0) ?? null);
  /** Termine, die „Termine“ sofort zeigt, ohne die schon beendeten. */
  readonly weekEvents = computed(() => pendingEvents(this.rsvp.weekView().shown, this.now()));
  /** Jüngster Termin, zu dem die eigene Angabe noch fehlt. */
  readonly unansweredReport = computed<TeamEvent | null>(() => {
    if (!this.selfReports.loaded()) return null;
    return openReportItems(this.profile.items(), this.now()).find((item) => !this.selfReports.reports().has(item.event.id))?.event ?? null;
  });

  constructor() {
    const tick = () => this.now.set(new Date());
    const timer = setInterval(tick, 60_000);
    // Handy war gesperrt: beim Zurückkommen sofort richtig.
    document.addEventListener('visibilitychange', tick);
    inject(DestroyRef).onDestroy(() => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', tick);
    });
  }

  readonly gradeLabel = (value: number | null): string => scoreWithWord(value, this.scale());

  /** Skala, mit der eine Bewertung vergeben wurde (Scout-Sicht: Skala der Ansicht). */
  scaleOf(rating: Rating): RatingScale {
    return this.scout() ? this.scale() : ratingScaleOf(rating, this.scale());
  }

  /** Eigene Antwort zu einem Termin; null, solange sie nicht geladen ist. */
  answerTo(event: TeamEvent): RsvpStatus | null {
    return this.rsvp.responsesFor(event.id) ? (this.rsvp.own(event.id)?.status ?? 'open') : null;
  }

  /** Note eines Termins in der Skala, mit der sie vergeben wurde. */
  gradeOf(entry: Pick<GradedEvent, 'rating' | 'grade'>): string {
    return scoreLabel(entry.grade, this.scaleOf(entry.rating));
  }

  start(): void {
    if (this.scout()) this.scoutView.start();
    else if (!this.unlinked()) this.squad.start();
  }

  /** Daten des Spielers laden, sobald er feststeht bzw. gewählt wurde. */
  watch(player: Player | null): void {
    // Scouts lesen nur die Scout-Sicht: keine Bewertungen, Abwesenheiten, Messwerte oder Pläne abonnieren.
    if (!player || this.scout()) {
      this.profile.stop();
      this.records.stop();
      this.selfReports.stop();
      this.extraSessions.stop();
      return;
    }
    // Medizin darf keine Bewertungen lesen (Regeln: events/*/ratings) – dort wird nichts abonniert.
    if (this.physio()) this.profile.stop();
    else this.profile.start(player.id);
    // Widerrufene Einwilligung (SCRUM-245): keine Abwesenheiten und Messwerte abonnieren (die Regeln sperren sie).
    this.records.start(player.id, { healthHidden: !!player.healthHidden });
    // Anstrengung und Befinden (SCRUM-138): Spieler/Eltern die eigenen, Medizin die des gewählten Spielers.
    this.selfReports.start(player.id);
    // Einheiten außerhalb des Teams (SCRUM-274): Medizin liest sie nicht; nach Widerruf sperren die Regeln sie.
    if (this.physio() || player.healthHidden || isConsentRevoked(player)) this.extraSessions.stop();
    else this.extraSessions.start(player.id);
  }

  retry(): void {
    if (this.scout()) {
      this.scoutView.retry();
      return;
    }
    if (this.squad.load() === 'error') {
      this.squad.stop();
      this.squad.start();
    }
    this.profile.retry();
    this.records.retry();
  }
}

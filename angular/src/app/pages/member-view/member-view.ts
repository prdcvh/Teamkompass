import { ChangeDetectionStrategy, Component, ElementRef, OnInit, computed, effect, inject, linkedSignal, untracked } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { NavigationEnd, Router, RouterLink } from '@angular/router';
import { filter, map } from 'rxjs';
import { formatDate } from '../../core/events/event';
import { gradeToPercent, noteWord, numberLabel } from '../../core/profile/profile';
import { LEGACY_GRADE_HINT, isLegacyGrade } from '../../core/ratings/rating';
import { LayoutService } from '../../core/shell/layout.service';
import { MEMBER_SETTINGS_PATH, type MemberTabPath, memberTab, pathOf } from '../../core/shell/navigation';
import { CurrentTeam } from '../../core/team/current-team.service';
import { AlertsPanel } from '../../ui/alerts-panel/alerts-panel';
import { BreakNotice } from '../../ui/break-notice/break-notice';
import { Button } from '../../ui/button/button';
import { Card } from '../../ui/card/card';
import { InstallHint } from '../../ui/install-hint/install-hint';
import { ListGroup } from '../../ui/list-group/list-group';
import { ListRow } from '../../ui/list-row/list-row';
import { PageHead } from '../../ui/page-head/page-head';
import { ExtraSessionsCard } from '../profile/extra-sessions-card';
import { GradeTrendCard } from '../profile/grade-trend-card';
import { ProfileExtras } from '../profile/profile-extras';
import { SelfReportHistory } from '../profile/self-report-history';
import { MemberAccess } from './member-access';
import { MemberCard } from './member-card';
import { MemberData } from './member-data';
import { MemberHints } from './member-hints';
import { MemberKnowledge } from './member-knowledge';
import { MemberMe } from './member-me';
import { MemberPastEvents } from './member-past-events';
import { MemberRanking } from './member-ranking';
import { MemberSettings } from './member-settings';
import { RsvpPanel } from './rsvp-panel';
import { SelfReportPanel } from './self-report-panel';
import { StreakPanel } from './streak-panel';

/**
 * Die Ansicht für Spieler, Eltern, Medizin und Scouts (Figma 01c/01d). Sie zeigt nur, was die Firestore-Regeln
 * der Rolle erlauben:
 * - Spieler: das eigene Profil, die eigenen Werte (Einsatzzeit, Tore, Vorlagen, Anwesenheit), Noten nur nach
 *   „Bewertung veröffentlichen“ durch den Trainer (SCRUM-115), nie Kommentare oder interne Notizen, und den eigenen
 *   Förderplan samt Selbstreflexion.
 * - Eltern: dasselbe, nur lesend.
 * - Medizin (`physio`): Spielerliste, Status sowie Abwesenheiten/Verletzungen und Messwerte – keine Noten, keine
 *   Förderpläne.
 * - Scout (SCRUM-170): Kompetenzprofil, Notenverlauf und Statistik aller freigegebenen Spieler, ausschließlich aus der
 *   bereinigten Scout-Sicht – keine Gesundheitsdaten (Status, Verletzungen, Abwesenheitsgründe, Messwerte), keine
 *   Rückmeldungen oder Notizen.
 * Es gibt keine Navigation zu Trainer-Bereichen; die Trainer-Routen sperrt `trainerGuard`.
 *
 * Spieler und Eltern haben fünf Bereiche mit eigener Adresse (SCRUM-328): „Heute“ (`/ansicht`), „Termine“, „Wissen“,
 * „Rangliste“ und „Ich“. Diese Komponente bleibt beim Wechsel stehen und blendet nur um. Unter „Ich“ liegen die
 * Geräte-Einstellungen (SCRUM-572). Medizin und Scouts behalten ihre eine schlanke Seite.
 */
@Component({
  selector: 'app-member-view',
  imports: [AlertsPanel, BreakNotice, Button, Card, ExtraSessionsCard, GradeTrendCard, InstallHint, ListGroup, ListRow, MemberAccess, MemberCard, MemberHints, MemberKnowledge, MemberMe, MemberPastEvents, MemberRanking, MemberSettings, PageHead, ProfileExtras, RouterLink, RsvpPanel, SelfReportHistory, SelfReportPanel, StreakPanel],
  providers: [MemberData],
  templateUrl: './member-view.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class MemberView implements OnInit {
  private readonly router = inject(Router);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  protected readonly data = inject(MemberData);
  protected readonly mobile = inject(LayoutService).isMobile;
  protected readonly team = inject(CurrentTeam);
  protected readonly club = computed(() => [this.team.clubName(), this.team.label()].filter(Boolean).join(' '));
  protected readonly player = this.data.player;

  /** Während die Ansicht entsteht, läuft ihr Seitenwechsel noch: `router.url` nennt dann erst die Seite davor. */
  private readonly url = toSignal(
    this.router.events.pipe(
      filter((event) => event instanceof NavigationEnd),
      map((event) => event.urlAfterRedirects),
    ),
    { initialValue: this.router.currentNavigation()?.finalUrl?.toString() ?? this.router.url },
  );
  /** Offener Bereich, nur für Spieler und Eltern. */
  protected readonly tab = computed(() => memberTab(this.url()));
  /** Geräte-Einstellungen unter „Ich“ offen (SCRUM-572): Sie verdecken die Tabs, damit dort Angefangenes stehen bleibt. */
  protected readonly settingsPath = MEMBER_SETTINGS_PATH;
  protected readonly settings = computed(() => this.data.member() && pathOf(this.url()) === MEMBER_SETTINGS_PATH);
  /** Bereiche, die schon einmal offen waren. */
  protected readonly visited = linkedSignal<MemberTabPath, ReadonlySet<MemberTabPath>>({
    source: this.tab,
    computation: (tab, previous) => new Set([...(previous?.value ?? []), tab]),
  });

  protected readonly title = computed(() => {
    const player = this.player();
    switch (this.data.role()) {
      case 'scout':
        return 'Scout-Ansicht';
      case 'physio':
        return 'Medizin-Ansicht';
      default:
    }
    const parent = this.data.parent();
    // \u00ad: gewollte Trennstelle, falls das Wort bei sehr großer Schrift nicht in die Zeile passt.
    switch (this.tab()) {
      case '/ansicht/termine':
        return 'Termine';
      case '/ansicht/wissen':
        return 'Wissen';
      case '/ansicht/rangliste':
        return 'Rang\u00adliste';
      case '/ansicht/ich':
        return !parent ? 'Mein Profil' : player ? `Profil von ${player.name}` : 'Profil';
      default:
        return player && !parent ? `Hallo ${player.name.trim().split(/\s+/)[0]}!` : 'Hallo!';
    }
  });
  protected readonly intro = computed(() => {
    if (this.data.scout()) return 'Nur ansehen: Kompetenzprofil, Notenverlauf und Statistik.';
    if (this.data.physio()) return 'Nur ansehen: Status, Abwesenheiten, Verletzungen und Messwerte.';
    // Eltern: In jedem Tab steht, um welches Kind es geht (unter „Ich“ schon in der Überschrift).
    return this.data.parent() && this.tab() !== '/ansicht/ich' ? (this.player()?.name ?? '') : '';
  });

  /** Kennzahlen für Scouts; Spieler und Eltern haben sie unter „Ich“. */
  protected readonly cards = computed(() => {
    const f = this.data.figures();
    const grade = this.data.gradeLabel;
    return [
      { label: this.data.scale() === 'levels' ? 'Stufe im Schnitt' : 'Notenschnitt', value: grade(f.average) },
      { label: 'Bewertete Events', value: String(f.ratedEvents) },
      { label: 'Teilnahmen', value: String(f.attendances) },
      { label: 'Tore + Vorlagen', value: `${f.games.goals} + ${f.games.assists}` },
      { label: 'Spiel-Schnitt', value: grade(f.gameAverage) },
      { label: 'Training-Schnitt', value: grade(f.trainingAverage) },
      { label: 'Einsatzquote', value: `${f.games.appearanceRate}%` },
      { label: 'Min./Spiel', value: f.games.minutesPerGame ? String(f.games.minutesPerGame) : '–' },
      { label: 'Scorer/Spiel', value: numberLabel(f.games.scorersPerGame) },
    ];
  });
  protected readonly history = computed(() => [...this.data.graded()].reverse());

  protected readonly formatDate = formatDate;
  protected readonly noteWord = noteWord;
  protected readonly gradeToPercent = gradeToPercent;
  protected readonly isLegacyGrade = isLegacyGrade;
  protected readonly legacyGradeHint = LEGACY_GRADE_HINT;

  constructor() {
    // Daten laden, sobald das eigene (bzw. gewählte) Profil feststeht.
    effect(() => {
      const player = this.player();
      untracked(() => this.data.watch(player));
    });
    effect(() => {
      this.tab();
      this.settings();
      // Zurück-Taste bei offenem Blatt: Es gehört zum alten Tab. Bliebe es dort versteckt offen, wäre die Seite gesperrt.
      for (const dialog of this.host.nativeElement.querySelectorAll<HTMLDialogElement>('dialog[open]')) dialog.close();
    });
  }

  ngOnInit(): void {
    this.data.start();
  }

  protected choose(event: Event): void {
    this.data.chosen.set((event.target as HTMLSelectElement).value);
  }
}

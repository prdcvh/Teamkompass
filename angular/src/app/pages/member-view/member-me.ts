import { ChangeDetectionStrategy, Component, computed, effect, inject, input, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router } from '@angular/router';
import { LoadAssessmentService } from '../../core/analysis/load-assessment.service';
import { loadGuidance } from '../../core/analysis/load-guidance';
import type { Player } from '../../core/player/player';
import { availability, gradeToPercent } from '../../core/profile/profile';
import { stepForAverage } from '../../core/ratings/grade-steps';
import { releaseCutoffText, releaseStatusText } from '../../core/ratings/grade-release';
import { scoreLabel } from '../../core/ratings/rating-scale';
import { selfAssessmentBlock } from '../../core/self-assessment/self-assessment';
import { Button } from '../../ui/button/button';
import { Disclosure } from '../../ui/disclosure/disclosure';
import { InfoButton } from '../../ui/info-button/info-button';
import { ListGroup } from '../../ui/list-group/list-group';
import { Stat } from '../../ui/stat/stat';
import { StatGroup } from '../../ui/stat/stat-group';
import { GradeTrendCard } from '../profile/grade-trend-card';
import { LoadReportAction } from '../profile/load-report-action';
import { ProfileExtras } from '../profile/profile-extras';
import { SelfReportHistory } from '../profile/self-report-history';
import { MemberData } from './member-data';
import { MemberHero } from './member-hero';
import { MemberLoadCard } from './member-load-card';
import { SelfAssessmentPanel } from './self-assessment-panel';

interface Figure {
  readonly label: string;
  readonly value: string;
  readonly note?: string;
  readonly testId?: string;
}

/**
 * Bereich „Ich“ (SCRUM-328): alles über den Spieler selbst. Oben Profilkopf und Kennzahlen, darunter gruppiert eine Zeile je
 * Thema zum Aufklappen, damit die Seite kurz bleibt (SCRUM-558). „Zugang“ mit „Abmelden“ folgt darunter ({@link MemberAccess}).
 */
@Component({
  selector: 'tk-member-me',
  imports: [Button, Disclosure, GradeTrendCard, InfoButton, ListGroup, LoadReportAction, MemberHero, MemberLoadCard, ProfileExtras, SelfAssessmentPanel, SelfReportHistory, Stat, StatGroup],
  templateUrl: './member-me.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class MemberMe {
  readonly player = input.required<Player>();

  protected readonly data = inject(MemberData);
  private readonly loads = inject(LoadAssessmentService);
  protected readonly gradeToPercent = gradeToPercent;
  protected readonly attendance = computed(() => availability(this.data.items(), this.data.today));

  /** Noten nur nach Freigabe; die Werte darunter sind immer sichtbar (SCRUM-115). */
  protected readonly figures = computed<readonly Figure[]>(() => {
    const f = this.data.figures();
    const levels = this.data.scale() === 'levels';
    const graded: readonly Figure[] = [
      {
        testId: 'average',
        label: levels ? 'Ø Stufe' : 'Ø Note',
        value: f.average === null ? '' : scoreLabel(f.average, this.data.scale()),
        // Schulnote zusätzlich als Wort, wie im Spielerprofil der Trainer; eine Stufe ist schon eins.
        note: f.average === null || levels ? '' : stepForAverage(Math.round(f.average * 10) / 10).word,
      },
      { label: 'Bewertete Termine', value: String(f.ratedEvents) },
    ];
    return [
      ...(this.data.gradesShown() ? graded : []),
      { label: 'Teilnahmen', value: String(f.attendances) },
      { label: 'Tore + Vorlagen', value: `${f.games.goals} + ${f.games.assists}` },
      { label: 'Einsatz\u00adminuten', value: String(f.games.minutes) },
      { label: 'Einsatzquote', value: `${f.games.appearanceRate}%` },
    ];
  });

  protected readonly planCount = computed(() => (this.data.records.ready() ? this.data.records.plans().length : undefined));
  /** Gleiche Bedingung wie im Baustein selbst, sonst stünde hier eine leere Zeile. */
  protected readonly selfAssessment = computed(() => this.data.role() === 'player' && selfAssessmentBlock(this.player()) === null);

  /** Statuszeile zur Freigabe und der Hintergrund dazu hinter dem Info-Knopf (SCRUM-557). */
  protected readonly releaseLabel = computed(() => releaseStatusText(this.data.profile.releaseStatus(), this.data.profile.release()));
  protected readonly releaseHelp = computed(() => {
    const help = this.data.parent()
      ? 'Der Trainer gibt die Bewertungen frei. Einsätze, Tore, Vorlagen und Anwesenheit sind auch ohne Freigabe sichtbar.'
      : 'Dein Trainer gibt deine Bewertungen frei. Einsätze, Tore, Vorlagen und Anwesenheit kannst du auch ohne Freigabe sehen.';
    const status = this.data.profile.releaseStatus();
    const release = this.data.profile.release();
    if (status === 'error') return `${help} Lade die Seite neu, um die Freigabe noch einmal zu prüfen.`;
    if (status === 'active' && release) return `${help} Die aktuelle Freigabe umfasst alles, was bis zum ${releaseCutoffText(release)} bewertet wurde.`;
    return help;
  });

  protected readonly loadOpen = signal(false);
  /** Die Stufe steht schon in der Zeile; der Grund und der nächste Schritt darin. */
  protected readonly loadLevel = computed(() => {
    const state = this.loads.state(this.player(), this.data.now());
    return state.kind === 'ready' ? loadGuidance(state.assessment, this.data.parent() ? 'parent' : 'player').level : undefined;
  });
  private readonly router = inject(Router);

  constructor() {
    // Vom Hinweis unter „Heute“: die Einordnung gleich aufgeklappt.
    const fragment = toSignal(inject(ActivatedRoute).fragment);
    effect(() => {
      if (fragment() === 'belastung') this.loadOpen.set(true);
    });
  }

  /** „Jetzt angeben“: Das Formular zum offenen Termin steht unter „Heute“. */
  protected toReport(): void {
    void this.router.navigate(['/ansicht'], { fragment: 'check-in' });
  }
}

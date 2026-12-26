import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import type { Player } from '../../core/player/player';
import { availability, gradeToPercent } from '../../core/profile/profile';
import { releaseCutoffText, releaseStatusText } from '../../core/ratings/grade-release';
import { selfAssessmentBlock } from '../../core/self-assessment/self-assessment';
import { Button } from '../../ui/button/button';
import { Card } from '../../ui/card/card';
import { Disclosure } from '../../ui/disclosure/disclosure';
import { InfoButton } from '../../ui/info-button/info-button';
import { ListGroup } from '../../ui/list-group/list-group';
import { ListRow } from '../../ui/list-row/list-row';
import { GradeTrendCard } from '../profile/grade-trend-card';
import { ProfileExtras } from '../profile/profile-extras';
import { SelfReportHistory } from '../profile/self-report-history';
import { MemberCard } from './member-card';
import { MemberData } from './member-data';
import { SelfAssessmentPanel } from './self-assessment-panel';

/**
 * Bereich „Ich“ (SCRUM-328): alles über den Spieler selbst. Oben Karte und Kennzahlen, darunter eine Zeile je Thema zum
 * Aufklappen, damit die Seite kurz bleibt. „Zugang“ mit „Abmelden“ folgt darunter ({@link MemberAccess}).
 */
@Component({
  selector: 'tk-member-me',
  imports: [Button, Card, Disclosure, GradeTrendCard, InfoButton, ListGroup, ListRow, MemberCard, ProfileExtras, SelfAssessmentPanel, SelfReportHistory],
  templateUrl: './member-me.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class MemberMe {
  readonly player = input.required<Player>();

  protected readonly data = inject(MemberData);
  protected readonly gradeToPercent = gradeToPercent;
  protected readonly attendance = computed(() => availability(this.data.items(), this.data.today));

  /** Noten nur nach Freigabe; die Werte darunter sind immer sichtbar (SCRUM-115). */
  protected readonly figures = computed(() => {
    const f = this.data.figures();
    const graded = [
      { label: this.data.scale() === 'levels' ? 'Stufe im Schnitt' : 'Notenschnitt', value: this.data.gradeLabel(f.average) },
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
}

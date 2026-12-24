import { NgTemplateOutlet } from '@angular/common';
import { ChangeDetectionStrategy, Component, OnInit, computed, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { ALERT_LOG_DAYS, type AlertHint, type AlertLogEntry } from '../../core/alerts/alert-rules';
import { hintTarget } from '../../core/alerts/hint-target';
import { AlertsService } from '../../core/alerts/alerts.service';
import { formatDate } from '../../core/shared/dates';
import { Card } from '../card/card';
import { Disclosure } from '../disclosure/disclosure';
import { InfoButton } from '../info-button/info-button';

const shortDate = (iso: string) => formatDate(iso).slice(0, 6);

/**
 * Automatische Hinweise der Wenn-dann-Regeln (SCRUM-195): Hinweise von heute und darunter (aufklappbar, SCRUM-469) das Protokoll
 * der letzten 4 Wochen. Die Hinweise und „nicht geprüft“-Meldungen bleiben immer sichtbar. Nur für Trainer (Seite „Zu erledigen“) und Medizin (Medizin-Ansicht); für alle anderen Rollen erscheint
 * nichts und es wird nichts geladen.
 */
@Component({
  selector: 'tk-alerts-panel',
  imports: [NgTemplateOutlet, RouterLink, Card, Disclosure, InfoButton],
  templateUrl: './alerts-panel.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AlertsPanel implements OnInit {
  protected readonly alerts = inject(AlertsService);
  protected readonly trainer = computed(() => this.alerts.audience() === 'trainer');
  protected readonly logDays = ALERT_LOG_DAYS;

  protected readonly hints = computed(() => this.alerts.result().hints.map((hint) => ({ ...hint, sinceText: this.sinceText(hint), ...(this.trainer() ? hintTarget(hint) : { link: null, fragment: undefined }) })));
  protected readonly log = computed(() => this.alerts.result().log.map((entry) => ({ ...entry, when: this.whenText(entry) })));

  ngOnInit(): void {
    this.alerts.start();
  }

  private sinceText(hint: AlertHint): string {
    return hint.sinceBefore ? `seit über ${ALERT_LOG_DAYS} Tagen` : `seit ${shortDate(hint.since)}`;
  }

  private whenText(entry: AlertLogEntry): string {
    const start = entry.sinceBefore ? `vor dem ${shortDate(entry.date)}` : shortDate(entry.date);
    if (entry.active) return `${start} · läuft noch`;
    return entry.until === entry.date ? start : `${start} – ${shortDate(entry.until)}`;
  }
}

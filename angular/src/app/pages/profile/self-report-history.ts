import { ChangeDetectionStrategy, Component, OnInit, computed, effect, inject, input, signal } from '@angular/core';
import { LOAD_STATUS, STALE_AFTER_DAYS } from '../../core/analysis/load-status';
import { SessionService } from '../../core/auth/session.service';
import { EventsService } from '../../core/events/events.service';
import { EXERTION_ANCHOR_TEXT, type TeamEvent, exertionLabel, formatDate } from '../../core/events/event';
import { AccessApi } from '../../core/firebase/access.api';
import { type Accounts, dateMismatchText, originText } from '../../core/self-report/report-origin';
import { WELLNESS_FIELDS, WELLNESS_QUESTIONS, type WellnessEntry, wellnessSum, wellnessWord } from '../../core/self-report/self-report';
import { COMPLAINT_ACTION, complaintLabel, complaintSignal, complaintSignalText } from '../../core/self-report/complaint';
import { exertionPairs, lighterHint, wellnessRisk, wellnessStatus } from '../../core/self-report/self-report-hints';
import { SelfReportsService } from '../../core/self-report/self-reports.service';
import { todayIso } from '../../core/shared/dates';
import { Card } from '../../ui/card/card';
import { SectionHead } from '../../ui/section-head/section-head';

interface Row {
  readonly event: TeamEvent;
  readonly trainer: number;
  readonly player: number | null;
  readonly wellness: WellnessEntry | null;
  readonly sum: number | null;
  /** Mit welchem Zugang eingetragen (nur Trainer, SCRUM-494). */
  readonly origin: string | null;
  /** Angabe gehört zu einem anderen Datum als der Termin (Trainer und Medizin). */
  readonly mismatch: string | null;
}

const SHOWN = 8;

/**
 * Angaben des Spielers je Termin (SCRUM-138): Anstrengung (Spieler, bei `compare` auch Trainer) und Befinden mit
 * Verlauf. Trainer und Medizin sehen dazu den Hinweis „Befinden: …“ mit den Stufen der Belastungsanzeige (Risikowert mit Abklingzeit, SCRUM-177, SCRUM-418); Spieler und Eltern sehen nur ihre eigenen Angaben.
 * Trainer sehen außerdem, mit welchem Zugang eine Angabe eingetragen wurde und ob ihr Datum noch zum Termin passt (SCRUM-494).
 */
@Component({
  selector: 'tk-self-report-history',
  imports: [Card, SectionHead],
  templateUrl: './self-report-history.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class SelfReportHistory implements OnInit {
  /** Trainerwert und Hinweise zeigen (Trainer, Medizin). */
  readonly compare = input(false);
  readonly heading = input('Anstrengung und Befinden');

  protected readonly reports = inject(SelfReportsService);
  private readonly events = inject(EventsService);
  private readonly session = inject(SessionService);
  private readonly accessApi = inject(AccessApi);
  protected readonly today = todayIso();
  protected readonly all = signal(false);
  protected readonly fields = WELLNESS_FIELDS;
  protected readonly questions = WELLNESS_QUESTIONS;

  /** Nur Trainer dürfen die Zugänge lesen (Regeln); alle anderen sehen die Herkunft nicht. */
  private readonly showOrigin = computed(() => this.compare() && this.session.role() === 'trainer');
  private readonly accounts = signal<Accounts>(null);
  /** Konten der geladenen Angaben als Text, damit nur ein neues Konto die Zugänge erneut lädt. */
  private readonly accountKey = computed(() => {
    if (!this.showOrigin()) return '';
    const entries = [...this.reports.reports().values(), ...this.reports.wellness().values()];
    return [...new Set(entries.flatMap((entry) => entry.byUid ?? []))].sort().join('|');
  });

  protected readonly rows = computed<Row[]>(() => {
    const compare = this.compare();
    const playerId = this.reports.playerId() ?? '';
    const reports = this.reports.reports();
    const wellness = this.reports.wellness();
    return this.events
      .events()
      .filter((event) => reports.has(event.id) || wellness.has(event.id))
      .map((event) => {
        const entry = wellness.get(event.id) ?? null;
        const report = reports.get(event.id) ?? null;
        return {
          event,
          trainer: event.exertion,
          player: report?.exertion ?? null,
          wellness: entry,
          sum: entry ? wellnessSum(entry) : null,
          origin: this.showOrigin() ? originText(report, entry, playerId, this.accounts()) : null,
          mismatch: compare ? dateMismatchText(event, report, entry) : null,
        };
      })
      .sort((a, b) => b.event.date.localeCompare(a.event.date) || (b.event.startTime ?? '').localeCompare(a.event.startTime ?? ''));
  });
  /** Gekürzt die neuesten Termine – und immer alle, deren Datum nicht mehr passt (sie liegen oft weit zurück). */
  protected readonly shown = computed(() => (this.all() ? this.rows() : this.rows().filter((row, index) => index < SHOWN || row.mismatch !== null)));
  protected readonly mismatches = computed(() => this.rows().filter((row) => row.mismatch !== null).length);
  /** Risikowert mit Abklingzeit (SCRUM-177); nur für Trainer und Medizin (`compare`), Spieler sehen ihre Angaben, aber keine Bewertung. */
  protected readonly risk = computed(() =>
    this.compare() ? wellnessRisk([...this.reports.wellness().values()], exertionPairs(this.events.events(), this.reports.reports()), this.today) : null,
  );
  /** Info „leichter als geplant“ (kein Risiko, nur Trainer und Medizin). */
  protected readonly lighter = computed(() => (this.compare() ? lighterHint(exertionPairs(this.events.events(), this.reports.reports())) : null));
  protected readonly riskReasons = computed(() =>
    (this.risk()?.contributions ?? []).map((item) => item.label).join(', '),
  );
  /** Gemeldete Beschwerden (SCRUM-273), nur Trainer und Medizin; vorrangig vor dem Befinden-Hinweis. */
  protected readonly complaint = computed(() => {
    if (!this.compare()) return null;
    const signal = complaintSignal([...this.reports.wellness().values()], this.today);
    return signal.state === 'reported' ? complaintSignalText(signal) : null;
  });
  /** Anstrengung, Befinden oder Termine laden noch: dann nichts über fehlende Angaben sagen (SCRUM-482). */
  protected readonly pending = computed(
    () => !this.reports.loaded() || !(this.reports.wellnessReadable() || this.reports.wellnessFailed()) || this.events.load() === 'idle' || this.events.load() === 'loading',
  );
  /** Gar keine Angabe und nichts zu melden: nur die Statuszeile. Beschwerden, Hinweise und Ladefehler bleiben ausführlich. */
  protected readonly empty = computed(
    () => !this.pending() && !this.reports.failed() && this.reports.reports().size === 0 && this.reports.wellness().size === 0,
  );
  /** Fehlende Angaben sind für Trainer und Medizin keine Entwarnung; nicht lesbares Befinden wird benannt. */
  protected readonly emptyText = computed(() => {
    if (!this.compare()) return 'Noch keine Angaben';
    return this.reports.wellnessReadable() ? 'Noch keine Angaben, das ist keine Entwarnung' : 'Noch keine Anstrengung; Befinden nicht freigegeben oder nicht lesbar';
  });
  protected readonly complaintAction = COMPLAINT_ACTION;
  protected readonly insufficientMeaning = LOAD_STATUS.insufficient.meaning;
  protected readonly staleDays = STALE_AFTER_DAYS;
  protected readonly status = computed(() => wellnessStatus([...this.reports.wellness().values()], this.today));
  /** Befindensverlauf: die letzten 12 vollständigen Antworten, älteste zuerst (Höhe = Summe 4–28). */
  protected readonly trend = computed(() =>
    this.rows()
      .filter((row) => row.sum !== null)
      .slice(0, 12)
      .reverse()
      .map((row) => ({ date: row.event.date, sum: row.sum!, percent: Math.round(((row.sum! - 4) / 24) * 100) })),
  );

  protected readonly trendLabel = computed(() => `Befindensverlauf (Summe 4 bis 28, höher ist besser): ${this.trend().map((point) => point.sum).join(', ')}`);

  constructor() {
    effect(() => {
      const key = this.accountKey();
      if (key) void this.loadAccounts(key);
    });
  }

  private async loadAccounts(key: string): Promise<void> {
    // Bis die Liste da ist, nichts behaupten: Ein eben eingelöster Zugang hieße sonst kurz „gelöscht“.
    this.accounts.set(null);
    let accounts: Accounts;
    try {
      accounts = new Map((await this.accessApi.readMembers('server')).map((member) => [member.id, member.data]));
    } catch (error) {
      console.warn('Zugänge nicht lesbar', error);
      accounts = 'error';
    }
    if (key === this.accountKey()) this.accounts.set(accounts);
  }

  ngOnInit(): void {
    // Medizin lädt sonst keine Termine (sie liest keine Bewertungen, also startet das Profil die Eventliste nicht).
    this.events.start();
  }

  protected formatDate = formatDate;
  protected exertionLabel = exertionLabel;
  /** Dieselben Wortanker wie bei der Eingabe (SCRUM-270). */
  protected readonly anchors = EXERTION_ANCHOR_TEXT;
  protected wellnessWord = wellnessWord;

  protected wellnessText(entry: WellnessEntry): string {
    const complaint = complaintLabel(entry);
    return [
      ...WELLNESS_FIELDS.filter((field) => entry[field] !== null).map((field) => `${WELLNESS_QUESTIONS[field].label}: ${wellnessWord(field, entry[field])}`),
      ...(complaint ? [`Beschwerden: ${complaint}`] : []),
    ].join(' · ');
  }
}

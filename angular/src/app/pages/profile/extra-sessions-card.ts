import { ChangeDetectionStrategy, Component, computed, inject, input, linkedSignal, signal } from '@angular/core';
import type { ImportCandidate } from '../../core/analysis/extra-session-import';
import {
  EXTRA_MINUTES_MAX,
  EXTRA_SESSION_KIND_LABELS,
  EXTRA_SESSION_KINDS,
  EXTRA_SESSION_SETTING_LABELS,
  EXTRA_SESSION_SETTINGS,
  type ExtraSession,
  type ExtraSessionEntry,
  type ExtraSessionInput,
  type ExtraSessionKind,
  type ExtraSessionSetting,
  accountExtraSessions,
  duplicateText,
  extraSessionInputError,
  extraSessionLoad,
} from '../../core/analysis/extra-sessions';
import { ExtraSessionsService } from '../../core/analysis/extra-sessions.service';
import { SessionService } from '../../core/auth/session.service';
import { EXERTIONS, formatDate } from '../../core/events/event';
import { mayStoreHealth } from '../../core/player/consent';
import { type Player, isConsentRevoked } from '../../core/player/player';
import { todayIso } from '../../core/shared/dates';
import { CurrentTeam } from '../../core/team/current-team.service';
import { Button } from '../../ui/button/button';
import { Card } from '../../ui/card/card';
import { Disclosure } from '../../ui/disclosure/disclosure';
import { InfoButton } from '../../ui/info-button/info-button';
import { Scale } from '../../ui/scale/scale';
import { SectionHead } from '../../ui/section-head/section-head';

/** So viele Einträge zeigt die Liste, bevor „Alle anzeigen“ erscheint. */
const SHOWN = 6;

const AUTHOR_LABELS: Readonly<Record<ExtraSession['by'], string>> = { trainer: 'Trainerteam', player: 'Spieler', parent: 'Eltern' };

/**
 * Zusätzliche Einheiten außerhalb dieses Teams (SCRUM-274): Auswahl, Stützpunkt, Schule, zweites Team, Senioren.
 * Eintragen, korrigieren und löschen: Trainer und der Spieler bzw. die Eltern (PO-Antwort 1); Spieler/Eltern übernehmen
 * Einheiten aus ihrem eigenen anderen TeamKompass-Team auf Tipp (PO-Antwort 3). Bei widerrufener Einwilligung keine
 * Anzeige (PO-Antwort 4) – der Trainer kann vorhandene Einträge nur noch löschen. Andere Rollen sehen den Abschnitt nicht.
 * Die Übernahme steht zugeklappt unter „Einheit eintragen“ und sucht erst beim Öffnen (SCRUM-555).
 * Der Dienst {@link ExtraSessionsService} wird von der Seite gestartet (Profil bzw. „Mein Profil“).
 */
@Component({
  selector: 'tk-extra-sessions-card',
  imports: [Button, Card, Disclosure, InfoButton, Scale, SectionHead],
  templateUrl: './extra-sessions-card.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ExtraSessionsCard {
  readonly player = input.required<Player>();

  protected readonly service = inject(ExtraSessionsService);
  private readonly session = inject(SessionService);
  private readonly team = inject(CurrentTeam);

  protected readonly kinds = EXTRA_SESSION_KINDS.map((value) => ({ value, label: EXTRA_SESSION_KIND_LABELS[value] }));
  protected readonly settings = EXTRA_SESSION_SETTINGS.map((value) => ({ value, label: EXTRA_SESSION_SETTING_LABELS[value] }));
  protected readonly exertions = EXERTIONS;
  protected readonly minutesMax = EXTRA_MINUTES_MAX;
  protected readonly today = todayIso();

  /** Sichtbar für Trainer und den eigenen Spieler bzw. die Eltern. */
  protected readonly visible = computed(() => {
    const role = this.session.role();
    return role === 'trainer' || ((role === 'player' || role === 'parent') && this.session.playerId() === this.player().id);
  });
  protected readonly trainer = computed(() => this.session.role() === 'trainer');
  protected readonly parent = computed(() => this.session.role() === 'parent');
  protected readonly revoked = computed(() => isConsentRevoked(this.player()));
  /** Fremder Verein ohne dokumentierte Einwilligung: nichts eintragen (wie Gesundheitsdaten). */
  protected readonly locked = computed(() => !mayStoreHealth(this.player(), this.team.id()));
  protected readonly ready = computed(() => this.service.playerId() === this.player().id && this.service.readable());
  protected readonly entries = computed<ExtraSessionEntry[]>(() => (this.ready() ? accountExtraSessions(this.service.sessions()) : []));
  /** Geladen, erlaubt und nichts eingetragen; Widerruf, fehlende Einwilligung und Ladefehler haben eigene Hinweise. */
  protected readonly empty = computed(() => this.ready() && !this.revoked() && !this.locked() && !this.service.failed() && this.entries().length === 0);
  protected readonly showAll = signal(false);
  protected readonly shown = computed(() => (this.showAll() ? this.entries() : this.entries().slice(0, SHOWN)));

  /** Formular: `null` = zu, `''` = neuer Eintrag, sonst ID des korrigierten Eintrags. */
  protected readonly editing = signal<string | null>(null);
  protected readonly editEntry = computed(() => this.entries().find((entry) => entry.session.id === this.editing())?.session ?? null);
  protected readonly formError = signal('');
  protected readonly savedNote = signal('');
  protected readonly confirmDelete = signal<string | null>(null);
  protected readonly confirmAll = signal(false);
  /** Wechselt mit dem Spieler und jedem Zurücksetzen des Dienstes; dann gelten Fehler und offene Abschnitte nicht mehr. */
  private readonly context = computed(() => `${this.service.resets()}|${this.player().id}`);
  protected readonly allError = linkedSignal({ source: this.context, computation: () => '' });
  protected readonly deleting = signal<string | null>(null);
  protected readonly removeError = linkedSignal({ source: this.context, computation: () => '' });

  /** Übernahme aus dem anderen Team: erst das Öffnen liest dort etwas. Zurückgesetzt wird zugeklappt, ohne neue Suche. */
  protected readonly importOpen = linkedSignal({ source: this.context, computation: () => false });
  protected readonly taking = signal<ImportCandidate | null>(null);
  protected readonly takeError = linkedSignal({ source: this.context, computation: () => '' });
  protected readonly takes = 'Übernommen werden nur Datum, Art, Minuten und Anstrengung – keine Noten, keine Notizen.';
  protected readonly requirement = computed(() =>
    this.parent()
      ? 'Geht nur, wenn dein Kind mit diesem Zugang auch in einem zweiten Team in TeamKompass ist.'
      : 'Geht nur, wenn du mit diesem Zugang auch in einem zweiten Team in TeamKompass bist.',
  );

  protected readonly intro = computed(() =>
    this.trainer()
      ? 'Training oder Spiele außerhalb dieses Teams, zum Beispiel Auswahl, Stützpunkt, Schule, zweites Team oder Herren. Sie zählen zur Belastung dazu. Spieler und Eltern können sie auch selbst eintragen.'
      : `Hast ${this.parent() ? 'dein Kind' : 'du'} außerhalb dieses Teams trainiert oder gespielt – zum Beispiel Auswahl, Stützpunkt, Schule, zweites Team oder Herren? Trag es hier ein: Datum, Art, echte Minuten und Anstrengung. Freiwillig. Das Trainerteam sieht die Einträge und rechnet sie zur Belastung dazu.`,
  );

  protected formatDate = formatDate;
  protected kindLabel = (kind: ExtraSessionKind) => EXTRA_SESSION_KIND_LABELS[kind];
  protected settingLabel = (setting: ExtraSessionSetting) => EXTRA_SESSION_SETTING_LABELS[setting];
  protected load = extraSessionLoad;
  protected exertionWord = (value: number) => EXERTIONS[value]?.word ?? '';
  protected duplicateText = duplicateText;

  protected byLabel(entry: ExtraSession): string {
    const origin = entry.originTeamId ? ' · übernommen aus dem anderen TeamKompass-Team' : '';
    return `eingetragen von: ${AUTHOR_LABELS[entry.by]}${origin}`;
  }

  protected candidateText(candidate: ImportCandidate): string {
    const source = candidate.exertionSource === 'self' ? 'eigene Angabe' : 'Wert des Trainerteams dort';
    return `${formatDate(candidate.date)} · ${candidate.teamLabel} · ${this.kindLabel(candidate.kind)} · ${candidate.minutes} Min. · Anstrengung ${candidate.exertion} (${source}) = ${candidate.minutes * candidate.exertion}`;
  }

  protected openNew(): void {
    this.formError.set('');
    this.savedNote.set('');
    this.confirmDelete.set(null);
    this.editing.set('');
  }

  protected openEdit(entry: ExtraSession): void {
    this.formError.set('');
    this.savedNote.set('');
    this.confirmDelete.set(null);
    this.editing.set(entry.id);
  }

  protected cancel(): void {
    this.editing.set(null);
    this.formError.set('');
  }

  protected async submit(domEvent: Event): Promise<void> {
    domEvent.preventDefault();
    if (this.service.saving()) return;
    const form = domEvent.target as HTMLFormElement;
    const value = (name: string) => (form.elements.namedItem(name) as RadioNodeList | HTMLInputElement | HTMLSelectElement | null)?.value ?? '';
    const number = (name: string) => (value(name) === '' ? Number.NaN : Number(value(name)));
    const existing = this.editEntry();
    const input: ExtraSessionInput = {
      date: existing?.originTeamId ? existing.date : value('date'),
      kind: (existing?.originTeamId ? existing.kind : value('kind')) as ExtraSessionKind,
      setting: (existing?.originTeamId ? existing.setting : value('setting')) as ExtraSessionSetting,
      minutes: number('minutes'),
      exertion: number('exertion'),
    };
    const error = extraSessionInputError(input, todayIso());
    this.formError.set(error ?? '');
    if (error) return;
    const ok = await this.service.save(input, this.editing() || null);
    if (ok) {
      this.savedNote.set(existing ? 'Korrektur gespeichert.' : 'Einheit gespeichert.');
      this.editing.set(null);
    } else this.formError.set('Speichern hat nicht geklappt. Bitte später noch einmal versuchen.');
  }

  protected async remove(entry: ExtraSession): Promise<void> {
    if (this.deleting() !== null) return;
    if (this.confirmDelete() !== entry.id) {
      this.confirmDelete.set(entry.id);
      return;
    }
    this.confirmDelete.set(null);
    this.removeError.set('');
    this.deleting.set(entry.id);
    const context = this.context();
    const ok = await this.service.remove(entry.id);
    this.deleting.set(null);
    if (context !== this.context()) return;
    if (ok) this.savedNote.set('Einheit gelöscht.');
    else this.removeError.set('Löschen hat nicht geklappt. Bitte noch einmal versuchen.');
  }

  protected async removeAll(): Promise<void> {
    if (!this.confirmAll()) {
      this.confirmAll.set(true);
      return;
    }
    this.confirmAll.set(false);
    this.allError.set((await this.service.removeAll()) ? '' : 'Nicht alles konnte gelöscht werden. Bitte noch einmal versuchen.');
  }

  protected toggleImport(open: boolean): void {
    this.importOpen.set(open);
    this.takeError.set('');
    if (open && this.service.candidates() === null) this.search();
  }

  protected search(): void {
    if (!this.service.candidatesLoading()) void this.service.findCandidates();
  }

  protected async take(candidate: ImportCandidate): Promise<void> {
    if (this.service.saving()) return;
    this.takeError.set('');
    this.taking.set(candidate);
    const context = this.context();
    const ok = await this.service.importCandidate(candidate);
    this.taking.set(null);
    if (context !== this.context()) return;
    if (ok) this.savedNote.set('Einheit übernommen.');
    else this.takeError.set('Übernehmen hat nicht geklappt. Bitte noch einmal versuchen.');
  }
}

import { ChangeDetectionStrategy, Component, ElementRef, OnInit, computed, effect, inject, signal, untracked, viewChild } from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { ListFilters } from '../../core/shell/list-filters';
import { LayoutService, injectNarrowViewport } from '../../core/shell/layout.service';
import { CoachMotifService } from '../../core/motif/coach-motif.service';
import { ageFromBirthdate, formatDate, todayIso } from '../../core/shared/dates';
import { CONSENT_LABELS, type Player, positionText } from '../../core/player/player';
import { SORT_OPTIONS, SQUAD_STATUSES, type StatusOf, filterPlayers, sortPlayers, statusCounts } from '../../core/player/squad-list';
import { SquadService } from '../../core/player/squad.service';
import { activeAbsenceOn } from '../../core/records/absence';
import { effectiveStatus } from '../../core/records/availability';
import { SquadAbsencesService } from '../../core/records/squad-absences.service';
import { CurrentTeam } from '../../core/team/current-team.service';
import { Button } from '../../ui/button/button';
import { Card } from '../../ui/card/card';
import { Hero } from '../../ui/hero/hero';
import { Icon } from '../../ui/icon/icon';
import { ListRow } from '../../ui/list-row/list-row';
import type { MenuItem } from '../../ui/menu/menu';
import { PageHead } from '../../ui/page-head/page-head';
import { PlayerInitials } from '../../ui/player-initials/player-initials';
import { StatusBar } from '../../ui/status-bar/status-bar';
import { Status, toneForStatus } from '../../ui/status/status';
import { SwipeRow } from '../../ui/swipe-row/swipe-row';
import { PlayerActions } from './player-actions';
import { SquadFilter } from './squad-filter';

/** Kader: am Computer Tabelle, am Handy Zeilen; die Zeile öffnet das Profil, Aktionen per Wischen oder Menü (SCRUM-325). */
@Component({
  selector: 'app-squad',
  imports: [PlayerInitials, RouterLink, Button, Card, Icon, Status, StatusBar, Hero, ListRow, SwipeRow, PlayerActions, SquadFilter, PageHead],
  templateUrl: './squad.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class Squad implements OnInit {
  private readonly team = inject(CurrentTeam);
  protected readonly trainerArea = this.team.trainerArea;
  protected readonly teamName = computed(() => this.team.label() || this.team.name());
  protected readonly squad = inject(SquadService);
  private readonly absences = inject(SquadAbsencesService);
  protected readonly mobile = inject(LayoutService).isMobile;
  private readonly narrow = injectNarrowViewport();
  /** Zeilen statt Tabelle: auf dem Handy und überall, wo die Tabelle nicht neben das Seitenmenü passt (SCRUM-134). */
  protected readonly cards = computed(() => this.mobile() || this.narrow());
  protected readonly motif = inject(CoachMotifService).motif('kader-verfuegbarkeit', { squad: true });

  // Suche/Filter/Sortierung liegen im ListFilters-Dienst und überstehen den Seitenwechsel (SCRUM-310).
  private readonly filters = inject(ListFilters);
  protected readonly query = this.filters.squadQuery;
  protected readonly position = this.filters.squadPosition;
  protected readonly status = this.filters.squadStatus;
  protected readonly sort = this.filters.squadSort;
  protected readonly filterOpen = signal(false);

  protected readonly actions = viewChild(PlayerActions);
  private readonly filterButton = viewChild<unknown, ElementRef<HTMLElement>>('filterButton', { read: ElementRef });

  private readonly today = todayIso();
  /** Wirksamer Status je Spieler: eine heute laufende Abwesenheit überlagert den gespeicherten Status (SCRUM-164). */
  private readonly statuses = computed(() => {
    const byPlayer = this.absences.byPlayer();
    return new Map(this.squad.players().map((player) => [player.id, effectiveStatus(player, byPlayer.get(player.id) ?? [], this.today)]));
  });
  protected readonly statusOf: StatusOf = (player) => this.statuses().get(player.id) ?? player.status;

  protected readonly visible = computed(() =>
    sortPlayers(filterPlayers(this.squad.players(), { query: this.query(), position: this.position(), status: this.status() }, this.statusOf), this.sort(), this.statusOf),
  );
  private readonly counts = computed(() => statusCounts(this.squad.players(), this.statusOf));
  protected readonly fitCount = computed(() => `${this.counts().Fit} / ${this.squad.players().length}`);
  /** Alle vorkommenden Status als Filter; der gewählte bleibt abwählbar, auch wenn ihn inzwischen niemand mehr hat. */
  protected readonly groups = computed(() =>
    SQUAD_STATUSES.filter((status) => this.counts()[status] > 0 || status === this.status()).map((status) => ({ label: status, value: this.counts()[status], tone: toneForStatus(status) })),
  );
  protected readonly filtering = computed(() => this.query().trim() !== '' || this.position() !== 'all' || this.status() !== 'all');
  /** Aktive Filter und eine abweichende Sortierung; jede einzeln entfernbar. */
  protected readonly active = computed(() => [
    ...(this.status() === 'all' ? [] : [{ label: this.status(), clear: () => this.status.set('all') }]),
    ...(this.position() === 'all' ? [] : [{ label: `Position ${this.position()}`, clear: () => this.position.set('all') }]),
    ...(this.sort() === 'number' ? [] : [{ label: `Sortiert: ${SORT_OPTIONS.find((option) => option.key === this.sort())?.label}`, clear: () => this.sort.set('number') }]),
  ]);
  /** Was im Blatt eingestellt ist, für die Zahl am Filter-Symbol. */
  protected readonly inSheet = computed(() => Number(this.position() !== 'all') + Number(this.sort() !== 'number'));

  protected readonly rowActions = computed<ReadonlyMap<string, readonly MenuItem[]>>(() => {
    const actions = this.actions();
    return new Map(actions ? this.visible().map((player) => [player.id, actions.itemsFor(player, this.statusOf(player))]) : []);
  });
  protected readonly noActions: readonly MenuItem[] = [];

  /** Einstieg nach der Registrierung (SCRUM-181): /kader?neu=1 öffnet direkt „Spieler anlegen“, sobald der Kader geladen ist. */
  private readonly openOnLoad = inject(ActivatedRoute).snapshot.queryParamMap.get('neu') === '1';
  private openedOnLoad = false;

  constructor() {
    effect(() => {
      const actions = this.actions();
      if (!this.openOnLoad || this.openedOnLoad || !actions || !this.squad.canEdit()) return;
      this.openedOnLoad = true;
      untracked(() => actions.create());
    });
  }

  ngOnInit(): void {
    this.squad.start();
    this.absences.start();
  }

  protected age(player: Player): string {
    const age = ageFromBirthdate(player.birthdate);
    return age === null ? '–' : String(age);
  }

  protected positionText = positionText;

  protected consentLabel(player: Player): string {
    return CONSENT_LABELS[player.consentStatus];
  }

  /** „bis 01.12.2026“ bei laufender Abwesenheit (oder „Ende offen“) und bei verletzten Spielern mit Datum; `short`: „bis 01.12.“ für die schmale Zeile. */
  protected injuryNote(player: Player, short = false): string {
    const absence = activeAbsenceOn(this.absences.byPlayer().get(player.id) ?? [], this.today);
    if (absence && !absence.to) return 'Ende offen';
    const until = absence ? absence.to : player.status === 'Verletzt' ? player.injuryUntil : '';
    if (!until) return '';
    if (!short) return `bis ${formatDate(until)}`;
    // Kurz: im nächsten Jahr reicht Tag und Monat, bei noch späterem Ende das Jahr; genau steht es im Profil.
    const [year, month, day] = until.split('-');
    const nextYear = `${Number(this.today.slice(0, 4)) + 1}${this.today.slice(4)}`;
    return until < nextYear ? `bis ${day}.${month}.` : `bis ${year}`;
  }

  protected valueOf(event: Event): string {
    return (event.target as HTMLInputElement).value;
  }

  protected remove(filter: { clear: () => void }): void {
    filter.clear();
    // Der Knopf verschwindet mit dem Filter; der Fokus bleibt in der Nähe.
    this.filterButton()?.nativeElement.focus({ preventScroll: true });
  }

  protected resetFilters(): void {
    this.query.set('');
    this.position.set('all');
    this.status.set('all');
  }

  protected retry(): void {
    this.squad.stop();
    this.squad.start();
  }
}

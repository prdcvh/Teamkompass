import { DestroyRef, Injectable, computed, inject, signal } from '@angular/core';
import { AlertsService } from '../alerts/alerts.service';
import { openRatingsMatches } from '../alerts/alert-rules';
import type { TeamEvent } from '../events/event';
import { breakNotice, breakRange, inRange } from '../planning/breaks';
import { BreaksStore } from '../planning/breaks-store';
import { addDays } from '../shared/dates';
import { berlinNow } from '../weather/weather';
import { finishedToday, nextUp, pendingEvents } from './next-up';
import { TeamService } from './team.service';

/**
 * Was gerade ansteht (SCRUM-319), gemeinsam für „Heute“ und „Zu erledigen“: der eine Termin, offene Bewertungen von heute
 * und die Zahl der Aufgaben. Rechnet nichts Neues: Offene Bewertungen zählen wie der Hinweis „Offene Bewertungen“, der
 * selbst erst ab dem Tag danach greift.
 */
@Injectable({ providedIn: 'root' })
export class NextUpService {
  private readonly team = inject(TeamService);
  private readonly alerts = inject(AlertsService);
  private readonly breaks = inject(BreaksStore);

  /** Uhrzeit der Anzeige; {@link follow} hält sie auf die Minute aktuell. */
  readonly now = signal(new Date());
  readonly today = computed(() => berlinNow(this.now()).date);

  /** Heutige Termine mit offenen Bewertungen; `null`, solange die Bewertungen nicht geladen sind. */
  private readonly openToday = computed(() => {
    if (!this.team.ready()) return null;
    const today = this.today();
    const players = this.team.data().map((entry) => ({ ...entry, wellness: null }));
    return openRatingsMatches(players, this.team.events(), addDays(today, 1)).filter(({ event }) => event.date === today);
  });

  readonly pending = computed(() => pendingEvents(this.team.events(), this.now()));
  readonly next = computed(() => nextUp(this.team.events(), this.now(), (event) => this.ratings(event)?.open ?? (this.openToday() ? 0 : null)));

  /** Laufende Pause: Hinweistext und letzter Tag. */
  readonly pause = computed(() => {
    const today = this.today();
    const active = this.breaks.breaks().filter((entry) => inRange(today, breakRange(entry)));
    const end = active.map((entry) => entry.endDate).sort().at(-1);
    return end ? { text: breakNotice(active, today) ?? '', end } : null;
  });
  /** In einer Pause ohne Termin zählt die Pause; der erste Termin danach steht dann nur klein in der Karte. */
  readonly paused = computed(() => {
    const pause = this.pause();
    const next = this.next();
    return !!pause && (!next || (next.phase === 'before' && next.event.date > pause.end));
  });

  /** Heute beendete Termine mit offenen Bewertungen. */
  readonly toRate = computed(() =>
    finishedToday(this.team.events(), this.now()).flatMap((event) => {
      const open = this.ratings(event)?.open ?? 0;
      return open ? [{ event, open }] : [];
    }),
  );

  /** Zahl der Aufgaben: automatische Hinweise und Termine von heute, die noch zu bewerten sind. */
  readonly tasks = computed(() => this.alerts.result().hints.length + this.toRate().length);

  /** Offene Bewertungen eines heutigen Termins und Kadergröße. */
  ratings(event: TeamEvent): { readonly open: number; readonly total: number } | null {
    return this.openToday()?.find((entry) => entry.event.id === event.id) ?? null;
  }

  /** Uhrzeit aktuell halten, solange die Seite offen ist; auch sofort, wenn die App wieder in den Vordergrund kommt. */
  follow(destroy: DestroyRef): void {
    const tick = () => this.now.set(new Date());
    tick();
    const timer = setInterval(tick, 30_000);
    document.addEventListener('visibilitychange', tick);
    destroy.onDestroy(() => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', tick);
    });
  }
}

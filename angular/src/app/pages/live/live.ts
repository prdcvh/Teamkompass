import { ChangeDetectionStrategy, ChangeDetectorRef, Component, ElementRef, OnDestroy, OnInit, afterEveryRender, computed, effect, inject, signal, untracked } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { map } from 'rxjs';
import { HapticsService } from '../../core/device/haptics.service';
import { WakeLockService } from '../../core/device/wake-lock.service';
import { EventsService } from '../../core/events/events.service';
import {
  MAX_CUSTOM_STEP,
  DOUBLE_TAP_MS,
  MIN_CUSTOM_STEP,
  UNDO_VISIBLE_MS,
  type LiveChange,
  type SessionSummary,
  addSessionDelta,
  createTapGuard,
  deviceStorage,
  feedbackText,
  isAway,
  liveRows,
  loadStepPrefs,
  matchesName,
  parseCustomStep,
  pointsLabel,
  popChange,
  pushChange,
  saveStepPrefs,
  sessionSummary,
  signedLabel,
  stepOptions,
  undoLabel,
} from '../../core/live/live';
import { LiveOutboxService } from '../../core/live/live-outbox.service';
import { liveSaveStatus } from '../../core/live/live-outbox';
import { reducedMotion } from '../../core/motion/reduced-motion';
import { SquadService } from '../../core/player/squad.service';
import { RatingsService } from '../../core/ratings/ratings.service';
import { SyncService } from '../../core/shell/sync.service';
import { Button } from '../../ui/button/button';
import { Icon } from '../../ui/icon/icon';

/**
 * Live-Modus (SCRUM-213): Vollbildansicht für das Training. Eine Karte je anwesendem Spieler mit − links und + rechts,
 * zwei nebeneinander, sodass am Handy 14 Spieler ohne Scrollen zu sehen sind (SCRUM-324); jeder Tipp ändert die Trainingspunkte des Spielers um die eingestellte Schrittweite (auch unter 0). Die Reihenfolge ist
 * alphabetisch und hängt nie von den Punkten ab. Nur Trainer (Route), nur Trainings.
 */
@Component({
  selector: 'app-live',
  imports: [Button, Icon, RouterLink],
  templateUrl: './live.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class Live implements OnInit, OnDestroy {
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  protected readonly ratings = inject(RatingsService);
  private readonly squad = inject(SquadService);
  private readonly eventsService = inject(EventsService);
  protected readonly sync = inject(SyncService);
  private readonly wakeLock = inject(WakeLockService);
  private readonly haptics = inject(HapticsService);
  private readonly outbox = inject(LiveOutboxService);
  private readonly host: ElementRef<HTMLElement> = inject(ElementRef);
  private readonly changes = inject(ChangeDetectorRef);

  protected readonly eventId = toSignal(this.route.paramMap.pipe(map((params) => params.get('id') ?? '')), { initialValue: '' });
  private readonly saved = loadStepPrefs(deviceStorage());
  protected readonly step = signal<number>(this.saved.step);
  private readonly custom = signal<number | null>(this.saved.custom);
  protected readonly options = computed(() => stepOptions(this.custom()));
  protected readonly customOpen = signal(false);
  protected readonly customError = signal('');
  protected readonly maxCustom = MAX_CUSTOM_STEP;
  protected readonly minCustom = MIN_CUSTOM_STEP;
  /** Kurzer Hinweis beim Start, wenn die gemerkte Schrittweite nicht 1 ist (kein versehentlich großer Schritt). */
  protected readonly startHint = signal(this.saved.step !== 1);
  private hintTimer: ReturnType<typeof setTimeout> | undefined;
  protected readonly event = this.ratings.event;
  protected readonly isTraining = computed(() => this.event()?.type === 'Training');
  protected readonly ready = computed(() => this.ratings.load() === 'ready' && this.squad.load() === 'ready' && this.eventsService.load() === 'ready');
  protected readonly failed = computed(() => this.ratings.load() === 'error' || this.squad.load() === 'error' || this.eventsService.load() === 'error');
  protected readonly errorText = computed(() => this.ratings.error() || this.squad.error() || this.eventsService.error());

  /** Meldet der Browser eine Verbindung? (Funkloch, SCRUM-216; die Snapshot-Angaben ergänzen das.) */
  private readonly online = signal(typeof navigator === 'undefined' || navigator.onLine !== false);
  private readonly onConnectivity = () => this.online.set(navigator.onLine !== false);
  /** Hinweis oben: „Gespeichert“ / „Offline – wird gespeichert, sobald Netz da ist (n Änderungen warten)“. */
  protected readonly saveStatus = computed(() => {
    const meta = this.ratings.pointsMeta();
    return liveSaveStatus({
      pending: this.outbox.pending().length,
      online: this.online(),
      fromCache: meta.fromCache,
      hasPendingWrites: meta.hasPendingWrites,
      failed: this.sync.state() === 'error',
    });
  });

  /** Namen und Reihenfolge ergeben sich nur aus dem Kader: Punkte und Anwesenheit ändern nichts an der Reihenfolge. */
  private readonly rows = computed(() => liveRows(this.squad.players()));
  protected readonly present = computed(() => this.rows().filter((row) => !isAway(this.ratings.ratingFor(row.id).attendance)));
  protected readonly away = computed(() => this.rows().filter((row) => isAway(this.ratings.ratingFor(row.id).attendance)));

  /*
   * Namenssuche (SCRUM-484): nur, wenn mehr Spieler da sind, als auf den Bildschirm passen. Der Knopf dafür sitzt in der Leiste
   * unten und kostet keine Höhe; gemessen wird deshalb einfach, ob die ungefilterte Liste hinter die Leiste reicht.
   */
  protected readonly searchable = signal(false);
  protected readonly searchOpen = signal(false);
  protected readonly query = signal('');
  /** Angezeigte Karten: die anwesenden Spieler in fester Reihenfolge, bei offener Suche nur die Treffer. */
  protected readonly shown = computed(() => {
    const present = this.present();
    const query = this.query();
    if (!this.searchOpen() || !query.trim()) return present;
    const fullNames = new Map(this.squad.players().map((player) => [player.id, player.name]));
    return present.filter((row) => matchesName(fullNames.get(row.id) ?? row.label, query));
  });
  /** Wann die Liste zuletzt als Ganzes gewechselt hat (Suche auf/zu/geleert). */
  private listChangedAt = -Infinity;
  private scrollBeforeSearch = 0;
  private readonly onResize = () => this.measure();

  constructor() {
    afterEveryRender(() => this.measure());
    effect(() => {
      const id = this.eventId();
      untracked(() => {
        // Anderes Event (Route wiederverwendet): der Rückgängig-Stapel gehört zum alten Event und wird verworfen.
        this.undoStack.set([]);
        this.sessionDeltas.set(new Map());
        this.summary.set(null);
        this.feedback.set(null);
        this.searchOpen.set(false);
        this.query.set('');
        if (id) this.ratings.start(id);
      });
    });
  }

  ngOnInit(): void {
    this.squad.start();
    this.eventsService.start();
    void this.wakeLock.keepAwake();
    window.addEventListener('online', this.onConnectivity);
    window.addEventListener('offline', this.onConnectivity);
    window.addEventListener('resize', this.onResize);
    if (this.startHint()) this.hintTimer = setTimeout(() => this.startHint.set(false), 4000);
  }

  ngOnDestroy(): void {
    this.wakeLock.release();
    window.removeEventListener('online', this.onConnectivity);
    window.removeEventListener('offline', this.onConnectivity);
    window.removeEventListener('resize', this.onResize);
    clearTimeout(this.hintTimer);
    clearTimeout(this.feedbackTimer);
  }

  /** Nicht messen, solange gesucht wird (Liste gefiltert, Tastatur offen) oder das Feld „Andere…“ die Liste verschiebt. */
  private measure(): void {
    if (this.searchOpen() || this.customOpen()) return;
    const list = this.host.nativeElement.querySelector('.players');
    const dock = this.host.nativeElement.querySelector('.dock');
    if (!list || !dock) return;
    const bottom = list.getBoundingClientRect().bottom + window.scrollY;
    this.searchable.set(bottom > window.innerHeight - dock.getBoundingClientRect().height + 0.5);
  }

  protected toggleSearch(): void {
    if (!this.tapGuard('search', Date.now())) return;
    if (this.searchOpen()) this.closeSearch();
    else this.openSearch();
  }

  private openSearch(): void {
    this.listChangedAt = Date.now();
    this.scrollBeforeSearch = window.scrollY;
    this.customOpen.set(false);
    this.query.set('');
    this.searchOpen.set(true);
    // Sofort zeichnen und den Cursor noch im Tipp setzen, sonst öffnet das iPhone die Tastatur nicht.
    this.changes.detectChanges();
    document.documentElement.scrollTop = 0;
    this.searchInput()?.focus({ preventScroll: true });
  }

  /** „Alle anzeigen“: wieder die ganze Liste, an der Stelle von vorher. */
  protected closeSearch(): void {
    this.listChangedAt = Date.now();
    this.searchOpen.set(false);
    this.query.set('');
    this.changes.detectChanges();
    document.documentElement.scrollTop = this.scrollBeforeSearch;
  }

  protected search(value: string): void {
    if (!value.trim()) this.listChangedAt = Date.now(); // z. B. das × im Suchfeld: alle Karten sind wieder da
    this.query.set(value);
  }

  protected hideKeyboard(): void {
    this.searchInput()?.blur();
  }

  private readonly searchInput = () => this.host.nativeElement.querySelector<HTMLInputElement>('.search input');

  /** Gerade ist die ganze Liste gewechselt: Ein nachprellender Tipp träfe die Karte, die jetzt zufällig unter dem Finger liegt. */
  private justRearranged(): boolean {
    const since = Date.now() - this.listChangedAt;
    return since >= 0 && since < DOUBLE_TAP_MS;
  }

  protected points(id: string): number {
    return this.ratings.pointsFor(id);
  }

  /** Änderungen dieses Spielers, die der Server noch nicht bestätigt hat (0 = alles angekommen). */
  protected waiting(id: string): number {
    return this.outbox.pendingFor(this.eventId(), id);
  }

  protected label(points: number): string {
    return pointsLabel(points);
  }

  protected signed(points: number): string {
    return signedLabel(points);
  }

  /** In dieser Sitzung vergebene Punkte je Spieler (alle Tipps, Rücknahmen und Korrekturen); nur im Speicher. */
  private readonly sessionDeltas = signal<ReadonlyMap<string, number>>(new Map());
  /** Zusammenfassung nach „Beenden“ (null = Live-Ansicht). Die Reihenfolge wird beim Öffnen festgelegt und springt beim Korrigieren nicht. */
  protected readonly summary = signal<SessionSummary | null>(null);

  protected sessionDelta(id: string): number {
    return this.sessionDeltas().get(id) ?? 0;
  }

  /** Tipp auf „Beenden“: Zusammenfassung zeigen. Die Punkte sind längst gespeichert, hier geht nichts verloren. */
  protected finish(): void {
    clearTimeout(this.feedbackTimer);
    this.feedback.set(null);
    this.searchOpen.set(false);
    this.query.set('');
    const present = new Set(this.present().map((row) => row.id));
    this.summary.set(sessionSummary(this.rows(), this.sessionDeltas(), present));
  }

  /** „Weiter live“: zurück zu Plus/Minus. */
  protected resume(): void {
    this.summary.set(null);
  }

  /** „Fertig“: Zusammenfassung schließen und zurück zum Training. */
  protected done(): void {
    this.summary.set(null);
    void this.router.navigate(this.eventId() ? ['/events', this.eventId()] : ['/events']);
  }

  /** Punktzahl in der Zusammenfassung direkt korrigieren (wie in der Bewertung: ganze Zahl, auch negativ). */
  protected correct(id: string, input: HTMLInputElement): void {
    const before = this.points(id);
    if (this.ratings.setPoints(id, input.value)) this.sessionDeltas.update((map) => addSessionDelta(map, id, this.points(id) - before));
    input.value = String(this.points(id));
  }

  /** Rückgängig-Stapel dieser Sitzung (nur im Speicher; die Punkte selbst sind längst gespeichert). */
  private readonly undoStack = signal<LiveChange[]>([]);
  private readonly tapGuard = createTapGuard();
  private feedbackTimer: ReturnType<typeof setTimeout> | undefined;
  /** Rückmeldung zum letzten Tipp: `text` wird vorgelesen („Max +2 → 7“), unten steht dazu kurz der Rückgängig-Knopf. */
  protected readonly feedback = signal<{ text: string; direction: 1 | -1; undone: boolean } | null>(null);
  protected readonly undoOffer = computed(() => {
    const change = this.undoStack().at(-1);
    return this.feedback() && change ? { text: undoLabel(change), direction: change.delta < 0 ? -1 : 1 } : null;
  });

  protected add(id: string, direction: 1 | -1): void {
    if (this.justRearranged()) return;
    if (!this.tapGuard(`${id}:${direction}`, Date.now())) return; // Prellen: zählt nur einmal
    const delta = direction * this.step();
    const before = this.points(id);
    if (!this.ratings.addPoints(id, delta)) return;
    const change: LiveChange = { playerId: id, label: this.labelOf(id), delta };
    this.undoStack.update((stack) => pushChange(stack, change));
    this.sessionDeltas.update((map) => addSessionDelta(map, id, delta));
    this.showFeedback(feedbackText(change, before + delta), direction);
    this.hideKeyboard(); // die Leiste mit „Rückgängig“ wird sichtbar; die Treffer bleiben stehen
    this.highlight(id, direction);
  }

  /** Nimmt die letzte Änderung zurück (wiederholt: Schritt für Schritt weiter zurück). */
  protected undo(): void {
    if (this.justRearranged()) return;
    if (!this.tapGuard('undo', Date.now())) return;
    const { change, rest } = popChange(this.undoStack());
    if (!change) return;
    const before = this.points(change.playerId);
    if (!this.ratings.addPoints(change.playerId, -change.delta)) return;
    this.undoStack.set(rest);
    this.sessionDeltas.update((map) => addSessionDelta(map, change.playerId, -change.delta));
    const direction = change.delta < 0 ? 1 : -1;
    this.showFeedback(`Zurückgenommen: ${feedbackText(change, before - change.delta)}`, direction, true);
    this.highlight(change.playerId, direction);
  }

  private labelOf(id: string): string {
    return this.rows().find((row) => row.id === id)?.label ?? '';
  }

  private showFeedback(text: string, direction: 1 | -1, undone = false): void {
    this.feedback.set({ text, direction, undone });
    clearTimeout(this.feedbackTimer);
    this.feedbackTimer = setTimeout(() => this.feedback.set(null), UNDO_VISIBLE_MS);
    this.haptics.play('tap');
  }

  /**
   * Die Karte blinkt in der Farbe der Richtung auf und die Zahl springt (Web Animations, im selben Bild wie die Vibration).
   * Bei „weniger Bewegung“ bleibt nur das Aufblinken: Farbe ja, Springen nein.
   */
  private highlight(id: string, direction: 1 | -1): void {
    const card = [...this.host.nativeElement.querySelectorAll<HTMLElement>('li.player')].find((item) => item.dataset['id'] === id);
    if (!card?.animate) return;
    card.animate([{ backgroundColor: `var(--live-flash-${direction > 0 ? 'up' : 'down'})` }, { backgroundColor: 'var(--tk-surface)' }], { duration: 600, easing: 'ease-out' });
    if (!reducedMotion()) card.querySelector('.score')?.animate([{ transform: 'scale(1.6)' }, { transform: 'scale(1)' }], { duration: 300, easing: 'ease-out' });
  }

  protected chooseStep(step: number): void {
    this.step.set(step);
    this.startHint.set(false);
    this.customOpen.set(false);
    this.customError.set('');
    this.persist();
  }

  protected toggleCustom(): void {
    this.customOpen.update((open) => !open);
    this.customError.set('');
  }

  protected applyCustom(input: HTMLInputElement): void {
    const value = parseCustomStep(input.value);
    if (value === null) {
      this.customError.set(`Bitte eine ganze Zahl von ${MIN_CUSTOM_STEP} bis ${MAX_CUSTOM_STEP} eingeben.`);
      return;
    }
    this.custom.set(value);
    input.value = '';
    this.chooseStep(value);
  }

  private persist(): void {
    saveStepPrefs(deviceStorage(), { step: this.step(), custom: this.custom() });
  }

  protected retry(): void {
    this.ratings.stop();
    this.ratings.start(this.eventId());
    if (this.squad.load() === 'error') {
      this.squad.stop();
      this.squad.start();
    }
    if (this.eventsService.load() === 'error') {
      this.eventsService.stop();
      this.eventsService.start();
    }
  }
}

import { ChangeDetectionStrategy, Component, ElementRef, effect, inject, viewChild } from '@angular/core';
import { RouterOutlet } from '@angular/router';
import { AuthService } from './core/auth/auth.service';
import { AppUpdateService } from './core/device/app-update.service';
import { InstallHintService } from './core/device/install-hint.service';
import { PageLoadService } from './core/device/page-load.service';
import { PressFeedback } from './core/device/press-feedback.service';
import { SplashService } from './core/device/splash.service';
import { TextSizeService } from './core/device/text-size.service';
import { ThemeService } from './core/device/theme.service';
import { LiveOutboxService } from './core/live/live-outbox.service';
import { Button } from './ui/button/button';
import { Toast } from './ui/toast/toast';

@Component({
  selector: 'app-root',
  imports: [RouterOutlet, Button, Toast],
  templateUrl: './app.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class App {
  protected readonly auth = inject(AuthService);
  protected readonly update = inject(AppUpdateService);
  // Vor der ersten Navigation erzeugt, damit auch ein Fehlschlag beim Öffnen der App gemeldet wird.
  protected readonly pageLoad = inject(PageLoadService);
  // Früh erzeugen, damit `beforeinstallprompt` nicht verpasst wird.
  private readonly installHint = inject(InstallHintService);
  // Früh erzeugen: schickt beim Öffnen der App noch offene Live-Punkte erneut (Funkloch, SCRUM-216).
  private readonly liveOutbox = inject(LiveOutboxService);
  private readonly splash = inject(SplashService);
  // Vor der ersten Seite: große Schrift des Geräts erkennen (SCRUM-313).
  private readonly textSize = inject(TextSizeService);
  // Vor der ersten Seite: gewähltes Design anwenden, auch wo keine Seite einen Schalter dafür hat (SCRUM-572).
  private readonly theme = inject(ThemeService);
  // Gedrückter Zustand für alle Knöpfe, Zeilen und Tabs (SCRUM-315).
  private readonly press = inject(PressFeedback);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  private readonly notice = viewChild<ElementRef<HTMLElement>>('notice');

  constructor() {
    // Start-Animation (SCRUM-283) ausblenden, sobald der Anmeldezustand feststeht (auch bei „nicht erreichbar“,
    // dann zeigt die App ihre Fehlermeldung).
    effect(() => {
      if (this.auth.status() !== 'loading') this.splash.markReady();
    });
    // Höhe des Versionshinweises (bei großer Schrift mehrere Zeilen) an das CSS geben: „+“-Knopf und Seitenende rücken genau
    // so weit nach oben, dass er nichts überdeckt (app.css, SCRUM-317).
    effect((onCleanup) => {
      const notice = this.notice()?.nativeElement;
      if (!notice || typeof ResizeObserver !== 'function') return;
      const size = new ResizeObserver(() => this.host.style.setProperty('--tk-notice-height', `${notice.offsetHeight}px`));
      size.observe(notice);
      onCleanup(() => size.disconnect());
    });
  }
}

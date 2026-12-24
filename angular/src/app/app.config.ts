import { ApplicationConfig, inject, isDevMode, provideAppInitializer, provideBrowserGlobalErrorListeners } from '@angular/core';
import { provideRouter, withInMemoryScrolling, withViewTransitions } from '@angular/router';
import { provideServiceWorker } from '@angular/service-worker';

import { AuthService } from './core/auth/auth.service';
import { PageTransitions } from './core/motion/page-transitions.service';
import { OpenMeteoProvider, WeatherProvider } from './core/weather/weather-provider';
import { routes } from './app.routes';

/** Neue Seite beginnt oben, „Zurück“ springt zur alten Stelle, Sprungmarken (#fragment) werden angesprungen (SCRUM-310). */
export const routerScrolling = withInMemoryScrolling({ scrollPositionRestoration: 'enabled', anchorScrolling: 'enabled' });

/** Seitenwechsel mit Bewegung (SCRUM-315); beim Öffnen der App keine. */
export const routerMotion = withViewTransitions({ skipInitialTransition: true, onViewTransitionCreated: (info) => inject(PageTransitions).start(info) });

export const appConfig: ApplicationConfig = {
  providers: [
    provideBrowserGlobalErrorListeners(),
    provideRouter(routes, routerScrolling, routerMotion),
    // Wetteranbieter austauschbar (SCRUM-96); Open-Meteo braucht die CSP-Freigabe im Hosting-Target u14.
    { provide: WeatherProvider, useClass: OpenMeteoProvider },
    // Anmeldeprüfung beim Start anstoßen, ohne den Start der App darauf warten zu lassen.
    provideAppInitializer(() => inject(AuthService).start()),
    // Offline-Start und „App installieren“ wie in der bisherigen App (SCRUM-76); nur im Produktions-Build.
    provideServiceWorker('ngsw-worker.js', {
      enabled: !isDevMode(),
      registrationStrategy: 'registerWhenStable:30000',
    }),
  ]
};

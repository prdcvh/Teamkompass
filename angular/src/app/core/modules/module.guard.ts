import { inject } from '@angular/core';
import { type CanActivateFn, Router } from '@angular/router';
import { AuthService } from '../auth/auth.service';
import { APP_MODULES, CUSTOMIZE_PATH, MODULE_PARAM, type ModuleId } from './app-modules';
import { AppModulesService } from './app-modules.service';

/**
 * Vor dem ersten Anzeigen der App auf die Modulauswahl warten (SCRUM-479), damit kein Menüpunkt kurz erscheint und
 * wieder verschwindet. Lässt immer durch und wartet nur begrenzt; für andere Rollen gibt es nichts zu warten.
 */
export const modulesReadyGuard: CanActivateFn = async () => {
  const auth = inject(AuthService);
  const modules = inject(AppModulesService);
  await auth.whenResolved();
  await modules.whenReady();
  return true;
};

/** Direkter Aufruf eines ausgeblendeten Moduls (Lesezeichen, alter Link): zur Anpassung, dort lässt es sich wieder einblenden. */
export const moduleGuard = (id: ModuleId): CanActivateFn => async () => {
  const modules = inject(AppModulesService);
  const router = inject(Router);
  await modules.whenReady();
  if (modules.isVisible(id)) return true;
  const path = APP_MODULES.find((module) => module.id === id)?.path ?? '';
  return router.createUrlTree([CUSTOMIZE_PATH], { queryParams: { [MODULE_PARAM]: path.slice(1) } });
};

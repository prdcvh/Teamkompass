import { inject } from '@angular/core';
import { type CanActivateChildFn, type CanActivateFn, Router } from '@angular/router';
import { CurrentTeam } from '../team/current-team.service';
import { AuthService } from './auth.service';
import { INVITE_PARAM, inviteCodeFromParam } from './invite-link';
import { homeFor, isMember } from './role';
import { SessionService } from './session.service';
import { MEMBER_ANCHORS } from '../shell/navigation';

/** Vereinsübersicht – das Einzige, was ein Vereinsadmin ohne eigenes Team sieht (SCRUM-289). */
export const CLUB_HOME = '/verein';

/**
 * Seiten nur für Angemeldete. Wartet, bis der Anmeldezustand feststeht – vorher wird nichts gezeigt.
 * Ein Einladungslink der bisherigen App (`/?invite=<code>`) behält beim Weiterleiten seinen Code (SCRUM-169).
 * Vereinsadmin ohne Team (SCRUM-289): nur `/verein` und `/verein/<team>`, alles andere führt dorthin.
 */
export const authGuard: CanActivateFn = async (route, state) => {
  // inject() nur vor dem ersten await: danach gibt es keinen Injection-Kontext mehr.
  const auth = inject(AuthService);
  const router = inject(Router);
  const invite = inviteCodeFromParam(route?.queryParamMap?.get(INVITE_PARAM));
  await auth.whenResolved();
  if (auth.status() === 'chooseTeam') {
    return router.createUrlTree(['/team-waehlen'], invite ? { queryParams: { [INVITE_PARAM]: invite } } : {});
  }
  if (auth.status() === 'ready') return true;
  if (auth.status() === 'clubAdmin') return isClubUrl(state?.url) || router.createUrlTree([CLUB_HOME]);
  return router.createUrlTree(['/anmelden'], invite ? { queryParams: { [INVITE_PARAM]: invite } } : {});
};

/** Anmeldeseite: wer schon angemeldet ist, wird weitergeleitet. */
export const guestGuard: CanActivateFn = async () => {
  const auth = inject(AuthService);
  const router = inject(Router);
  const session = inject(SessionService);
  await auth.whenResolved();
  if (auth.status() === 'chooseTeam') return router.createUrlTree(['/team-waehlen']);
  if (auth.status() === 'clubAdmin') return router.createUrlTree([CLUB_HOME]);
  return auth.status() === 'ready' ? router.createUrlTree([homeFor(session.role())]) : true;
};

/**
 * Registrierung/Code einlösen (SCRUM-290): auch für schon Angemeldete offen – sie lösen den Code mit ihrem Konto ein,
 * statt vom Einladungslink weggeschickt zu werden.
 */
export const registerGuard: CanActivateFn = async () => {
  await inject(AuthService).whenResolved();
  return true;
};

/** Teamauswahl (SCRUM-181): nach der Anmeldung mit mehreren Teams oder später zum Wechseln. */
export const teamChoiceGuard: CanActivateFn = async () => {
  const auth = inject(AuthService);
  const router = inject(Router);
  const team = inject(CurrentTeam);
  await auth.whenResolved();
  if (auth.status() === 'chooseTeam') return true;
  if (auth.status() === 'clubAdmin') return router.createUrlTree([CLUB_HOME]);
  if (auth.status() !== 'ready') return router.createUrlTree(['/anmelden']);
  return team.choices().length > 1 ? true : router.createUrlTree(['/']);
};

/** Trainer-Bereiche. Spieler, Eltern und Medizin gehen zu ihrer einen Ansicht. */
export const trainerGuard: CanActivateChildFn = () => {
  const session = inject(SessionService);
  if (inject(AuthService).status() === 'clubAdmin') return inject(Router).createUrlTree([CLUB_HOME]);
  return session.role() === 'trainer' ? true : inject(Router).createUrlTree(['/ansicht']);
};

/**
 * Die Ansicht für Spieler, Eltern und Medizin. Der Trainer hat sie nicht (kein verknüpftes Profil) und geht zu
 * seiner Übersicht. Welche Daten jemand sieht, entscheiden zusätzlich die Firestore-Regeln.
 */
export const memberViewGuard: CanActivateFn = () => {
  const role = inject(SessionService).role();
  if (inject(AuthService).status() === 'clubAdmin') return inject(Router).createUrlTree([CLUB_HOME]);
  return role === null || role === 'trainer' ? inject(Router).createUrlTree(['/start']) : true;
};

/**
 * Die Bereiche von Spielern und Eltern unter `/ansicht` (SCRUM-328). Medizin und Scouts haben nur die eine Seite
 * `/ansicht` und landen dort. Trainer und Vereinsadmins hat schon {@link memberViewGuard} weitergeschickt.
 */
export const memberTabGuard: CanActivateFn = () =>
  isMember(inject(SessionService).role()) ? true : inject(Router).createUrlTree(['/ansicht'], { queryParamsHandling: 'preserve' });

/** `/ansicht`: Sprungmarken der früheren langen Seite (SCRUM-403) führen in den Tab, in dem ihr Inhalt jetzt steht. */
export const memberAnchorGuard: CanActivateFn = (route) => {
  const target = MEMBER_ANCHORS[route.fragment ?? ''];
  return target && isMember(inject(SessionService).role()) ? inject(Router).createUrlTree([target], { queryParams: route.queryParams }) : true;
};

function isClubUrl(url: string | undefined): boolean {
  const path = (url ?? '').split(/[?#]/)[0];
  return path === CLUB_HOME || path.startsWith(`${CLUB_HOME}/`);
}

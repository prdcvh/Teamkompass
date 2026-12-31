import { Routes } from '@angular/router';
import { authGuard, guestGuard, registerGuard, memberAnchorGuard, memberTabGuard, memberViewGuard, teamChoiceGuard, trainerGuard } from './core/auth/auth.guard';
import { moduleGuard, modulesReadyGuard } from './core/modules/module.guard';
import { Shell } from './shell/shell';

export const routes: Routes = [
  {
    path: 'styleguide',
    loadComponent: () => import('./pages/styleguide/styleguide').then((m) => m.Styleguide),
  },
  {
    path: 'anmelden',
    canActivate: [guestGuard],
    loadComponent: () => import('./pages/login/login').then((m) => m.Login),
  },
  {
    // Registrierung nur mit Einladungscode (SCRUM-181).
    path: 'registrieren',
    canActivate: [registerGuard],
    loadComponent: () => import('./pages/register/register').then((m) => m.Register),
  },
  {
    // Mehrere Teams: Auswahl nach der Anmeldung und „Team wechseln“ (SCRUM-181).
    path: 'team-waehlen',
    canActivate: [teamChoiceGuard],
    loadComponent: () => import('./pages/team-choice/team-choice').then((m) => m.TeamChoice),
  },
  {
    path: 'abmelden',
    loadComponent: () => import('./pages/sign-out/sign-out').then((m) => m.SignOut),
  },
  {
    // Live-Modus (SCRUM-213): Vollbild ohne Shell (kein Menü, keine Kopfzeile), nur für Trainer.
    // Bewusst mit eigenem Pfad statt `path: ''`: eine leere Elternroute passt auch auf „/“ (ohne Kind) und hat
    // dort die Shell-Route verdeckt – nach der Anmeldung blieb die Seite leer (SCRUM-224). Reihenfolge der Guards
    // wie zuvor: erst Anmeldung (canActivate), dann Trainer-Rolle (canActivateChild).
    path: 'events/:id/live',
    canActivate: [authGuard],
    canActivateChild: [trainerGuard],
    children: [{ path: '', loadComponent: () => import('./pages/live/live').then((m) => m.Live) }],
  },
  {
    path: '',
    component: Shell,
    canActivate: [authGuard, modulesReadyGuard],
    children: [
      // Die eine Ansicht für Spieler, Eltern, Medizin und Scouts (Figma 01c/01d); der Trainer wird zur Übersicht geschickt.
      // Die Unterseiten sind die Tabs von Spielern und Eltern (SCRUM-328). Sie haben keine eigene Komponente: `MemberView`
      // bleibt beim Tab-Wechsel stehen, damit angefangene Eingaben und laufende Abos erhalten bleiben.
      {
        path: 'ansicht',
        canActivate: [memberViewGuard],
        loadComponent: () => import('./pages/member-view/member-view').then((m) => m.MemberView),
        children: [
          { path: '', pathMatch: 'full', canActivate: [memberAnchorGuard], children: [] },
          { path: 'termine', canActivate: [memberTabGuard], children: [] },
          { path: 'wissen', canActivate: [memberTabGuard], children: [] },
          { path: 'rangliste', canActivate: [memberTabGuard], children: [] },
          { path: 'ich', canActivate: [memberTabGuard], children: [] },
          // Geräte-Einstellungen von Spielern und Eltern (SCRUM-572). Die Trainerseite `/einstellungen` bleibt gesperrt.
          { path: 'ich/einstellungen', canActivate: [memberTabGuard], children: [] },
        ],
      },
      // Vereinsübersicht (SCRUM-183): für Vereinsadmins unabhängig von der Rolle im geöffneten Team; was sie sehen,
      // entscheiden die Regeln (nur Teams des eigenen Vereins, nur lesen, keine Gesundheitsdaten).
      { path: 'verein', loadComponent: () => import('./pages/club/club').then((m) => m.Club) },
      { path: 'verein/:teamId', loadComponent: () => import('./pages/club/club').then((m) => m.Club) },
      {
        path: '',
        canActivateChild: [trainerGuard],
        children: [
          { path: '', pathMatch: 'full', redirectTo: 'start' },
          { path: 'start', loadComponent: () => import('./pages/home/home').then((m) => m.Home) },
          { path: 'aufgaben', loadComponent: () => import('./pages/tasks/tasks').then((m) => m.Tasks) },
          { path: 'willkommen', loadComponent: () => import('./pages/welcome/welcome').then((m) => m.Welcome) },
          { path: 'kader', loadComponent: () => import('./pages/squad/squad').then((m) => m.Squad) },
          { path: 'events', loadComponent: () => import('./pages/events/events').then((m) => m.Events) },
          { path: 'events/:id', loadComponent: () => import('./pages/event-rating/event-rating').then((m) => m.EventRating) },
          { path: 'planung', loadComponent: () => import('./pages/planning/planning').then((m) => m.Planning) },
          { path: 'wissen', canActivate: [moduleGuard('knowledge')], loadComponent: () => import('./pages/knowledge/knowledge').then((m) => m.Knowledge) },
          { path: 'messplan', loadComponent: () => import('./pages/measurement-plan/measurement-plan').then((m) => m.MeasurementPlan) },
          { path: 'feldtests', canActivate: [moduleGuard('fieldTests')], loadComponent: () => import('./pages/field-tests/field-tests').then((m) => m.FieldTests) },
          { path: 'profile', loadComponent: () => import('./pages/profile/profile').then((m) => m.Profile) },
          { path: 'profile/:id', loadComponent: () => import('./pages/profile/profile').then((m) => m.Profile) },
          { path: 'teamanalyse', canActivate: [moduleGuard('teamAnalysis')], loadComponent: () => import('./pages/team-analysis/team-analysis').then((m) => m.TeamAnalysis) },
          { path: 'gegneranalyse', canActivate: [moduleGuard('opponents')], loadComponent: () => import('./pages/opponents/opponents').then((m) => m.Opponents) },
          { path: 'aufstellung', loadComponent: () => import('./pages/lineup/lineup').then((m) => m.Lineup) },
          { path: 'mehr', loadComponent: () => import('./pages/more/more').then((m) => m.More) },
          { path: 'suche', loadComponent: () => import('./pages/search/search').then((m) => m.Search) },
          { path: 'zugaenge', loadComponent: () => import('./pages/access/access').then((m) => m.Access) },
          { path: 'trainer-konto', loadComponent: () => import('./pages/staff-account/staff-account').then((m) => m.StaffAccount), data: { role: 'trainer' } },
          { path: 'scout-zugang', loadComponent: () => import('./pages/staff-account/staff-account').then((m) => m.StaffAccount), data: { role: 'scout' } },
          { path: 'medizin-zugang', loadComponent: () => import('./pages/staff-account/staff-account').then((m) => m.StaffAccount), data: { role: 'physio' } },
          { path: 'export', loadComponent: () => import('./pages/export/export').then((m) => m.Export) },
          { path: 'anpassung', loadComponent: () => import('./pages/customize/customize').then((m) => m.Customize) },
          { path: 'einstellungen', loadComponent: () => import('./pages/settings/settings').then((m) => m.Settings) },
        ],
      },
    ],
  },
  { path: '**', redirectTo: '' },
];

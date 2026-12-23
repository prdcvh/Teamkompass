import type { Role } from './role';

/** Verständliche Meldungen zu Firebase-Fehlercodes (was ist passiert, was kannst du tun – SCRUM-339). */
export function authErrorMessage(code: string | undefined, role?: Role | null): string {
  const value = code ?? '';
  if (value.includes('email-already-in-use') || value.includes('credential-already-in-use')) {
    return 'Diese E-Mail-Adresse wird schon verwendet. Bitte melde dich damit an oder nimm eine andere.';
  }
  if (value.includes('provider-already-linked')) return 'Dieser Zugang ist schon mit einer E-Mail-Adresse verbunden.';
  if (value.includes('requires-recent-login')) return 'Bitte melde dich neu an und versuche es dann erneut.';
  // Ob es zur E-Mail ein Konto gibt, wird nicht verraten (SCRUM-114: keine Konto-Erkennung über die Anmeldung).
  if (value.includes('wrong-password') || value.includes('invalid-credential') || value.includes('user-not-found')) {
    return 'E-Mail oder Passwort ist falsch. Bitte prüfe beides und versuche es erneut.';
  }
  if (value.includes('invalid-email')) return 'Bitte eine gültige E-Mail-Adresse eingeben.';
  if (value.includes('weak-password')) return 'Das Passwort muss mindestens 12 Zeichen haben.';
  if (value.includes('too-many-requests')) {
    return 'Zu viele Versuche. Bitte kurz warten und dann erneut versuchen.';
  }
  if (value.includes('network-request-failed')) {
    return 'Keine Verbindung. Bitte Internet prüfen und erneut versuchen.';
  }
  if (value.includes('operation-not-allowed')) {
    return 'Diese Art der Anmeldung ist noch nicht eingeschaltet. Bitte nutze eine andere oder frag deinen Trainer.';
  }
  if (value.includes('event-kept')) {
    return 'Jemand hat inzwischen „Termin behalten“ gewählt. Der Termin bleibt bestehen; schon gelöschte Bewertungen fehlen.';
  }
  if (value.includes('permission-denied') || value.includes('insufficient-permissions')) {
    // Der Trainer (Admin) bekommt zusätzlich den Fehlercode zum Weitergeben, alle anderen nicht (SCRUM-235, SCRUM-339).
    return role === 'trainer'
      ? 'Zugriff verweigert. Bitte lade die Seite neu. Hilft das nicht, sind die Zugriffsrechte der App noch nicht aktuell (Fehlercode: permission-denied).'
      : 'Du hast gerade keinen Zugriff auf diese Daten. Bitte melde dich bei deinem Trainer.';
  }
  return `Etwas ist schiefgelaufen${value ? ` (Code: ${value})` : ''}. Bitte erneut versuchen.`;
}

export function errorCode(error: unknown): string {
  return typeof error === 'object' && error !== null && 'code' in error ? String((error as { code: unknown }).code) : '';
}

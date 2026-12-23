/**
 * Name eines Kontos für Vermerke „von … am …“: E-Mail vor dem „@“. Genau das verlangen die Regeln (firestore.rules:
 * Wachstums-Prüfungen SCRUM-397, Einordnung der Wachstumsspitze SCRUM-388), damit niemand unter fremdem Namen schreibt.
 */
export function accountName(email: string | null): string {
  return (email?.split('@')[0] || 'Trainer').slice(0, 80);
}

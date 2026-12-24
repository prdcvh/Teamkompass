import { type RsvpResponse, rsvpReason } from '../../core/rsvp/rsvp';
import type { Tone } from '../../ui/chip/chip';

/** Schild „Zugesagt“, „Abgesagt (Eltern): Grund“ oder „Offen“ je Spieler; null, solange keine Rückmeldungen geladen sind. */
export function rsvpBadge(responses: ReadonlyMap<string, RsvpResponse> | null | undefined, playerId: string): { readonly label: string; readonly tone: Tone } | null {
  if (!responses) return null;
  const response = responses.get(playerId);
  if (!response) return { label: 'Offen', tone: 'neutral' };
  const by = response.by === 'parent' ? ' (Eltern)' : '';
  if (response.status === 'yes') return { label: `Zugesagt${by}`, tone: 'green' };
  const reason = rsvpReason(response.reason);
  return { label: `Abgesagt${by}${reason ? `: ${reason}` : ''}`, tone: 'red' };
}

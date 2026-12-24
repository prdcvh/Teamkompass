import type { AlertHint } from './alert-rules';

/** Wohin ein Hinweis den Trainer führt: direkt zum Spielerprofil bzw. zum Termin. */
export interface HintTarget {
  readonly link: string | null;
  readonly fragment: string | undefined;
}

export function hintTarget(hint: Pick<AlertHint, 'ruleId' | 'playerId' | 'eventId'>): HintTarget {
  const link = hint.playerId ? `/profile/${hint.playerId}` : hint.eventId ? `/events/${hint.eventId}` : null;
  return { link, fragment: hint.ruleId === 'consentRevoked' ? 'einwilligung' : undefined };
}

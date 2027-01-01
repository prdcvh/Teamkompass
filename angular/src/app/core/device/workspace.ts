/**
 * Aktivitätsverlauf, der nur auf diesem Gerät liegt. Gleicher Speicherschlüssel wie die bisherige App (Alt-App
 * next-level.js). Ältere Einträge enthalten noch `retentionDays` (Aufbewahrungsdauer, entfernt mit SCRUM-573, weil sie nie
 * ausgewertet wurde); der Wert wird beim Lesen ignoriert und fällt beim nächsten Speichern weg.
 */
export const WORKSPACE_KEY = 'teamkompass-workspace-v1';
export const MAX_ACTIVITIES = 100;

export interface Activity {
  readonly id: string;
  /** ISO-Zeitpunkt. */
  readonly at: string;
  readonly action: string;
}

export interface Workspace {
  readonly activity: readonly Activity[];
}

export const DEFAULT_WORKSPACE: Workspace = { activity: [] };

/** Liest den gespeicherten Verlauf; fehlerhafte oder fremde Werte ergeben einen leeren Verlauf. */
export function parseWorkspace(raw: string | null): Workspace {
  if (!raw) return DEFAULT_WORKSPACE;
  try {
    const data: unknown = JSON.parse(raw);
    if (typeof data !== 'object' || data === null) return DEFAULT_WORKSPACE;
    const record = data as Record<string, unknown>;
    const activity = Array.isArray(record['activity'])
      ? record['activity']
          .filter((item): item is Record<string, unknown> => typeof item === 'object' && item !== null)
          .filter((item) => typeof item['action'] === 'string' && typeof item['at'] === 'string')
          .map((item) => ({ id: typeof item['id'] === 'string' ? item['id'] : String(item['at']), at: String(item['at']), action: String(item['action']) }))
          .slice(0, MAX_ACTIVITIES)
      : [];
    return { activity };
  } catch {
    return DEFAULT_WORKSPACE;
  }
}

/** Neuester Eintrag zuerst; der Verlauf behält höchstens `MAX_ACTIVITIES` Einträge. */
export function withActivity(workspace: Workspace, action: string, at: Date, id: string): Workspace {
  return { ...workspace, activity: [{ id, at: at.toISOString(), action }, ...workspace.activity].slice(0, MAX_ACTIVITIES) };
}

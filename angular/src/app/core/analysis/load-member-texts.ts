/**
 * Belastungseinordnung für Spieler und Eltern (SCRUM-554): je Hinweis ein Satz und eine Handlung, die sie selbst tun
 * können. Kurz und in einfachem Deutsch (ab etwa 12 Jahren), ohne Zahlen, Fachbegriffe und Diagnose. Der Trainer bekommt
 * zu denselben Hinweisen `PLAIN_SIGNALS` (load-explanation.ts); ausgewählt wird für alle gleich (load-guidance.ts).
 */
import type { LoadComparisonKey } from './load-explanation';
import type { LoadSignal, LoadSignalKey, LoadStatusKey } from './load-status';

/** Wen die Texte ansprechen. */
export type LoadAudience = 'trainer' | 'player' | 'parent';
export type MemberAudience = Exclude<LoadAudience, 'trainer'>;

/** Text für Spieler und derselbe Text für Eltern. */
type ByMember = Readonly<Record<MemberAudience, string>>;

interface MemberSignal {
  readonly text: ByMember;
  readonly step: ByMember;
  /** Handlung bei „Belastung überprüfen“, wenn sie dann deutlicher sein muss als bei „Genauer hinschauen“. */
  readonly review?: ByMember;
}

const TALK: ByMember = {
  player: 'Sprich vor der nächsten harten Einheit mit deinem Trainer über Belastung und Erholung.',
  parent: 'Sprecht vor der nächsten harten Einheit mit dem Trainer über Belastung und Erholung.',
};
const GRADUAL: ByMember = {
  player: 'Schrittweise wieder einsteigen: Mach nicht gleich alles mit voller Kraft.',
  parent: 'Schrittweise wieder einsteigen: Dein Kind muss nicht gleich alles mit voller Kraft machen.',
};
const NO_STEP: ByMember = { player: '', parent: '' };

export const MEMBER_SIGNALS: Readonly<Record<LoadSignalKey, MemberSignal>> = {
  spike: {
    text: { player: 'Zuletzt deutlich mehr Belastung als für dich gewohnt.', parent: 'Zuletzt deutlich mehr Belastung als für dein Kind gewohnt.' },
    step: {
      player: 'Sprich vor der nächsten harten Einheit mit deinem Trainer über Umfang und Erholung.',
      parent: 'Sprecht vor der nächsten harten Einheit mit dem Trainer über Umfang und Erholung.',
    },
  },
  'hard-sessions': {
    text: { player: 'Du hattest zwei sehr anstrengende Einheiten kurz hintereinander.', parent: 'Dein Kind hatte zwei sehr anstrengende Einheiten kurz hintereinander.' },
    step: {
      player: 'Erhol dich gut und sag deinem Trainer vor der nächsten harten Einheit, wie du dich fühlst.',
      parent: 'Achte auf genug Erholung. Dein Kind sagt dem Trainer vor der nächsten harten Einheit, wie es sich fühlt.',
    },
    review: TALK,
  },
  recovery: {
    text: {
      player: 'Du fühlst dich gerade schlechter als sonst (Schlaf, Müdigkeit, Muskelkater oder Stress).',
      parent: 'Dein Kind fühlt sich gerade schlechter als sonst (Schlaf, Müdigkeit, Muskelkater oder Stress).',
    },
    step: { player: 'Erzähl deinem Trainer vor der nächsten Einheit, wie es dir geht.', parent: 'Erzählt dem Trainer vor der nächsten Einheit, wie es deinem Kind geht.' },
    review: TALK,
  },
  // Schmerzen stehen als gemeldete Beschwerde immer zuerst (COMPLAINT_STEP); hier nur der Vollständigkeit halber.
  pain: {
    text: { player: 'Du hast Schmerzen angegeben.', parent: 'Für dein Kind sind Schmerzen angegeben.' },
    step: { player: 'Sag deinem Trainerteam vor der nächsten Einheit direkt Bescheid.', parent: 'Sagt dem Trainerteam vor der nächsten Einheit direkt Bescheid.' },
  },
  growth: {
    text: { player: 'Du wächst gerade schnell.', parent: 'Dein Kind wächst gerade schnell.' },
    step: {
      player: 'Achte auf Knie, Ferse und Rücken. Sag deinem Trainerteam, wenn dort etwas wehtut.',
      parent: 'Achtet auf Knie, Ferse und Rücken. Sagt dem Trainerteam, wenn dort etwas wehtut.',
    },
  },
  'injury-return': {
    text: { player: 'Du bist nach einer Verletzung erst seit Kurzem wieder dabei.', parent: 'Dein Kind ist nach einer Verletzung erst seit Kurzem wieder dabei.' },
    step: {
      player: 'Steig so wieder ein, wie es abgesprochen ist. Sag sofort Bescheid, wenn du etwas spürst. Was Arzt oder Physio gesagt haben, gilt weiter.',
      parent: 'Wieder so einsteigen, wie es abgesprochen ist. Sagt sofort Bescheid, wenn etwas zu spüren ist. Was Arzt oder Physio gesagt haben, gilt weiter.',
    },
  },
  reentry: {
    text: { player: 'Nach einer Pause steigt deine Belastung wieder an. Das ist normal.', parent: 'Nach einer Pause steigt die Belastung wieder an. Das ist normal.' },
    step: GRADUAL,
  },
  habituated: {
    text: { player: 'Zuletzt viel Belastung, aber so viel hattest du schon öfter.', parent: 'Zuletzt viel Belastung, aber so viel hatte dein Kind schon öfter.' },
    step: NO_STEP,
  },
  'measurement-check': {
    text: { player: 'Eine Größenmessung wird noch einmal geprüft.', parent: 'Eine Größenmessung wird noch einmal geprüft.' },
    step: NO_STEP,
  },
  'after-absence': {
    text: { player: 'Du bist nach einer Abwesenheit erst seit Kurzem wieder dabei.', parent: 'Dein Kind ist nach einer Abwesenheit erst seit Kurzem wieder dabei.' },
    step: GRADUAL,
  },
  'duplicate-entry': {
    text: { player: 'Vielleicht ist ein Termin doppelt eingetragen. Das prüft dein Trainerteam.', parent: 'Vielleicht ist ein Termin doppelt eingetragen. Das prüft das Trainerteam.' },
    step: NO_STEP,
  },
};

export function memberSignalText(signal: LoadSignal, audience: MemberAudience): string {
  const text = MEMBER_SIGNALS[signal.key].text[audience];
  return signal.role === 'strong' ? text.replace('deutlich mehr', 'sehr viel mehr') : text;
}

export function memberSignalStep(key: LoadSignalKey, audience: MemberAudience, status: LoadStatusKey): string {
  const entry = MEMBER_SIGNALS[key];
  return (status === 'review' ? entry.review : undefined)?.[audience] ?? entry.step[audience];
}

/** Gemeldete Schmerzen oder Krankheitsgefühl: direkte Rückmeldung, keine Diagnose. */
export const COMPLAINT_STEP: Readonly<Record<LoadAudience, string>> = {
  trainer: 'Vor der nächsten Einheit direkt nachfragen: Was ist los und seit wann? Bei Bedarf medizinisch abklären lassen.',
  player: 'Sag deinem Trainerteam vor der nächsten Einheit direkt Bescheid. Geht es nicht weg, lass es mit deinen Eltern ärztlich abklären.',
  parent: 'Sagt dem Trainerteam vor der nächsten Einheit direkt Bescheid. Geht es nicht weg, lasst es ärztlich abklären.',
};

/** Nächster Schritt bei „Weiter wie geplant“. */
export const MEMBER_CONTINUE: ByMember = {
  player: 'Trainiere nach dem vereinbarten Plan und gib an, wie es dir nach der Einheit ging.',
  parent: 'Weiter nach dem vereinbarten Plan. Gebt an, wie es deinem Kind nach der Einheit ging.',
};
/** Nichts aufgefallen – nie eine Garantie. */
export const MEMBER_NOTHING: ByMember = {
  player: 'In deinen Angaben ist nichts aufgefallen. Eine Garantie ist das nicht.',
  parent: 'In den Angaben ist nichts aufgefallen. Eine Garantie ist das nicht.',
};
/** Nicht fit gemeldet (oder für die Ansicht unbekannt), aber kein Belastungshinweis: Der Plan gilt dann nicht einfach weiter. */
export const NOT_FIT_STEP: Readonly<Record<LoadAudience, string>> = {
  trainer: 'Die eingetragene Verfügbarkeit geht vor. Rückmeldungen weiter beobachten.',
  player: 'Halte dich an das, was mit deinem Trainerteam abgesprochen ist.',
  parent: 'Haltet euch an das, was mit dem Trainerteam abgesprochen ist.',
};

/** Vergleich mit den eigenen Wochen davor (dieselben Ergebnisse wie `loadComparison`). */
export const MEMBER_COMPARISON: Readonly<Record<LoadComparisonKey, ByMember>> = {
  unknown: { player: 'Ein Vergleich mit deinen Wochen davor ist noch nicht möglich.', parent: 'Ein Vergleich mit den Wochen davor ist noch nicht möglich.' },
  'no-load': { player: 'In den letzten 7 Tagen ist keine Belastung erfasst.', parent: 'In den letzten 7 Tagen ist keine Belastung erfasst.' },
  higher: { player: 'Deutlich mehr als in deinen Wochen davor und mehr, als du gewohnt bist.', parent: 'Deutlich mehr als in den Wochen davor und mehr, als dein Kind gewohnt ist.' },
  habitual: { player: 'Mehr als in deinen Wochen davor, aber so viel hattest du schon öfter.', parent: 'Mehr als in den Wochen davor, aber so viel hatte dein Kind schon öfter.' },
  reentry: { player: 'Mehr als in deinen Wochen davor. Nach einer Pause ist das normal.', parent: 'Mehr als in den Wochen davor. Nach einer Pause ist das normal.' },
  'slightly-higher': { player: 'Mehr als in deinen Wochen davor, aber kein deutlicher Sprung.', parent: 'Mehr als in den Wochen davor, aber kein deutlicher Sprung.' },
  usual: { player: 'Kein deutlicher Anstieg gegenüber deinen Wochen davor.', parent: 'Kein deutlicher Anstieg gegenüber den Wochen davor.' },
};

import { SELF_STATEMENTS, docFromSelfAssessment, selfAssessmentBlock, selfAssessmentFromDoc } from './self-assessment';
import { BEHAVIOR_CRITERIA } from '../observations/behavior-observation';

describe('Selbsteinschätzung (SCRUM-406)', () => {
  const now = new Date('2026-12-22T12:00:00');

  it('dieselben vier Kriterien wie die Trainerbeobachtungen, jeder mit einem Satz in Ich-Form', () => {
    expect(SELF_STATEMENTS.map((statement) => statement.id)).toEqual(BEHAVIOR_CRITERIA.map((criterion) => criterion.id));
    for (const statement of SELF_STATEMENTS) expect(statement.text).toMatch(/\b(ich|Ich)\b/);
  });

  it.each([
    ['granted', '2014-12-22', null],
    ['granted', '2014-12-23', 'age'],
    ['granted', '', 'birthdate'],
    ['granted', '05.05.2010', 'birthdate'],
    ['pending', '2010-01-01', 'consent'],
    ['revoked', '2010-01-01', 'consent'],
  ] as const)('Einwilligung %s, geboren „%s“ → %s', (consentStatus, birthdate, expected) => {
    expect(selfAssessmentBlock({ consentStatus, birthdate }, now)).toBe(expected);
  });

  it('liest nur bekannte Kriterien, Antworten und die aktuelle Fassung der Sätze', () => {
    const at = new Date('2026-12-01T10:00:00Z');
    const doc = { ...docFromSelfAssessment('p1', 'often', 'u1'), updatedAt: { toDate: () => at } };
    expect(selfAssessmentFromDoc('learning', doc)).toEqual({ criterionId: 'learning', answer: 'often', at });
    expect(selfAssessmentFromDoc('talent', doc)).toBeNull();
    expect(selfAssessmentFromDoc('learning', { ...doc, answer: 5 })).toBeNull();
    expect(selfAssessmentFromDoc('learning', { ...doc, framework: 'selbst-0' })).toBeNull();
  });
});

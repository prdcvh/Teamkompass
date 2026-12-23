import type { ConsentStatus } from '../player/player';
import { type MaturityInputs, maturityAt } from './maturity';
import {
  COMPARISON_MIN_OTHERS,
  type ComparisonValue,
  type TeamComparison,
  compareWithTeam,
  comparisonValue,
  standingFor,
  teamStandingText,
  tooFewText,
} from './maturity-comparison';

/** SCRUM-386: „früher / ähnlich / später“ im Vergleich zur eigenen Mannschaft. */

const value = (id: string, age: number, percent: number, sex: 'm' | 'f' = 'm'): ComparisonValue => ({ id, sex, age, percent });
/** Vergleichsspieler bei 13,0 Jahren mit den angegebenen Anteilen. */
const team = (percents: readonly number[], age = 13) => percents.map((percent, index) => value(`t${index}`, age, percent));
const compared = (result: TeamComparison) => {
  if (result.kind !== 'compared') throw new Error(`zu wenige: ${result.others}`);
  return result;
};

const EIGHT = [86, 86.5, 87, 87.5, 87.5, 88, 88.5, 89]; // Median 87,5

describe('Reife im Team-Vergleich (SCRUM-386)', () => {
  it('Rechenbeispiel aus dem Methodendokument: üblich 87,5 %, Grenze 3 Punkte', () => {
    const at = (percent: number) => compared(compareWithTeam(value('me', 13, percent), team(EIGHT)));
    expect(at(87.5)).toMatchObject({ standing: 'similar', others: 8, expectedPercent: 87.5, limitPoints: 3 });
    expect(at(90.5).standing).toBe('similar'); // genau 3 Punkte = noch ähnlich
    expect(at(90.6).standing).toBe('earlier');
    expect(at(84.5).standing).toBe('similar');
    expect(at(84.4).standing).toBe('later');
    expect(teamStandingText('earlier')).toBe('im Vergleich zur Mannschaft früher');
  });

  it('streut die Mannschaft stärker, gilt ihre Streuung statt der 3 Punkte', () => {
    const result = compared(compareWithTeam(value('me', 13, 91.5), team([80, 82, 84, 86, 88, 90, 92, 94])));
    expect(result.expectedPercent).toBe(87);
    expect(result.limitPoints).toBeCloseTo(1.4826 * 4, 4);
    expect(result.standing).toBe('similar'); // 4,5 Punkte darüber, aber die anderen streuen mehr
  });

  it('der Spieler selbst zählt nie zur Grundlage', () => {
    const members = [...team(EIGHT), value('me', 13, 99)];
    expect(compareWithTeam(value('me', 13, 99), members)).toEqual(compareWithTeam(value('me', 13, 99), team(EIGHT)));
    // Ohne ihn sind es nur noch 7 andere:
    expect(compareWithTeam(value('t0', 13, 86), team(EIGHT))).toEqual({ kind: 'too-few', others: 7, required: COMPARISON_MIN_OTHERS });
  });

  it('ein einzelner Ausreißer in der Mannschaft verschiebt die Grundlage nicht nennenswert', () => {
    const calm = compared(compareWithTeam(value('me', 13, 91), team([...EIGHT, 87.5])));
    const outlier = compared(compareWithTeam(value('me', 13, 91), team([...EIGHT, 99.9])));
    expect(Math.abs(outlier.expectedPercent - calm.expectedPercent)).toBeLessThanOrEqual(0.5);
    expect(outlier.limitPoints).toBe(3);
    expect(outlier.standing).toBe(calm.standing);
  });

  it('rechnet das Alter heraus: ältere Spieler mit höherem Anteil sind deshalb nicht „früher“', () => {
    // Die Mannschaft legt 3,5 Punkte je Lebensjahr zu; jeder liegt genau auf dieser Linie.
    const members = [12.1, 12.3, 12.5, 12.7, 12.9, 13.1, 13.3, 13.5, 13.7, 13.9].map((age, i) => value(`t${i}`, age, 84 + 3.5 * (age - 12)));
    for (const age of [12, 12.6, 13.4, 14]) {
      const result = compared(compareWithTeam(value('me', age, 84 + 3.5 * (age - 12)), members));
      expect(result.standing, `${age}`).toBe('similar');
      expect(result.expectedPercent).toBeCloseTo(84 + 3.5 * (age - 12), 6);
    }
  });

  it('begrenzt die Zunahme je Jahr: ein zufällig sinkender Verlauf in der Gruppe wird nicht fortgeschrieben', () => {
    const members = [12, 12.3, 12.6, 12.9, 13.2, 13.5, 13.8, 14.1].map((age, i) => value(`t${i}`, age, 92 - i));
    const result = compared(compareWithTeam(value('me', 14, 90), members));
    expect(result.expectedPercent).toBe(88.5); // Zunahme 0: Median der anderen
  });

  it('nur gleiches Geschlecht und höchstens zwei Jahre Altersabstand', () => {
    const girls = team(EIGHT).map((entry) => ({ ...entry, id: `g${entry.id}`, sex: 'f' as const }));
    const old = team(EIGHT, 15.1).map((entry) => ({ ...entry, id: `o${entry.id}` }));
    expect(compareWithTeam(value('me', 13, 87), [...team(EIGHT.slice(0, 4)), ...girls, ...old])).toEqual({ kind: 'too-few', others: 4, required: 8 });
    expect(tooFewText({ others: 4, required: 8 })).toBe('zu wenige Vergleichswerte: 4 von mindestens 8');
  });

  it('standingFor rundet den Abstand wie die Anzeige', () => {
    expect(standingFor(90.54, { expectedPercent: 87.5, limitPoints: 3 })).toBe('similar');
    expect(standingFor(90.56, { expectedPercent: 87.5, limitPoints: 3 })).toBe('earlier');
  });

  describe('wer als Vergleichswert zählt', () => {
    const today = '2026-11-20';
    const inputs: MaturityInputs = { sex: 'm', parentsConsent: true, motherHeight: 168, fatherHeight: 182 };
    const data = (change: Partial<MaturityInputs> = {}, date = '2026-10-01', quality?: 'flagged') => ({
      inputs: { ...inputs, ...change },
      measurements: [{ id: 'm', date, height: 165, weight: 51, ...(quality ? { quality, flags: ['height-jump' as const] } : {}) }],
    });
    const player = (consentStatus: ConsentStatus = 'granted', birthdate = '2012-05-05') => ({ id: 'a', birthdate, consentStatus });

    it('nur erteilte Einwilligung, vollständige Angaben, aktueller und widerspruchsfreier Wert, 12 bis 15 Jahre', () => {
      expect(comparisonValue(player(), data(), today)).toMatchObject({ id: 'a', sex: 'm' });
      expect(comparisonValue(player('pending'), data(), today)).toBeNull();
      expect(comparisonValue(player('revoked'), data(), today)).toBeNull();
      expect(comparisonValue(player(), null, today)).toBeNull();
      expect(comparisonValue(player(), data({ parentsConsent: false }), today)).toBeNull();
      expect(comparisonValue(player(), data({ fatherHeight: null }), today)).toBeNull();
      expect(comparisonValue(player(), data({}, '2026-07-01'), today)).toBeNull(); // veraltet
      expect(comparisonValue(player(), data({}, '2026-10-01', 'flagged'), today)).toBeNull(); // zur Prüfung markiert
      expect(comparisonValue(player('granted', '2010-11-01'), data(), today)).toBeNull(); // heute 16
    });
  });

  it('ein normal wachsender Junge bleibt über mehrere Jahre „ähnlich“ (früher: spät → im Schnitt → früh)', () => {
    // Die Beispielrechnung aus Methodendokument §4: Die festen Grenzen 85/95 % wechselten allein durch das Älterwerden.
    const inputs: MaturityInputs = { sex: 'm', parentsConsent: true, motherHeight: 165, fatherHeight: 175 };
    const years = [
      { year: 2022, height: 149, weight: 40.5 },
      { year: 2023, height: 156, weight: 45.5 },
      { year: 2024, height: 163.5, weight: 51 },
      { year: 2025, height: 169.5, weight: 56 },
    ];
    // Zehn Mitspieler desselben Jahrgangs, die genauso wachsen, aber um bis zu ±4 cm größer oder kleiner sind.
    const offsets = [-4, -3, -2, -1, -0.5, 0.5, 1, 2, 3, 4];
    const standings = years.map(({ year, height, weight }) => {
      const at = (id: string, born: string, cm: number, parents: MaturityInputs = inputs) => {
        const point = maturityAt({ id, date: `${year}-01-01`, height: cm, weight }, born, parents)!;
        return value(id, point.age, point.percent);
      };
      const members = offsets.map((offset, index) => at(`t${index}`, `2009-12-${20 + index}`, height + offset));
      return {
        me: compared(compareWithTeam(at('me', '2010-01-01', height), members)).standing,
        // gleich groß, aber deutlich kleinere bzw. größere Eltern: schon weiter bzw. noch nicht so weit wie die anderen
        ahead: compared(compareWithTeam(at('ahead', '2010-01-01', height, { ...inputs, motherHeight: 150, fatherHeight: 160 }), members)).standing,
        behind: compared(compareWithTeam(at('behind', '2010-01-01', height, { ...inputs, motherHeight: 180, fatherHeight: 190 }), members)).standing,
      };
    });
    expect(standings.map((entry) => entry.me)).toEqual(['similar', 'similar', 'similar', 'similar']);
    expect(standings.map((entry) => entry.ahead)).toEqual(['earlier', 'earlier', 'earlier', 'earlier']);
    expect(standings.map((entry) => entry.behind)).toEqual(['later', 'later', 'later', 'later']);
  });

  /**
   * Simulierte Kader (Methodendokument §4a). Angenommene Wirklichkeit, nur für diese Prüfung: Jungen, Anteil im Mittel
   * 84 / 87,3 / 91 / 94,6 / 97 % bei 12 bis 16 Jahren, Streuung 2,4 bis 3,9 Punkte, dazu 1,2 Punkte Messrauschen.
   * „z“ ist die wahre Abweichung eines Spielers in Streuungen; |z| ≤ 0,5 ist ein klar durchschnittlicher Spieler.
   */
  describe('simulierte Kader', () => {
    const MEAN = [84, 87.3, 91, 94.6, 97];
    const SD = [2.4, 3.1, 3.9, 3.6, 2.8];
    const at = (table: readonly number[], age: number) => {
      const i = Math.min(3, Math.max(0, Math.floor(age - 12)));
      return table[i] + (table[i + 1] - table[i]) * (age - 12 - i);
    };

    function simulate(size: number, span: number, runs: number) {
      let seed = 386;
      const random = () => {
        seed = (seed * 16807) % 2147483647;
        return seed / 2147483647;
      };
      const normal = () => Math.sqrt(-2 * Math.log(random())) * Math.cos(2 * Math.PI * random());
      const count = { average: 0, averageLabelled: 0, extreme: 0, extremeFound: 0, opposite: 0 };
      for (let run = 0; run < runs; run += 1) {
        const start = 12 + random() * (4 - span);
        const squad = Array.from({ length: size }, (_, i) => {
          const age = start + random() * span;
          const z = normal();
          return { z, entry: value(`p${i}`, age, at(MEAN, age) + z * at(SD, age) + 1.2 * normal()) };
        });
        const members = squad.map((player) => player.entry);
        for (const { z, entry } of squad) {
          const result = compared(compareWithTeam(entry, members)).standing;
          if (Math.abs(z) <= 0.5) {
            count.average += 1;
            if (result !== 'similar') count.averageLabelled += 1;
          }
          if (Math.abs(z) > 1.5) {
            count.extreme += 1;
            if (result === (z > 0 ? 'earlier' : 'later')) count.extremeFound += 1;
            if (result === (z > 0 ? 'later' : 'earlier')) count.opposite += 1;
          }
        }
      }
      return {
        falseAlarm: (100 * count.averageLabelled) / count.average,
        found: (100 * count.extremeFound) / count.extreme,
        opposite: (100 * count.opposite) / count.extreme,
      };
    }

    it.each([
      [10, 1, 18],
      [10, 2, 22],
      [15, 1, 14],
      [20, 2, 13],
    ])('%i Spieler, %i Jahr(e) Altersspanne: höchstens %i Prozent der Durchschnittlichen falsch, klare Fälle meist erkannt', (size, span, maxFalse) => {
      const result = simulate(size, span, 400);
      expect(result.falseAlarm).toBeLessThanOrEqual(maxFalse);
      expect(result.found).toBeGreaterThanOrEqual(80);
      expect(result.opposite).toBeLessThanOrEqual(0.5);
    });
  });
});

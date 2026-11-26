// Alle Berechnungen. Reine Funktionen, mit Tests in tests/calc.test.js.
import { convertValue, gradeChoices } from './model.js';

const SCHOOL_YEAR_START_MONTH = 8; // Schuljahr beginnt am 1. August

/** "2026-11-26" → 2026 (Schuljahr 2026/27) */
export function schoolYearOf(date) {
  const year = Number(date.slice(0, 4));
  return Number(date.slice(5, 7)) >= SCHOOL_YEAR_START_MONTH ? year : year - 1;
}

export const schoolYearLabel = (year) => `${year}/${String((year + 1) % 100).padStart(2, '0')}`;

/** 1 oder 2; halfStart als "MM-TT" */
export function halfOf(date, halfStart) {
  const secondStarts = `${schoolYearOf(date) + 1}-${halfStart}`;
  return date >= secondStarts ? 2 : 1;
}

/** half = 0 bedeutet ganzes Schuljahr */
export function filterPeriod(grades, { year, half }, halfStart) {
  return grades.filter((g) => schoolYearOf(g.date) === year && (!half || halfOf(g.date, halfStart) === half));
}

export function profileFor(subject, settings) {
  const byId = (id) => settings.profiles.find((p) => p.id === id);
  return (
    byId(subject.profileId) ??
    byId(subject.core ? settings.coreProfileId : settings.defaultProfileId) ??
    settings.profiles[0]
  );
}

export function ruleFor(profile, typeId) {
  return profile.rules[typeId] ?? { area: profile.areas[profile.areas.length - 1].id, factor: 1 };
}

const weightedMean = (items) => {
  let sum = 0;
  let weights = 0;
  for (const [value, weight] of items) {
    if (value === null || !(weight > 0)) continue;
    sum += value * weight;
    weights += weight;
  }
  return weights > 0 ? sum / weights : null;
};

/** Zeugnisnote: ganze Note bzw. ganze Punkte. Bei genau ,5 entscheidet die Einstellung. */
export function reportGrade(avg, scale, rounding) {
  if (avg === null) return null;
  // Erst auf die angezeigten 2 Stellen runden, damit Anzeige und Rundung zusammenpassen.
  const hundredths = Math.round(avg * 100 + 1e-7);
  const base = Math.floor(hundredths / 100);
  const rest = hundredths - base * 100;
  const betterIsDown = scale === 'noten';
  let up = rest > 50;
  if (rest === 50) up = (rounding === 'besser') !== betterIsDown;
  const result = base + (up ? 1 : 0);
  return scale === 'noten' ? Math.min(6, Math.max(1, result)) : Math.min(15, Math.max(0, result));
}

export function subjectResult(subject, grades, settings) {
  const profile = profileFor(subject, settings);
  const own = grades.filter((g) => g.subjectId === subject.id);
  const areas = profile.areas.map((area) => {
    const items = own
      .map((grade) => ({ grade, rule: ruleFor(profile, grade.typeId) }))
      .filter((x) => x.rule.area === area.id)
      .map(({ grade, rule }) => ({
        grade,
        value: convertValue(grade.value, grade.scale, settings.scale),
        factor: rule.factor * grade.factor,
      }));
    return { ...area, items, avg: weightedMean(items.map((i) => [i.value, i.factor])), share: 0 };
  });
  // Bereiche ohne Noten zählen noch nicht mit – ihr Anteil verteilt sich auf die anderen.
  const counted = areas.filter((a) => a.avg !== null && a.weight > 0);
  const total = counted.reduce((s, a) => s + a.weight, 0);
  for (const area of counted) area.share = area.weight / total;
  const avg = weightedMean(areas.map((a) => [a.avg, a.weight]));
  return {
    subject,
    profile,
    areas,
    avg,
    report: reportGrade(avg, settings.scale, settings.rounding),
    count: own.length,
  };
}

export function overallResult(subjects, grades, settings) {
  const results = subjects.map((s) => subjectResult(s, grades, settings));
  const rated = results.filter((r) => r.avg !== null && r.subject.weight > 0);
  const mean = (list, pick) => weightedMean(list.map((r) => [pick(r), r.subject.weight]));
  return {
    results,
    avg: mean(rated, (r) => r.avg),
    reportAvg: mean(rated, (r) => r.report),
    coreAvg: mean(rated.filter((r) => r.subject.core), (r) => r.avg),
    ratedCount: rated.length,
    gradeCount: results.reduce((s, r) => s + r.count, 0),
  };
}

const byDate = (a, b) => a.date.localeCompare(b.date) || String(a.createdAt).localeCompare(String(b.createdAt));
export const sortByDate = (grades) => [...grades].sort(byDate);

/** Verlauf des Gesamtschnitts: ein Punkt je Tag, an dem etwas eingetragen wurde. */
export function overallHistory(subjects, grades, settings) {
  const dates = [...new Set(grades.map((g) => g.date))].sort();
  return dates
    .map((date) => ({
      date,
      value: overallResult(subjects, grades.filter((g) => g.date <= date), settings).avg,
    }))
    .filter((p) => p.value !== null);
}

export function subjectHistory(subject, grades, settings) {
  const own = grades.filter((g) => g.subjectId === subject.id);
  const dates = [...new Set(own.map((g) => g.date))].sort();
  return dates
    .map((date) => ({ date, value: subjectResult(subject, own.filter((g) => g.date <= date), settings).avg }))
    .filter((p) => p.value !== null);
}

/** Positiv = besser geworden, durch die zuletzt datierten Noten. */
export function improvement(history, scale) {
  if (history.length < 2) return null;
  const diff = history.at(-1).value - history.at(-2).value;
  return scale === 'noten' ? -diff : diff;
}

/**
 * Welche Note braucht man mindestens in der nächsten Leistung, damit die
 * Zeugnisnote `target` (oder besser) herauskommt?
 */
export function neededGrade({ subject, grades, settings, typeId, factor = 1, target }) {
  const scale = settings.scale;
  const reaches = (value) => {
    const hypothetical = {
      id: 'neu', subjectId: subject.id, typeId, value, scale, factor, date: '2100-12-31',
    };
    const { report } = subjectResult(subject, [...grades, hypothetical], settings);
    return report !== null && (scale === 'noten' ? report <= target : report >= target);
  };
  // gradeChoices ist von gut nach schlecht sortiert.
  const choices = gradeChoices(scale);
  if (!reaches(choices[0])) return { status: 'unreachable' };
  if (reaches(choices.at(-1))) return { status: 'safe' };
  let needed = choices[0];
  for (const value of choices) {
    if (!reaches(value)) break;
    needed = value;
  }
  return { status: 'need', value: needed };
}

/** Einordnung 1 (sehr gut) bis 5 (kritisch) für die farbliche Markierung. */
export function qualityOf(value, scale) {
  if (value === null) return 0;
  const note = scale === 'noten' ? value : (17 - value) / 3;
  if (note < 1.85) return 1;
  if (note < 2.85) return 2;
  if (note < 3.85) return 3;
  if (note < 4.5) return 4;
  return 5;
}

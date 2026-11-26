import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  PRESETS, applyPreset, defaultSettings, parseGradeInput, formatGrade, gradeChoices, convertValue,
  parseSubjectsFile, IMPORT_TEMPLATE, cleanSettings, cleanGrade, cleanSubject, autoShort,
} from '../public/js/model.js';
import {
  schoolYearOf, schoolYearLabel, halfOf, filterPeriod, reportGrade, subjectResult, overallResult,
  overallHistory, improvement, neededGrade,
} from '../public/js/calc.js';

const close = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-9, `${actual} ≠ ${expected}`);

const subject = (id, extra = {}) => ({ id, name: id, core: true, profileId: null, weight: 1, ...extra });
let counter = 0;
const grade = (subjectId, typeId, value, extra = {}) => ({
  id: `g${++counter}`, subjectId, typeId, value, scale: 'noten', date: '2026-10-01', factor: 1, ...extra,
});

test('Noteneingaben werden verstanden', () => {
  const cases = [['2', 2], ['2+', 1.75], ['2-', 2.25], ['2-3', 2.5], ['2–3', 2.5], ['2/3', 2.5], ['2,3', 2.3], ['2.75', 2.75], ['1+', 0.75], [' 3 - ', 3.25], ['6', 6]];
  for (const [input, expected] of cases) assert.equal(parseGradeInput(input, 'noten'), expected, input);
  for (const bad of ['', '0', '7', '6-', '2-4', '3-2', 'abc', '2++', '12']) assert.equal(parseGradeInput(bad, 'noten'), null, bad);
  assert.equal(parseGradeInput('15', 'punkte'), 15);
  assert.equal(parseGradeInput('0', 'punkte'), 0);
  assert.equal(parseGradeInput('11 P', 'punkte'), 11);
  assert.equal(parseGradeInput('7,5', 'punkte'), 7.5);
  for (const bad of ['16', '-1', '2+', '']) assert.equal(parseGradeInput(bad, 'punkte'), null, bad);
});

test('Anzeige und Eingabe passen zusammen', () => {
  for (const scale of ['noten', 'punkte']) {
    for (const value of gradeChoices(scale)) assert.equal(parseGradeInput(formatGrade(value, scale), scale), value);
  }
  assert.equal(formatGrade(2.3, 'noten'), '2,3');
});

test('Umrechnung Punkte und Noten', () => {
  assert.equal(convertValue(15, 'punkte', 'noten'), 0.75);
  assert.equal(convertValue(11, 'punkte', 'noten'), 2);
  assert.equal(convertValue(0, 'punkte', 'noten'), 6);
  assert.equal(convertValue(2, 'noten', 'punkte'), 11);
  assert.equal(convertValue(6, 'noten', 'punkte'), 0);
  for (let p = 0; p <= 15; p += 0.5) close(convertValue(convertValue(p, 'punkte', 'noten'), 'noten', 'punkte'), p);
});

test('Schuljahr und Halbjahr', () => {
  assert.equal(schoolYearOf('2026-08-01'), 2026);
  assert.equal(schoolYearOf('2027-07-31'), 2026);
  assert.equal(schoolYearLabel(2026), '2026/27');
  assert.equal(schoolYearLabel(2099), '2099/00');
  assert.equal(halfOf('2026-09-15', '02-01'), 1);
  assert.equal(halfOf('2027-01-31', '02-01'), 1);
  assert.equal(halfOf('2027-02-01', '02-01'), 2);
  assert.equal(halfOf('2027-07-20', '02-01'), 2);
  const list = [{ date: '2026-09-01' }, { date: '2027-03-01' }, { date: '2025-09-01' }];
  assert.equal(filterPeriod(list, { year: 2026, half: 0 }, '02-01').length, 2);
  assert.equal(filterPeriod(list, { year: 2026, half: 2 }, '02-01').length, 1);
});

test('Gewichtung: Bereiche und Faktoren', () => {
  const settings = defaultSettings(); // Hauptfach 2:1, Kurztest ×0,5
  const grades = [grade('m', 'ka', 2), grade('m', 'kt', 3.5), grade('m', 'muendlich', 1)];
  const r = subjectResult(subject('m'), grades, settings);
  close(r.areas[0].avg, (2 + 3.5 * 0.5) / 1.5); // 2,5
  close(r.avg, (2.5 * 2 + 1) / 3); // 2,0
  assert.equal(r.report, 2);
  // Nebenfach 1:1
  close(subjectResult(subject('m', { core: false }), grades, settings).avg, 1.75);
});

test('Gewicht einer einzelnen Note', () => {
  const settings = defaultSettings();
  const grades = [grade('m', 'ka', 1, { factor: 2 }), grade('m', 'ka', 4)];
  close(subjectResult(subject('m'), grades, settings).avg, 2);
  assert.equal(subjectResult(subject('m'), [grade('m', 'ka', 1, { factor: 0 })], settings).avg, null);
});

test('Leere Bereiche zählen nicht mit', () => {
  const r = subjectResult(subject('m'), [grade('m', 'muendlich', 3)], defaultSettings());
  assert.equal(r.avg, 3);
  assert.equal(r.areas[0].avg, null);
  assert.equal(r.areas[1].share, 1);
});

test('Berlin Oberstufe: eine Klausur zählt ein Drittel', () => {
  const settings = applyPreset(null, 'be-go');
  const grades = [grade('m', 'ka', 6, { scale: 'punkte' }), grade('m', 'muendlich', 12, { scale: 'punkte' })];
  close(subjectResult(subject('m', { core: false }), grades, settings).avg, 10);
  close(subjectResult(subject('m'), grades, settings).avg, 9);
});

test('Bayern: Schulaufgaben 2:1', () => {
  const settings = applyPreset(null, 'by-gym');
  const grades = [grade('m', 'ka', 2), grade('m', 'kt', 5)];
  close(subjectResult(subject('m'), grades, settings).avg, 3);
});

test('Rundung der Zeugnisnote', () => {
  assert.equal(reportGrade(2.49, 'noten', 'besser'), 2);
  assert.equal(reportGrade(2.5, 'noten', 'besser'), 2);
  assert.equal(reportGrade(2.5, 'noten', 'schlechter'), 3);
  assert.equal(reportGrade(2.51, 'noten', 'besser'), 3);
  assert.equal(reportGrade(2.504, 'noten', 'schlechter'), 3); // wird als 2,50 angezeigt
  assert.equal(reportGrade(2.504, 'noten', 'besser'), 2);
  assert.equal(reportGrade(0.75, 'noten', 'besser'), 1);
  assert.equal(reportGrade(7.5, 'punkte', 'besser'), 8);
  assert.equal(reportGrade(7.5, 'punkte', 'schlechter'), 7);
  assert.equal(reportGrade(null, 'noten', 'besser'), null);
});

test('Gesamtschnitt mit Fachgewichten', () => {
  const settings = defaultSettings();
  const subjects = [subject('a', { weight: 2 }), subject('b', { core: false }), subject('c', { weight: 0 }), subject('d')];
  const grades = [grade('a', 'ka', 1), grade('b', 'ka', 4), grade('c', 'ka', 6)];
  const r = overallResult(subjects, grades, settings);
  close(r.avg, 2);
  close(r.reportAvg, 2);
  close(r.coreAvg, 1);
  assert.equal(r.ratedCount, 2);
  assert.equal(r.gradeCount, 3);
  assert.equal(overallResult(subjects, [], settings).avg, null);
});

test('Verlauf und Verbesserung', () => {
  const settings = defaultSettings();
  const history = overallHistory([subject('a')], [grade('a', 'ka', 4, { date: '2026-10-01' }), grade('a', 'ka', 2, { date: '2026-11-01' })], settings);
  assert.deepEqual(history.map((p) => p.value), [4, 3]);
  assert.equal(improvement(history, 'noten'), 1);
  assert.equal(improvement(history, 'punkte'), -1);
  assert.equal(improvement(history.slice(0, 1), 'noten'), null);
});

test('Wunschnoten-Rechner', () => {
  const settings = defaultSettings();
  const grades = [grade('m', 'ka', 3)];
  const base = { subject: subject('m'), grades, settings, typeId: 'ka' };
  // (3 + x) / 2 <= 2,5  →  x <= 2
  assert.deepEqual(neededGrade({ ...base, target: 2 }), { status: 'need', value: 2 });
  assert.equal(neededGrade({ ...base, target: 1 }).status, 'unreachable');
  assert.equal(neededGrade({ ...base, target: 5 }).status, 'safe');
  const points = applyPreset(null, 'bw-ks');
  const p = neededGrade({ subject: subject('m'), grades: [grade('m', 'ka', 8, { scale: 'punkte' })], settings: points, typeId: 'ka', target: 10 });
  assert.deepEqual(p, { status: 'need', value: 11 });
});

test('Alle Vorlagen sind gültig', () => {
  for (const preset of PRESETS) {
    const settings = applyPreset(null, preset.id);
    assert.deepEqual(cleanSettings(settings), settings, preset.id);
    for (const p of settings.profiles) assert.deepEqual(Object.keys(p.rules).sort(), settings.types.map((t) => t.id).sort(), `${preset.id}/${p.id}`);
  }
});

test('Eigene Leistungsarten bleiben beim Vorlagenwechsel', () => {
  const settings = defaultSettings();
  settings.types.push({ id: 'art-vok', name: 'Vokabeltest', short: 'Vok' });
  const next = applyPreset(settings, 'be-go');
  assert.ok(next.types.some((t) => t.id === 'art-vok'));
  assert.ok(next.profiles.every((p) => p.rules['art-vok']));
});

test('Fächerimport: CSV mit Kopfzeile', () => {
  const { profiles } = defaultSettings();
  const { subjects, warnings } = parseSubjectsFile(IMPORT_TEMPLATE, profiles);
  assert.equal(warnings.length, 0, warnings.join());
  assert.equal(subjects.length, 8);
  assert.deepEqual(subjects[0], { name: 'Mathematik', color: '#2a78d6', short: 'M', core: true, weight: 1 });
  assert.equal(subjects[6].color, '#0e8fa8');
});

test('Fächerimport: freie Textformate', () => {
  const { subjects, warnings } = parseSubjectsFile('\uFEFFMathe blau\nDeutsch: rot\nBildende Kunst\n"Englisch", "#ff0", E, Hauptfach, 2\nSport - grün\nChemie;neonbunt', []);
  assert.deepEqual(subjects.map((s) => s.name), ['Mathe', 'Deutsch', 'Bildende Kunst', 'Englisch', 'Sport', 'Chemie']);
  assert.equal(subjects[0].color, '#2a78d6');
  assert.equal(subjects[1].color, '#e34948');
  assert.equal(subjects[2].color, undefined);
  assert.deepEqual(subjects[3], { name: 'Englisch', color: '#ffff00', short: 'E', core: true, weight: 2 });
  assert.equal(subjects[4].color, '#008300');
  assert.equal(warnings.length, 1);
});

test('Fächerimport: „Gk“ ist ein Kürzel', () => {
  assert.deepEqual(parseSubjectsFile('Gemeinschaftskunde;blau;Gk', []).subjects, [{ name: 'Gemeinschaftskunde', color: '#2a78d6', short: 'Gk' }]);
});

test('Fächerimport: JSON, Duplikate und Fehler', () => {
  const json = parseSubjectsFile('{"faecher":[{"name":"Physik","farbe":"lila","hauptfach":true},"Musik",{"farbe":"rot"}]}', []);
  assert.deepEqual(json.subjects, [{ name: 'Physik', core: true, color: '#6250d6' }, { name: 'Musik' }]);
  assert.equal(json.warnings.length, 1);
  assert.equal(parseSubjectsFile('{kaputt', []).subjects.length, 0);
  assert.equal(parseSubjectsFile('', []).warnings.length, 1);
  const dup = parseSubjectsFile('Mathe;rot\nmathe;blau', []);
  assert.equal(dup.subjects.length, 1);
  assert.equal(dup.subjects[0].color, '#2a78d6');
});

test('Prüfungen weisen ungültige Daten ab', () => {
  const good = { subjectId: 'a', typeId: 'ka', value: 2, scale: 'noten', date: '2026-10-01' };
  assert.equal(cleanGrade(good).factor, 1);
  for (const bad of [{ value: 7 }, { value: '2' }, { date: '2026-02-30' }, { scale: 'x' }, { factor: -1 }, { subjectId: '../x' }, { typeId: '__proto__' }]) {
    assert.throws(() => cleanGrade({ ...good, ...bad }), undefined, JSON.stringify(bad));
  }
  assert.throws(() => cleanSubject({ year: 2026, name: '', color: '#000000' }));
  assert.throws(() => cleanSubject({ year: 2026, name: 'a', color: 'url(x)' }));
  for (const year of [undefined, 1999, 2100, 2026.5, '2026']) {
    assert.throws(() => cleanSubject({ year, name: 'a', color: 'rot' }), undefined, String(year));
  }
  assert.equal(cleanSubject({ year: 2026, name: 'Bildende Kunst', color: 'rot' }).short, 'BK');
  assert.equal(autoShort('Mathematik'), 'M');
  const settings = defaultSettings();
  settings.profiles[0].areas.forEach((a) => { a.weight = 0; });
  assert.throws(() => cleanSettings(settings));
  assert.throws(() => cleanSettings({ ...defaultSettings(), halfStart: '09-01' }));
  assert.throws(() => cleanSettings({ ...defaultSettings(), halfStart: '02-30' }));
});

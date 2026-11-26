import { api } from '../api.js';
import { formatNumber, PRESETS, IMPORT_TEMPLATE, parseSubjectsFile, applyPreset } from '../model.js';
import { overallResult, overallHistory, improvement, schoolYearOf, schoolYearLabel, sortByDate, qualityOf } from '../calc.js';
import { lineChart } from '../chart.js';
import { h, button, icon, field, gradeRow, emptyState, plural, toast, todayIso } from '../ui.js';
import { subjectCard } from './subjects.js';

function onboarding(ctx) {
  let presetId = ctx.data.settings.preset;
  const info = h('p', { class: 'hint' }, PRESETS.find((p) => p.id === presetId).info);
  const select = h('select', {
    value: presetId,
    onchange: async (e) => {
      presetId = e.target.value;
      info.textContent = PRESETS.find((p) => p.id === presetId).info;
      try {
        await api.saveSettings(ctx.period.year, applyPreset(ctx.data.settings, presetId));
        await ctx.reload();
      } catch (error) { toast(error.message, 'error'); }
    },
  }, PRESETS.map((p) => h('option', { value: p.id }, p.label)));

  const starter = button('Beispielfächer übernehmen', {
    onclick: async () => {
      starter.disabled = true;
      try {
        const { subjects } = parseSubjectsFile(IMPORT_TEMPLATE, ctx.data.settings.profiles);
        await api.importSubjects(ctx.period.year, subjects);
        await ctx.reload();
        toast('Fächer angelegt – du kannst sie jederzeit ändern');
      } catch (error) {
        starter.disabled = false;
        toast(error.message, 'error');
      }
    },
  });

  // Gibt es schon ein befülltes Jahr, lässt sich alles von dort übernehmen.
  const { year } = ctx.period;
  const filled = [...new Set(ctx.all.subjects.map((s) => s.year))].sort((a, b) => b - a);
  const source = filled.find((y) => y < year) ?? filled[0];
  const takeOver = source !== undefined && button(`Fächer & Bewertung aus ${schoolYearLabel(source)} übernehmen`, {
    class: 'primary',
    onclick: async () => {
      takeOver.disabled = true;
      try {
        await api.createYear(year, source, true);
        await ctx.reload();
        toast('Übernommen – deine alten Noten bleiben im alten Schuljahr');
      } catch (error) {
        takeOver.disabled = false;
        toast(error.message, 'error');
      }
    },
  });

  return h('div', { class: 'onboarding' },
    takeOver && h('div', { class: 'card' },
      h('h2', {}, `Schuljahr ${schoolYearLabel(year)} ist noch leer`),
      h('p', {}, 'Übernimm deine Fächer und die Gewichtung. Du kannst sie danach ändern, ohne das alte Jahr zu verändern.'),
      h('div', { class: 'actions' }, takeOver)),
    h('div', { class: 'card' },
      h('h2', {}, takeOver ? 'Oder neu einrichten' : 'Willkommen!'),
      h('p', {}, 'In zwei Schritten ist dein Notentracker startklar.'),
      h('h3', {}, '1. Wo gehst du zur Schule?'),
      field('Vorlage', select), info,
      h('h3', {}, '2. Deine Fächer'),
      h('p', { class: 'hint' }, 'Importiere eine Datei mit Fachnamen und Farben, lege Fächer einzeln an oder starte mit Beispielen.'),
      h('div', { class: 'actions' },
        button('Datei importieren', { class: takeOver ? '' : 'primary', onclick: () => ctx.navigate('#/daten') }, 'upload'),
        button('Fach anlegen', { onclick: () => ctx.openSubjectForm() }, 'plus'),
        starter)));
}

/** Hinweis, wenn ab August das neue Schuljahr noch nicht angelegt ist. */
function newYearBanner(ctx) {
  const now = schoolYearOf(todayIso());
  if (ctx.all.years.some((y) => y.year >= now)) return null;
  return h('section', { class: 'card banner' },
    h('h2', {}, `Das Schuljahr ${schoolYearLabel(now)} hat begonnen`),
    h('p', {}, 'Lege es an, um neue Noten einzutragen.'),
    button('Neues Schuljahr anlegen', { class: 'primary', onclick: () => ctx.openYearForm(now) }, 'plus'));
}

export function homeView(ctx) {
  const { subjects, settings } = ctx.data;
  if (!subjects.length) return { title: 'Übersicht', content: h('div', {}, newYearBanner(ctx), onboarding(ctx)) };

  const grades = ctx.grades;
  const result = overallResult(subjects, grades, settings);
  const history = overallHistory(subjects, grades, settings);
  const change = improvement(history, settings.scale);
  const periodText = `Schuljahr ${schoolYearLabel(ctx.period.year)}${ctx.period.half ? ` · ${ctx.period.half}. Halbjahr` : ''}`;

  let trend = null;
  if (change !== null) {
    const flat = Math.abs(change) < 0.005;
    const better = change > 0;
    trend = h('span', { class: `trend ${flat ? '' : better ? 'better' : 'worse'}` },
      icon(flat ? 'same' : better ? 'up' : 'down', 16),
      flat ? 'unverändert' : `${formatNumber(Math.abs(change))} ${better ? 'besser' : 'schlechter'}`,
      h('span', { class: 'trend-since' }, ' seit dem letzten Eintrag'));
  }

  const stat = (label, value, hint) =>
    h('div', { class: 'stat' }, h('span', { class: 'stat-label' }, label), h('span', { class: 'stat-value' }, value), hint && h('span', { class: 'stat-hint' }, hint));

  const coreLabel = settings.preset === 'bw-ks' ? 'Leistungsfächer' : 'Hauptfächer';
  const hero = h('section', { class: 'card hero' },
    h('div', { class: 'hero-main' },
      h('span', { class: 'hero-label' }, 'Gesamtschnitt'),
      h('span', { class: 'hero-period' }, periodText),
      h('span', { class: `hero-number q${qualityOf(result.avg, settings.scale)}` }, formatNumber(result.avg)),
      settings.scale === 'punkte' && result.avg !== null &&
        h('span', { class: 'hero-sub' }, `Punkte · entspricht etwa Note ${formatNumber(Math.min(6, Math.max(1, (17 - result.avg) / 3)), 1)}`),
      result.avg === null ? h('span', { class: 'hero-sub' }, 'Noch keine Noten in diesem Zeitraum') : trend),
    h('div', { class: 'stats' },
      stat('Zeugnisschnitt', formatNumber(result.reportAvg), settings.scale === 'punkte' ? 'aus gerundeten Punkten' : 'aus ganzen Noten'),
      stat(coreLabel, formatNumber(result.coreAvg), 'Schnitt'),
      stat('Noten', String(result.gradeCount), `in ${plural(result.ratedCount, 'Fach', 'Fächern')}`)));

  const recent = sortByDate(grades).reverse().slice(0, 5);
  const rated = result.results.filter((r) => r.avg !== null);
  const unrated = result.results.filter((r) => r.avg === null);

  const content = h('div', { class: 'home' },
    newYearBanner(ctx),
    hero,
    !grades.length && emptyState('Noch nichts eingetragen',
      'Trage deine erste Klassenarbeit, einen Test oder eine mündliche Note ein.',
      button('Note eintragen', { class: 'primary', onclick: () => ctx.openGradeForm() }, 'plus')),
    h('div', { class: 'columns' },
      history.length > 1 && h('section', { class: 'card' },
        h('h2', {}, 'Verlauf'),
        h('p', { class: 'hint' }, settings.scale === 'noten' ? 'Gesamtschnitt nach jedem Eintrag, oben ist besser.' : 'Gesamtschnitt in Punkten nach jedem Eintrag.'),
        lineChart({ line: history, scale: settings.scale, lineLabel: 'Gesamtschnitt' })),
      recent.length > 0 && h('section', { class: 'card' },
        h('div', { class: 'card-head' }, h('h2', {}, 'Zuletzt eingetragen'), h('a', { href: '#/noten', class: 'link' }, 'Alle Noten')),
        h('ul', { class: 'rows' }, recent.map((g) => gradeRow(ctx, g))))),
    h('section', {},
      h('div', { class: 'card-head' }, h('h2', {}, 'Deine Fächer'), h('a', { href: '#/faecher', class: 'link' }, 'Verwalten')),
      h('div', { class: 'subject-grid' }, [...rated, ...unrated].map((r) => subjectCard(r, settings)))),
  );
  return { title: 'Übersicht', period: true, content };
}

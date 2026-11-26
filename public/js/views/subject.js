import { formatNumber, formatGrade, convertValue } from '../model.js';
import { subjectResult, subjectHistory, neededGrade, ruleFor, sortByDate, qualityOf } from '../calc.js';
import { lineChart } from '../chart.js';
import { h, button, icon, swatch, field, gradeRow, emptyState, plural } from '../ui.js';

// Auswahl im Wunschnoten-Rechner über Neuzeichnen hinweg merken.
const wish = new Map();

function calculator(ctx, result) {
  const { settings } = ctx.data;
  const { subject } = result;
  const points = settings.scale === 'punkte';
  const targets = points ? Array.from({ length: 15 }, (_, i) => 15 - i) : [1, 2, 3, 4, 5];
  const current = result.report;
  const better = points ? Math.min(15, (current ?? 9) + 1) : Math.max(1, (current ?? 3) - 1);
  const state = wish.get(subject.id) ?? { target: better, typeId: settings.types[0].id, factor: 1 };
  if (!targets.includes(state.target)) state.target = better;
  if (!settings.types.some((t) => t.id === state.typeId)) state.typeId = settings.types[0].id;
  wish.set(subject.id, state);

  const output = h('p', { class: 'wish-result', 'aria-live': 'polite' });
  const update = () => {
    const type = settings.types.find((t) => t.id === state.typeId);
    const goal = points ? `${state.target} Punkte` : `eine ${state.target}`;
    if (!(ruleFor(result.profile, state.typeId).factor * state.factor > 0)) {
      output.replaceChildren(`„${type.name}“ zählt in diesem Profil nicht mit.`);
      return;
    }
    const answer = neededGrade({ subject, grades: ctx.grades, settings, ...state });
    if (answer.status === 'unreachable') {
      output.replaceChildren(`Mit nur einer weiteren Leistung („${type.name}“) ${points ? 'sind' : 'ist'} ${goal} im Zeugnis nicht erreichbar.`);
    } else if (answer.status === 'safe') {
      output.replaceChildren(`Entspannt: Egal, welches Ergebnis „${type.name}“ bringt – ${goal} im Zeugnis ${points ? 'bleiben' : 'bleibt'} dir sicher.`);
    } else {
      output.replaceChildren(
        `Für ${goal} im Zeugnis brauchst du in „${type.name}“ mindestens `,
        h('strong', {}, points ? `${formatGrade(answer.value, 'punkte')} Punkte` : `eine ${formatGrade(answer.value, 'noten')}`), '.');
    }
  };
  const select = (value, options, onChange) =>
    h('select', { value, onchange: (e) => { onChange(e.target.value); update(); } },
      options.map(([v, text]) => h('option', { value: v }, text)));
  update();
  return h('section', { class: 'card' },
    h('h2', {}, icon('target'), ' Wunschnoten-Rechner'),
    h('div', { class: 'three' },
      field('Ziel im Zeugnis', select(String(state.target), targets.map((t) => [String(t), points ? `${t} Punkte` : `Note ${t}`]), (v) => { state.target = Number(v); })),
      field('Nächste Leistung', select(state.typeId, settings.types.map((t) => [t.id, t.name]), (v) => { state.typeId = v; })),
      field('Zählt', select(String(state.factor), [['0.5', 'halb'], ['1', 'normal'], ['2', 'doppelt']], (v) => { state.factor = Number(v); }))),
    output);
}

export function subjectView(ctx, id) {
  const { subjects, settings } = ctx.data;
  const subject = subjects.find((s) => s.id === id);
  if (!subject) {
    return { title: 'Fach', content: emptyState('Fach nicht gefunden', 'Vielleicht wurde es gelöscht.', h('a', { class: 'btn', href: '#/faecher' }, 'Zu den Fächern')) };
  }
  const result = subjectResult(subject, ctx.grades, settings);
  const own = sortByDate(ctx.grades.filter((g) => g.subjectId === id));
  const history = subjectHistory(subject, ctx.grades, settings);
  const percent = (f) => `${Math.round(f * 100)} %`;
  const totalWeight = result.areas.reduce((s, a) => s + a.weight, 0);

  const head = h('section', { class: 'card subject-head', style: { '--subject': subject.color } },
    h('a', { href: '#/faecher', class: 'link back' }, icon('back', 16), 'Fächer'),
    h('div', { class: 'subject-title' },
      swatch(subject.color, subject.short),
      h('div', {},
        h('h2', {}, subject.name),
        h('p', { class: 'row-meta' }, `Profil: ${result.profile.name} · ${plural(result.count, 'Note', 'Noten')}`))),
    h('div', { class: 'subject-numbers' },
      h('div', {}, h('span', { class: 'stat-label' }, 'Schnitt'),
        h('span', { class: `hero-number small q${qualityOf(result.avg, settings.scale)}` }, formatNumber(result.avg))),
      h('div', {}, h('span', { class: 'stat-label' }, settings.scale === 'punkte' ? 'Zeugnispunkte' : 'Zeugnisnote'),
        h('span', { class: 'hero-number small' }, result.report ?? '–'))),
    h('div', { class: 'actions' },
      button('Note eintragen', { class: 'primary', onclick: () => ctx.openGradeForm({ subjectId: id }) }, 'plus'),
      button('Fach bearbeiten', { onclick: () => ctx.openSubjectForm(subject) }, 'edit')));

  const areas = h('section', { class: 'card' },
    h('h2', {}, 'So setzt sich der Schnitt zusammen'),
    h('ul', { class: 'areas' }, result.areas.map((area) => {
      const planned = totalWeight ? area.weight / totalWeight : 0;
      const shown = result.avg === null ? planned : area.share;
      return h('li', {},
        h('div', { class: 'area-line' },
          h('span', { class: 'area-name' }, area.name),
          h('strong', {}, formatNumber(area.avg))),
        h('div', { class: 'meter', style: { '--subject': subject.color } }, h('span', { style: { width: `${(shown * 100).toFixed(1)}%` } })),
        h('span', { class: 'row-meta' },
          result.avg !== null && area.avg === null && area.weight > 0
            ? `Zählt später ${percent(planned)} – noch keine Note`
            : `Zählt ${percent(shown)}${Math.abs(shown - planned) > 0.001 ? ` (geplant ${percent(planned)})` : ''}`));
    })),
    h('a', { class: 'link', href: '#/bewertung' }, 'Gewichtung ändern'));

  const dots = own.map((g) => ({
    date: g.date,
    value: convertValue(g.value, g.scale, settings.scale),
    label: g.title || settings.types.find((t) => t.id === g.typeId)?.name,
  }));

  const lists = result.areas.map((area) => area.items.length > 0 && h('section', { class: 'card' },
    h('h2', {}, area.name),
    h('ul', { class: 'rows' }, sortByDate(area.items.map((i) => i.grade)).reverse().map((g) => gradeRow(ctx, g, { showSubject: false })))));

  return {
    title: 'Fachübersicht',
    period: true,
    content: h('div', {},
      head,
      h('div', { class: 'columns' }, areas, calculator(ctx, result)),
      history.length > 1 && h('section', { class: 'card' },
        h('h2', {}, 'Verlauf'),
        lineChart({ line: history, dots, scale: settings.scale, lineLabel: 'Schnitt' })),
      own.length ? lists : emptyState('Noch keine Noten', 'In diesem Zeitraum ist für dieses Fach nichts eingetragen.')),
  };
}

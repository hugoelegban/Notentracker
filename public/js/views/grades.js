import { sortByDate } from '../calc.js';
import { h, button, gradeRow, emptyState, field, formatDate, plural } from '../ui.js';

const filter = { subject: '', type: '' };

export function gradesView(ctx) {
  const { subjects, settings } = ctx.data;
  if (!subjects.some((s) => s.id === filter.subject)) filter.subject = '';
  if (!settings.types.some((t) => t.id === filter.type)) filter.type = '';

  const list = h('div', {});
  const draw = () => {
    const shown = sortByDate(ctx.grades)
      .reverse()
      .filter((g) => (!filter.subject || g.subjectId === filter.subject) && (!filter.type || g.typeId === filter.type));
    const months = new Map();
    for (const g of shown) {
      const month = g.date.slice(0, 7);
      if (!months.has(month)) months.set(month, []);
      months.get(month).push(g);
    }
    list.replaceChildren(...(shown.length
      ? [h('p', { class: 'hint' }, plural(shown.length, 'Eintrag', 'Einträge')),
        ...[...months].map(([month, grades]) => h('section', { class: 'card' },
          h('h2', {}, formatDate(`${month}-01`, { month: 'long', year: 'numeric' })),
          h('ul', { class: 'rows' }, grades.map((g) => gradeRow(ctx, g)))))]
      : [emptyState('Keine Noten gefunden', 'Ändere den Filter oder trage eine neue Note ein.',
        button('Note eintragen', { class: 'primary', onclick: () => ctx.openGradeForm() }, 'plus'))]));
  };
  draw();

  const select = (key, all, options) => h('select', {
    value: filter[key], onchange: (e) => { filter[key] = e.target.value; draw(); },
  }, h('option', { value: '' }, all), options.map((o) => h('option', { value: o.id }, o.name)));

  return {
    title: 'Alle Noten',
    period: true,
    content: h('div', { class: 'narrow' },
      h('div', { class: 'two filters' },
        field('Fach', select('subject', 'Alle Fächer', subjects)),
        field('Art', select('type', 'Alle Arten', settings.types))),
      list),
  };
}

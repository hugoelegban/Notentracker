import { subjectResult } from '../calc.js';
import { h, button, swatch, averageBadge, emptyState, plural } from '../ui.js';

export function subjectCard(result, settings) {
  const { subject, avg, report, count, areas } = result;
  const parts = areas.filter((a) => a.avg !== null).map((a) => `${a.name.split(' ')[0]} ${a.avg.toFixed(1).replace('.', ',')}`);
  return h('a', { class: 'card subject-card', href: `#/fach/${subject.id}`, style: { '--subject': subject.color } },
    swatch(subject.color, subject.short),
    h('span', { class: 'subject-text' },
      h('span', { class: 'subject-name' }, subject.name),
      h('span', { class: 'row-meta' },
        count ? `${plural(count, 'Note', 'Noten')} · Zeugnis ${report ?? '–'}` : 'Noch keine Noten',
        subject.weight !== 1 ? ` · Gewicht ×${String(subject.weight).replace('.', ',')}` : ''),
      parts.length > 1 && h('span', { class: 'row-meta' }, parts.join(' · '))),
    averageBadge(avg, settings.scale, 'big'));
}

export function subjectsView(ctx) {
  const { subjects, settings } = ctx.data;
  const actions = [
    button('Fach anlegen', { class: 'primary', onclick: () => ctx.openSubjectForm() }, 'plus'),
    button('Aus Datei importieren', { onclick: () => ctx.navigate('#/daten') }, 'upload'),
  ];
  if (!subjects.length) {
    return { title: 'Fächer', content: emptyState('Noch keine Fächer', 'Lege dein erstes Fach an oder importiere eine Liste.', ...actions) };
  }
  const results = subjects.map((s) => subjectResult(s, ctx.grades, settings));
  const group = (label, list) => list.length > 0 && h('section', {},
    h('h2', {}, label), h('div', { class: 'subject-grid' }, list.map((r) => subjectCard(r, settings))));
  const kursstufe = settings.preset === 'bw-ks';
  return {
    title: 'Fächer',
    period: true,
    content: h('div', {},
      h('div', { class: 'actions' }, actions),
      group(kursstufe ? 'Leistungsfächer' : 'Hauptfächer', results.filter((r) => r.subject.core)),
      group(kursstufe ? 'Basisfächer' : 'Nebenfächer', results.filter((r) => !r.subject.core))),
  };
}

// Startpunkt: lädt den Stand, wählt anhand der Adresse die Ansicht und zeichnet sie.
import { api } from './api.js';
import { schoolYearOf, schoolYearLabel, halfOf, filterPeriod, profileFor } from './calc.js';
import { h, button, icon, segmented, emptyState, todayIso, toast } from './ui.js';
import { openGradeForm, openSubjectForm, openYearForm } from './forms.js';
import { homeView } from './views/home.js';
import { subjectsView } from './views/subjects.js';
import { subjectView } from './views/subject.js';
import { gradesView } from './views/grades.js';
import { rulesView, hasUnsavedRules } from './views/rules.js';
import { dataView } from './views/data.js';

const main = document.getElementById('main');
const titleEl = document.getElementById('title');
const periodEl = document.getElementById('period');

let all = null; // alles vom Server, über alle Schuljahre
let data = null; // Ausschnitt des gewählten Schuljahrs: { settings, subjects, grades }
let period = null; // { year, half }; half === null heißt "Standard dieses Jahres"
let lastRoute = null;

const ctx = {
  get all() { return all; },
  get data() { return data; },
  get period() { return period; },
  get grades() { return filterPeriod(data.grades, period, data.settings.halfStart); },
  profileOf: (subject) => profileFor(subject, data.settings),
  navigate: (hash) => { location.hash = hash; },
  resetPeriod: () => { if (period) period.half = null; },
  setYear,
  openYearForm: (year) => openYearForm(ctx, year),
  reload,
  openGradeForm: (options) => openGradeForm(ctx, options),
  openSubjectForm: (subject) => openSubjectForm(ctx, subject),
};

/** Wählt das Schuljahr (heutiges, sonst das neueste) und schneidet die Daten darauf zu. */
function select() {
  const years = all.years.map((y) => y.year);
  const now = schoolYearOf(todayIso());
  if (!period || !years.includes(period.year)) {
    period = { year: years.includes(now) ? now : Math.max(...years), half: null };
  }
  const { settings } = all.years.find((y) => y.year === period.year);
  const subjects = all.subjects.filter((s) => s.year === period.year);
  const ids = new Set(subjects.map((s) => s.id));
  data = { settings, subjects, grades: all.grades.filter((g) => ids.has(g.subjectId)) };
  if (period.half === null) {
    const today = todayIso();
    period.half = settings.periodDefault === 'half' && period.year === now ? halfOf(today, settings.halfStart) : 0;
  }
}

function setYear(year) {
  let target = location.hash;
  if (target.startsWith('#/fach/')) {
    // Auf der Fachseite zum gleichnamigen Fach des anderen Jahres wechseln.
    const current = all.subjects.find((s) => s.id === target.split('/')[2]);
    const twin = all.subjects.find((s) => s.year === year && s.name === current?.name);
    target = twin ? `#/fach/${twin.id}` : '#/faecher';
  }
  period = { year, half: null };
  if (target !== location.hash) location.hash = target;
  else render();
}

function periodControls(withHalf) {
  const years = all.years.map((y) => y.year).sort((a, b) => b - a);
  const yearSelect = h('select', {
    'aria-label': 'Schuljahr', class: 'year-select', value: String(period.year),
    onchange: (e) => {
      if (e.target.value === 'neu') {
        e.target.value = String(period.year);
        openYearForm(ctx);
      } else setYear(Number(e.target.value));
    },
  },
  years.map((y) => h('option', { value: String(y) }, schoolYearLabel(y))),
  h('option', { value: 'neu' }, '+ Neues Jahr'));
  return [
    yearSelect,
    withHalf && segmented('Zeitraum', [[0, 'Jahr'], [1, '1. Hj.'], [2, '2. Hj.']], period.half, (v) => { period.half = v; render(); }),
  ].filter(Boolean);
}

function render() {
  if (!all) return;
  const [, route = '', id] = location.hash.split('/');
  // Ein Lesezeichen auf ein Fach aus einem anderen Jahr schaltet das Jahr um.
  const linked = route === 'fach' && all.subjects.find((s) => s.id === id);
  if (linked && period && linked.year !== period.year) period = { year: linked.year, half: null };
  select();
  const views = {
    '': homeView, faecher: subjectsView, fach: subjectView, noten: gradesView, bewertung: rulesView, daten: dataView,
  };
  const view = (Object.hasOwn(views, route) ? views[route] : homeView)(ctx, id);
  titleEl.textContent = view.title;
  document.title = `${view.title} · Notentracker`;
  periodEl.replaceChildren(...periodControls(view.period));
  periodEl.hidden = false;
  main.replaceChildren(view.content);
  const section = route === 'fach' ? 'faecher' : route;
  for (const link of document.querySelectorAll('[data-nav]')) {
    if (link.dataset.nav === section) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  }
  if (lastRoute !== location.hash) {
    if (lastRoute !== null) window.scrollTo(0, 0);
    lastRoute = location.hash;
  }
}

let snapshot = '';

async function reload({ onlyIfChanged = false } = {}) {
  const next = await api.state();
  const text = JSON.stringify(next);
  if (onlyIfChanged && text === snapshot) return;
  snapshot = text;
  all = next;
  render();
}

async function start() {
  try {
    await reload();
  } catch (error) {
    main.replaceChildren(emptyState('Keine Verbindung', error.message, button('Erneut versuchen', { class: 'primary', onclick: start })));
  }
}

for (const slot of document.querySelectorAll('[data-icon]')) slot.prepend(icon(slot.dataset.icon, Number(slot.dataset.size ?? 22)));
for (const add of document.querySelectorAll('[data-add]')) add.addEventListener('click', () => data && ctx.openGradeForm({ subjectId: location.hash.startsWith('#/fach/') ? location.hash.split('/')[2] : null }));

window.addEventListener('hashchange', () => {
  // „Zurück“ am Handy soll nicht die Seite hinter einem offenen Fenster wechseln.
  for (const dialog of document.querySelectorAll('dialog[open]')) dialog.close();
  render();
});
window.addEventListener('beforeunload', (e) => { if (hasUnsavedRules()) e.preventDefault(); });

// Wenn man vom Handy zum PC wechselt: beim Zurückkommen neu laden.
document.addEventListener('visibilitychange', () => {
  const editing = document.querySelector('dialog[open]') || location.hash === '#/bewertung' || location.hash === '#/daten';
  if (document.visibilityState === 'visible' && all && !editing) {
    reload({ onlyIfChanged: true }).catch((error) => toast(error.message, 'error'));
  }
});

start();

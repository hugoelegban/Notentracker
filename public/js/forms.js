// Dialoge zum Eintragen und Bearbeiten von Noten und Fächern.
import { api } from './api.js';
import { PALETTE, autoShort, nextColor, parseGradeInput, gradeChoices, formatGrade } from './model.js';
import { filterPeriod, profileFor, schoolYearOf, schoolYearLabel } from './calc.js';
import { h, button, field, segmented, openDialog, confirmDialog, toast, todayIso, swatch } from './ui.js';

const remember = {
  get: (key) => { try { return localStorage.getItem(`nt-${key}`); } catch { return null; } },
  set: (key, value) => { try { localStorage.setItem(`nt-${key}`, value); } catch { /* egal */ } },
};

/** Führt eine Speicheraktion aus und verhindert doppelte Klicks. */
async function busy(control, action) {
  control.disabled = true;
  try {
    await action();
  } catch (error) {
    toast(error.message, 'error');
  } finally {
    control.disabled = false;
  }
}

export function openGradeForm(ctx, { grade = null, subjectId = null } = {}) {
  const { subjects, settings } = ctx.data;
  if (!subjects.length) {
    toast('Lege zuerst ein Fach an.', 'error');
    ctx.openSubjectForm();
    return;
  }
  const has = (list, id) => list.some((x) => x.id === id);
  const scale = grade?.scale ?? settings.scale;
  const draft = {
    subjectId: grade?.subjectId ?? subjectId ?? (has(subjects, remember.get('subject')) ? remember.get('subject') : subjects[0].id),
    typeId: grade?.typeId ?? (has(settings.types, remember.get('type')) ? remember.get('type') : settings.types[0].id),
    value: grade?.value ?? null,
    factor: grade?.factor ?? 1,
  };

  const chosen = subjects.find((s) => s.id === draft.subjectId);
  const dot = swatch(chosen.color, chosen.short);
  const subjectSelect = h('select', {
    value: draft.subjectId,
    onchange: (e) => {
      draft.subjectId = e.target.value;
      const next = subjects.find((s) => s.id === draft.subjectId);
      dot.style.setProperty('--subject', next.color);
      dot.textContent = next.short;
    },
  }, subjects.map((s) => h('option', { value: s.id }, s.name)));

  const choices = gradeChoices(scale);
  const grid = h('div', { class: `grade-grid ${scale}`, role: 'group', 'aria-label': 'Note auswählen' });
  const markChoice = () => {
    [...grid.children].forEach((b, i) => b.setAttribute('aria-pressed', String(choices[i] === draft.value)));
  };
  const input = h('input', {
    type: 'text', class: 'grade-input', autocomplete: 'off', inputmode: scale === 'punkte' ? 'numeric' : 'text',
    placeholder: scale === 'punkte' ? '0 – 15' : 'z. B. 2+ oder 2,3',
    'aria-label': 'Note als Text',
    value: grade ? formatGrade(grade.value, scale) : '',
    oninput: (e) => {
      draft.value = parseGradeInput(e.target.value, scale);
      e.target.setAttribute('aria-invalid', String(e.target.value.trim() !== '' && draft.value === null));
      markChoice();
    },
  });
  for (const value of choices) {
    grid.append(h('button', {
      type: 'button',
      onclick: () => {
        draft.value = value;
        input.value = formatGrade(value, scale);
        input.setAttribute('aria-invalid', 'false');
        markChoice();
      },
    }, formatGrade(value, scale)));
  }
  markChoice();

  const factors = [[0.5, 'halb'], [1, 'normal'], [2, 'doppelt']];
  if (!factors.some(([f]) => f === draft.factor)) factors.push([draft.factor, `×${String(draft.factor).replace('.', ',')}`]);

  // Das Datum muss ins gewählte Schuljahr passen; außerhalb wird die nächstliegende Grenze vorgeschlagen.
  const { year } = ctx.period;
  const [first, last] = [`${year}-08-01`, `${year + 1}-07-31`];
  const today = todayIso();
  const suggested = today < first ? first : today > last ? last : today;
  const date = h('input', { type: 'date', required: true, value: grade?.date ?? suggested, min: first, max: last });
  const otherYear = year !== schoolYearOf(today) &&
    h('p', { class: 'year-note' }, `Du bearbeitest das Schuljahr ${schoolYearLabel(year)}.`);
  const title = h('input', { type: 'text', maxlength: 100, placeholder: 'z. B. Lineare Funktionen', value: grade?.title ?? '' });
  const note = h('textarea', { rows: 2, maxlength: 500 }, grade?.note ?? '');

  const save = button('Speichern', { class: 'primary', type: 'submit', form: 'grade-form' });
  // Kein Absende-Knopf: Die Eingabetaste soll immer „Speichern“ auslösen.
  let wantNext = false;
  const saveNext = !grade && button('Speichern & weitere', {
    onclick: () => { wantNext = true; form.requestSubmit(); },
  });

  const form = h('form', {
    id: 'grade-form', novalidate: true,
    onsubmit: (e) => {
      e.preventDefault();
      const again = wantNext;
      wantNext = false;
      if (save.disabled) return;
      if (draft.value === null) {
        toast(scale === 'punkte' ? 'Bitte Punkte von 0 bis 15 wählen.' : 'Bitte eine gültige Note wählen.', 'error');
        input.focus();
        return;
      }
      if (!date.value) { toast('Bitte ein Datum wählen.', 'error'); return; }
      if (date.value < first || date.value > last) {
        toast(`Das Datum liegt nicht im Schuljahr ${schoolYearLabel(year)}.`, 'error');
        return;
      }
      if (saveNext) saveNext.disabled = true;
      busy(save, async () => {
        const payload = { ...draft, scale, date: date.value, title: title.value, note: note.value };
        const saved = await api.saveGrade(grade?.id, payload);
        remember.set('subject', saved.subjectId);
        remember.set('type', saved.typeId);
        await ctx.reload();
        const visible = filterPeriod([saved], ctx.period, ctx.data.settings.halfStart).length > 0;
        const message = visible ? 'Note gespeichert' : 'Gespeichert – liegt außerhalb des gewählten Zeitraums';
        if (again) {
          draft.value = null;
          input.value = '';
          title.value = '';
          note.value = '';
          markChoice();
          subjectSelect.focus();
        } else dialog.close();
        toast(message);
      }).finally(() => { if (saveNext) saveNext.disabled = false; });
    },
  },
    otherYear,
    field('Fach', h('div', { class: 'with-swatch' }, dot, subjectSelect)),
    h('div', { class: 'field' }, h('span', { class: 'field-label' }, 'Art'),
      segmented('Art der Leistung', settings.types.map((t) => [t.id, t.name]), draft.typeId, (v) => { draft.typeId = v; }, 'wrap')),
    h('div', { class: 'field' },
      h('span', { class: 'field-label' }, scale === 'punkte' ? 'Notenpunkte' : 'Note'), grid, input),
    h('div', { class: 'two' }, field('Datum', date), field('Thema (optional)', title)),
    h('div', { class: 'field' }, h('span', { class: 'field-label' }, 'Zählt innerhalb ihrer Art'),
      segmented('Gewicht dieser Note', factors, draft.factor, (v) => { draft.factor = v; })),
    field('Notiz (optional)', note),
  );

  const remove = grade && button('Löschen', {
    class: 'danger ghost left',
    onclick: async () => {
      const ok = await confirmDialog({ title: 'Note löschen?', text: 'Diese Note wird endgültig entfernt.', confirm: 'Löschen', danger: true });
      if (!ok) return;
      busy(remove, async () => {
        await api.deleteGrade(grade.id);
        await ctx.reload();
        dialog.close();
        toast('Note gelöscht');
      });
    },
  }, 'trash');

  const dialog = openDialog({
    title: grade ? 'Note bearbeiten' : 'Note eintragen',
    body: form,
    footer: [remove, saveNext, save],
  });
}

export function openYearForm(ctx, preselect) {
  const { years, subjects } = ctx.all;
  const filled = [...new Set(subjects.map((s) => s.year))].sort((a, b) => b - a);
  const now = schoolYearOf(todayIso());
  const newest = Math.max(...years.map((y) => y.year));
  // Anlegen lässt sich jedes Jahr, das noch keine Fächer hat.
  const options = [];
  for (let y = Math.max(newest, now) + 2; y >= now - 6; y--) if (!filled.includes(y)) options.push(y);
  const wanted = [preselect, filled.length ? filled[0] + 1 : now, options[0]].find((y) => options.includes(y));

  const yearSelect = h('select', { value: String(wanted) },
    options.map((y) => h('option', { value: String(y) }, schoolYearLabel(y))));
  const source = h('select', { value: String(filled[0] ?? '') },
    filled.map((y) => h('option', { value: String(y) }, `Aus ${schoolYearLabel(y)}`)),
    h('option', { value: '' }, 'Nichts – leer starten'));
  const withSubjects = h('input', { type: 'checkbox', checked: true });
  const withSubjectsRow = h('label', { class: 'check' }, withSubjects, h('span', {}, 'Auch die Fächer übernehmen'));
  const toggle = () => { withSubjectsRow.hidden = source.value === ''; };
  source.addEventListener('change', toggle);
  toggle();

  const save = button('Schuljahr anlegen', { class: 'primary', type: 'submit', form: 'year-form' });
  const form = h('form', {
    id: 'year-form', novalidate: true,
    onsubmit: (e) => {
      e.preventDefault();
      busy(save, async () => {
        const year = Number(yearSelect.value);
        await api.createYear(year, source.value ? Number(source.value) : null, withSubjects.checked);
        await ctx.reload();
        dialog.close();
        ctx.setYear(year);
        toast(`Schuljahr ${schoolYearLabel(year)} angelegt`);
      });
    },
  },
    field('Neues Schuljahr', yearSelect),
    field('Bewertung übernehmen', source),
    withSubjectsRow,
    h('p', { class: 'hint' }, 'Noten werden nie kopiert. Änderungen im neuen Jahr lassen die alten Jahre unverändert.'));

  const dialog = openDialog({ title: 'Neues Schuljahr', body: form, footer: [save] });
}

export function openSubjectForm(ctx, subject = null) {
  const { subjects, settings } = ctx.data;
  const draft = {
    color: subject?.color ?? nextColor(subjects.map((s) => s.color)),
    core: subject?.core ?? false,
  };

  const name = h('input', { type: 'text', maxlength: 60, required: true, placeholder: 'z. B. Mathematik', value: subject?.name ?? '' });
  const short = h('input', { type: 'text', maxlength: 6, placeholder: 'automatisch', value: subject?.short ?? '' });
  name.addEventListener('input', () => { short.placeholder = name.value.trim() ? autoShort(name.value) : 'automatisch'; });

  const colors = h('div', { class: 'colors', role: 'group', 'aria-label': 'Farbe wählen' });
  const custom = h('input', { type: 'color', value: draft.color, 'aria-label': 'Eigene Farbe' });
  const markColor = () => {
    for (const b of colors.querySelectorAll('button')) b.setAttribute('aria-pressed', String(b.dataset.color === draft.color));
    custom.classList.toggle('active', !PALETTE.includes(draft.color));
  };
  for (const color of PALETTE) {
    colors.append(h('button', {
      type: 'button', 'data-color': color, 'aria-label': `Farbe ${color}`, style: { '--subject': color },
      onclick: () => { draft.color = color; custom.value = color; markColor(); },
    }));
  }
  custom.addEventListener('input', () => { draft.color = custom.value; markColor(); });
  colors.append(custom);
  markColor();

  const profileSelect = h('select', {},
    h('option', { value: '' }, 'Automatisch'),
    settings.profiles.map((p) => h('option', { value: p.id }, p.name)));
  profileSelect.value = subject?.profileId ?? '';
  const profileHint = h('span', { class: 'hint' });
  const updateHint = () => {
    const used = profileFor({ core: draft.core, profileId: profileSelect.value || null }, settings);
    profileHint.textContent = `Noten werden nach dem Profil „${used.name}“ gewichtet.`;
  };
  profileSelect.addEventListener('change', updateHint);
  updateHint();

  const kursstufe = settings.preset === 'bw-ks';
  const weight = h('input', { type: 'text', inputmode: 'decimal', autocomplete: 'off', value: String(subject?.weight ?? 1).replace('.', ',') });
  const save = button('Speichern', { class: 'primary', type: 'submit', form: 'subject-form' });

  const form = h('form', {
    id: 'subject-form', novalidate: true,
    onsubmit: (e) => {
      e.preventDefault();
      if (!name.value.trim()) { toast('Bitte gib einen Fachnamen ein.', 'error'); name.focus(); return; }
      const factor = weight.value.trim() === '' ? 1 : Number(weight.value.replace(',', '.'));
      if (!(factor >= 0 && factor <= 10)) { toast('Das Gewicht muss eine Zahl von 0 bis 10 sein.', 'error'); weight.focus(); return; }
      busy(save, async () => {
        await api.saveSubject(subject?.id, {
          year: ctx.period.year, name: name.value, short: short.value, color: draft.color, core: draft.core,
          profileId: profileSelect.value || null, weight: factor,
        });
        await ctx.reload();
        dialog.close();
        toast(subject ? 'Fach gespeichert' : 'Fach angelegt');
      });
    },
  },
    h('div', { class: 'two name-row' }, field('Name', name), field('Kürzel', short)),
    h('div', { class: 'field' }, h('span', { class: 'field-label' }, 'Farbe'), colors),
    h('div', { class: 'field' }, h('span', { class: 'field-label' }, 'Art des Fachs'),
      segmented('Art des Fachs', kursstufe ? [[true, 'Leistungsfach'], [false, 'Basisfach']] : [[true, 'Hauptfach'], [false, 'Nebenfach']],
        draft.core, (v) => { draft.core = v; updateHint(); })),
    h('div', { class: 'field' }, field('Bewertungsprofil', profileSelect), profileHint),
    field('Gewicht im Gesamtschnitt', weight, '1 = normal, 2 = doppelt, 0 = zählt nicht mit.'),
  );

  const remove = subject && button('Löschen', {
    class: 'danger ghost left',
    onclick: async () => {
      const count = ctx.data.grades.filter((g) => g.subjectId === subject.id).length;
      const ok = await confirmDialog({
        title: `${subject.name} löschen?`,
        text: count ? `Dabei werden auch alle ${count} eingetragenen Noten dieses Fachs endgültig gelöscht.` : 'Das Fach wird entfernt.',
        confirm: 'Löschen', danger: true,
      });
      if (!ok) return;
      busy(remove, async () => {
        await api.deleteSubject(subject.id);
        dialog.close();
        ctx.navigate('#/faecher');
        await ctx.reload();
        toast('Fach gelöscht');
      });
    },
  }, 'trash');

  const dialog = openDialog({ title: subject ? 'Fach bearbeiten' : 'Neues Fach', body: form, footer: [remove, save] });
}

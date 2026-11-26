// Das Bewertungsmenü: Änderungen werden erst in einem Entwurf gesammelt und dann gespeichert.
import { api } from '../api.js';
import { PRESETS, applyPreset, cleanSettings } from '../model.js';
import { profileFor, schoolYearLabel } from '../calc.js';
import { h, button, icon, field, segmented, confirmDialog, toast } from '../ui.js';

const drafts = new Map(); // je Schuljahr: { settings, subjectProfiles, base }

const changedProfiles = (draft) => Object.fromEntries(
  Object.entries(draft.subjectProfiles).filter(([id, profileId]) => profileId !== draft.base.profiles[id]));

const isDirty = (draft) =>
  JSON.stringify(draft.settings) !== draft.base.settings || Object.keys(changedProfiles(draft)).length > 0;

export const hasUnsavedRules = () => [...drafts.values()].some(isDirty);

/** Nach dem Einspielen einer Sicherung oder Löschen eines Jahres sind alte Entwürfe hinfällig. */
export const discardRules = () => drafts.clear();

function freshDraft(data) {
  const settings = structuredClone(data.settings);
  const subjectProfiles = Object.fromEntries(data.subjects.map((s) => [s.id, s.profileId]));
  return { settings, subjectProfiles, base: { settings: JSON.stringify(settings), profiles: { ...subjectProfiles } } };
}

const newId = (prefix) => `${prefix}-${Math.random().toString(36).slice(2, 8)}`;
const months = [['01', 'Januar'], ['02', 'Februar'], ['03', 'März'], ['04', 'April']];

export function rulesView(ctx) {
  const { data } = ctx;
  const { year } = ctx.period;
  let draft = drafts.get(year);
  if (!draft || !isDirty(draft)) drafts.set(year, (draft = freshDraft(data)));
  // Neu angelegte Fächer in einen offenen Entwurf übernehmen.
  // Profile, die hier nicht angefasst wurden, folgen dem aktuellen Stand der Fächer.
  for (const s of data.subjects) {
    if (draft.subjectProfiles[s.id] === draft.base.profiles[s.id]) {
      draft.subjectProfiles[s.id] = draft.base.profiles[s.id] = s.profileId;
    }
  }

  const root = h('div', { class: 'rules' });
  const saveBar = h('div', { class: 'savebar', hidden: true },
    h('span', {}, 'Ungespeicherte Änderungen'),
    h('div', { class: 'actions' },
      button('Verwerfen', { onclick: () => { drafts.set(year, (draft = freshDraft(ctx.data))); draw(); } }),
      button('Speichern', {
        class: 'primary',
        onclick: async (e) => {
          const btn = e.currentTarget;
          try {
            const clean = cleanSettings(draft.settings); // gleiche Prüfung wie auf dem Server
            btn.disabled = true;
            // Nur die hier geänderten Zuordnungen schicken.
            await api.saveSettings(year, clean, changedProfiles(draft));
            drafts.delete(year);
            ctx.resetPeriod();
            await ctx.reload();
            toast('Bewertung gespeichert');
          } catch (error) {
            toast(error.message, 'error');
          } finally {
            btn.disabled = false;
          }
        },
      })));

  const changed = () => { saveBar.hidden = !isDirty(draft); };

  const textInput = (value, label, onInput, max = 40) =>
    h('input', { type: 'text', maxlength: max, value, 'aria-label': label, oninput: (e) => { onInput(e.target.value); changed(); } });
  // Textfeld statt type=number: So klappt das Komma auch auf dem iPhone.
  const numberInput = (value, label, onInput, props = {}) =>
    h('input', {
      type: 'text', inputmode: 'decimal', autocomplete: 'off', value: String(value).replace('.', ','), 'aria-label': label, ...props,
      oninput: (e) => {
        const text = e.target.value.trim().replace(',', '.');
        const number = text === '' ? 0 : Number(text);
        // Unfertige Eingaben fallen beim Speichern durch die Prüfung auf.
        const valid = Number.isFinite(number);
        e.target.setAttribute('aria-invalid', String(!valid));
        onInput(valid ? number : -1);
        changed();
      },
    });
  const select = (value, options, onChange, label) =>
    h('select', { value, 'aria-label': label, onchange: (e) => { onChange(e.target.value); changed(); } },
      options.map(([v, text]) => h('option', { value: v }, text)));
  const iconButton = (name, label, onclick) =>
    h('button', { type: 'button', class: 'icon-btn', 'aria-label': label, title: label, onclick }, icon(name, 18));

  function presetCard() {
    const s = draft.settings;
    const preset = PRESETS.find((p) => p.id === s.preset);
    const picker = select(s.preset, PRESETS.map((p) => [p.id, p.label]), () => {}, 'Vorlage');
    return h('section', { class: 'card' },
      h('h2', {}, 'Bundesland & Vorlage'),
      h('div', { class: 'inline' }, picker,
        button('Vorlage anwenden', {
          onclick: async () => {
            const next = PRESETS.find((p) => p.id === picker.value);
            const ok = await confirmDialog({
              title: 'Vorlage anwenden?',
              text: `„${next.label}“ ersetzt Notensystem und Bewertungsprofile. Deine Noten und selbst angelegten Leistungsarten bleiben. Wirksam wird es erst mit „Speichern“.`,
              confirm: 'Anwenden',
            });
            if (!ok) { picker.value = draft.settings.preset; return; }
            draft.settings = applyPreset(draft.settings, picker.value);
            for (const id of Object.keys(draft.subjectProfiles)) draft.subjectProfiles[id] = null;
            draw();
          },
        })),
      h('p', {}, h('span', { class: 'chip' }, preset.binding), ' ', preset.info),
      preset.source && h('p', { class: 'hint' }, 'Quelle: ',
        h('a', { href: preset.source, target: '_blank', rel: 'noopener noreferrer', class: 'link' }, preset.sourceLabel)),
      h('p', { class: 'hint' }, 'Stand der Recherche: November 2026. Verbindlich ist immer, was deine Schule und deine Lehrkraft festlegen.'));
  }

  function basicsCard() {
    const s = draft.settings;
    const [month, day] = s.halfStart.split('-');
    const monthOptions = months.some(([m]) => m === month) ? months : [...months, [month, `Monat ${Number(month)}`]];
    const row = (label, control, hint) => h('div', { class: 'field' }, h('span', { class: 'field-label' }, label), control, hint && h('span', { class: 'hint' }, hint));
    return h('section', { class: 'card' },
      h('h2', {}, 'Grundeinstellungen'),
      h('div', { class: 'settings-grid' },
        row('Notensystem', segmented('Notensystem', [['noten', 'Noten 1–6'], ['punkte', 'Punkte 0–15']], s.scale, (v) => { s.scale = v; changed(); }),
          'Schon eingetragene Noten aus dem anderen System werden umgerechnet.'),
        row('Genau ,5 im Zeugnis', segmented('Rundung', [['besser', 'zur besseren'], ['schlechter', 'zur schlechteren']], s.rounding, (v) => { s.rounding = v; changed(); }),
          'In der Praxis entscheidet oft die Lehrkraft nach Gesamteindruck.'),
        row('Standardansicht', segmented('Standardzeitraum', [['year', 'Ganzes Schuljahr'], ['half', 'Aktuelles Halbjahr']], s.periodDefault, (v) => { s.periodDefault = v; changed(); })),
        row('2. Halbjahr beginnt am', h('div', { class: 'inline' },
          numberInput(Number(day), 'Tag', (v) => { s.halfStart = `${s.halfStart.slice(0, 2)}-${String(v).padStart(2, '0')}`; }, { inputmode: 'numeric', maxlength: 2, class: 'small-number' }),
          select(month, monthOptions, (v) => { s.halfStart = `${v}-${s.halfStart.slice(3)}`; }, 'Monat')),
          'Das Schuljahr selbst beginnt immer am 1. August.')));
  }

  function profileCard(p) {
    const s = draft.settings;
    const shares = h('div', { class: 'share-bar', 'aria-hidden': 'true' });
    const percents = new Map();
    const updateShares = () => {
      const total = p.areas.reduce((sum, a) => sum + Math.max(0, a.weight), 0);
      shares.replaceChildren(...p.areas.map((a, i) => h('span', { class: `seg s${i % 4}`, style: { 'flex-grow': String(total ? Math.max(0, a.weight) / total : 0) } })));
      for (const a of p.areas) {
        const el = percents.get(a.id);
        if (el) el.textContent = total ? `${(Math.round((Math.max(0, a.weight) / total) * 1000) / 10).toLocaleString('de-DE')} %` : '–';
      }
    };

    const areaRows = p.areas.map((a, i) => {
      const pct = h('strong', { class: 'percent' });
      percents.set(a.id, pct);
      return h('div', { class: 'area-edit' },
        h('i', { class: `key seg s${i % 4}` }),
        textInput(a.name, 'Name des Bereichs', (v) => { a.name = v; }),
        numberInput(a.weight, `Anteil ${a.name}`, (v) => { a.weight = v; updateShares(); }, { class: 'small-number' }),
        pct,
        p.areas.length > 1
          ? iconButton('trash', `Bereich ${a.name} löschen`, () => {
            p.areas = p.areas.filter((x) => x !== a);
            for (const rule of Object.values(p.rules)) if (rule.area === a.id) rule.area = p.areas[0].id;
            draw();
          })
          : h('span', {}));
    });

    const ruleRows = s.types.map((t) => {
      p.rules[t.id] ??= { area: p.areas.at(-1).id, factor: 1 };
      const rule = p.rules[t.id];
      return h('div', { class: 'rule-row' },
        h('span', { class: 'rule-name' }, t.name),
        select(rule.area, p.areas.map((a) => [a.id, a.name]), (v) => { rule.area = v; }, `Bereich für ${t.name}`),
        h('span', { class: 'factor' }, h('span', { 'aria-hidden': 'true' }, '×'),
          numberInput(rule.factor, `Faktor für ${t.name}`, (v) => { rule.factor = v; }, { class: 'small-number' })));
    });

    updateShares();
    const used = data.subjects.filter((subj) => profileFor({ ...subj, profileId: draft.subjectProfiles[subj.id] }, s).id === p.id);
    return h('section', { class: 'card profile' },
      h('div', { class: 'card-head' },
        textInput(p.name, 'Name des Profils', (v) => { p.name = v; }, 50),
        s.profiles.length > 1 && iconButton('trash', `Profil ${p.name} löschen`, async () => {
          const ok = await confirmDialog({ title: 'Profil löschen?', text: `Fächer mit „${p.name}“ nutzen danach das automatische Profil.`, confirm: 'Löschen', danger: true });
          if (!ok) return;
          s.profiles = s.profiles.filter((x) => x !== p);
          if (s.coreProfileId === p.id) s.coreProfileId = s.profiles[0].id;
          if (s.defaultProfileId === p.id) s.defaultProfileId = s.profiles.at(-1).id;
          for (const [id, pid] of Object.entries(draft.subjectProfiles)) if (pid === p.id) draft.subjectProfiles[id] = null;
          draw();
        })),
      h('p', { class: 'hint' }, used.length ? `Gilt für: ${used.map((x) => x.name).join(', ')}` : 'Wird gerade von keinem Fach genutzt.'),
      h('h3', {}, 'Wie viel zählt welcher Bereich?'),
      shares, areaRows,
      p.areas.length < 8 && button('Bereich hinzufügen', {
        class: 'ghost small',
        onclick: () => { p.areas.push({ id: newId('b'), name: 'Neuer Bereich', weight: 1 }); draw(); },
      }, 'plus'),
      h('h3', {}, 'Welche Leistung gehört wohin?'),
      h('p', { class: 'hint' }, 'Faktor = Gewicht innerhalb des Bereichs. Beispiel: Klassenarbeit ×1 und Kurztest ×0,5 heißt, ein Test zählt halb so viel. ×0 zählt gar nicht.'),
      ruleRows);
  }

  function defaultsCard() {
    const s = draft.settings;
    const kurs = s.preset === 'bw-ks';
    const options = s.profiles.map((p) => [p.id, p.name]);
    return h('section', { class: 'card' },
      h('h2', {}, 'Welches Fach nutzt welches Profil?'),
      h('div', { class: 'two' },
        field(kurs ? 'Automatisch für Leistungsfächer' : 'Automatisch für Hauptfächer', select(s.coreProfileId, options, (v) => { s.coreProfileId = v; draw(); })),
        field(kurs ? 'Automatisch für Basisfächer' : 'Automatisch für Nebenfächer', select(s.defaultProfileId, options, (v) => { s.defaultProfileId = v; draw(); }))),
      data.subjects.length
        ? h('div', { class: 'assign' }, data.subjects.map((subj) => h('div', { class: 'assign-row' },
          h('span', { class: 'assign-name' },
            h('i', { class: 'key', style: { background: subj.color } }),
            h('span', {}, subj.name,
              !draft.subjectProfiles[subj.id] && h('span', { class: 'assign-auto' },
                `nutzt: ${profileFor({ ...subj, profileId: null }, s).name}`))),
          select(draft.subjectProfiles[subj.id] ?? '',
            [['', 'Automatisch'], ...options],
            (v) => { draft.subjectProfiles[subj.id] = v || null; draw(); }, `Profil für ${subj.name}`))))
        : h('p', { class: 'hint' }, 'Noch keine Fächer angelegt.'));
  }

  function typesCard() {
    const s = draft.settings;
    const used = new Set(data.grades.map((g) => g.typeId));
    return h('section', { class: 'card' },
      h('h2', {}, 'Leistungsarten'),
      h('p', { class: 'hint' }, 'Benenne sie so, wie sie an deiner Schule heißen. Arten mit eingetragenen Noten lassen sich nicht löschen.'),
      h('div', { class: 'type-row type-head', 'aria-hidden': 'true' }, h('span', {}, 'Name'), h('span', {}, 'Kürzel'), h('span', {})),
      s.types.map((t) => h('div', { class: 'type-row' },
        textInput(t.name, 'Name der Leistungsart', (v) => { t.name = v; }),
        textInput(t.short, `Kürzel für ${t.name}`, (v) => { t.short = v; }, 6),
        !used.has(t.id) && s.types.length > 1
          ? iconButton('trash', `${t.name} löschen`, () => {
            s.types = s.types.filter((x) => x !== t);
            for (const p of s.profiles) delete p.rules[t.id];
            draw();
          })
          : h('span', {}))),
      s.types.length < 20 && button('Art hinzufügen', {
        class: 'ghost small',
        onclick: () => {
          const id = newId('art');
          s.types.push({ id, name: 'Neue Art', short: 'Neu' });
          for (const p of s.profiles) p.rules[id] = { area: p.areas.at(-1).id, factor: 1 };
          draw();
        },
      }, 'plus'));
  }

  function draw() {
    const s = draft.settings;
    root.replaceChildren(...[
      h('p', { class: 'year-note' }, `Diese Bewertung gilt nur für das Schuljahr ${schoolYearLabel(year)}.`),
      presetCard(),
      basicsCard(),
      h('h2', { class: 'section-title' }, 'Bewertungsprofile'),
      h('div', { class: 'profiles' }, s.profiles.map(profileCard)),
      s.profiles.length < 20 && button('Neues Profil', {
        onclick: () => {
          const copy = structuredClone(s.profiles[0]);
          copy.id = newId('p');
          copy.name = 'Neues Profil';
          s.profiles.push(copy);
          draw();
        },
      }, 'plus'),
      defaultsCard(),
      typesCard(),
      saveBar,
    ].filter(Boolean));
    changed();
  }

  draw();
  return { title: 'Bewertung', content: root };
}

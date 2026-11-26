import { api } from '../api.js';
import { IMPORT_TEMPLATE, parseSubjectsFile, formatGrade, nextColor, autoShort } from '../model.js';
import { schoolYearLabel, schoolYearOf, halfOf, sortByDate } from '../calc.js';
import { h, button, icon, swatch, segmented, confirmDialog, saveFile, toast, todayIso, plural } from '../ui.js';
import { discardRules } from './rules.js';

/** UTF-8 lesen; ältere Excel-Exporte sind oft Windows-1252. */
async function readText(file) {
  if (file.size > 5 * 1024 * 1024) throw new Error('Die Datei ist zu groß (höchstens 5 MB).');
  const bytes = await file.arrayBuffer();
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder('windows-1252').decode(bytes);
  }
}

function gradesCsv({ years, grades, subjects }) {
  const cell = (v) => {
    let text = String(v ?? '');
    // Verhindert, dass Tabellenprogramme Texte als Formel ausführen.
    if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
    return `"${text.replaceAll('"', '""')}"`;
  };
  const rows = [['Datum', 'Schuljahr', 'Halbjahr', 'Fach', 'Art', 'Note', 'System', 'Faktor', 'Thema', 'Notiz']];
  for (const g of sortByDate(grades)) {
    const settings = years.find((y) => y.year === schoolYearOf(g.date)).settings;
    rows.push([
      g.date, schoolYearLabel(schoolYearOf(g.date)), halfOf(g.date, settings.halfStart),
      subjects.find((s) => s.id === g.subjectId)?.name, settings.types.find((t) => t.id === g.typeId)?.name,
      formatGrade(g.value, g.scale), g.scale === 'punkte' ? 'Punkte' : 'Noten', String(g.factor).replace('.', ','), g.title, g.note,
    ]);
  }
  return `\uFEFF${rows.map((r) => r.map(cell).join(';')).join('\r\n')}`;
}

function importCard(ctx) {
  const preview = h('div', { 'aria-live': 'polite' });
  const area = h('textarea', { rows: 4, placeholder: 'Mathematik;blau;M;Hauptfach\nDeutsch;rot\nBiologie;#008300', 'aria-label': 'Fächerliste einfügen' });

  function show(text) {
    const { settings, subjects } = ctx.data;
    const { subjects: parsed, warnings } = parseSubjectsFile(text, settings.profiles);
    // Farben aus der Datei zählen als belegt, damit freie Farben nicht doppelt vergeben werden.
    const used = [...subjects.map((s) => s.color), ...parsed.map((e) => e.color).filter(Boolean)];
    const items = parsed.map((entry) => {
      const existing = subjects.find((s) => s.name.toLocaleLowerCase('de') === entry.name.toLocaleLowerCase('de'));
      const color = entry.color ?? existing?.color ?? nextColor(used);
      if (!existing) used.push(color);
      // Neue Fächer bekommen genau die Farbe aus der Vorschau.
      return { existing, data: existing ? entry : { ...entry, color } , color };
    });
    const confirm = items.length > 0 && button(`${plural(items.length, 'Fach', 'Fächer')} importieren`, {
      class: 'primary',
      onclick: async () => {
        confirm.disabled = true;
        try {
          const done = await api.importSubjects(ctx.period.year, items.map((i) => i.data));
          area.value = '';
          preview.replaceChildren();
          await ctx.reload();
          toast(`${done.created} neu angelegt, ${done.updated} aktualisiert`);
        } catch (error) {
          confirm.disabled = false;
          toast(error.message, 'error');
        }
      },
    }, 'upload');
    preview.replaceChildren(...[
      warnings.length > 0 && h('ul', { class: 'warnings' }, warnings.map((w) => h('li', {}, w))),
      items.length > 0 && h('ul', { class: 'rows preview' }, items.map(({ existing, data, color }) => {
        const core = data.core ?? existing?.core ?? false;
        return h('li', { class: 'row static' },
          swatch(color, data.short ?? existing?.short ?? autoShort(data.name)),
          h('span', { class: 'row-text' },
            h('span', { class: 'row-title' }, data.name),
            h('span', { class: 'row-meta' }, `${core ? 'Hauptfach' : 'Nebenfach'} · Gewicht ${String(data.weight ?? existing?.weight ?? 1).replace('.', ',')}`)),
          h('span', { class: 'chip' }, existing ? 'wird aktualisiert' : 'neu'));
      })),
      confirm,
    ].filter(Boolean));
  }

  const file = h('input', {
    type: 'file', accept: '.csv,.txt,.json,text/csv,text/plain,application/json', class: 'visually-hidden', id: 'subject-file',
    onchange: async (e) => {
      const chosen = e.target.files[0];
      e.target.value = '';
      if (!chosen) return;
      try { show(await readText(chosen)); } catch (error) { toast(error.message, 'error'); }
    },
  });
  const drop = h('label', { class: 'drop', for: 'subject-file' },
    h('strong', {}, 'Datei auswählen'),
    h('span', { class: 'hint' }, 'CSV, TXT oder JSON – am PC auch hierher ziehen'));
  drop.addEventListener('dragover', (e) => { e.preventDefault(); drop.classList.add('over'); });
  drop.addEventListener('dragleave', () => drop.classList.remove('over'));
  drop.addEventListener('drop', async (e) => {
    e.preventDefault();
    drop.classList.remove('over');
    const dropped = e.dataTransfer.files[0];
    if (!dropped) return;
    try { show(await readText(dropped)); } catch (error) { toast(error.message, 'error'); }
  });

  return h('section', { class: 'card' },
    h('h2', {}, 'Fächer importieren'),
    h('p', { class: 'year-note' }, `Importiert in das Schuljahr ${schoolYearLabel(ctx.period.year)}.`),
    h('p', {}, 'Eine Zeile pro Fach: ', h('code', {}, 'Name;Farbe;Kürzel;Art;Gewicht'), '. Nur der Name ist Pflicht. Vorhandene Fächer werden aktualisiert, Noten bleiben erhalten.'),
    file, drop,
    h('details', {}, h('summary', {}, 'Oder Liste hier einfügen'),
      area, h('div', { class: 'actions' }, button('Vorschau anzeigen', { onclick: () => show(area.value) }))),
    h('div', { class: 'actions' },
      button('Beispieldatei herunterladen', { class: 'ghost', onclick: () => saveFile('faecher-vorlage.csv', `\uFEFF${IMPORT_TEMPLATE}`, 'text/csv') }, 'data')),
    preview);
}

function backupCard(ctx) {
  const file = h('input', {
    type: 'file', accept: '.json,application/json', class: 'visually-hidden', id: 'backup-file',
    onchange: async (e) => {
      const chosen = e.target.files[0];
      e.target.value = '';
      if (!chosen) return;
      try {
        let backup;
        try { backup = JSON.parse((await readText(chosen)).replace(/^\uFEFF/, '')); } catch { throw new Error('Die Datei ist keine lesbare Sicherung.'); }
        if (backup?.app !== 'notentracker' || !Array.isArray(backup.years) || !Array.isArray(backup.grades) || !Array.isArray(backup.subjects)) {
          throw new Error('Das ist keine Notentracker-Sicherung.');
        }
        const ok = await confirmDialog({
          title: 'Sicherung einspielen?',
          text: `Alle jetzigen Schuljahre, Fächer und Noten werden durch den Stand der Datei ersetzt (${plural(backup.years.length, 'Schuljahr', 'Schuljahre')}, ${plural(backup.subjects.length, 'Fach', 'Fächer')}, ${plural(backup.grades.length, 'Note', 'Noten')}). Der alte Stand wird vorher auf dem Server gesichert.`,
          confirm: 'Ersetzen', danger: true,
        });
        if (!ok) return;
        await api.restore(backup);
        discardRules();
        ctx.resetPeriod();
        await ctx.reload();
        toast('Sicherung eingespielt');
      } catch (error) { toast(error.message, 'error'); }
    },
  });
  return h('section', { class: 'card' },
    h('h2', {}, 'Sichern & exportieren'),
    h('p', {}, 'Der Server legt automatisch jeden Tag, an dem sich etwas ändert, eine Sicherung an. Hier kannst du selbst eine herunterladen.'),
    h('div', { class: 'actions' },
      // Aus dem geladenen Stand erzeugt: Das iPhone erlaubt „Teilen“ nur direkt beim Antippen.
      button('Sicherung herunterladen', {
        onclick: () => saveFile(`notentracker-${todayIso()}.json`,
          JSON.stringify({ app: 'notentracker', version: 1, exportedAt: new Date().toISOString(), ...ctx.all }, null, 2), 'application/json'),
      }),
      h('label', { class: 'btn', for: 'backup-file' }, 'Sicherung einspielen'), file,
      button('Noten als Tabelle (CSV)', { onclick: () => saveFile(`noten-${todayIso()}.csv`, gradesCsv(ctx.all), 'text/csv') })));
}

function yearsCard(ctx) {
  const { years, subjects, grades } = ctx.all;
  const rows = [...years].sort((a, b) => b.year - a.year).map(({ year }) => {
    const own = subjects.filter((s) => s.year === year);
    const ids = new Set(own.map((s) => s.id));
    const count = grades.filter((g) => ids.has(g.subjectId)).length;
    const label = schoolYearLabel(year);
    const active = year === ctx.period.year;
    return h('li', { class: 'year-row' },
      h('span', { class: 'row-text' },
        h('span', { class: 'row-title' }, label),
        h('span', { class: 'row-meta' }, `${plural(own.length, 'Fach', 'Fächer')} · ${plural(count, 'Note', 'Noten')}`)),
      active ? h('span', { class: 'chip' }, 'ausgewählt') : button('Öffnen', { class: 'small-inline', onclick: () => ctx.setYear(year) }),
      h('button', {
        type: 'button', class: 'icon-btn', 'aria-label': `Schuljahr ${label} löschen`, title: 'Löschen',
        onclick: async () => {
          const ok = await confirmDialog({
            title: `Schuljahr ${label} löschen?`,
            text: `Dabei werden ${plural(own.length, 'Fach', 'Fächer')} und ${plural(count, 'Note', 'Noten')} gelöscht. Der Server sichert den Stand vorher.`,
            confirm: 'Löschen', danger: true,
          });
          if (!ok) return;
          try {
            await api.deleteYear(year);
            discardRules();
            await ctx.reload();
            toast('Schuljahr gelöscht');
          } catch (error) { toast(error.message, 'error'); }
        },
      }, icon('trash', 18)));
  });
  return h('section', { class: 'card' },
    h('h2', {}, 'Schuljahre'),
    h('p', {}, 'Jedes Schuljahr hat eigene Fächer, Noten und eine eigene Bewertung.'),
    h('ul', { class: 'rows' }, rows),
    h('div', { class: 'actions' }, button('Neues Schuljahr', { class: 'primary', onclick: () => ctx.openYearForm() }, 'plus')));
}

function appearanceCard() {
  let current = 'auto';
  try { current = localStorage.getItem('nt-theme') ?? 'auto'; } catch { /* egal */ }
  return h('section', { class: 'card' },
    h('h2', {}, 'Aussehen'),
    segmented('Farbschema', [['auto', 'Wie das Gerät'], ['light', 'Hell'], ['dark', 'Dunkel']], current, (v) => window.setTheme(v)),
    h('p', { class: 'hint' }, 'Gilt nur für dieses Gerät. Tipp fürs iPhone: In Safari auf „Teilen“ tippen und „Zum Home-Bildschirm“ wählen, dann öffnet sich der Tracker wie eine App.'));
}

export function dataView(ctx) {
  return { title: 'Daten', content: h('div', { class: 'narrow' }, yearsCard(ctx), importCard(ctx), backupCard(ctx), appearanceCard()) };
}

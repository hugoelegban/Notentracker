// Prüft die Oberfläche in echten Browsergrößen: Bedienung, Fehler, Überläufe, Screenshots.
// Läuft mit Testdaten in einem Wegwerf-Ordner, nie mit deinen echten Noten.
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium, webkit, devices } from 'playwright';
import { openStore } from '../server/db.js';
import { createApp } from '../server/server.js';
import { IMPORT_TEMPLATE, PRESETS, parseSubjectsFile, defaultSettings, applyPreset } from '../public/js/model.js';

const shots = fileURLToPath(new URL('../screenshots/', import.meta.url));
rmSync(shots, { recursive: true, force: true });
mkdirSync(shots, { recursive: true });

const dir = mkdtempSync(join(tmpdir(), 'noten-ui-'));
const store = openStore(dir);
const server = createApp(store);
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}`;

const { schoolYearOf, schoolYearLabel } = await import('../public/js/calc.js');
// Alle Testdaten liegen im laufenden Schuljahr, damit die Prüfung auch nächstes Jahr funktioniert.
const Y = schoolYearOf(new Date().toLocaleDateString('sv-SE'));
const current = () => {
  const state = store.snapshot();
  const subjects = state.subjects.filter((s) => s.year === Y);
  const ids = new Set(subjects.map((s) => s.id));
  return { settings: state.years.find((y) => y.year === Y).settings, subjects, grades: state.grades.filter((g) => ids.has(g.subjectId)) };
};
const wipe = () => store.restore({ app: 'notentracker', version: 1, years: [{ year: Y, settings: defaultSettings() }], subjects: [], grades: [] });

const problems = [];
const note = (message) => { if (!problems.includes(message)) problems.push(message); };

function seed() {
  wipe();
  const { subjects } = parseSubjectsFile(IMPORT_TEMPLATE, defaultSettings().profiles);
  store.importSubjects(Y, subjects);
  store.createSubject({ year: Y, name: 'Naturwissenschaft und Technik (Profilfach)', short: 'NwT', color: '#0e8fa8', core: true });
  store.createYear({ year: Y - 1, copyFrom: Y, copySubjects: true });
  const list = store.snapshot().subjects;
  const add = (name, typeId, value, monthDay, title = '', extra = {}, year = Y) =>
    store.createGrade({
      subjectId: list.find((s) => s.name === name && s.year === year).id, typeId, value, scale: 'noten',
      date: `${Number(monthDay.slice(0, 2)) >= 8 ? year : year + 1}-${monthDay}`, title, ...extra,
    });
  add('Mathematik', 'ka', 2.25, '09-28', 'Lineare Funktionen');
  add('Mathematik', 'kt', 1.75, '10-08', 'Kopfrechnen');
  add('Mathematik', 'muendlich', 2, '10-20');
  add('Mathematik', 'ka', 1.5, '11-17', 'Gleichungssysteme mit zwei Variablen und Anwendungsaufgaben', { note: 'Aufgabe 4 war schwer, beim nächsten Mal Probe machen.' });
  add('Deutsch', 'ka', 3, '10-05', 'Erörterung');
  add('Deutsch', 'muendlich', 2.5, '11-02');
  add('Englisch', 'ka', 2, '10-13', 'Unit 1');
  add('Englisch', 'kt', 3.25, '11-09', 'Vocabulary');
  add('Englisch', 'muendlich', 1.75, '11-20');
  add('Französisch', 'ka', 3.5, '10-22');
  add('Französisch', 'kt', 4, '11-12');
  add('Biologie', 'kt', 1, '10-01', 'Zelle');
  add('Biologie', 'gfs', 1.25, '11-05', 'Referat: Fotosynthese');
  add('Geschichte', 'ka', 4.5, '11-10');
  add('Physik', 'muendlich', 5, '11-24');
  add('Mathematik', 'ka', 3, '03-10', 'Aus dem Vorjahr', {}, Y - 1);
}

/** Sucht Dinge, die über den Rand ragen oder abgeschnitten sind, und zu kleine Knöpfe. */
async function checkLayout(page, label) {
  const found = await page.evaluate(() => {
    const out = [];
    const width = document.documentElement.clientWidth;
    if (document.documentElement.scrollWidth > width) out.push(`Seite ist ${document.documentElement.scrollWidth - width}px zu breit`);
    const root = document.querySelector('dialog[open]') ?? document.body;
    const name = (el) => `${el.tagName.toLowerCase()}.${[...el.classList].join('.')} „${(el.textContent || el.value || el.getAttribute('aria-label') || '').trim().slice(0, 40)}“`;
    for (const el of root.querySelectorAll('*')) {
      if (el.closest('.visually-hidden, [hidden]') || el.classList.contains('visually-hidden')) continue;
      const box = el.getBoundingClientRect();
      if (!box.width || !box.height) continue;
      if (box.right > width + 0.5 || box.left < -0.5) out.push(`ragt aus dem Bild: ${name(el)}`);
      const style = getComputedStyle(el);
      if (el.matches('button, .btn, .badge, .chip, .swatch, h1, h2, h3, .stat-value, .percent') && el.scrollWidth > el.clientWidth + 1 && style.display !== 'inline') {
        out.push(`Text passt nicht hinein: ${name(el)} (${el.scrollWidth} > ${el.clientWidth})`);
      }
      if (el.matches('button, .btn, select, input:not([type=file])') && !el.matches('.visually-hidden, .check input') && (box.height < 32 || box.width < 30)) {
        out.push(`zu klein zum Antippen: ${name(el)} ${Math.round(box.width)}×${Math.round(box.height)}`);
      }
      // Abgeschnittene Eingaben und Auswahllisten
      if (el.matches('input[type=text]') && el.value && el.scrollWidth > el.clientWidth + 1) out.push(`Eingabe abgeschnitten: ${name(el)}`);
      if (el.matches('select')) {
        const pen = document.createElement('canvas').getContext('2d');
        pen.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
        const room = el.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
        const text = el.options[el.selectedIndex]?.text ?? '';
        if (pen.measureText(text).width > room) out.push(`Auswahl abgeschnitten: „${text}“ (${Math.round(room)}px Platz)`);
      }
      // Kinder, die aus ihrer Karte herausragen
      const card = el.parentElement?.closest('.card, .dialog');
      if (card) {
        const c = card.getBoundingClientRect();
        if (box.right > c.right + 1 || box.left < c.left - 1) out.push(`ragt aus der Karte: ${name(el)}`);
      }
    }
    return out;
  });
  for (const f of found) note(`${label}: ${f}`);
}

// Playwright fügt beim Fotografieren in WebKit selbst ein Stylesheet ein, das unsere
// Sicherheitsregel zu Recht ablehnt. Nur diese Meldung in diesem Moment wird übergangen.
let capturing = false;

async function shot(page, label, options) {
  capturing = true;
  try {
    await capture(page, label, options);
    await page.waitForTimeout(60);
  } finally {
    capturing = false;
  }
}

async function capture(page, label, { full = true } = {}) {
  await page.waitForTimeout(120);
  await checkLayout(page, label);
  if (full && !(await page.locator('dialog[open]').count())) {
    // Feste Leisten würden in der Ganzseiten-Aufnahme mitten im Bild stehen: Fenster auf Seitenhöhe ziehen.
    const size = page.viewportSize();
    const height = await page.evaluate(() => document.documentElement.scrollHeight);
    await page.setViewportSize({ width: size.width, height: Math.max(size.height, height) });
    await page.waitForTimeout(150);
    await page.screenshot({ caret: 'initial', path: `${shots}${label}.png` });
    await page.setViewportSize(size);
  } else {
    await page.screenshot({ caret: 'initial', path: `${shots}${label}.png` });
  }
}

const browser = await chromium.launch();

async function open(options, engine = browser) {
  const context = await engine.newContext({ locale: 'de-DE', timezoneId: 'Europe/Berlin', acceptDownloads: true, ...options });
  const page = await context.newPage();
  page.on('console', (m) => { if (capturing && m.text().startsWith('Refused to apply a stylesheet')) return; if (['error', 'warning'].includes(m.type())) note(`Konsole (${m.type()}): ${m.text()}`); });
  page.on('pageerror', (e) => note(`Skriptfehler: ${e.message}`));
  return { context, page };
}

const goto = async (page, hash) => {
  await page.goto(`${base}/${hash}`);
  await page.waitForSelector('#main > :not(.loading)');
};

const sizes = {
  handy: { ...devices['iPhone 13'] },
  klein: { viewport: { width: 320, height: 640 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 },
  tablet: { viewport: { width: 820, height: 1100 }, hasTouch: true },
  laptop: { viewport: { width: 1024, height: 720 } },
  pc: { viewport: { width: 1440, height: 900 } },
};

try {
  /* 1. Erster Start ohne Daten */
  for (const [size, options] of [['handy', sizes.handy], ['pc', sizes.pc]]) {
    const { context, page } = await open(options);
    await goto(page, '');
    await shot(page, `${size}-0-erster-start`);
    await context.close();
  }

  /* 2. Bedienung: Beispielfächer, Note eintragen, bearbeiten, löschen */
  {
    const { context, page } = await open(sizes.handy);
    // Hier den normalen Download prüfen; das iOS-Teilen-Menü kommt weiter unten.
    await context.addInitScript(() => { navigator.canShare = undefined; });
    await goto(page, '');
    await page.getByRole('button', { name: 'Beispielfächer übernehmen' }).click();
    await page.getByText('Noch nichts eingetragen').waitFor();
    assert.equal(current().subjects.length, 8);
    await shot(page, 'handy-0b-ohne-noten');

    await page.locator('.tabbar [data-add]').click();
    await shot(page, 'handy-1-dialog-leer');
    await page.getByRole('button', { name: 'Speichern', exact: true }).click();
    await page.getByText('Bitte eine gültige Note wählen.').waitFor();
    await page.getByRole('combobox', { name: 'Fach' }).selectOption({ label: 'Deutsch' });
    await page.getByRole('button', { name: 'Mündliche Note' }).click();
    await page.getByRole('button', { name: '2+', exact: true }).click();
    assert.equal(await page.getByLabel('Note als Text').inputValue(), '2+');
    await page.getByLabel('Thema (optional)').fill('<img src=x onerror=alert(1)>');
    await shot(page, 'handy-1b-dialog-ausgefuellt');
    await page.getByRole('button', { name: 'Speichern & weitere' }).click();
    await page.getByText('Note gespeichert').waitFor();
    await page.getByLabel('Note als Text').fill('2-3');
    await page.getByRole('button', { name: 'Speichern', exact: true }).click();
    await page.locator('dialog').waitFor({ state: 'detached' });
    const { grades } = current();
    assert.deepEqual(grades.map((g) => [g.typeId, g.value]).sort(), [['muendlich', 1.75], ['muendlich', 2.5]]);
    assert.equal(await page.locator('.hero-number').textContent(), '2,13');
    assert.equal(await page.locator('#main img').count(), 0, 'Eingaben dürfen kein HTML werden');

    await page.locator('button.row', { hasText: '<img' }).click();
    await page.getByLabel('Note als Text').fill('1');
    await page.getByRole('button', { name: 'Speichern', exact: true }).click();
    await page.locator('dialog').waitFor({ state: 'detached' });
    assert.ok(store.snapshot().grades.some((g) => g.value === 1));

    await page.locator('button.row', { hasText: '<img' }).click();
    await page.getByRole('button', { name: 'Löschen' }).click();
    await page.locator('dialog', { hasText: 'Note löschen?' }).getByRole('button', { name: 'Löschen' }).click();
    await page.locator('dialog').first().waitFor({ state: 'detached' });
    assert.equal(store.snapshot().grades.length, 1);

    /* Fach anlegen */
    await goto(page, '#/faecher');
    await page.getByRole('button', { name: 'Fach anlegen' }).click();
    await page.getByLabel('Name', { exact: true }).fill('Informatik');
    await shot(page, 'handy-2-fach-dialog');
    await page.getByRole('button', { name: 'Speichern', exact: true }).click();
    await page.locator('dialog').waitFor({ state: 'detached' });
    assert.ok(store.snapshot().subjects.some((s) => s.name === 'Informatik' && s.short === 'Inf'));

    /* Datei importieren */
    await goto(page, '#/daten');
    const file = join(dir, 'meine-faecher.csv');
    writeFileSync(file, Buffer.from('Fach;Farbe;Art\r\nFranzösisch;pink;Hauptfach\r\nEthik;türkis;Nebenfach\r\nChemie;neonbunt\r\n', 'latin1'));
    await page.locator('#subject-file').setInputFiles(file);
    await page.getByRole('button', { name: '3 Fächer importieren' }).waitFor();
    await shot(page, 'handy-3-import-vorschau');
    await page.getByRole('button', { name: '3 Fächer importieren' }).click();
    await page.getByText('2 neu angelegt, 1 aktualisiert').waitFor();
    const french = store.snapshot().subjects.find((s) => s.name === 'Französisch');
    assert.equal(french.color, '#e87ba4', 'Windows-Umlaute und Farbe aus der Datei');

    /* Sicherung herunterladen und wieder einspielen */
    const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Sicherung herunterladen' }).click()]);
    const backupFile = join(dir, 'sicherung.json');
    await download.saveAs(backupFile);
    assert.equal(JSON.parse(readFileSync(backupFile, 'utf8')).app, 'notentracker');
    await page.locator('#backup-file').setInputFiles(backupFile);
    await page.getByRole('button', { name: 'Ersetzen' }).click();
    await page.getByText('Sicherung eingespielt').waitFor();
    const [csv] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Noten als Tabelle (CSV)' }).click()]);
    const csvFile = join(dir, 'noten.csv');
    await csv.saveAs(csvFile);
    assert.match(readFileSync(csvFile, 'utf8'), /"Deutsch";"Mündliche Note";"2–3"/);

    /* Bewertung ändern und speichern */
    await goto(page, '#/bewertung');
    const share = page.getByLabel('Anteil Schriftlich').first();
    await share.fill('3');
    await page.locator('.savebar').waitFor();
    assert.equal(await page.locator('.percent').first().textContent(), '75 %');
    await shot(page, 'handy-4-bewertung-geaendert', { full: false });
    // Entwurf bleibt beim Seitenwechsel erhalten
    await page.locator('.tabbar [data-nav=""]').click();
    await page.locator('.tabbar [data-nav="bewertung"]').click();
    assert.equal(await page.getByLabel('Anteil Schriftlich').first().inputValue(), '3');
    await page.locator('.savebar').getByRole('button', { name: 'Speichern' }).click();
    await page.getByText('Bewertung gespeichert').waitFor();
    assert.equal(current().settings.profiles[0].areas[0].weight, 3);

    /* Vorlage wechseln */
    await page.getByLabel('Vorlage', { exact: true }).selectOption('be-go');
    await page.getByRole('button', { name: 'Vorlage anwenden' }).click();
    await page.getByRole('button', { name: 'Anwenden', exact: true }).click();
    await page.locator('.savebar').getByRole('button', { name: 'Speichern' }).click();
    await page.getByText('Bewertung gespeichert').waitFor();
    assert.equal(current().settings.scale, 'punkte');
    await shot(page, 'handy-4b-berlin');

    /* Eigene Leistungsart und neues Profil */
    await page.getByRole('button', { name: 'Art hinzufügen' }).click();
    await page.getByLabel('Name der Leistungsart').last().fill('Vokabeltest');
    await page.getByRole('button', { name: 'Neues Profil' }).click();
    await page.getByRole('button', { name: 'Bereich hinzufügen' }).last().click();
    await page.locator('.savebar').getByRole('button', { name: 'Speichern' }).click();
    await page.getByText('Bewertung gespeichert').waitFor();
    assert.equal(current().settings.profiles.length, 3);

    /* Dunkelmodus bleibt nach Neuladen */
    await goto(page, '#/daten');
    await page.getByRole('button', { name: 'Dunkel' }).click();
    await page.reload();
    assert.equal(await page.evaluate(() => document.documentElement.dataset.theme), 'dark');
    await context.close();
  }

  /* 3. Alle Seiten mit Testdaten, hell und dunkel */
  seed();
  const math = current().subjects.find((s) => s.name === 'Mathematik');
  const pages = [['start', ''], ['faecher', '#/faecher'], ['mathe', `#/fach/${math.id}`], ['noten', '#/noten'], ['bewertung', '#/bewertung'], ['daten', '#/daten']];

  for (const [size, options] of Object.entries(sizes)) {
    for (const colorScheme of ['light', 'dark']) {
      if (colorScheme === 'dark' && !['handy', 'pc'].includes(size)) continue;
      const { context, page } = await open({ ...options, colorScheme });
      for (const [name, hash] of pages) {
        await goto(page, hash);
        await shot(page, `${size}-${colorScheme === 'dark' ? 'dunkel-' : ''}${name}`);
      }
      await goto(page, '');
      await page.locator(size === 'handy' || size === 'klein' || size === 'tablet' ? '.tabbar [data-add]' : '.sidebar [data-add]').click();
      await shot(page, `${size}-${colorScheme === 'dark' ? 'dunkel-' : ''}dialog`);
      const save = await page.getByRole('button', { name: 'Speichern', exact: true }).boundingBox();
      if (save.y + save.height > page.viewportSize().height) note(`${size}: Speichern-Knopf liegt außerhalb des Bildschirms`);
      await page.keyboard.press('Escape');
      await context.close();
    }
  }

  /* 4. Diagramm-Tooltip und Wunschnoten-Rechner */
  {
    const { context, page } = await open(sizes.pc);
    await goto(page, `#/fach/${math.id}`);
    const chart = page.locator('.plot svg');
    await chart.scrollIntoViewIfNeeded();
    const box = await chart.boundingBox();
    await page.mouse.move(box.x + box.width * 0.5, box.y + box.height / 2);
    await page.locator('.tooltip:not([hidden])').waitFor();
    await page.screenshot({ caret: 'initial', path: `${shots}pc-tooltip.png` });
    await chart.focus();
    await page.keyboard.press('ArrowLeft');
    await page.getByLabel('Ziel im Zeugnis').selectOption('1');
    assert.match(await page.locator('.wish-result').textContent(), /Zeugnis/);

    /* Gewichtungsbalken müssen die Anteile zeigen (Hauptfach 2 : 1) */
    const shares = await page.locator('.meter span').evaluateAll((els) =>
      els.map((e) => Math.round((e.getBoundingClientRect().width / e.parentElement.getBoundingClientRect().width) * 100)));
    assert.deepEqual(shares, [67, 33]);

    /* Eingabetaste speichert genau einmal und schließt */
    const count = store.snapshot().grades.length;
    await page.locator('.sidebar [data-add]').click();
    await page.getByLabel('Note als Text').fill('2');
    await page.getByLabel('Note als Text').press('Enter');
    await page.locator('dialog').waitFor({ state: 'detached' });
    assert.equal(store.snapshot().grades.length, count + 1);
    assert.equal(current().grades.filter((g) => g.date === new Date().toLocaleDateString('sv-SE')).length, 1);
    store.deleteGrade(current().grades.find((g) => g.date === new Date().toLocaleDateString('sv-SE')).id);

    /* Offener Bewertungs-Entwurf überschreibt keine Änderung am Fach */
    await goto(page, '#/bewertung');
    await page.getByLabel('Anteil Schriftlich').first().fill('3');
    await page.locator('.sidebar [data-nav="faecher"]').click();
    await page.locator('.subject-card', { hasText: 'Deutsch' }).click();
    await page.getByRole('button', { name: 'Fach bearbeiten' }).click();
    await page.getByLabel('Bewertungsprofil').selectOption('neben');
    await page.getByRole('button', { name: 'Speichern', exact: true }).click();
    await page.locator('dialog').waitFor({ state: 'detached' });
    await page.locator('.sidebar [data-nav="bewertung"]').click();
    await page.locator('.savebar').getByRole('button', { name: 'Speichern' }).click();
    await page.getByText('Bewertung gespeichert').waitFor();
    assert.equal(current().subjects.find((s) => s.name === 'Deutsch').profileId, 'neben');
    assert.equal(current().settings.profiles[0].areas[0].weight, 3);

    /* „Zurück“ schließt ein offenes Fenster */
    await page.locator('.sidebar [data-add]').click();
    await page.goBack();
    await page.locator('dialog').waitFor({ state: 'detached' });
    store.saveSettings(Y, defaultSettings(), { [current().subjects.find((s) => s.name === 'Deutsch').id]: null });

    /* Zeitraum wechseln */
    await goto(page, '#/noten');
    assert.equal(await page.locator('button.row').count(), 15);
    await page.getByLabel('Schuljahr', { exact: true }).selectOption(String(Y - 1));
    assert.equal(await page.locator('button.row').count(), 1);
    await page.getByLabel('Schuljahr', { exact: true }).selectOption(String(Y));
    await page.getByRole('button', { name: '2. Hj.' }).click();
    await page.getByText('Keine Noten gefunden').waitFor();
    await context.close();
  }

  /* Alle Vorlagen im Bewertungsmenü, schmal und mittel (lange Namen) */
  for (const preset of PRESETS) {
    store.saveSettings(Y, applyPreset(current().settings, preset.id));
    for (const size of ['klein', 'tablet']) {
      const { context, page } = await open(sizes[size]);
      await goto(page, '#/bewertung');
      await shot(page, `${size}-vorlage-${preset.id}`);
      await context.close();
    }
  }

  /* Neues Schuljahr über die Kopfzeile anlegen */
  seed();
  store.deleteYear(Y - 1);
  {
    const { context, page } = await open(sizes.handy);
    await goto(page, '');
    const before = current();
    await page.getByLabel('Schuljahr', { exact: true }).selectOption('neu');
    await page.getByRole('combobox', { name: 'Neues Schuljahr' }).waitFor();
    assert.equal(await page.getByRole('combobox', { name: 'Neues Schuljahr' }).inputValue(), String(Y + 1));
    await shot(page, 'handy-5-neues-jahr');
    await page.getByRole('button', { name: 'Schuljahr anlegen' }).click();
    await page.getByText(`Schuljahr ${schoolYearLabel(Y + 1)} angelegt`).waitFor();
    assert.equal(await page.getByLabel('Schuljahr', { exact: true }).inputValue(), String(Y + 1));
    const next = store.snapshot().subjects.filter((s) => s.year === Y + 1);
    assert.equal(next.length, before.subjects.length);

    /* Ins neue Jahr eintragen: Datum wird in das Jahr gelegt */
    await page.locator('.tabbar [data-add]').click();
    assert.equal(await page.getByLabel('Datum').inputValue(), `${Y + 1}-08-01`);
    await shot(page, 'handy-5b-note-neues-jahr');
    await page.getByRole('button', { name: '2', exact: true }).click();
    await page.getByRole('button', { name: 'Speichern', exact: true }).click();
    await page.locator('dialog').waitFor({ state: 'detached' });
    assert.equal(await page.locator('.hero-number').textContent(), '2,00');

    /* Bewertung im neuen Jahr ändern lässt das alte Jahr unberührt */
    await goto(page, '#/bewertung');
    await page.getByLabel('Schuljahr', { exact: true }).selectOption(String(Y + 1));
    await page.getByLabel('Vorlage', { exact: true }).selectOption('bw-ks');
    await page.getByRole('button', { name: 'Vorlage anwenden' }).click();
    await page.getByRole('button', { name: 'Anwenden', exact: true }).click();
    await page.locator('.savebar').getByRole('button', { name: 'Speichern' }).click();
    await page.getByText('Bewertung gespeichert').waitFor();
    assert.equal(await page.getByLabel('Schuljahr', { exact: true }).inputValue(), String(Y + 1), 'Jahr bleibt gewählt');
    assert.equal(store.snapshot().years.find((y) => y.year === Y + 1).settings.scale, 'punkte');
    assert.deepEqual(current(), before);

    /* Fachseite: Jahr wechseln führt zum gleichnamigen Fach */
    await goto(page, `#/fach/${before.subjects[0].id}`);
    await page.getByLabel('Schuljahr', { exact: true }).selectOption(String(Y + 1));
    await page.waitForURL(new RegExp(next.find((s) => s.name === before.subjects[0].name).id));

    /* Jahr löschen */
    await goto(page, '#/daten');
    await shot(page, 'handy-5c-schuljahre');
    await page.getByRole('button', { name: `Schuljahr ${schoolYearLabel(Y + 1)} löschen` }).click();
    await page.getByRole('button', { name: 'Löschen', exact: true }).click();
    await page.getByText('Schuljahr gelöscht').waitFor();
    assert.equal(store.snapshot().years.length, 1);
    await context.close();
  }

  /* Im August erinnert die App an das neue Schuljahr; ein leeres Jahr lässt sich befüllen */
  {
    const { context, page } = await open(sizes.pc);
    await page.clock.setFixedTime(new Date(`${Y + 1}-09-15T10:00:00`));
    await goto(page, '');
    await page.getByRole('button', { name: 'Neues Schuljahr anlegen' }).waitFor();
    await shot(page, 'pc-5-neues-jahr-hinweis');
    store.createYear({ year: Y + 1 });
    await page.reload();
    await page.getByRole('button', { name: /übernehmen$/ }).first().waitFor();
    await shot(page, 'pc-5b-leeres-jahr');
    await page.getByRole('button', { name: `Fächer & Bewertung aus ${schoolYearLabel(Y)} übernehmen` }).click();
    await page.getByText('Noch nichts eingetragen').waitFor();
    assert.equal(store.snapshot().subjects.filter((s) => s.year === Y + 1).length, current().subjects.length);
    store.deleteYear(Y + 1);
    await context.close();
  }

  /* iPhone und iPad mit WebKit, der Engine von Safari */
  seed();
  const safari = await webkit.launch();
  try {
    const apple = {
      'ios-se': 'iPhone SE', 'ios-13': 'iPhone 13', 'ios-promax': 'iPhone 15 Pro Max',
      'ios-quer': 'iPhone 13 landscape', 'ios-ipad': 'iPad (gen 7)',
    };
    const mathId = current().subjects.find((s) => s.name === 'Mathematik').id;
    for (const [size, device] of Object.entries(apple)) {
      assert.ok(devices[device], device);
      for (const colorScheme of size === 'ios-13' ? ['light', 'dark'] : ['light']) {
        const { context, page } = await open({ ...devices[device], colorScheme }, safari);
        const label = colorScheme === 'dark' ? `${size}-dunkel` : size;
        for (const [name, hash] of [['start', ''], ['faecher', '#/faecher'], ['mathe', `#/fach/${mathId}`], ['noten', '#/noten'], ['bewertung', '#/bewertung'], ['daten', '#/daten']]) {
          await goto(page, hash);
          await shot(page, `${label}-${name}`, { full: false });
        }
        await goto(page, '');
        await page.locator('.tabbar [data-add]').tap();
        await shot(page, `${label}-dialog`);
        const save = await page.getByRole('button', { name: 'Speichern', exact: true }).boundingBox();
        if (save.y + save.height > page.viewportSize().height + 0.5) note(`${label}: Speichern-Knopf liegt außerhalb des Bildschirms`);
        await page.getByLabel('Datum').scrollIntoViewIfNeeded();
        await shot(page, `${label}-dialog-unten`);
        const small = await page.evaluate(() => [...document.querySelectorAll('input, select, textarea')]
          .filter((el) => parseFloat(getComputedStyle(el).fontSize) < 16).length);
        if (small) note(`${label}: ${small} Felder unter 16px – Safari würde hineinzoomen`);
        await context.close();
      }
    }

    /* Bedienen auf dem iPhone: antippen, speichern, teilen */
    const { context, page } = await open(devices['iPhone 13'], safari);
    await context.addInitScript(() => {
      window.shared = [];
      navigator.canShare = () => true;
      navigator.share = async ({ files }) => { window.shared.push({ name: files[0].name, text: await files[0].text() }); };
    });
    await goto(page, '');
    const count = current().grades.length;
    await page.locator('.tabbar [data-add]').tap();
    await page.getByRole('button', { name: '1–2', exact: true }).tap();
    await page.getByRole('button', { name: 'Speichern', exact: true }).tap();
    await page.locator('dialog').waitFor({ state: 'detached' });
    assert.equal(current().grades.length, count + 1);
    await page.locator('.tabbar [data-nav="bewertung"]').tap();
    await page.getByLabel('Faktor für Kurztest').first().fill('0,25');
    await page.locator('.savebar').getByRole('button', { name: 'Speichern' }).tap();
    await page.getByText('Bewertung gespeichert').waitFor();
    assert.equal(current().settings.profiles[0].rules.kt.factor, 0.25, 'Komma wird verstanden');
    await page.locator('.tabbar [data-nav="daten"]').tap();
    await page.getByRole('button', { name: 'Sicherung herunterladen' }).tap();
    await page.waitForFunction(() => window.shared.length === 1);
    const shared = await page.evaluate(() => window.shared[0]);
    assert.match(shared.name, /^notentracker-.*\.json$/);
    store.restore(JSON.parse(shared.text));
    await context.close();
  } finally {
    await safari.close();
  }

  /* 5. Kursstufe in Punkten */
  store.saveSettings(Y, applyPreset(current().settings, 'bw-ks'));
  for (const [size, options] of [['handy', sizes.handy], ['pc', sizes.pc]]) {
    const { context, page } = await open(options);
    await goto(page, '');
    await shot(page, `${size}-punkte-start`);
    await page.locator(size === 'pc' ? '.sidebar [data-add]' : '.tabbar [data-add]').click();
    await shot(page, `${size}-punkte-dialog`);
    await context.close();
  }
} finally {
  await browser.close();
  server.closeAllConnections();
  server.close();
  store.close();
  rmSync(dir, { recursive: true, force: true });
}

if (problems.length) {
  console.log(`${problems.length} Auffälligkeiten:\n- ${problems.join('\n- ')}`);
  process.exitCode = 1;
} else console.log('Oberflächenprüfung ohne Auffälligkeiten.');

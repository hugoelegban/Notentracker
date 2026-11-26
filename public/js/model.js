// Datenmodell, Bundesland-Vorlagen, Eingabe-Parser und Prüfungen.
// Wird vom Browser UND vom Server benutzt – deshalb ohne DOM- oder Node-Abhängigkeiten.

export const SCALES = {
  noten: { id: 'noten', label: 'Noten 1–6', min: 0.75, max: 6 },
  punkte: { id: 'punkte', label: 'Notenpunkte 0–15', min: 0, max: 15 },
};

/* ---------- Noten lesen und anzeigen ---------- */

/** Liest "2", "2,5", "2+", "2-", "2-3" bzw. Punkte. Gibt null zurück, wenn ungültig. */
export function parseGradeInput(input, scale) {
  const text = String(input ?? '').trim().replace(/[–—]/g, '-').replace(/\s+/g, '');
  if (!text) return null;
  let value = null;
  if (scale === 'punkte') {
    const m = text.match(/^(\d{1,2}(?:[.,]\d{1,2})?)(?:P|NP|Punkte)?$/i);
    if (m) value = Number(m[1].replace(',', '.'));
  } else {
    let m;
    if ((m = text.match(/^([1-6])([+-])$/))) {
      value = Number(m[1]) + (m[2] === '+' ? -0.25 : 0.25);
    } else if ((m = text.match(/^([1-6])[-/]([1-6])$/))) {
      if (Number(m[2]) - Number(m[1]) === 1) value = Number(m[1]) + 0.5;
    } else if (/^[0-6](?:[.,]\d{1,2})?$/.test(text)) {
      value = Number(text.replace(',', '.'));
    }
  }
  if (value === null || !isValidValue(value, scale)) return null;
  return value;
}

export function isValidValue(value, scale) {
  const s = SCALES[scale];
  return !!s && Number.isFinite(value) && value >= s.min && value <= s.max;
}

export function formatNumber(value, decimals = 2) {
  if (value === null || value === undefined || !Number.isFinite(value)) return '–';
  return value.toFixed(decimals).replace('.', ',');
}

/** Einzelnote anzeigen: 1,75 → "2+", 2,5 → "2–3", 2,3 → "2,3" */
export function formatGrade(value, scale) {
  if (value === null || value === undefined || !Number.isFinite(value)) return '–';
  const trim = (v) => String(Math.round(v * 100) / 100).replace('.', ',');
  if (scale === 'punkte') return trim(value);
  const quarter = Math.round(value * 4);
  if (Math.abs(value * 4 - quarter) < 1e-6) {
    const whole = Math.floor(quarter / 4);
    switch (quarter % 4) {
      case 0: return String(whole);
      case 1: return `${whole}-`;
      case 2: return `${whole}–${whole + 1}`;
      default: return `${whole + 1}+`;
    }
  }
  return trim(value);
}

/** Auswahlknöpfe zum schnellen Eintragen, von der besten zur schlechtesten Note. */
export function gradeChoices(scale) {
  if (scale === 'punkte') return Array.from({ length: 16 }, (_, i) => 15 - i);
  return Array.from({ length: 21 }, (_, i) => 1 + i * 0.25);
}

// Punkte → Note mit Tendenz (15 = 1+, 14 = 1, 13 = 1-, …, 0 = 6)
const POINT_NOTES = [6, 5.25, 5, 4.75, 4.25, 4, 3.75, 3.25, 3, 2.75, 2.25, 2, 1.75, 1.25, 1, 0.75];

export function convertValue(value, from, to) {
  if (from === to) return value;
  if (from === 'punkte') {
    const lo = Math.floor(value);
    const hi = Math.ceil(value);
    return POINT_NOTES[lo] + (POINT_NOTES[hi] - POINT_NOTES[lo]) * (value - lo);
  }
  if (value >= POINT_NOTES[0]) return 0;
  for (let p = 1; p <= 15; p++) {
    if (value >= POINT_NOTES[p]) {
      return p - (value - POINT_NOTES[p]) / (POINT_NOTES[p - 1] - POINT_NOTES[p]);
    }
  }
  return 15;
}

/* ---------- Vorlagen ---------- */

const type = (id, name, short) => ({ id, name, short });

const typeNames = (ka = 'Klassenarbeit', kaShort = 'KA', kt = 'Kurztest', ktShort = 'KT') => [
  type('ka', ka, kaShort),
  type('kt', kt, ktShort),
  type('muendlich', 'Mündliche Note', 'Mdl'),
  type('gfs', 'GFS / Referat', 'GFS'),
  type('sonstig', 'Sonstiges', 'Sonst'),
];

/** rules: { artId: [bereichId, faktor] } */
function profile(id, name, areas, rules) {
  return {
    id,
    name,
    areas: areas.map(([aid, aname, weight]) => ({ id: aid, name: aname, weight })),
    rules: Object.fromEntries(Object.entries(rules).map(([k, [area, factor]]) => [k, { area, factor }])),
  };
}

const writtenOral = (id, name, w, o, extra = {}) =>
  profile(id, name, [['schriftlich', 'Schriftlich', w], ['muendlich', 'Mündlich & Sonstiges', o]], {
    ka: ['schriftlich', 1],
    kt: ['schriftlich', 0.5],
    gfs: ['schriftlich', 1],
    muendlich: ['muendlich', 1],
    sonstig: ['muendlich', 1],
    ...extra,
  });

const examGeneral = (id, name, examName, w, o, generalName = 'Allgemeiner Teil') =>
  profile(id, name, [['klausur', examName, w], ['allgemein', generalName, o]], {
    ka: ['klausur', 1],
    kt: ['allgemein', 1],
    gfs: ['allgemein', 1],
    muendlich: ['allgemein', 1],
    sonstig: ['allgemein', 1],
  });

export const PRESETS = [
  {
    id: 'bw-sek1',
    state: 'Baden-Württemberg',
    label: 'BW · Klasse 5 bis 10/11',
    binding: 'Vorschlag',
    info: 'Noten 1–6, im Zeugnis nur ganze Noten. Wie schriftlich und mündlich gewichtet werden, ist nicht vorgeschrieben: Deine Lehrkraft gibt es zu Beginn des Unterrichts bekannt (§ 7 NVO). Die Werte hier (Hauptfach 2 : 1, Nebenfach 1 : 1, Kurztest halb) sind nur ein üblicher Startpunkt.',
    source: 'https://www.hans-baldung-gymnasium.de/regelungen/notenverordnung',
    sourceLabel: 'Notenbildungsverordnung §§ 5–10 (Abschrift einer Schule)',
    scale: 'noten',
    periodDefault: 'year',
    types: typeNames(),
    profiles: [writtenOral('haupt', 'Hauptfach', 2, 1), writtenOral('neben', 'Nebenfach', 1, 1)],
    core: 'haupt',
    other: 'neben',
  },
  {
    id: 'bw-ks',
    state: 'Baden-Württemberg',
    label: 'BW · Kursstufe',
    binding: 'Vorschlag',
    info: 'Notenpunkte 0–15, jedes Halbjahr zählt für sich. Die GFS ist hier wie eine Klausur eingestellt. Die Gewichtung legt die Lehrkraft fest (§ 7 NVO) – bitte anpassen. Tipp: Leistungsfächer werden im Abitur doppelt gewertet, du kannst ihnen beim Fach das Gewicht 2 geben.',
    source: 'https://km.baden-wuerttemberg.de/fileadmin/redaktion/m-km/intern/PDF/Publikationen/Gymnasium/2025_Leitfaden_fuer_die_gymnasiale_Oberstufe_Abitur_2027.pdf',
    sourceLabel: 'Leitfaden gymnasiale Oberstufe (Kultusministerium BW)',
    scale: 'punkte',
    periodDefault: 'half',
    types: typeNames('Klausur', 'Kl', 'Test', 'T'),
    profiles: [writtenOral('lf', 'Leistungsfach', 60, 40), writtenOral('bf', 'Basisfach', 50, 50)],
    core: 'lf',
    other: 'bf',
  },
  {
    id: 'be-sek1',
    state: 'Berlin',
    label: 'Berlin · Klasse 7 bis 10',
    binding: 'Teilweise vorgeschrieben',
    info: 'In Fächern mit Klassenarbeiten zählen alle schriftlichen Leistungen zusammen etwa zur Hälfte (§ 20 Abs. 4 Sek I-VO). Der Faktor für Kurztests und die Werte für Fächer ohne Klassenarbeiten sind Vorschläge. An ISS und Gemeinschaftsschule sind auch Punkte möglich – stelle dann das Notensystem um.',
    source: 'https://www.schulgesetz-berlin.de/berlin/sekundarstufe-i-verordnung/teil-i-allgemeine-bestimmungen/kapitel-5-lernerfolgskontrollen-und-zeugnisse/sect-20-leistungsbeurteilung.php',
    sourceLabel: '§ 20 Sek I-VO Berlin',
    scale: 'noten',
    periodDefault: 'year',
    types: typeNames('Klassenarbeit', 'KA', 'Kurzkontrolle', 'KK'),
    profiles: [
      writtenOral('mit-ka', 'Mit Klassenarbeiten', 50, 50, { gfs: ['muendlich', 1] }),
      writtenOral('ohne-ka', 'Ohne Klassenarbeiten', 1, 2, { kt: ['schriftlich', 1], gfs: ['muendlich', 1] }),
    ],
    core: 'mit-ka',
    other: 'ohne-ka',
  },
  {
    id: 'be-go',
    state: 'Berlin',
    label: 'Berlin · Oberstufe',
    binding: 'In der Regel vorgeschrieben',
    info: 'Notenpunkte 0–15. Bei zwei Klausuren im Halbjahr zählen sie zur Hälfte, bei einer Klausur zu einem Drittel; der Rest ist der allgemeine Teil (§ 15 Abs. 4 VO-GO). „Hauptfach“ steht hier für Kurse mit zwei Klausuren.',
    source: 'https://www.schulgesetz-berlin.de/berlin/verordnung-ueber-die-gymnasiale-oberstufe/teil-iii-durchfuehrung-der-gymnasialen-oberstufe/kapitel-1-unterricht-lernerfolgskontrollen-und-zeugnisse/sect-15-leistungsbewertung.php',
    sourceLabel: '§ 15 VO-GO Berlin',
    scale: 'punkte',
    periodDefault: 'half',
    types: typeNames('Klausur', 'Kl', 'Test', 'T'),
    profiles: [
      examGeneral('zwei', 'Zwei Klausuren', 'Klausuren', 1, 1),
      examGeneral('eine', 'Eine Klausur', 'Klausur', 1, 2),
    ],
    core: 'zwei',
    other: 'eine',
  },
  {
    id: 'by-gym',
    state: 'Bayern',
    label: 'Bayern · Gymnasium 5–11',
    binding: 'Vorgeschrieben (Grundregel)',
    info: 'Bei mehr als zwei Schulaufgaben zählen große zu kleinen Leistungsnachweisen 2 : 1, bei zwei Schulaufgaben 1 : 1, ohne Schulaufgaben nur die kleinen (§ 28 GSO). Fächer mit genau zwei Schulaufgaben stellst du beim Fach auf das passende Profil.',
    source: 'https://www.gesetze-bayern.de/Content/Document/BayGSO-28',
    sourceLabel: '§ 28 GSO Bayern',
    scale: 'noten',
    periodDefault: 'year',
    types: typeNames('Schulaufgabe', 'SA', 'Stegreifaufgabe', 'Ex'),
    profiles: [
      ['sa-viele', 'Über 2 Schulaufgaben', 2],
      ['sa-zwei', '2 Schulaufgaben', 1],
    ].map(([id, name, big]) =>
      profile(id, name, [['gross', 'Große Leistungsnachweise', big], ['klein', 'Kleine Leistungsnachweise', 1]], {
        ka: ['gross', 1], kt: ['klein', 1], muendlich: ['klein', 1], gfs: ['klein', 1], sonstig: ['klein', 1],
      })
    ).concat(
      profile('sa-ohne', 'Ohne Schulaufgaben', [['klein', 'Kleine Leistungsnachweise', 1]], {
        ka: ['klein', 1], kt: ['klein', 1], muendlich: ['klein', 1], gfs: ['klein', 1], sonstig: ['klein', 1],
      })
    ),
    core: 'sa-viele',
    other: 'sa-ohne',
  },
  {
    id: 'by-os',
    state: 'Bayern',
    label: 'Bayern · Oberstufe',
    binding: 'Grundregel',
    info: 'Notenpunkte 0–15. Von 12/1 bis 13/1 zählen die Schulaufgabe und der Schnitt der kleinen Leistungsnachweise 1 : 1. Ausnahmen (z. B. 13/2 auf grundlegendem Niveau oder W-Seminar) zählen nur die kleinen Leistungsnachweise – dafür gibt es das zweite Profil.',
    source: 'https://www.gymnasiale-oberstufe.bayern.de/',
    sourceLabel: 'Qualifikationssystem der gymnasialen Oberstufe Bayern',
    scale: 'punkte',
    periodDefault: 'half',
    types: typeNames('Schulaufgabe', 'SA', 'Stegreifaufgabe', 'Ex'),
    profiles: [
      examGeneral('mit-sa', 'Mit Schulaufgabe', 'Schulaufgabe', 1, 1, 'Kleine Leistungsnachweise'),
      profile('nur-klein', 'Nur kleine Nachweise', [['allgemein', 'Kleine Leistungsnachweise', 1]], {
        ka: ['allgemein', 1], kt: ['allgemein', 1], muendlich: ['allgemein', 1], gfs: ['allgemein', 1], sonstig: ['allgemein', 1],
      }),
    ],
    core: 'mit-sa',
    other: 'mit-sa',
  },
  {
    id: 'nrw-sek1',
    state: 'Nordrhein-Westfalen',
    label: 'NRW · Klasse 5 bis 10',
    binding: 'Vorschlag',
    info: 'Klassenarbeiten und „Sonstige Leistungen“ werden angemessen, meist etwa gleich stark berücksichtigt. Ein festes Verhältnis gibt es nicht – frage deine Lehrkraft.',
    source: 'https://www.schulministerium.nrw/wie-kommt-eine-zeugnisnote-zustande',
    sourceLabel: 'Schulministerium NRW: Zeugnisnoten',
    scale: 'noten',
    periodDefault: 'year',
    types: typeNames('Klassenarbeit', 'KA', 'Test', 'T'),
    profiles: [
      examGeneral('mit-ka', 'Mit Klassenarbeiten', 'Klassenarbeiten', 1, 1, 'Sonstige Leistungen'),
      profile('ohne-ka', 'Ohne Klassenarbeiten', [['allgemein', 'Sonstige Leistungen', 1]], {
        ka: ['allgemein', 1], kt: ['allgemein', 1], muendlich: ['allgemein', 1], gfs: ['allgemein', 1], sonstig: ['allgemein', 1],
      }),
    ],
    core: 'mit-ka',
    other: 'ohne-ka',
  },
  {
    id: 'nrw-go',
    state: 'Nordrhein-Westfalen',
    label: 'NRW · Oberstufe',
    binding: 'In der Regel vorgeschrieben',
    info: 'Notenpunkte 0–15. In Kursen mit Klausuren zählen Klausuren und „Sonstige Mitarbeit“ gleichwertig (APO-GOSt).',
    source: 'https://recht.nrw.de/',
    sourceLabel: 'APO-GOSt NRW',
    scale: 'punkte',
    periodDefault: 'half',
    types: typeNames('Klausur', 'Kl', 'Test', 'T'),
    profiles: [
      examGeneral('mit-kl', 'Mit Klausuren', 'Klausuren', 1, 1, 'Sonstige Mitarbeit'),
      profile('ohne-kl', 'Ohne Klausuren', [['allgemein', 'Sonstige Mitarbeit', 1]], {
        ka: ['allgemein', 1], kt: ['allgemein', 1], muendlich: ['allgemein', 1], gfs: ['allgemein', 1], sonstig: ['allgemein', 1],
      }),
    ],
    core: 'mit-kl',
    other: 'ohne-kl',
  },
  {
    id: 'custom',
    state: 'Andere',
    label: 'Andere / eigene Regeln',
    binding: 'Frei einstellbar',
    info: 'Startet mit 50 : 50. Passe Notensystem, Bereiche und Faktoren so an, wie es an deiner Schule gilt.',
    source: null,
    sourceLabel: null,
    scale: 'noten',
    periodDefault: 'year',
    types: typeNames(),
    profiles: [writtenOral('haupt', 'Hauptfach', 1, 1), writtenOral('neben', 'Nebenfach', 1, 1)],
    core: 'haupt',
    other: 'neben',
  },
];

const clone = (v) => JSON.parse(JSON.stringify(v));

export function defaultSettings() {
  return applyPreset(null, 'bw-sek1');
}

/** Übernimmt eine Vorlage. Selbst angelegte Leistungsarten bleiben erhalten. */
export function applyPreset(current, presetId) {
  const preset = PRESETS.find((p) => p.id === presetId);
  if (!preset) throw new Error('Unbekannte Vorlage');
  const types = clone(preset.types);
  const profiles = clone(preset.profiles);
  for (const own of current?.types ?? []) {
    if (types.some((t) => t.id === own.id)) continue;
    types.push(clone(own));
    for (const p of profiles) p.rules[own.id] = { area: p.areas[p.areas.length - 1].id, factor: 1 };
  }
  return {
    preset: preset.id,
    scale: preset.scale,
    rounding: current?.rounding ?? 'besser',
    halfStart: current?.halfStart ?? '02-01',
    periodDefault: preset.periodDefault,
    types,
    profiles,
    coreProfileId: preset.core,
    defaultProfileId: preset.other,
  };
}

/* ---------- Farben ---------- */

export const PALETTE = [
  '#2a78d6', '#eb6834', '#1baf7a', '#eda100', '#e87ba4', '#008300',
  '#6250d6', '#e34948', '#0e8fa8', '#9a6a3a', '#b0449e', '#64748b',
];

const COLOR_NAMES = {
  blau: '#2a78d6', blue: '#2a78d6', dunkelblau: '#184f95', hellblau: '#5598e7',
  orange: '#eb6834', tuerkis: '#0e8fa8', türkis: '#0e8fa8', cyan: '#0e8fa8', petrol: '#0f6e78',
  mint: '#1baf7a', gruen: '#008300', grün: '#008300', green: '#008300', hellgruen: '#1baf7a', hellgrün: '#1baf7a',
  dunkelgruen: '#14603a', dunkelgrün: '#14603a', oliv: '#6b7a1f',
  gelb: '#eda100', yellow: '#eda100', gold: '#c98500',
  pink: '#e87ba4', rosa: '#e87ba4', magenta: '#b0449e',
  lila: '#6250d6', violett: '#6250d6', violet: '#6250d6', purple: '#6250d6',
  rot: '#e34948', red: '#e34948', dunkelrot: '#a32626',
  braun: '#9a6a3a', brown: '#9a6a3a',
  grau: '#64748b', gray: '#64748b', grey: '#64748b', schwarz: '#334155', black: '#334155',
};

export function parseColor(input) {
  const text = String(input ?? '').trim().toLowerCase();
  let m;
  if ((m = text.match(/^#([0-9a-f]{6})$/))) return `#${m[1]}`;
  if ((m = text.match(/^#([0-9a-f])([0-9a-f])([0-9a-f])$/))) return `#${m[1]}${m[1]}${m[2]}${m[2]}${m[3]}${m[3]}`;
  return Object.hasOwn(COLOR_NAMES, text) ? COLOR_NAMES[text] : null;
}

export function nextColor(used) {
  const counts = PALETTE.map((c) => used.filter((u) => u === c).length);
  return PALETTE[counts.indexOf(Math.min(...counts))];
}

const KNOWN_SHORTS = {
  mathematik: 'M', mathe: 'M', deutsch: 'D', englisch: 'E', französisch: 'F', latein: 'L', spanisch: 'Spa',
  biologie: 'Bio', chemie: 'Ch', physik: 'Ph', geschichte: 'G', geographie: 'Geo', geografie: 'Geo', erdkunde: 'Ek',
  gemeinschaftskunde: 'Gk', informatik: 'Inf', musik: 'Mu', sport: 'Sp', religion: 'Rel', ethik: 'Eth',
  'bildende kunst': 'BK', kunst: 'Ku', wirtschaft: 'Wi', nwt: 'NwT', bnt: 'BNT', technik: 'Tec',
};

export function autoShort(name) {
  const clean = String(name).trim();
  const known = KNOWN_SHORTS[clean.toLowerCase()];
  if (known) return known;
  const words = clean.split(/[\s/&-]+/).filter(Boolean);
  if (words.length > 1) return words.map((w) => w[0]).join('').slice(0, 4).toUpperCase();
  return clean.slice(0, 3);
}

/* ---------- Fächer aus Datei lesen ---------- */

export const IMPORT_TEMPLATE = `Name;Farbe;Kürzel;Art;Gewicht
# Zeilen mit # werden ignoriert. Nur der Name ist Pflicht.
# Farbe: deutscher Name (blau, rot, grün, gelb, lila, orange, türkis, pink, braun, grau ...) oder #RRGGBB
# Art: Hauptfach oder Nebenfach (Kursstufe: Leistungsfach oder Basisfach)
# Gewicht: wie stark das Fach im Gesamtschnitt zählt (1 = normal, 0 = gar nicht)
Mathematik;blau;M;Hauptfach;1
Deutsch;rot;D;Hauptfach;1
Englisch;gelb;E;Hauptfach;1
Französisch;lila;F;Hauptfach;1
Biologie;grün;Bio;Nebenfach;1
Geschichte;braun;G;Nebenfach;1
Physik;#0e8fa8;Ph;Nebenfach;1
Sport;orange;Sp;Nebenfach;1
`;

const CORE_WORDS = /^(hauptfach|kernfach|leistungsfach|hf|kf|lf|lk|ja|x)$/i;
// „Gk“ fehlt absichtlich: Das ist auch das Kürzel für Gemeinschaftskunde.
const OTHER_WORDS = /^(nebenfach|basisfach|nf|bf|nein)$/i;
const HEADER_KEYS = {
  name: 'name', fach: 'name', subject: 'name',
  farbe: 'color', color: 'color', colour: 'color',
  kürzel: 'short', kuerzel: 'short', kurz: 'short', short: 'short',
  art: 'kind', typ: 'kind', type: 'kind', hauptfach: 'kind', kernfach: 'kind', kind: 'kind', profil: 'kind', profile: 'kind',
  gewicht: 'weight', gewichtung: 'weight', weight: 'weight',
};

function splitLine(line) {
  for (const sep of [';', '\t', '|', ',', ':', '=']) {
    if (line.includes(sep)) return line.split(sep).map((s) => s.trim().replace(/^"(.*)"$/, '$1').trim());
  }
  const dash = line.split(/\s+[-–]\s+/);
  if (dash.length > 1) return dash.map((s) => s.trim());
  // "Mathematik blau"
  const m = line.match(/^(.*\S)\s+(\S+)$/);
  if (m && parseColor(m[2])) return [m[1], m[2]];
  return [line.trim()];
}

function applyKind(entry, value, profiles, warnings) {
  if (!value) return;
  const match = profiles.find((p) => p.id === value || p.name.toLowerCase() === value.toLowerCase());
  if (CORE_WORDS.test(value)) entry.core = true;
  else if (OTHER_WORDS.test(value)) entry.core = false;
  else if (match) entry.profileId = match.id;
  else warnings.push(`${entry.name}: „${value}“ ist weder Hauptfach/Nebenfach noch ein Profil`);
}

function applyField(entry, key, value, profiles, warnings) {
  if (value === undefined || value === null || value === '') return;
  const text = String(value).trim();
  if (key === 'color') {
    const color = parseColor(text);
    if (color) entry.color = color;
    else warnings.push(`${entry.name}: Farbe „${text}“ unbekannt, es wird eine freie Farbe gewählt`);
  } else if (key === 'short') entry.short = text.slice(0, 6);
  else if (key === 'kind') applyKind(entry, text, profiles, warnings);
  else if (key === 'weight') {
    const w = Number(text.replace(',', '.'));
    if (Number.isFinite(w) && w >= 0 && w <= 10) entry.weight = w;
    else warnings.push(`${entry.name}: Gewicht „${text}“ ist keine Zahl von 0 bis 10`);
  }
}

/**
 * Liest eine Fächerliste (JSON, CSV oder Text). Felder, die in der Datei fehlen,
 * fehlen auch im Ergebnis – so überschreibt ein Import nichts Vorhandenes.
 */
export function parseSubjectsFile(content, profiles = []) {
  const text = String(content ?? '').replace(/^\uFEFF/, '').trim();
  const warnings = [];
  const found = new Map();
  const add = (entry) => {
    const key = entry.name.toLowerCase();
    if (found.has(key)) warnings.push(`${entry.name}: doppelt in der Datei, die letzte Zeile gilt`);
    found.set(key, entry);
  };
  const cleanName = (n) => String(n ?? '').trim().slice(0, 60);

  if (text.startsWith('[') || text.startsWith('{')) {
    let data;
    try {
      data = JSON.parse(text);
    } catch {
      return { subjects: [], warnings: ['Die JSON-Datei ist fehlerhaft und konnte nicht gelesen werden.'] };
    }
    const list = Array.isArray(data) ? data : data.faecher ?? data.fächer ?? data.subjects;
    if (!Array.isArray(list)) return { subjects: [], warnings: ['In der JSON-Datei wurde keine Fächerliste gefunden.'] };
    for (const item of list) {
      const obj = typeof item === 'string' ? { name: item } : item ?? {};
      const fields = {};
      for (const [k, v] of Object.entries(obj)) {
        const key = HEADER_KEYS[k.toLowerCase()];
        if (!key) continue;
        const isFlag = typeof v === 'boolean';
        if (key === 'kind' && isFlag) fields.core = v;
        else fields[key] = v;
      }
      const name = cleanName(fields.name);
      if (!name) { warnings.push('Ein Eintrag ohne Namen wurde übersprungen'); continue; }
      const entry = { name };
      if (typeof fields.core === 'boolean') entry.core = fields.core;
      if (typeof obj.profileId === 'string' && profiles.some((p) => p.id === obj.profileId)) entry.profileId = obj.profileId;
      for (const key of ['color', 'short', 'kind', 'weight']) applyField(entry, key, fields[key], profiles, warnings);
      add(entry);
    }
  } else {
    let header = null;
    let first = true;
    for (const raw of text.split(/\r?\n/)) {
      const line = raw.trim();
      if (!line || line.startsWith('#') || line.startsWith('//')) continue;
      const parts = splitLine(line);
      if (first) {
        first = false;
        if (['name', 'fach', 'subject'].includes(parts[0].toLowerCase())) {
          header = parts.map((p) => HEADER_KEYS[p.toLowerCase()] ?? null);
          continue;
        }
      }
      const nameIndex = header ? Math.max(0, header.indexOf('name')) : 0;
      const name = cleanName(parts[nameIndex]);
      if (!name) { warnings.push(`Zeile ohne Fachnamen übersprungen: ${line}`); continue; }
      const entry = { name };
      parts.forEach((value, i) => {
        if (i === nameIndex || !value) return;
        let key = header?.[i];
        if (!header) {
          // Ohne Kopfzeile am Inhalt erkennen, was gemeint ist.
          if (parseColor(value) || value.startsWith('#')) key = 'color';
          else if (CORE_WORDS.test(value) || OTHER_WORDS.test(value) || profiles.some((p) => p.name.toLowerCase() === value.toLowerCase())) key = 'kind';
          else if (/^\d+(?:[.,]\d+)?$/.test(value)) key = 'weight';
          else if (i === 1) key = 'color';
          else if (value.length <= 6) key = 'short';
        }
        if (key) applyField(entry, key, value, profiles, warnings);
        else if (!header) warnings.push(`${name}: „${value}“ wurde nicht erkannt`);
      });
      add(entry);
    }
  }
  const subjects = [...found.values()];
  if (!subjects.length && !warnings.length) warnings.push('In der Datei stehen keine Fächer.');
  return { subjects: subjects.slice(0, 100), warnings };
}

/* ---------- Prüfungen ---------- */

export class ValidationError extends Error {}

const fail = (message) => { throw new ValidationError(message); };
const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const ID_RE = /^[A-Za-z0-9_-]{1,64}$/;
// Als Schlüssel in Objekten wären diese Namen gefährlich.
const RESERVED = new Set(['__proto__', 'constructor', 'prototype']);
const checkId = (v, what) => (typeof v === 'string' && ID_RE.test(v) && !RESERVED.has(v) ? v : fail(`${what}: ungültige Kennung`));

function checkText(v, what, max, required = false) {
  if (v === undefined || v === null) v = '';
  if (typeof v !== 'string') fail(`${what} muss Text sein`);
  const t = v.trim();
  if (required && !t) fail(`${what} fehlt`);
  if (t.length > max) fail(`${what} ist zu lang (höchstens ${max} Zeichen)`);
  return t;
}

function checkNumber(v, what, min, max) {
  if (typeof v !== 'number' || !Number.isFinite(v) || v < min || v > max) fail(`${what} muss zwischen ${min} und ${max} liegen`);
  return v;
}

export function isValidDate(v) {
  if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const d = new Date(`${v}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().startsWith(v) && v >= '2000-01-01' && v <= '2100-12-31';
}

export function cleanYear(value) {
  return Number.isInteger(value) && value >= 2000 && value <= 2099 ? value : fail('Ungültiges Schuljahr');
}

export function cleanSubject(input) {
  if (!isObject(input)) fail('Fach fehlt');
  const color = parseColor(input.color) ?? fail('Farbe ist ungültig');
  const name = checkText(input.name, 'Der Fachname', 60, true);
  return {
    year: cleanYear(input.year),
    name,
    short: checkText(input.short, 'Das Kürzel', 6) || autoShort(name),
    color,
    core: input.core === true,
    profileId: input.profileId ? checkId(input.profileId, 'Profil') : null,
    weight: checkNumber(input.weight ?? 1, 'Das Gewicht', 0, 10),
  };
}

export function cleanGrade(input) {
  if (!isObject(input)) fail('Note fehlt');
  if (!Object.hasOwn(SCALES, input.scale)) fail('Unbekanntes Notensystem');
  if (!isValidValue(input.value, input.scale)) fail('Die Note liegt außerhalb des erlaubten Bereichs');
  if (!isValidDate(input.date)) fail('Das Datum ist ungültig');
  return {
    subjectId: checkId(input.subjectId, 'Fach'),
    typeId: checkId(input.typeId, 'Leistungsart'),
    value: input.value,
    scale: input.scale,
    date: input.date,
    title: checkText(input.title, 'Der Titel', 100),
    factor: checkNumber(input.factor ?? 1, 'Der Faktor', 0, 10),
    note: checkText(input.note, 'Die Notiz', 500),
  };
}

export function cleanSettings(input) {
  if (!isObject(input)) fail('Einstellungen fehlen');
  if (!Object.hasOwn(SCALES, input.scale)) fail('Unbekanntes Notensystem');
  if (!['besser', 'schlechter'].includes(input.rounding)) fail('Unbekannte Rundung');
  if (!['year', 'half'].includes(input.periodDefault)) fail('Unbekannter Standardzeitraum');
  if (typeof input.halfStart !== 'string' || !isValidDate(`2001-${input.halfStart}`) || Number(input.halfStart.slice(0, 2)) > 7) {
    fail('Das 2. Halbjahr muss zwischen Januar und Juli beginnen');
  }
  if (!Array.isArray(input.types) || !input.types.length || input.types.length > 20) fail('Es braucht 1 bis 20 Leistungsarten');
  const types = input.types.map((t) => {
    const name = checkText(t?.name, 'Der Name der Leistungsart', 40, true);
    return { id: checkId(t.id, 'Leistungsart'), name, short: checkText(t.short, 'Das Kürzel', 6) || name.slice(0, 3) };
  });
  const unique = (list, what) => new Set(list.map((x) => x.id)).size === list.length || fail(`${what} doppelt vergeben`);
  unique(types, 'Leistungsart');

  if (!Array.isArray(input.profiles) || !input.profiles.length || input.profiles.length > 20) fail('Es braucht 1 bis 20 Bewertungsprofile');
  const profiles = input.profiles.map((p) => {
    const name = checkText(p?.name, 'Der Profilname', 50, true);
    if (!Array.isArray(p.areas) || !p.areas.length || p.areas.length > 8) fail(`${name}: 1 bis 8 Bereiche nötig`);
    const areas = p.areas.map((a) => ({
      id: checkId(a?.id, 'Bereich'),
      name: checkText(a.name, 'Der Bereichsname', 40, true),
      weight: checkNumber(a.weight, `${name}: Die Gewichtung`, 0, 1000),
    }));
    unique(areas, 'Bereich');
    if (!areas.some((a) => a.weight > 0)) fail(`${name}: Mindestens ein Bereich muss mehr als 0 zählen`);
    const rules = {};
    for (const t of types) {
      const rule = isObject(p.rules) && Object.hasOwn(p.rules, t.id) ? p.rules[t.id] : null;
      const area = areas.some((a) => a.id === rule?.area) ? rule.area : areas[areas.length - 1].id;
      rules[t.id] = { area, factor: checkNumber(rule?.factor ?? 1, `${name}: Der Faktor`, 0, 10) };
    }
    return { id: checkId(p.id, 'Profil'), name, areas, rules };
  });
  unique(profiles, 'Profil');
  const pick = (id, fallback) => (profiles.some((p) => p.id === id) ? id : fallback);
  return {
    preset: PRESETS.some((p) => p.id === input.preset) ? input.preset : 'custom',
    scale: input.scale,
    rounding: input.rounding,
    halfStart: input.halfStart,
    periodDefault: input.periodDefault,
    types,
    profiles,
    coreProfileId: pick(input.coreProfileId, profiles[0].id),
    defaultProfileId: pick(input.defaultProfileId, profiles[profiles.length - 1].id),
  };
}

// Kleine Bausteine für die Oberfläche. Nutzereingaben landen immer als Text im DOM, nie als HTML.
import { formatGrade, formatNumber, convertValue } from './model.js';
import { qualityOf, ruleFor } from './calc.js';

const SVG_NS = 'http://www.w3.org/2000/svg';

function append(node, children) {
  for (const child of children.flat(Infinity)) {
    if (child === null || child === undefined || child === false) continue;
    node.append(child instanceof Node ? child : String(child));
  }
  return node;
}

export function h(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  let value;
  for (const [key, v] of Object.entries(props ?? {})) {
    if (v === null || v === undefined || v === false) continue;
    if (key === 'class') node.className = v;
    else if (key === 'style') for (const [p, s] of Object.entries(v)) node.style.setProperty(p, s);
    else if (key.startsWith('on')) node.addEventListener(key.slice(2), v);
    else if (key === 'value') value = v;
    else if (key === 'checked') node.checked = true;
    else node.setAttribute(key, v === true ? '' : v);
  }
  append(node, children);
  // Erst nach den Kindern setzen, sonst kennt <select> die Option noch nicht.
  if (value !== undefined) node.value = value;
  return node;
}

export function svg(tag, attrs = {}, ...children) {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) if (v !== null && v !== undefined) node.setAttribute(k, v);
  return append(node, children);
}

const ICONS = {
  home: 'M3 10.5 12 3l9 7.5M5 9v11h5v-6h4v6h5V9',
  book: 'M4 5a2 2 0 0 1 2-2h13v15H6a2 2 0 0 0-2 2zM4 20a2 2 0 0 0 2 2h13v-4M8 7h7',
  list: 'M8 6h12M8 12h12M8 18h12M3.5 6h.5M3.5 12h.5M3.5 18h.5',
  scale: 'M4 7h10M18 7h2M4 17h2M10 17h10M16 4.5v5M8 14.5v5',
  data: 'M12 3v12m0 0-4-4m4 4 4-4M4 17v3h16v-3',
  upload: 'M12 15V3m0 0L8 7m4-4 4 4M4 17v3h16v-3',
  plus: 'M12 5v14M5 12h14',
  edit: 'M4 20h4L19 9l-4-4L4 16zM13.5 6.5l4 4',
  trash: 'M4 7h16M9 7V4h6v3M6 7l1 14h10l1-14M10 11v6M14 11v6',
  back: 'M15 5l-7 7 7 7',
  close: 'M6 6l12 12M18 6 6 18',
  up: 'M12 19V5m-6 6 6-6 6 6',
  down: 'M12 5v14m-6-6 6 6 6-6',
  same: 'M5 12h14',
  next: 'M9 5l7 7-7 7',
  target: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 16a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM12 12h.01',
};

export function icon(name, size = 20) {
  return svg('svg', {
    viewBox: '0 0 24 24', width: size, height: size, fill: 'none', stroke: 'currentColor',
    'stroke-width': 2, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true', class: 'icon',
  }, svg('path', { d: ICONS[name] }));
}

export const button = (label, props = {}, iconName) =>
  h('button', { type: 'button', ...props, class: `btn ${props.class ?? ''}`.trim() }, iconName && icon(iconName, 18), label);

export const todayIso = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

export const formatDate = (iso, options = { day: '2-digit', month: '2-digit', year: 'numeric' }) =>
  new Date(`${iso}T12:00:00`).toLocaleDateString('de-DE', options);

export const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

/** Farbige Note: die Zahl steht immer da, die Farbe ist nur Zusatz. */
export function gradeBadge(value, scale, extraClass = '') {
  return h('span', { class: `badge q${qualityOf(value, scale)} ${extraClass}` }, formatGrade(value, scale));
}

export function averageBadge(value, scale, extraClass = '') {
  return h('span', { class: `badge q${qualityOf(value, scale)} ${extraClass}` }, formatNumber(value));
}

export const swatch = (color, label) =>
  h('span', { class: 'swatch', style: { '--subject': color }, 'aria-hidden': 'true' }, label);

const convertedText = (value, scale) =>
  (scale === 'punkte' ? ` Punkte` : `Note ${formatNumber(value)}`);

/** Zeile in einer Notenliste; ein Klick öffnet die Bearbeitung. */
export function gradeRow(ctx, grade, { showSubject = true } = {}) {
  const { settings, subjects } = ctx.data;
  const subject = subjects.find((s) => s.id === grade.subjectId);
  const type = settings.types.find((t) => t.id === grade.typeId);
  const profile = ctx.profileOf(subject);
  const factor = ruleFor(profile, grade.typeId).factor * grade.factor;
  const converted = grade.scale !== settings.scale;
  const title = grade.title || type?.name || 'Note';
  const meta = [
    showSubject ? subject.name : null,
    grade.title ? type?.name : null,
    formatDate(grade.date),
    factor !== 1 ? `zählt ×${String(factor).replace('.', ',')}` : null,
    converted ? `umgerechnet ≈ ${convertedText(convertValue(grade.value, grade.scale, settings.scale), settings.scale)}` : null,
  ].filter(Boolean).join(' · ');
  return h('li', {},
    h('button', { type: 'button', class: 'row', onclick: () => ctx.openGradeForm({ grade }) },
      swatch(subject.color, type?.short ?? '?'),
      h('span', { class: 'row-text' },
        h('span', { class: 'row-title' }, title),
        h('span', { class: 'row-meta' }, meta),
        grade.note && h('span', { class: 'row-note' }, grade.note)),
      gradeBadge(grade.value, grade.scale),
    ));
}

export function emptyState(title, text, ...actions) {
  return h('div', { class: 'empty' }, h('h2', {}, title), h('p', {}, text), actions.length ? h('div', { class: 'actions center' }, actions) : null);
}

export function field(label, control, hint) {
  return h('label', { class: 'field' }, h('span', { class: 'field-label' }, label), control, hint && h('span', { class: 'hint' }, hint));
}

/** Umschalter mit mehreren Optionen. options: [[wert, text]] */
export function segmented(label, options, value, onChange, extraClass = '') {
  const group = h('div', { class: `segmented ${extraClass}`, role: 'group', 'aria-label': label });
  for (const [v, text] of options) {
    group.append(h('button', {
      type: 'button',
      'aria-pressed': String(v === value),
      onclick: () => {
        for (const b of group.children) b.setAttribute('aria-pressed', 'false');
        group.children[options.findIndex((o) => o[0] === v)].setAttribute('aria-pressed', 'true');
        onChange(v);
      },
    }, text));
  }
  return group;
}

const isApple = () =>
  /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

/** Datei speichern. Auf iPhone und iPad über das Teilen-Menü, sonst als Download. */
export async function saveFile(name, text, type) {
  const file = new File([text], name, { type });
  if (isApple() && navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file] });
      return;
    } catch (error) {
      if (error.name === 'AbortError') return; // selbst abgebrochen
    }
  }
  const url = URL.createObjectURL(file);
  const link = h('a', { href: url, download: name });
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

/* ---------- Dialoge und Meldungen ---------- */

/** Hält ein Fenster über der Bildschirmtastatur (iOS schiebt es nicht selbst nach oben). */
function avoidKeyboard(dialog) {
  const viewport = window.visualViewport;
  if (!viewport) return () => {};
  const fit = () => {
    if (viewport.scale > 1.01) return; // beim Hineinzoomen nichts verschieben
    const hidden = Math.max(0, window.innerHeight - viewport.height - viewport.offsetTop);
    dialog.style.setProperty('--keyboard', `${hidden}px`);
    dialog.style.setProperty('--visible', `${viewport.height}px`);
  };
  viewport.addEventListener('resize', fit);
  viewport.addEventListener('scroll', fit);
  fit();
  return () => {
    viewport.removeEventListener('resize', fit);
    viewport.removeEventListener('scroll', fit);
  };
}

export function openDialog({ title, body, footer, onClose }) {
  const dialog = h('dialog', { class: 'dialog', 'aria-label': title });
  const close = () => dialog.close();
  dialog.append(
    h('div', { class: 'dialog-head' },
      h('h2', {}, title),
      h('button', { type: 'button', class: 'icon-btn', 'aria-label': 'Schließen', onclick: close }, icon('close'))),
    h('div', { class: 'dialog-body' }, body),
    footer ? h('div', { class: 'dialog-foot' }, footer) : '',
  );
  const release = avoidKeyboard(dialog);
  dialog.addEventListener('close', () => {
    release();
    dialog.remove();
    onClose?.();
  });
  // Klick auf den abgedunkelten Hintergrund schließt.
  let downOutside = false;
  dialog.addEventListener('pointerdown', (e) => { downOutside = e.target === dialog; });
  dialog.addEventListener('click', (e) => { if (downOutside && e.target === dialog) close(); });
  document.body.append(dialog);
  dialog.tabIndex = -1;
  dialog.showModal();
  // Sonst bekommt das Schließen-Kreuz den Fokus und sieht auf dem iPhone ausgewählt aus.
  dialog.focus();
  return { dialog, close };
}

export function confirmDialog({ title, text, confirm = 'Ja', danger = false }) {
  return new Promise((resolve) => {
    let answer = false;
    const ref = openDialog({
      title,
      body: h('p', {}, text),
      footer: [
        button('Abbrechen', { onclick: () => ref.close() }),
        button(confirm, { class: danger ? 'danger' : 'primary', onclick: () => { answer = true; ref.close(); } }),
      ],
      onClose: () => resolve(answer),
    });
  });
}

export function toast(message, kind = 'ok') {
  const host = document.getElementById('toasts');
  // Immer nur eine Meldung, sonst stapeln sie sich.
  for (const old of document.querySelectorAll('.toast')) old.remove();
  const node = h('div', { class: `toast ${kind}` }, message);
  // Offene Dialoge liegen über allem – dann die Meldung dort hinein hängen.
  const openModal = [...document.querySelectorAll('dialog[open]')].at(-1);
  if (openModal) openModal.append(node);
  else host.append(node);
  setTimeout(() => node.remove(), kind === 'error' ? 6000 : 3200);
}

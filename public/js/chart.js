// Verlaufsdiagramm: eine Linie für den Schnitt, optional Punkte für Einzelnoten.
import { h, svg, formatDate } from './ui.js';
import { formatNumber, formatGrade } from './model.js';

const time = (iso) => Date.parse(`${iso}T12:00:00Z`);

function domain(values, scale) {
  const minSpan = scale === 'noten' ? 2 : 4;
  const [floor, ceil] = scale === 'noten' ? [1, 6] : [0, 15];
  const min = Math.min(...values);
  let lo = Math.max(floor, Math.floor(min));
  let hi = Math.min(ceil, Math.ceil(Math.max(...values)));
  while (hi - lo < minSpan) {
    // Abwechselnd erweitern, ohne den erlaubten Bereich zu verlassen.
    if (hi < ceil) hi++;
    if (hi - lo < minSpan && lo > floor) lo--;
  }
  // Eine 1+ (0,75) braucht etwas Platz über der 1.
  return [Math.min(lo, min), hi];
}

function yTicks(lo, hi, scale) {
  const step = scale === 'noten' ? 1 : hi - lo > 8 ? 3 : hi - lo > 4 ? 2 : 1;
  const ticks = [];
  for (let v = Math.ceil(lo); v <= hi; v += step) ticks.push(v);
  return ticks;
}

export function lineChart({ line, dots = [], scale, lineLabel, height = 220 }) {
  const root = h('div', { class: 'chart' });
  if (dots.length) {
    root.append(h('div', { class: 'legend' },
      h('span', {}, h('i', { class: 'key-line' }), lineLabel),
      h('span', {}, h('i', { class: 'key-dot' }), 'Einzelnoten')));
  }
  const plot = h('div', { class: 'plot', style: { height: `${height}px` } });
  const tip = h('div', { class: 'tooltip', hidden: true });
  root.append(plot);

  function draw(width) {
    const pad = { top: 14, right: 50, bottom: 26, left: 30 };
    const inner = { w: width - pad.left - pad.right, h: height - pad.top - pad.bottom };
    const [lo, hi] = domain([...line, ...dots].map((p) => p.value), scale);
    const times = [...line, ...dots].map((p) => time(p.date));
    const t0 = Math.min(...times);
    const t1 = Math.max(...times);
    const x = (date) => pad.left + (t1 === t0 ? inner.w / 2 : ((time(date) - t0) / (t1 - t0)) * inner.w);
    // Bei Noten steht die 1 oben, damit "höher" immer "besser" bedeutet.
    const y = (v) => {
      const f = (v - lo) / (hi - lo);
      return pad.top + (scale === 'noten' ? f : 1 - f) * inner.h;
    };

    const last = line.at(-1);
    const chart = svg('svg', {
      width, height, viewBox: `0 0 ${width} ${height}`, role: 'img', tabindex: 0,
      'aria-label': `${lineLabel}: Verlauf von ${formatNumber(line[0].value)} (${formatDate(line[0].date)}) bis ${formatNumber(last.value)} (${formatDate(last.date)}). Mit den Pfeiltasten durchblättern.`,
    });

    for (const tick of yTicks(lo, hi, scale)) {
      chart.append(
        svg('line', { x1: pad.left, x2: width - pad.right, y1: y(tick), y2: y(tick), class: 'grid' }),
        svg('text', { x: pad.left - 8, y: y(tick) + 4, class: 'axis', 'text-anchor': 'end' }, String(tick)));
    }

    const dayMonth = (iso) => formatDate(iso, { day: 'numeric', month: 'short' });
    const dates = [...new Set([...line, ...dots].map((p) => p.date))].sort();
    const labels = [dates[0]];
    if (dates.length > 1) {
      const end = dates.at(-1);
      const middle = dates.find((d) => x(d) - x(dates[0]) > inner.w * 0.4 && x(end) - x(d) > inner.w * 0.4);
      if (middle && width > 420) labels.push(middle);
      if (x(end) - x(dates[0]) > 70) labels.push(end);
    }
    labels.forEach((d, i) => chart.append(svg('text', {
      x: x(d), y: height - 6, class: 'axis',
      'text-anchor': dates.length === 1 ? 'middle' : i === 0 ? 'start' : d === dates.at(-1) ? 'end' : 'middle',
    }, dayMonth(d))));

    const cross = svg('line', { y1: pad.top, y2: height - pad.bottom, class: 'crosshair', visibility: 'hidden' });
    chart.append(cross);
    for (const dot of dots) chart.append(svg('circle', { cx: x(dot.date), cy: y(dot.value), r: 4, class: 'dot' }));
    if (line.length > 1) {
      chart.append(svg('path', {
        class: 'line', d: line.map((p, i) => `${i ? 'L' : 'M'}${x(p.date).toFixed(1)} ${y(p.value).toFixed(1)}`).join(' '),
      }));
    }
    chart.append(svg('circle', { cx: x(last.date), cy: y(last.value), r: 5, class: 'end' }));
    chart.append(svg('text', { x: x(last.date) + 10, y: y(last.value) + 4, class: 'end-label' }, formatNumber(last.value)));
    const hover = svg('circle', { r: 5, class: 'end', visibility: 'hidden' });
    chart.append(hover);

    let active = -1;
    const show = (i) => {
      active = i;
      const p = line[i];
      const px = x(p.date);
      cross.setAttribute('x1', px);
      cross.setAttribute('x2', px);
      hover.setAttribute('cx', px);
      hover.setAttribute('cy', y(p.value));
      cross.setAttribute('visibility', 'visible');
      hover.setAttribute('visibility', 'visible');
      const same = dots.filter((d) => d.date === p.date);
      tip.replaceChildren(
        h('strong', {}, formatNumber(p.value)),
        h('span', {}, `${lineLabel} am ${formatDate(p.date)}`),
        ...same.map((d) => h('span', {}, `${d.label}: ${formatGrade(d.value, scale)}`)));
      tip.hidden = false;
      const half = tip.offsetWidth / 2;
      tip.style.left = `${Math.min(width - half, Math.max(half, px))}px`;
      const above = y(p.value) - tip.offsetHeight - 12;
      tip.style.top = `${above >= 0 ? above : y(p.value) + 14}px`;
    };
    const hide = () => {
      tip.hidden = true;
      cross.setAttribute('visibility', 'hidden');
      hover.setAttribute('visibility', 'hidden');
    };
    const nearest = (clientX) => {
      const px = clientX - chart.getBoundingClientRect().left;
      let best = 0;
      line.forEach((p, i) => { if (Math.abs(x(p.date) - px) < Math.abs(x(line[best].date) - px)) best = i; });
      return best;
    };
    chart.addEventListener('pointermove', (e) => show(nearest(e.clientX)));
    chart.addEventListener('pointerdown', (e) => show(nearest(e.clientX)));
    chart.addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse') hide(); });
    chart.addEventListener('blur', hide);
    chart.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
        e.preventDefault();
        const step = e.key === 'ArrowLeft' ? -1 : 1;
        show(active < 0 ? line.length - 1 : Math.min(line.length - 1, Math.max(0, active + step)));
      } else if (e.key === 'Escape') hide();
    });
    plot.replaceChildren(chart, tip);
  }

  let lastWidth = 0;
  new ResizeObserver(([entry]) => {
    const width = Math.floor(entry.contentRect.width);
    if (width > 80 && width !== lastWidth) {
      lastWidth = width;
      draw(width);
    }
  }).observe(plot);
  return root;
}

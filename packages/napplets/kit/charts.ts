// SVG charts for the stats napplets: horizontal bars, columns (histograms),
// a sparkline, and a heat grid. Each takes plain numbers and returns an
// element sized by its container (viewBox, width 100%). Labels are text nodes.

import { h, s } from './dom.ts';

export interface Bar {
  label: string;
  value: number;
  /** Text after the bar; defaults to the value. */
  note?: string;
  color?: string;
  onClick?: () => void;
  title?: string;
}

/**
 * Horizontal bars, one row each. `width` is the viewBox width (pass the
 * container's pixel width for 1:1 text); `max` shares one scale across charts.
 */
export function hbars(bars: Bar[], options: { labelWidth?: number; rowHeight?: number; color?: string; width?: number; max?: number } = {}): SVGSVGElement {
  const width = options.width ?? 600;
  const labelWidth = options.labelWidth ?? 110;
  const rowHeight = options.rowHeight ?? 18;
  const height = Math.max(rowHeight, bars.length * rowHeight);
  const max = options.max ?? Math.max(1, ...bars.map((b) => b.value));
  const room = width - labelWidth - 60;
  const svg = s('svg', { class: 'chart', viewBox: `0 0 ${width} ${height}`, preserveAspectRatio: 'xMinYMin meet', role: 'img' });
  bars.forEach((bar, i) => {
    const y = i * rowHeight;
    const w = Math.max(1, (bar.value / max) * room);
    const g = s('g', { 'data-label': bar.label, style: bar.onClick ? 'cursor:pointer' : null });
    g.append(
      s('title', {}, bar.title ?? `${bar.label}: ${bar.note ?? bar.value}`),
      s('text', { x: 0, y: y + rowHeight * 0.7 }, bar.label.length > 16 ? `${bar.label.slice(0, 15)}…` : bar.label),
      s('rect', { x: labelWidth, y: y + 2, width: w, height: rowHeight - 5, fill: bar.color ?? options.color ?? 'var(--primary)', opacity: 0.85, rx: 1 }),
      s('text', { x: labelWidth + w + 4, y: y + rowHeight * 0.7 }, bar.note ?? String(bar.value)),
    );
    if (bar.onClick) g.addEventListener('click', bar.onClick);
    svg.append(g);
  });
  return svg;
}

export interface Series {
  values: number[];
  color: string;
  label: string;
}

/** Grouped columns over shared bins (a histogram), with x labels every `labelEvery` bins. */
export function columns(binLabels: string[], series: Series[], options: { height?: number; labelEvery?: number; onClick?: (bin: number) => void; line?: { values: number[]; color: string; max?: number } } = {}): SVGSVGElement {
  const width = 600;
  const height = options.height ?? 200;
  const plot = height - 16;
  const max = Math.max(1, ...series.flatMap((x) => x.values));
  const bw = width / Math.max(1, binLabels.length);
  const svg = s('svg', { class: 'chart', viewBox: `0 0 ${width} ${height}`, preserveAspectRatio: 'none', role: 'img' });
  for (const t of [0.25, 0.5, 0.75, 1]) svg.append(s('line', { class: 'grid', x1: 0, x2: width, y1: plot - t * plot, y2: plot - t * plot }));
  binLabels.forEach((label, i) => {
    const g = s('g', { 'data-bin': i, style: options.onClick ? 'cursor:pointer' : null });
    series.forEach((x, j) => {
      const v = x.values[i] ?? 0;
      const w = (bw - 2) / series.length;
      g.append(s('rect', { x: i * bw + 1 + j * w, y: plot - (v / max) * plot, width: Math.max(0.5, w - 1), height: (v / max) * plot, fill: x.color, opacity: 0.85 }, s('title', {}, `${label}: ${x.label} ${v}`)));
    });
    if (options.onClick) g.addEventListener('click', () => options.onClick!(i));
    svg.append(g);
    if (i % (options.labelEvery ?? 1) === 0) svg.append(s('text', { x: i * bw + 1, y: height - 3 }, label));
  });
  if (options.line) {
    const lmax = options.line.max ?? Math.max(1, ...options.line.values);
    svg.append(s('polyline', { fill: 'none', stroke: options.line.color, 'stroke-width': 1.5, 'vector-effect': 'non-scaling-stroke', points: options.line.values.map((v, i) => `${(i + 0.5) * bw},${plot - (v / lmax) * plot}`).join(' ') }));
  }
  return svg;
}

/** A sparkline. */
export function sparkline(values: number[], options: { height?: number; color?: string } = {}): SVGSVGElement {
  const width = 600;
  const height = options.height ?? 40;
  const max = Math.max(...values, 1);
  const min = Math.min(...values, 0);
  const svg = s('svg', { class: 'chart', viewBox: `0 0 ${width} ${height}`, preserveAspectRatio: 'none', style: `height:${height}px`, role: 'img' });
  if (values.length > 1) {
    svg.append(s('polyline', { fill: 'none', stroke: options.color ?? 'var(--primary)', 'stroke-width': 1.5, 'vector-effect': 'non-scaling-stroke', points: values.map((v, i) => `${(i / (values.length - 1)) * width},${height - 2 - ((v - min) / (max - min || 1)) * (height - 4)}`).join(' ') }));
  }
  return svg;
}

/** A heat grid: rows × cols of numbers, coloured from transparent to `color`. */
export function heatGrid(rows: string[], cols: string[], values: (number | null)[][], options: { color?: string; format?: (v: number) => string; onClick?: (r: number, c: number) => void; corner?: string } = {}): HTMLTableElement {
  const flat = values.flat().filter((v): v is number => v !== null);
  const max = Math.max(1, ...flat);
  const min = Math.min(...flat, max);
  const table = h('table', { class: 'heat', style: 'border-collapse:collapse;font-size:11px' });
  table.append(h('tr', {}, h('td', { class: 'muted', style: 'padding:2px 6px' }, options.corner ?? ''), ...cols.map((c) => h('td', { class: 'muted', style: 'padding:2px 6px;text-align:center' }, c))));
  rows.forEach((row, r) => {
    const tr = h('tr', {}, h('td', { class: 'muted', style: 'padding:2px 6px' }, row));
    cols.forEach((_, c) => {
      const v = values[r]?.[c] ?? null;
      const t = v === null ? 0 : (v - min) / (max - min || 1);
      const td = h('td', {
        'data-cell': `${r},${c}`,
        style: `padding:5px 6px;text-align:center;min-width:34px;background:color-mix(in srgb, ${options.color ?? 'var(--warn)'} ${Math.round(8 + t * 72)}%, var(--bg));${options.onClick && v !== null ? 'cursor:pointer' : ''}`,
      }, v === null ? '·' : options.format ? options.format(v) : String(Math.round(v)));
      if (options.onClick && v !== null) td.addEventListener('click', () => options.onClick!(r, c));
      tr.append(td);
    });
    table.append(tr);
  });
  return table;
}

/** A row of KPI tiles. */
export function tile(label: string, value: string, sub?: string | Node, testid?: string): HTMLElement {
  return h('div', { class: 'tile', 'data-testid': testid ?? null }, h('div', { class: 'k' }, label), h('div', { class: 'v' }, value), sub ? h('div', { class: 's' }, sub) : null);
}

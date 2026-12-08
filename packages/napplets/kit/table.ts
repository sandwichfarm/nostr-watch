// The table every data-table napplet uses: fixed columns, click-to-sort,
// a text filter, windowed rows (only what is visible is in the DOM), row
// selection with the arrow keys and Enter, and compact columns that hide
// below 480px of frame (base.css, .hide-compact).

import { h } from './dom.ts';

export interface Column<T> {
  key: string;
  label: string;
  /** Fixed width in px; one column should have none and take the rest. */
  width?: number;
  numeric?: boolean;
  /** Hidden in the compact tier. */
  compact?: boolean;
  /** Sort and filter value. */
  value: (row: T) => string | number | null;
  /** Cell content; defaults to the value as text. */
  render?: (row: T) => Node | string;
  /** Title (tooltip) for the cell. */
  title?: (row: T) => string;
}

export interface TableOptions<T> {
  columns: Column<T>[];
  rowKey: (row: T) => string;
  sort?: { key: string; dir: 'asc' | 'desc' };
  onSort?: (sort: { key: string; dir: 'asc' | 'desc' }) => void;
  onActivate?: (row: T) => void;
  empty?: string;
  /** Extra class for a row (e.g. `inactive`, dimmed). */
  rowClass?: (row: T) => string | null;
}

export class DataTable<T> {
  readonly el: HTMLElement;
  private table: HTMLTableElement;
  private tbody: HTMLTableSectionElement;
  private head: HTMLTableRowElement;
  private all: T[] = [];
  private shown: T[] = [];
  private filter = '';
  private sort: { key: string; dir: 'asc' | 'desc' };
  private selected: string | null = null;
  private rowHeight = 27;
  private frame = 0;

  constructor(private options: TableOptions<T>) {
    this.sort = options.sort ?? { key: options.columns[0].key, dir: 'asc' };
    this.head = h('tr');
    for (const column of options.columns) {
      const th = h('th', { scope: 'col', class: [column.numeric ? 'num' : '', column.compact ? 'hide-compact' : ''].join(' ').trim() || null, style: column.width ? `width:${column.width}px` : null, 'data-key': column.key, tabindex: -1 }, column.label);
      th.addEventListener('click', () => this.sortBy(column.key));
      this.head.append(th);
    }
    this.tbody = h('tbody');
    this.table = h('table', { class: 'dt' }, h('thead', {}, this.head), this.tbody);
    this.el = h('div', { class: 'table-wrap', tabindex: 0, role: 'grid', 'aria-rowcount': 0, 'data-testid': 'table' }, this.table);
    this.el.addEventListener('scroll', () => this.schedule());
    this.el.addEventListener('keydown', (event) => this.key(event));
    new ResizeObserver(() => this.schedule()).observe(this.el);
    this.paintHead();
  }

  setRows(rows: T[]): void {
    this.all = rows;
    this.apply();
  }

  setFilter(text: string): void {
    this.filter = text.trim().toLowerCase();
    this.apply();
  }

  get rows(): readonly T[] {
    return this.shown;
  }

  get sorting(): { key: string; dir: 'asc' | 'desc' } {
    return { ...this.sort };
  }

  sortBy(key: string, dir?: 'asc' | 'desc'): void {
    const column = this.options.columns.find((c) => c.key === key);
    if (!column) return;
    this.sort = { key, dir: dir ?? (this.sort.key === key ? (this.sort.dir === 'asc' ? 'desc' : 'asc') : column.numeric ? 'desc' : 'asc') };
    this.options.onSort?.(this.sorting);
    this.paintHead();
    this.apply();
  }

  private paintHead(): void {
    for (const th of this.head.children as HTMLCollectionOf<HTMLElement>) {
      th.setAttribute('aria-sort', th.dataset.key === this.sort.key ? (this.sort.dir === 'asc' ? 'ascending' : 'descending') : 'none');
    }
  }

  private apply(): void {
    const columns = this.options.columns;
    let rows = this.all;
    if (this.filter) {
      rows = rows.filter((row) => columns.some((c) => String(c.value(row) ?? '').toLowerCase().includes(this.filter)));
    }
    const column = columns.find((c) => c.key === this.sort.key) ?? columns[0];
    const sign = this.sort.dir === 'asc' ? 1 : -1;
    rows = [...rows].sort((a, b) => {
      const va = column.value(a);
      const vb = column.value(b);
      // empty values last, whichever way
      if (va === null || va === '') return vb === null || vb === '' ? 0 : 1;
      if (vb === null || vb === '') return -1;
      return (typeof va === 'number' && typeof vb === 'number' ? va - vb : String(va).localeCompare(String(vb))) * sign;
    });
    this.shown = rows;
    this.el.setAttribute('aria-rowcount', String(rows.length));
    this.paint();
  }

  private schedule(): void {
    cancelAnimationFrame(this.frame);
    this.frame = requestAnimationFrame(() => this.paint());
  }

  private paint(): void {
    const columns = this.options.columns;
    const total = this.shown.length;
    if (total === 0) {
      this.tbody.replaceChildren(h('tr', { class: 'empty' }, h('td', { colspan: columns.length, class: 'muted' }, this.options.empty ?? 'Nothing to show.')));
      return;
    }
    const viewport = this.el.clientHeight || 600;
    const first = Math.max(0, Math.floor(this.el.scrollTop / this.rowHeight) - 10);
    const count = Math.ceil(viewport / this.rowHeight) + 20;
    const last = Math.min(total, first + count);
    const rows: HTMLTableRowElement[] = [];
    // spacers are one cell: a colspan across columns that .hide-compact hides makes table-layout:fixed give those columns width
    if (first > 0) rows.push(h('tr', { class: 'spacer', 'aria-hidden': 'true' }, h('td', { style: `height:${first * this.rowHeight}px` })));
    for (let i = first; i < last; i++) rows.push(this.row(this.shown[i], i));
    if (last < total) rows.push(h('tr', { class: 'spacer', 'aria-hidden': 'true' }, h('td', { style: `height:${(total - last) * this.rowHeight}px` })));
    this.tbody.replaceChildren(...rows);
    const sample = rows.find((row) => !row.classList.contains('spacer'));
    const measured = sample?.getBoundingClientRect().height;
    if (measured && Math.abs(measured - this.rowHeight) > 0.5) {
      this.rowHeight = measured;
      this.schedule();
    }
  }

  private row(row: T, index: number): HTMLTableRowElement {
    const key = this.options.rowKey(row);
    const tr = h('tr', { 'data-key': key, class: this.options.rowClass?.(row) ?? null, 'aria-rowindex': index + 1, 'aria-selected': key === this.selected ? 'true' : 'false' });
    for (const column of this.options.columns) {
      const content = column.render ? column.render(row) : String(column.value(row) ?? '—');
      const td = h('td', { class: [column.numeric ? 'num' : '', column.compact ? 'hide-compact' : ''].join(' ').trim() || null, title: column.title?.(row) ?? (typeof content === 'string' ? content : null) }, content);
      tr.append(td);
    }
    tr.addEventListener('click', () => this.select(key));
    tr.addEventListener('dblclick', () => this.options.onActivate?.(row));
    return tr;
  }

  private select(key: string | null): void {
    this.selected = key;
    for (const tr of this.tbody.querySelectorAll<HTMLElement>('tr[data-key]')) tr.setAttribute('aria-selected', tr.dataset.key === key ? 'true' : 'false');
  }

  private key(event: KeyboardEvent): void {
    if (!['ArrowDown', 'ArrowUp', 'Enter', 'Home', 'End'].includes(event.key) || this.shown.length === 0) return;
    event.preventDefault();
    const index = this.shown.findIndex((row) => this.options.rowKey(row) === this.selected);
    if (event.key === 'Enter') {
      if (index >= 0) this.options.onActivate?.(this.shown[index]);
      return;
    }
    const next = event.key === 'Home' ? 0 : event.key === 'End' ? this.shown.length - 1 : Math.min(this.shown.length - 1, Math.max(0, index + (event.key === 'ArrowDown' ? 1 : -1)));
    this.select(this.options.rowKey(this.shown[next]));
    const top = next * this.rowHeight;
    const header = this.head.getBoundingClientRect().height;
    if (top < this.el.scrollTop) this.el.scrollTop = top;
    else if (top + this.rowHeight > this.el.scrollTop + this.el.clientHeight - header) this.el.scrollTop = top + this.rowHeight - this.el.clientHeight + header;
    this.paint();
  }
}

// The group-by tables (relay-software, relay-isp, relay-geo): relays grouped by
// one property with aggregate(), shown in a DataTable. Each napplet's main.ts
// only names the key, the label, its extra columns and the relay-list param a
// row opens with.
//
//   toolbar  filter · network · removable chips from the open intent · count
//   columns  <label> (link to relay-list) · relays (bar + count) · share · online · p50 open · extras

import './groupby.css';
import { boot } from './app.ts';
import { aggregate, top, type Group } from './aggregate.ts';
import { loadObservations, NoOutbox } from './data.ts';
import { fmt, h, pct } from './dom.ts';
import { link, onOpen, openNapplet, type Params } from './links.ts';
import { foldRelays, type Relay } from './nip66.ts';
import { loadPrefs, savePrefs } from './prefs.ts';
import type { NappletName } from './registry.ts';
import { DataTable, type Column } from './table.ts';
import { chip, count, networkPicker, searchBox, spacer } from './toolbar.ts';

/** The key `aggregate()` gives relays without one: shown, never linked. */
export const UNKNOWN = '—';

export interface GroupRow extends Group {
  /** Display text of the group (a country's name for its code). */
  label: string;
  /** Largest count among the rows shown, for the bar. */
  max: number;
}

/** A filter the napplet's open intent may set (besides `network`), shown as a removable chip. */
export interface Narrowing {
  param: string;
  /** Whether `relay` passes with the param set to `value`. */
  test: (relay: Relay, value: string) => boolean;
  /** Normalise an incoming value (e.g. upper-case a country code). */
  normalize?: (value: string) => string;
}

export interface GroupByOptions {
  name: NappletName;
  /** Header of the first column. */
  label: string;
  /** Plural noun for the count: `75 software`, `120 providers`. */
  noun: string;
  keyOf: (relay: Relay) => string | null;
  /** Display text of a group; defaults to its key. */
  labelOf?: (group: Group) => string;
  /** The relay-list param a group opens with (its value is the group key). */
  linkParam: 'software' | 'isp' | 'country';
  /** Columns after p50 open (hidden in the compact tier unless they say otherwise). */
  extra: Column<GroupRow>[];
  narrowing?: Narrowing[];
}

/** Relays in `network` ('' = all) that pass every set narrowing. */
export function narrow(relays: Relay[], network: string, narrowing: Narrowing[], values: Record<string, string>): Relay[] {
  return relays.filter((relay) => (!network || relay.network === network) && narrowing.every((n) => !values[n.param] || n.test(relay, values[n.param])));
}

/** Groups as table rows: labelled, with the largest count for the bars. */
export function groupRows(relays: Relay[], keyOf: GroupByOptions['keyOf'], labelOf: (group: Group) => string = (g) => g.key): GroupRow[] {
  const groups = aggregate(relays, keyOf, UNKNOWN);
  const max = Math.max(1, ...groups.map((g) => g.count));
  return groups.map((g) => ({ ...g, label: g.key === UNKNOWN ? UNKNOWN : labelOf(g), max }));
}

/** The most common value in a group with its share: `Finland (60%)`, or — */
export function topText(relays: Relay[], keyOf: (relay: Relay) => string | null): string {
  const best = top(relays, keyOf);
  return best ? `${best.key} (${Math.round(best.share * 100)}%)` : UNKNOWN;
}

/** A column for the most common value of `keyOf` in each group. */
export function topColumn(key: string, label: string, keyOf: (relay: Relay) => string | null, width = 150): Column<GroupRow> {
  return { key, label, width, compact: true, value: (row) => topText(row.relays, keyOf) };
}

interface Prefs extends Record<string, unknown> {
  sort: { key: string; dir: 'asc' | 'desc' };
  network: string;
  filter: string;
  narrowed: Record<string, string>;
}

export async function groupBy(options: GroupByOptions): Promise<void> {
  const { name, linkParam } = options;
  const narrowing = options.narrowing ?? [];
  const prefsKey = `${name}:view`;
  const app = await boot();
  const prefs = await loadPrefs<Prefs>(prefsKey, { sort: { key: 'count', dir: 'desc' }, network: '', filter: '', narrowed: {} });
  let relays: Relay[] = [];
  let loaded = false;

  const save = () => savePrefs(prefsKey, { ...prefs, sort: table.sorting });
  const linkParams = (row: GroupRow): Params => ({ [linkParam]: row.key, network: prefs.network || undefined, ...prefs.narrowed });
  const open = (row: GroupRow) => {
    if (row.key !== UNKNOWN) void openNapplet(name, 'relay-list', linkParams(row));
  };

  const columns: Column<GroupRow>[] = [
    {
      key: 'label',
      label: options.label,
      value: (row) => row.label,
      render: (row) => (row.key === UNKNOWN ? h('span', { class: 'muted' }, UNKNOWN) : link(name, 'relay-list', linkParams(row), row.label, { title: `Relays: ${row.label}` })),
      title: (row) => row.label,
    },
    {
      key: 'count',
      label: 'relays',
      width: 110,
      numeric: true,
      value: (row) => row.count,
      render: (row) => h('span', {}, h('span', { class: 'bar', style: `width:${Math.max(1, Math.round((row.count / row.max) * 60))}px` }), String(row.count)),
      title: (row) => `${row.count} relays`,
    },
    { key: 'share', label: 'share', width: 56, numeric: true, value: (row) => row.share, render: (row) => `${(row.share * 100).toFixed(1)}%` },
    { key: 'online', label: 'online', width: 66, numeric: true, compact: true, value: (row) => row.online / row.count, render: (row) => pct(row.online, row.count), title: (row) => `${row.online} of ${row.count} answered open` },
    { key: 'open', label: 'p50 open', width: 84, numeric: true, compact: true, value: (row) => row.medianOpen, render: (row) => fmt(row.medianOpen, 'ms') },
    ...options.extra.map((c) => ({ compact: true, ...c })),
  ];
  const table = new DataTable<GroupRow>({
    columns,
    rowKey: (row) => row.key,
    sort: prefs.sort,
    onSort: () => save(),
    onActivate: open,
    empty: 'No relays match.',
  });

  const search = searchBox((text) => {
    prefs.filter = text;
    table.setFilter(text);
    save();
  });
  search.value = prefs.filter;
  table.setFilter(prefs.filter);
  const network = networkPicker(prefs.network, (value) => {
    prefs.network = value;
    save();
    render();
  });
  network.el.classList.add('hide-compact');
  const chips = h('span', { style: 'display:contents' });
  const counter = count();
  app.toolbar.append(search, network.el, chips, spacer(), counter);
  // the table takes the room; the status line stays visible under it
  app.body.style.display = 'flex';
  app.body.style.flexDirection = 'column';
  table.el.style.flex = '1 1 0';
  table.el.hidden = true;
  app.body.prepend(table.el);

  function paintChips(): void {
    chips.replaceChildren(
      ...narrowing
        .filter((n) => prefs.narrowed[n.param])
        .map((n) =>
          chip(n.param, prefs.narrowed[n.param], () => {
            delete prefs.narrowed[n.param];
            save();
            render();
          }),
        ),
    );
  }

  function render(): void {
    paintChips();
    if (!loaded) return;
    const rows = groupRows(narrow(relays, prefs.network, narrowing, prefs.narrowed), options.keyOf, options.labelOf);
    table.setRows(rows);
    counter.textContent = `${rows.length} ${options.noun}`;
  }

  // registered before the first read: a shell may deliver the intent right away
  onOpen(name, ({ params }) => {
    if (params.network !== undefined) {
      prefs.network = params.network;
      network.set(params.network);
    }
    for (const n of narrowing) {
      const value = params[n.param];
      if (value !== undefined) {
        if (value) prefs.narrowed[n.param] = n.normalize ? n.normalize(value) : value;
        else delete prefs.narrowed[n.param];
      }
    }
    save();
    render();
  });

  paintChips();
  app.status('Reading monitor reports…');
  try {
    const { items, incomplete } = await loadObservations();
    relays = foldRelays(items);
    loaded = true;
    table.el.hidden = false;
    render();
    app.status(relays.length === 0 ? 'No relays reported yet.' : incomplete ? 'Some monitor data did not arrive; counts may be low.' : '');
  } catch (error) {
    app.status(error instanceof NoOutbox ? error.message : `Could not read monitor data: ${String(error)}`, 'error');
  }
  app.ready();
}

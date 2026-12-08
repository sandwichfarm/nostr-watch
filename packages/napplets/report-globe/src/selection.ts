// Which monitors the globe listens to. Pure: tested in node.
//
// No local selection (`picked` false) means every geo monitor. An incoming
// `monitors=` list is applied directly when there is no local selection, and
// prompts (replace / add / ignore) when there is one.

export interface Selection {
  /** The user chose monitors here (or accepted a list); otherwise all geo monitors. */
  picked: boolean;
  monitors: string[];
}

const HEX = /^[0-9a-f]{64}$/;

/** The monitors in effect: the picked ones that still have geo, or every geo monitor. */
export function effective(selection: Selection, geo: string[]): string[] {
  if (!selection.picked) return [...geo];
  const known = new Set(geo);
  return selection.monitors.filter((m) => known.has(m));
}

/** An incoming list, cleaned: lowercase hex keys of geo monitors, deduplicated, in order. */
export function cleanIncoming(list: string[], geo: string[]): string[] {
  const known = new Set(geo);
  return [...new Set(list.map((m) => m.toLowerCase()))].filter((m) => HEX.test(m) && known.has(m));
}

export type Choice = 'replace' | 'add' | 'ignore';

export function choose(selection: Selection, incoming: string[], choice: Choice): Selection {
  if (choice === 'ignore') return selection;
  if (choice === 'replace') return { picked: true, monitors: [...incoming] };
  return { picked: true, monitors: [...new Set([...selection.monitors, ...incoming])] };
}

/** What an incoming list does: applied straight away, or asked about. */
export function onIncoming(selection: Selection, incoming: string[]): { prompt: boolean; next: Selection } {
  if (incoming.length === 0) return { prompt: false, next: selection };
  if (!selection.picked) return { prompt: false, next: choose(selection, incoming, 'replace') };
  return { prompt: true, next: selection };
}

/** Toggle one monitor in the panel: the first change turns "all" into an explicit list. */
export function toggle(selection: Selection, geo: string[], monitor: string, on: boolean): Selection {
  const current = effective(selection, geo);
  const monitors = on ? [...new Set([...current, monitor])] : current.filter((m) => m !== monitor);
  return { picked: true, monitors };
}

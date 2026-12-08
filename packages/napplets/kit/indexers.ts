// The indexer relays monitor profiles are read from (kit/profiles.ts). The
// user can change the list in two places: in the napplet (a small button in
// the toolbar opens an editor) and through the shell's settings (NAP-CONFIG,
// key `indexers`). The list is remembered with storage. Every entry must be a
// wss:// URL. A change asks the new relays at once.

import { h } from './dom.ts';
import { loadPrefs, savePrefs } from './prefs.ts';
import { setProfileRelays } from './profiles.ts';
import { followConfig } from './settings.ts';
import './identity.css';

export const DEFAULT_INDEXERS = ['wss://purplepag.es', 'wss://relay.primal.net', 'wss://relay.damus.io'];
export const INDEXERS_MAX = 12;
const PREFS = 'indexers';

/** `wss://Relay.Example/` → `wss://relay.example`; anything that is not a plain wss:// URL → null. */
export function normalizeIndexer(text: unknown): string | null {
  if (typeof text !== 'string') return null;
  const trimmed = text.trim();
  if (!/^wss:\/\//i.test(trimmed) || trimmed.length > 256) return null;
  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    return null;
  }
  if (url.protocol !== 'wss:' || !url.hostname || url.username || url.password || url.search || url.hash) return null;
  if (!/^[a-z0-9.-]+$/i.test(url.hostname) && !/^\[[0-9a-f:]+\]$/i.test(url.hostname)) return null;
  const path = url.pathname.replace(/\/+$/, '');
  return `wss://${url.host.toLowerCase()}${path}`;
}

/** Valid entries of `list`, normalised, each once, at most INDEXERS_MAX. Not a list → null. */
export function cleanIndexers(list: unknown): string[] | null {
  if (!Array.isArray(list)) return null;
  const out: string[] = [];
  for (const item of list) {
    const url = normalizeIndexer(item);
    if (url && !out.includes(url)) out.push(url);
  }
  return out.slice(0, INDEXERS_MAX);
}

const same = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((v, i) => v === b[i]);

/** The NAP-CONFIG property for the list (no `pattern`: the config core subset forbids it; entries are checked here). */
export const INDEXERS_PROPERTY = {
  type: 'array',
  title: 'Indexer relays',
  description: 'wss:// relays that monitor profiles (names and photos) are read from',
  items: { type: 'string', maxLength: 256 },
  maxItems: INDEXERS_MAX,
  default: DEFAULT_INDEXERS,
  'x-napplet-section': 'profiles',
};

export interface Indexers {
  list(): string[];
  /** Set the list (invalid entries dropped), remember it, and ask the new relays. */
  set(next: string[]): void;
  reset(): void;
  onChange(listener: (list: string[]) => void): () => void;
  /** For a napplet that registers its own NAP-CONFIG schema: the property to merge, and what to do with a push. */
  config: { properties: Record<string, unknown>; onValues(values: Record<string, unknown>): void };
}

let current: Promise<Indexers> | null = null;

/**
 * Load the remembered list and start profiles on it. With `config: true` it
 * also registers its own NAP-CONFIG schema; a napplet that registers one
 * already (the globes) passes `config: false` and merges `indexers.config`.
 */
export function startIndexers(options: { config?: boolean } = {}): Promise<Indexers> {
  current ??= (async () => {
    const stored = await loadPrefs(PREFS, { relays: DEFAULT_INDEXERS });
    let list = cleanIndexers(stored.relays) ?? [...DEFAULT_INDEXERS];
    const listeners = new Set<(list: string[]) => void>();
    const apply = (next: string[], remember: boolean) => {
      if (same(next, list)) return;
      list = next;
      if (remember) savePrefs(PREFS, { relays: list }, 0);
      setProfileRelays(list);
      for (const listener of listeners) listener([...list]);
    };
    // A push carries every key. Take it only when it differs from the last push
    // (by value): otherwise the shell's untouched default would undo the user's edit here.
    let lastPush: string[] = [...DEFAULT_INDEXERS];
    const onValues = (values: Record<string, unknown>) => {
      const pushed = cleanIndexers(values.indexers);
      if (!pushed || same(pushed, lastPush)) return;
      lastPush = pushed;
      apply(pushed, true);
    };
    const api: Indexers = {
      list: () => [...list],
      set: (next) => apply(cleanIndexers(next) ?? [], true),
      reset: () => apply([...DEFAULT_INDEXERS], true),
      onChange: (listener) => {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
      config: { properties: { indexers: INDEXERS_PROPERTY }, onValues },
    };
    setProfileRelays(list);
    if (options.config !== false) await followConfig({ type: 'object', properties: api.config.properties }, onValues);
    return api;
  })();
  return current;
}

/** An editor for the list: each relay with ✕, an input to add one, and a reset. */
export function indexerEditor(indexers: Indexers): HTMLElement {
  const rows = h('ul', { class: 'ix-list', 'data-testid': 'indexers' });
  const error = h('div', { class: 'ix-err bad', role: 'status' });
  const input = h('input', { class: 'in', type: 'text', placeholder: 'wss://…', 'aria-label': 'Add an indexer relay', spellcheck: 'false', autocomplete: 'off', 'data-testid': 'indexer-input' });
  const paint = (list: string[]) => {
    rows.replaceChildren(
      ...list.map((url) =>
        h('li', { 'data-indexer': url },
          h('span', { class: 'u', title: url }, url.replace(/^wss:\/\//, '')),
          h('button', { type: 'button', class: 'x', title: `Remove ${url}`, 'aria-label': `Remove ${url}`, onclick: () => indexers.set(indexers.list().filter((u) => u !== url)) }, '✕'))),
    );
    if (list.length === 0) rows.append(h('li', { class: 'muted' }, 'none: names stay short npubs'));
  };
  const add = () => {
    const url = normalizeIndexer(input.value);
    if (!url) {
      error.textContent = 'Not a wss:// relay URL.';
      return;
    }
    if (indexers.list().length >= INDEXERS_MAX) {
      error.textContent = `At most ${INDEXERS_MAX} relays.`;
      return;
    }
    error.textContent = '';
    input.value = '';
    indexers.set([...indexers.list(), url]);
  };
  input.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') add();
  });
  input.addEventListener('input', () => (error.textContent = ''));
  indexers.onChange(paint);
  paint(indexers.list());
  return h('div', { class: 'ix', 'data-testid': 'indexer-editor' },
    h('div', { class: 'sec' }, 'indexer relays (profiles)'),
    rows,
    h('div', { class: 'ix-add' }, input, h('button', { type: 'button', class: 'btn', 'data-testid': 'indexer-add', onclick: add }, 'add')),
    error,
    h('button', { type: 'button', class: 'btn ix-reset', 'data-testid': 'indexer-reset', onclick: () => indexers.reset() }, 'reset to defaults'));
}

/**
 * The toolbar button that opens the editor over `host` (the napplet's body).
 * Escape or a second click closes it.
 */
export function indexerButton(indexers: Indexers, host: HTMLElement): HTMLButtonElement {
  const panel = h('div', { class: 'ix-panel', id: 'ix-panel', hidden: true, role: 'dialog', 'aria-label': 'Indexer relays' }, indexerEditor(indexers));
  const button = h('button', { type: 'button', class: 'btn ix-btn hide-tiny', title: 'Indexer relays for monitor profiles', 'aria-label': 'Indexer relays', 'aria-expanded': 'false', 'aria-controls': 'ix-panel', 'data-testid': 'indexers-button' }, '☰');
  const show = (open: boolean) => {
    panel.hidden = !open;
    button.setAttribute('aria-expanded', String(open));
    if (open) host.append(panel);
  };
  button.addEventListener('click', () => show(panel.hidden));
  panel.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      show(false);
      button.focus();
    }
  });
  host.append(panel);
  return button;
}

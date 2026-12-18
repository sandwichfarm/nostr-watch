// One list of parameter definitions drives three things: the in-napplet
// controls panel, the JSON Schema the shell's settings show (NAP-CONFIG), and
// what is remembered (NAP-STORAGE). In order of precedence:
//
//   1. what the user set: in the napplet, or in the shell's settings while it
//      runs. Only these are remembered, key by key.
//   2. what the shell started the napplet with (its first NAP-CONFIG push)
//   3. the default
//
// The shell is the only writer of NAP-CONFIG values, so the panel can't change those.

import { h } from '../dom.ts';
import { loadStored, savePrefs } from '../prefs.ts';
import { followConfig, type Push } from '../settings.ts';

interface Common {
  key: string;
  label: string;
  description?: string;
  /** false: a setting with its own control elsewhere, or only for the shell; not in the panel. */
  panel?: false;
  /** false: never stored (a host's data, as large as it likes). */
  remember?: false;
  /** Shown in the panel only while this holds (the shell's settings can't be conditional, so there it always shows). */
  when?: (values: Values) => boolean;
}

export type ParamDef = Common &
  (
    | { type: 'number'; min: number; max: number; step: number; unit?: string; default: number }
    | { type: 'boolean'; default: boolean }
    | { type: 'select'; options: { value: string; label: string; /** Offered in the panel only while it is the value: it needs more than a pick (a host's settings, an intent). */ host?: true }[]; default: string }
    | { type: 'text'; maxLength: number; default: string; panel: false }
  );

export type Values = Record<string, number | boolean | string>;

export function defaultsOf(defs: ParamDef[]): Values {
  return Object.fromEntries(defs.map((d) => [d.key, d.default]));
}

/** NAP-CONFIG schema (JSON Schema draft-07) for `defs`. */
export function schemaOf(defs: ParamDef[], section = 'globe'): Record<string, unknown> {
  return {
    type: 'object',
    properties: Object.fromEntries(
      defs.map((d, order) => {
        const common = { title: d.label, description: d.description, default: d.default, 'x-napplet-section': section, 'x-napplet-order': order };
        if (d.type === 'number') return [d.key, { type: 'number', ...common, minimum: d.min, maximum: d.max }];
        if (d.type === 'boolean') return [d.key, { type: 'boolean', ...common }];
        if (d.type === 'text') return [d.key, { type: 'string', ...common, maxLength: d.maxLength }];
        return [d.key, { type: 'string', ...common, enum: d.options.map((o) => o.value), enumDescriptions: d.options.map((o) => o.label) }];
      }),
    ),
  };
}

/** Clamp and type-check pushed or stored values against `defs`; anything else is dropped. */
export function sanitize(defs: ParamDef[], input: Record<string, unknown>): Values {
  const out: Values = {};
  for (const d of defs) {
    const v = input[d.key];
    if (d.type === 'number' && typeof v === 'number' && Number.isFinite(v)) out[d.key] = Math.min(d.max, Math.max(d.min, v));
    if (d.type === 'boolean' && typeof v === 'boolean') out[d.key] = v;
    if (d.type === 'text' && typeof v === 'string' && v.length <= d.maxLength) out[d.key] = v;
    if (d.type === 'select' && typeof v === 'string' && d.options.some((o) => o.value === v)) out[d.key] = v;
  }
  return out;
}

export interface Bound {
  /** What is in force now. */
  values: Values;
  panel: HTMLElement;
  /** The user set these, outside the panel (a button, the wheel, an intent): apply and remember them. Bad ones are dropped. */
  set(values: Record<string, unknown>): void;
  /** Re-render the panel from `values` (after a push). */
  refresh(): void;
  close(): void;
}

/** What the user set over what the shell started it with over the defaults. */
export function resolve(defs: ParamDef[], start: Values, user: Values): Values {
  return { ...defaultsOf(defs), ...start, ...user };
}

/**
 * Load remembered values, follow the shell's config, and build the panel.
 * Resolves with the values to start from; `onChange` hears every change after
 * that, from either side.
 */
export async function bindParams(
  storageKey: string,
  defs: ParamDef[],
  onChange: (values: Values) => void,
  /** More settings in the same NAP-CONFIG schema (one registration per napplet), e.g. kit/indexers.ts. */
  extra?: { properties: Record<string, unknown>; onPush(push: Push): void },
): Promise<Bound> {
  const user: Values = sanitize(defs, (await loadStored(storageKey)) ?? {});
  let start: Values = {};
  const values: Values = resolve(defs, start, user);
  let started = false;

  const rows = new Map<string, HTMLElement>();
  const inputs = new Map<string, HTMLInputElement | HTMLSelectElement>();
  const readouts = new Map<string, HTMLElement>();
  const refresh = () => {
    for (const d of defs) {
      const input = inputs.get(d.key);
      if (!input) continue;
      if (d.type === 'boolean') (input as HTMLInputElement).checked = Boolean(values[d.key]);
      else input.value = String(values[d.key]);
      if (d.type === 'select') for (const [i, o] of d.options.entries()) (input as HTMLSelectElement).options[i].hidden = !!o.host && o.value !== values[d.key];
      if (d.type === 'number') readouts.get(d.key)!.textContent = `${Math.round(Number(values[d.key]) * 100) / 100}${d.unit ?? ''}`;
      rows.get(d.key)!.hidden = !!d.when && !d.when(values);
    }
  };
  const update = () => {
    const next = resolve(defs, start, user);
    if (defs.every((d) => next[d.key] === values[d.key])) return;
    Object.assign(values, next);
    refresh();
    if (started) onChange({ ...values });
  };
  const set = (next: Record<string, unknown>) => {
    const clean = sanitize(defs, next);
    if (Object.keys(clean).length === 0) return;
    Object.assign(user, clean);
    savePrefs(storageKey, Object.fromEntries(defs.filter((d) => d.remember !== false && d.key in user).map((d) => [d.key, user[d.key]])));
    update();
  };

  const panel = h('div', { class: 'params', 'data-testid': 'params' });
  for (const d of defs) {
    if (d.panel === false) continue;
    let input: HTMLInputElement | HTMLSelectElement;
    let row: HTMLElement;
    if (d.type === 'number') {
      input = h('input', { type: 'range', min: d.min, max: d.max, step: d.step, 'aria-label': d.label, 'data-param': d.key, title: d.description });
      const readout = h('span', { class: 'muted readout' });
      readouts.set(d.key, readout);
      row = h('label', { class: 'param' }, h('span', {}, d.label), input, readout);
      input.addEventListener('input', () => set({ [d.key]: Number(input.value) }));
    } else if (d.type === 'select') {
      input = h('select', { 'aria-label': d.label, 'data-param': d.key, title: d.description ?? d.label }, ...d.options.map((o) => h('option', { value: o.value }, o.label)));
      row = h('label', { class: 'param' }, h('span', {}, d.label), input);
      input.addEventListener('change', () => set({ [d.key]: input.value }));
    } else {
      const box = h('input', { type: 'checkbox', 'data-param': d.key });
      input = box;
      row = h('label', { class: 'param check' }, box, h('span', {}, d.label));
      box.addEventListener('change', () => set({ [d.key]: box.checked }));
    }
    inputs.set(d.key, input);
    rows.set(d.key, row);
    panel.append(row);
  }
  refresh();

  const schema = schemaOf(defs);
  if (extra) schema.properties = { ...(schema.properties as Record<string, unknown>), ...extra.properties };
  const close = await followConfig(schema, (push) => {
    extra?.onPush(push);
    if (push.initial) {
      start = sanitize(defs, push.values);
      update();
    } else set(push.values);
  });
  started = true;
  return { values, panel, set, refresh, close };
}

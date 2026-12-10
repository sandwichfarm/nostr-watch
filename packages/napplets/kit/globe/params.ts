// One list of parameter definitions drives three things: the in-napplet
// controls panel, the JSON Schema the shell's settings show (NAP-CONFIG), and
// what is remembered (NAP-STORAGE). A value pushed by the shell moves the
// panel; a value set in the panel is remembered locally (the shell is the
// only writer of NAP-CONFIG values, so the panel cannot change those).

import { h } from '../dom.ts';
import { loadPrefs, savePrefs } from '../prefs.ts';
import { followConfig } from '../settings.ts';

export type ParamDef =
  | { key: string; label: string; type: 'number'; min: number; max: number; step: number; unit?: string; default: number; description?: string }
  | { key: string; label: string; type: 'boolean'; default: boolean; description?: string }
  | { key: string; label: string; type: 'select'; options: { value: string; label: string }[]; default: string; description?: string };

export type Values = Record<string, number | boolean | string>;

export function defaultsOf(defs: ParamDef[]): Values {
  return Object.fromEntries(defs.map((d) => [d.key, d.default]));
}

/** NAP-CONFIG schema (JSON Schema draft-07) for `defs`. */
export function schemaOf(defs: ParamDef[], section = 'globe'): Record<string, unknown> {
  return {
    type: 'object',
    properties: Object.fromEntries(
      defs.map((d) => [
        d.key,
        d.type === 'number'
          ? { type: 'number', title: d.label, description: d.description, minimum: d.min, maximum: d.max, default: d.default, 'x-napplet-section': section }
          : d.type === 'boolean'
            ? { type: 'boolean', title: d.label, description: d.description, default: d.default, 'x-napplet-section': section }
            : { type: 'string', title: d.label, description: d.description, enum: d.options.map((o) => o.value), default: d.default, 'x-napplet-section': section },
      ]),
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
    if (d.type === 'select' && typeof v === 'string' && d.options.some((o) => o.value === v)) out[d.key] = v;
  }
  return out;
}

export interface Bound {
  values: Values;
  panel: HTMLElement;
  /** Re-render the panel from `values` (after a push). */
  refresh(): void;
  close(): void;
}

/**
 * Load remembered values, follow the shell's config, and build the panel.
 * `onChange` hears every change, from either side.
 */
export async function bindParams(
  storageKey: string,
  defs: ParamDef[],
  onChange: (values: Values) => void,
  /** More settings in the same NAP-CONFIG schema (one registration per napplet), e.g. kit/indexers.ts. */
  extra?: { properties: Record<string, unknown>; onValues(values: Record<string, unknown>): void },
): Promise<Bound> {
  const values: Values = { ...defaultsOf(defs), ...sanitize(defs, await loadPrefs(storageKey, defaultsOf(defs))) };
  const inputs = new Map<string, HTMLInputElement | HTMLSelectElement>();
  const readouts = new Map<string, HTMLElement>();
  const show = (d: ParamDef) => {
    const input = inputs.get(d.key)!;
    if (d.type === 'number') {
      input.value = String(values[d.key]);
      readouts.get(d.key)!.textContent = `${values[d.key]}${d.unit ?? ''}`;
    } else if (d.type === 'select') input.value = String(values[d.key]);
    else (input as HTMLInputElement).checked = Boolean(values[d.key]);
  };
  const panel = h('div', { class: 'params', 'data-testid': 'params' });
  for (const d of defs) {
    if (d.type === 'number') {
      const input = h('input', { type: 'range', min: d.min, max: d.max, step: d.step, 'aria-label': d.label, 'data-param': d.key });
      const readout = h('span', { class: 'muted readout' });
      input.addEventListener('input', () => {
        values[d.key] = Number(input.value);
        readout.textContent = `${values[d.key]}${d.unit ?? ''}`;
        savePrefs(storageKey, values);
        onChange({ ...values });
      });
      inputs.set(d.key, input);
      readouts.set(d.key, readout);
      panel.append(h('label', { class: 'param' }, h('span', {}, d.label), input, readout));
    } else if (d.type === 'select') {
      const input = h('select', { 'aria-label': d.label, 'data-param': d.key, title: d.description ?? d.label }, ...d.options.map((o) => h('option', { value: o.value }, o.label)));
      input.addEventListener('change', () => {
        values[d.key] = input.value;
        savePrefs(storageKey, values);
        onChange({ ...values });
      });
      inputs.set(d.key, input);
      panel.append(h('label', { class: 'param' }, h('span', {}, d.label), input));
    } else {
      const input = h('input', { type: 'checkbox', 'data-param': d.key });
      input.addEventListener('change', () => {
        values[d.key] = input.checked;
        savePrefs(storageKey, values);
        onChange({ ...values });
      });
      inputs.set(d.key, input);
      panel.append(h('label', { class: 'param check' }, input, h('span', {}, d.label)));
    }
  }
  const refresh = () => defs.forEach(show);
  refresh();
  // A push carries every key, changed or not. Apply only what the shell
  // changed: a key that differs from its last push, or on the first push from
  // its default. Otherwise the shell's snapshot of untouched defaults would
  // overwrite what the user set in the panel and was remembered.
  const lastPush: Values = defaultsOf(defs);
  const schema = schemaOf(defs);
  if (extra) schema.properties = { ...(schema.properties as Record<string, unknown>), ...extra.properties };
  const close = await followConfig(schema, (pushed) => {
    extra?.onValues(pushed);
    const next = Object.fromEntries(Object.entries(sanitize(defs, pushed)).filter(([key, value]) => value !== lastPush[key]));
    Object.assign(lastPush, next);
    if (Object.keys(next).length === 0) return;
    Object.assign(values, next);
    savePrefs(storageKey, values);
    refresh();
    onChange({ ...values });
  });
  return { values, panel, refresh, close };
}

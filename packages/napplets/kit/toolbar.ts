// Toolbar controls shared by the tables and charts.

import { h } from './dom.ts';

/** A segmented control; `onChange` hears the picked value. Returns the element and a setter. */
export function segmented<V extends string>(
  options: { value: V; label: string; title?: string }[],
  value: V,
  onChange: (value: V) => void,
  label = 'Choose',
): { el: HTMLElement; set(value: V): void } {
  const el = h('div', { class: 'seg', role: 'group', 'aria-label': label });
  const buttons = options.map((option) => {
    const button = h('button', { type: 'button', 'data-value': option.value, title: option.title ?? null }, option.label);
    button.addEventListener('click', () => {
      set(option.value);
      onChange(option.value);
    });
    el.append(button);
    return button;
  });
  const set = (next: V) => {
    for (const button of buttons) button.setAttribute('aria-pressed', String(button.dataset.value === next));
  };
  set(value);
  return { el, set };
}

/** The network picker every napplet has: all / clearnet / tor / i2p. */
export function networkPicker(value: string, onChange: (network: string) => void): { el: HTMLElement; set(value: string): void } {
  return segmented(
    [
      { value: '', label: 'all' },
      { value: 'clearnet', label: 'clearnet' },
      { value: 'tor', label: 'tor' },
      { value: 'i2p', label: 'i2p' },
    ],
    value,
    onChange,
    'Network',
  );
}

/** A filter box. Typing filters as you go. */
export function searchBox(onInput: (text: string) => void, placeholder = 'filter…'): HTMLInputElement {
  const input = h('input', { class: 'in search', type: 'search', placeholder, 'aria-label': 'Filter', spellcheck: 'false', autocomplete: 'off' });
  input.addEventListener('input', () => onInput(input.value));
  return input;
}

/** A removable filter chip: `name: value ✕`. */
export function chip(name: string, value: string, onRemove: () => void): HTMLElement {
  return h('span', { class: 'chip', 'data-chip': name }, `${name}: `, h('b', {}, value), h('button', { type: 'button', 'aria-label': `Remove ${name} filter`, onclick: onRemove }, '✕'));
}

export function spacer(): HTMLElement {
  return h('span', { class: 'grow' });
}

export function count(text = ''): HTMLElement {
  return h('span', { class: 'count', 'data-testid': 'count' }, text);
}

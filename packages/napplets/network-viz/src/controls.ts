import { keys } from '@napplet/sdk';
import { h, s } from '../../kit/dom.ts';
import { has } from '../../kit/domains.ts';
import { icons } from '../../../../apps/web/src/watch/icons.ts';
import { displaySetting, watchRanges } from '../../../../apps/web/src/watch/preferences.ts';
import { defaults, ranges, sanitize, schema, type Settings } from './settings.ts';

type Icon = keyof typeof icons;
export function icon(name: Icon) {
  return s('svg', { class: 'icon', viewBox: '0 0 24 24', 'aria-hidden': 'true' }, s('path', { d: icons[name] }));
}

export function label(button: HTMLButtonElement, name: Icon, text: string) {
  if (button.title === text) return;
  button.title = text;
  button.setAttribute('aria-label', text);
  button.replaceChildren(icon(name));
}

export function button(name: Icon, text: string, onclick: () => void) {
  const b = h('button', { type: 'button', onclick });
  label(b, name, text);
  return b;
}

export function preferencesPanel(change: (patch: Partial<Settings>) => void, reconnect: () => void) {
  const sheet = h('dialog', { 'aria-label': 'Preferences' });
  const sync: ((next: Settings) => void)[] = [];
  const top = h('div', { class: 'sheet-top' }, icon('settings'), 'Preferences',
    button('close', 'Close preferences', () => sheet.close()));
  const more = h('details', {}, h('summary', {}, 'Timing, motion and sound'));
  const body = h('div', { class: 'sheet-body' });
  for (const prop of ['projection', 'traces'] as const) {
    const field = schema.properties[prop];
    const select = h('select', {}, ...field.enum.map(value =>
      h('option', { value }, value[0].toUpperCase() + value.slice(1))));
    select.onchange = () => change({ [prop]: select.value });
    sync.push(next => { select.value = next[prop]; });
    body.append(h('label', {}, field.title, select));
  }
  for (const prop of ranges) {
    const { min, max, step, label } = watchRanges[prop];
    const output = h('output');
    const input = h('input', { type: 'range', min, max, step, 'aria-label': label });
    input.oninput = () => { output.value = displaySetting(prop, input.valueAsNumber); };
    input.onchange = () => change({ [prop]: input.valueAsNumber });
    sync.push(next => {
      input.value = String(next[prop]);
      output.value = displaySetting(prop, next[prop]);
    });
    const main = ['volume', 'sceneMultiplier', 'rotationSpeed', 'lookbackMinutes'].includes(prop);
    (main ? body : more).append(h('label', { class: 'slider' }, label, output, input));
  }
  const monitors = h('textarea', { rows: 2, placeholder: 'All monitors', spellcheck: 'false' });
  const indexer = h('input', { type: 'url', required: true, 'aria-label': 'NIP-66 relay' });
  const source = h('form', {}, h('label', {}, 'NIP-66 relay', indexer),
    h('label', {}, 'Monitor keys (hex, one per line)', monitors), h('button', { type: 'submit' }, 'Apply source'),
    h('button', { type: 'button', onclick: reconnect }, 'Reconnect'));
  source.onsubmit = e => {
    e.preventDefault();
    const list = monitors.value.trim().split(/\s+/).filter(Boolean);
    const url = indexer.value.trim();
    const valid = sanitize({ indexer: url, monitors: list });
    indexer.setCustomValidity(valid.indexer ? '' : 'Use a wss:// relay without credentials, queries or fragments.');
    monitors.setCustomValidity(valid.monitors ? '' : 'Enter up to 256 monitor public keys in hex.');
    if (source.reportValidity()) change(valid);
  };
  indexer.oninput = () => indexer.setCustomValidity('');
  monitors.oninput = () => monitors.setCustomValidity('');
  sync.push(next => {
    if (!sheet.open || document.activeElement !== indexer) indexer.value = next.indexer;
    if (!sheet.open || document.activeElement !== monitors) monitors.value = next.monitors.join('\n');
  });
  const reset = h('button', { type: 'button', onclick: () => change(defaults) }, 'Restore defaults');
  body.append(more, h('details', {}, h('summary', {}, 'Source and monitors'), source), reset);
  sheet.append(top, body);
  return { sheet, update(next: Settings) { sync.forEach(fn => fn(next)); } };
}

type Action = readonly [string, string, string, () => void];
export function shortcuts(actions: Action[], sheet: HTMLDialogElement) {
  let closed = false;
  const bindings: { close(): void }[] = [];
  if (has('keys')) for (const [id, label, defaultKey, action] of actions) {
    void keys.register({ id: 'network-viz.' + id, label, defaultKey }, () => {
      if (!closed && !sheet.open) action();
    }).then(binding => {
      if (closed) binding.close();
      else bindings.push(binding);
    }).catch(() => { /* Every action is also available on screen. */ });
  }
  return () => {
    closed = true;
    bindings.forEach(b => b.close());
  };
}

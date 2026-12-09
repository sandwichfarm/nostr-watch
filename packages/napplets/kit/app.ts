// What every napplet does first: the shared look, the theme, a status line,
// and `data-ready` once it has painted (the harness waits for it). Until
// then a loader (kit/loader.ts) is the body's backdrop, under whatever the napplet
// has already mounted and under the status line; `ready()`
// or an error status stops it.

import './base.css';
import { h } from './dom.ts';
import { startLoader } from './loader.ts';
import { followTheme } from './theme.ts';

export interface App {
  root: HTMLElement;
  toolbar: HTMLElement;
  body: HTMLElement;
  status(text: string, kind?: 'info' | 'error'): void;
  ready(): void;
}

export async function boot(options: { toolbar?: boolean } = {}): Promise<App> {
  await followTheme();
  const root = document.getElementById('app') ?? document.body.appendChild(h('div', { id: 'app' }));
  root.replaceChildren();
  const toolbar = h('div', { class: 'tb', role: 'toolbar' });
  const body = h('div', { class: 'body', style: 'min-height:0;position:relative;overflow:hidden' });
  const line = h('div', { class: 'status', role: 'status', 'data-testid': 'status', hidden: true });
  if (options.toolbar === false) root.classList.add('no-toolbar');
  else root.append(toolbar);
  root.append(body);
  body.append(line);
  const stopLoader = startLoader(body);
  return {
    root,
    toolbar,
    body,
    status(text, kind = 'info') {
      line.textContent = text;
      line.classList.toggle('error', kind === 'error');
      line.hidden = text === '';
      body.append(line);
      if (kind === 'error') stopLoader();
    },
    ready() {
      stopLoader();
      document.documentElement.dataset.ready = 'true';
    },
  };
}

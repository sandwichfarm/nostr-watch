// The loader page (loader.html): the napplets resolve data at once in the test
// shell, so the loader never shows there. This boots the kit the same way, with
// the scene forced, and leaves the app on `window.loaderApp` so a scenario can
// call `ready()` or set an error status. With `globe=1` a globe is mounted in
// the body first, as monitor-globe does before its data arrives: the loader
// must stay behind it.

import { boot, type App } from '../kit/app.ts';
import { h } from '../kit/dom.ts';
import { createGlobe } from '../kit/globe/index.ts';
import { forceLoader, LOADER_KINDS, type LoaderKind } from '../kit/loader.ts';

declare global {
  interface Window {
    loaderApp?: App;
  }
}

const query = new URLSearchParams(location.search);
const kind = query.get('kind') as LoaderKind | null;
forceLoader({ kind: kind && LOADER_KINDS.includes(kind) ? kind : undefined, seed: Number(query.get('seed') ?? 7) });
const app = await boot({ toolbar: false });
if (query.get('globe') === '1') {
  const stage = h('div', { class: 'globe-stage', 'data-testid': 'stage' });
  app.body.prepend(stage);
  createGlobe(stage);
}
app.status(query.get('status') ?? 'loading monitors…');
window.loaderApp = app;

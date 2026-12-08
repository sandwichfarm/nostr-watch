// The loader page (loader.html): the napplets resolve data at once in the test
// shell, so the loader never shows there. This boots the kit the same way, with
// the scene forced, and leaves the app on `window.loaderApp` so a scenario can
// call `ready()` or set an error status.

import { boot, type App } from '../kit/app.ts';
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
app.status(query.get('status') ?? 'loading monitors…');
window.loaderApp = app;

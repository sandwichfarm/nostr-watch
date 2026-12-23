import { resolve } from 'node:path';
import { napplet } from '../kit/vite.ts';

// Keep the site's source and its build untouched. Only the renderer's three
// synchronous zoom accesses need a different backing store in a sandbox.
const renderer = resolve(import.meta.dirname, '../../../apps/web/src/watch/earth.ts');
export default napplet(import.meta.dirname, {
  requires: ['relay'],
  optional: ['resource', 'common', 'theme', 'storage', 'config', 'keys'],
}, {
  plugins: [{
    name: 'network-viz-zoom',
    enforce: 'pre',
    transform(source, id) {
      if (id !== renderer) return;
      const access = 'view?.localStorage';
      if (source.split(access).length !== 4) this.error('Review the Live renderer zoom adapter');
      return {
        code: `import { zoom } from '../../../../packages/napplets/network-viz/src/zoom.ts';\n` +
          source.replaceAll(access, 'zoom'),
        map: null,
      };
    },
  }],
});

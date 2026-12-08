// A globe: WebGL when the browser gives it, the 2D canvas otherwise.

import { createFlatGlobe } from './flat.ts';
import type { Globe, GlobeParams } from './model.ts';
import { webglAvailable, createWebglGlobe } from './webgl.ts';
import './globe.css';

export * from './model.ts';
export { GLOBE_PARAMS } from './defs.ts';

export function createGlobe(container: HTMLElement, params: Partial<GlobeParams> = {}): Globe {
  if (webglAvailable()) {
    try {
      return createWebglGlobe(container, params);
    } catch {
      // a context that fails late: fall through to 2D
    }
  }
  return createFlatGlobe(container, params);
}

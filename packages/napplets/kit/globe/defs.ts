// The globe controls both globes share: in the panel, in the shell's settings
// (NAP-CONFIG) and remembered (NAP-STORAGE).

import type { ParamDef } from './params.ts';

export const GLOBE_PARAMS: ParamDef[] = [
  { key: 'rotation', label: 'rotation', type: 'number', min: 0, max: 12, step: 0.5, unit: '°/s', default: 2, description: 'How fast the globe turns (degrees per second).' },
  { key: 'cooldown', label: 'cooldown', type: 'number', min: 2, max: 120, step: 1, unit: 's', default: 20, description: 'Seconds a report point takes to fade.' },
  { key: 'pointSize', label: 'point size', type: 'number', min: 1, max: 8, step: 0.5, unit: 'px', default: 3 },
  { key: 'glow', label: 'glow', type: 'number', min: 0, max: 1, step: 0.05, default: 0.7 },
  { key: 'flight', label: 'flight time', type: 'number', min: 0.5, max: 8, step: 0.1, unit: 's', default: 2.4, description: 'Seconds a report takes to land (monitor globe).' },
  { key: 'mesh', label: 'graticule mesh', type: 'boolean', default: true },
  { key: 'borders', label: 'country lines', type: 'boolean', default: true },
];

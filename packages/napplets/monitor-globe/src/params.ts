// Every setting of the monitor globe. Each one is in the shell's settings
// (NAP-CONFIG), so a host or the user can start the globe as they like, and each
// one the user changes is remembered (kit/globe/params.ts has the precedence).
//
// `layer`, `relay`, `monitors`, `places`, `marker`, `tint`, `toolbar`, `legend`
// and `texture` are monitor-map's settings, with the same names and values: a
// host that showed monitor-map shows this with `projection: flat`.

import { GLOBE_PARAMS } from '../../kit/globe/defs.ts';
import { ZOOM_MAX, ZOOM_MIN } from '../../kit/globe/unroll.ts';
import type { ParamDef, Values } from '../../kit/globe/params.ts';
import type { GlobeParams } from '../../kit/globe/model.ts';
import type { Mode } from './model.ts';

export type Layer = 'monitor' | 'relays' | 'relay' | 'monitors' | 'reach';

export interface Settings extends GlobeParams {
  layer: Layer;
  mode: Mode;
  cycle: number;
  'relays-list': 'show' | 'hide';
  toolbar: boolean;
  controls: boolean;
  paused: boolean;
  legend: boolean;
  texture: boolean;
  tint: boolean;
  monitors: string;
  relay: string;
  places: string;
  marker: string;
}

const reports = (v: Values) => v.layer === 'monitor';
const CONDITIONS: Record<string, (v: Values) => boolean> = { animation: reports, flight: reports, glow: (v) => v.projection !== 'flat' };
const globe = (key: string): ParamDef => ({ ...GLOBE_PARAMS.find((d) => d.key === key)!, ...(CONDITIONS[key] ? { when: CONDITIONS[key] } : {}) });

export const PARAMS: ParamDef[] = [
  { key: 'projection', label: 'projection', type: 'select', options: [{ value: 'globe', label: 'globe' }, { value: 'flat', label: 'flat' }], default: 'globe', description: 'A 3D globe, or the same surface unrolled into a flat (equirectangular) map, which fills the frame and repeats east and west.' },
  {
    key: 'layer', label: 'layer', type: 'select', default: 'monitor',
    options: [
      { value: 'monitor', label: 'reports' },
      { value: 'relays', label: 'all relays' },
      { value: 'relay', label: 'one relay', host: true },
      { value: 'monitors', label: 'all monitors' },
      { value: 'reach', label: 'reach', host: true },
    ],
    description: 'monitor: the selected monitors\' reports, flying out. relays: every placed relay in its own colour, and the active monitors. relay: the one in `relay` and the monitors that reported it. monitors: every monitor with a location. reach: the relays the `monitors` reported, or the `places` given.',
  },
  { key: 'mode', label: 'mode', type: 'select', options: [{ value: 'one', label: 'one' }, { value: 'many', label: 'many' }, { value: 'cycle', label: 'cycle' }], default: 'cycle', when: reports, description: 'one monitor, several at once, or each active monitor in turn.' },
  { key: 'cycle', label: 'every', type: 'number', min: 3, max: 120, step: 1, unit: 's', default: 10, when: (v) => reports(v) && v.mode === 'cycle', description: 'Seconds each monitor is shown in cycle mode.' },
  { key: 'relays-list', label: 'relays list', type: 'select', options: [{ value: 'show', label: 'show' }, { value: 'hide', label: 'hide' }], default: 'hide', when: reports, description: 'The list of reported relays beside the globe (a narrow frame has no room for it).' },
  globe('animation'),
  globe('flight'),
  globe('rotation'),
  { key: 'zoom', label: 'zoom', type: 'number', min: ZOOM_MIN, max: ZOOM_MAX, step: 0.05, unit: '×', default: 1, description: '1 fits the globe in the frame, or fills the frame with the flat map, which goes no further out. The wheel zooms too.' },
  globe('cooldown'),
  globe('pointSize'),
  globe('glow'),
  globe('mesh'),
  globe('borders'),
  { key: 'tint', label: 'relay colours', type: 'boolean', default: true, when: (v) => !reports(v), description: 'Each relay in its own colour; off, every relay in the theme\'s.' },
  { key: 'legend', label: 'legend', type: 'boolean', default: true },
  { key: 'texture', label: 'scanlines', type: 'boolean', default: true },
  { key: 'paused', label: 'paused', type: 'boolean', default: false, panel: false, description: 'Start paused: no turning, no reports flying, no cycling.' },
  { key: 'controls', label: 'controls open', type: 'boolean', default: false, panel: false, description: 'Start with the controls panel open.' },
  { key: 'toolbar', label: 'toolbar', type: 'boolean', default: true, panel: false, description: 'The bar with pause, the monitor, the modes and the controls.' },
  { key: 'monitors', label: 'monitors', type: 'text', maxLength: 8192, default: '', panel: false, description: 'Monitors to start with (npub or hex, comma-separated). One and cycle mode start at the first. For the monitors, relay and reach layers: the monitors they show.' },
  { key: 'relay', label: 'relay', type: 'text', maxLength: 512, default: '', panel: false, description: 'The relay the relay layer shows (a ws:// or wss:// URL).' },
  { key: 'places', label: 'places', type: 'text', maxLength: 400_000, default: '', panel: false, remember: false, description: 'For the reach layer, the places a host knows: space-separated lat,lon,o|s|x,url for relays (online, stale, offline) and lat,lon,m,pubkey for monitors.' },
  { key: 'marker', label: 'marker colour', type: 'text', maxLength: 7, default: '', panel: false, description: 'The monitors\' colour on every layer but reports (#rrggbb; empty: the accent).' },
];

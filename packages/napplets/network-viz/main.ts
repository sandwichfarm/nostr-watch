import { h, fmt } from '../kit/dom.ts';
import { has } from '../kit/domains.ts';
import { followTheme } from '../kit/theme.ts';
import { WatchAudio } from '../../../apps/web/src/watch/audio.ts';
import { createEarth } from '../../../apps/web/src/watch/earth.ts';
import { marker, scenes } from '../../../apps/web/src/watch/presentation.ts';
import { kinds, type Scene } from '../../../apps/web/src/watch/scene.ts';
import { shootingStars } from '../../../apps/web/src/watch/stars.ts';
import { button, icon, label, preferencesPanel, shortcuts } from './src/controls.ts';
import { listen, Network } from './src/network.ts';
import { details } from './src/panel.ts';
import { Playback } from './src/playback.ts';
import { defaults, preferences } from './src/settings.ts';
import { restoreZoom } from './src/zoom.ts';
import './style.css';

const app = document.getElementById('app')!;
const focus = h('section', { id: 'focus', 'aria-label': 'Scene details' });
const leaders = h('div', { id: 'leaders', 'aria-hidden': 'true' });
const trails = h('div', { id: 'stars', 'aria-hidden': 'true' });
const clock = h('time');
const status = h('span', { role: 'status' });
const projection = button('globe', 'Show map', () => prefs.change({ projection: play.flat ? 'globe' : 'map' }));
const traces = button('projectile', 'Use fibre traces', () => prefs.change({ traces: play.trace === 'fibre' ? 'projectile' : 'fibre' }));
const sound = button('mute', 'Enable sound', toggleSound);
const settings = button('settings', 'Preferences', () => drawer.sheet.showModal());
const pause = button('pause', 'Pause playback', togglePlayback);
const drawer = preferencesPanel(patch => prefs.change(patch), connect);
const zoomIn = button('plus', 'Zoom in', () => earth.zoom(options.zoomStep));
const zoomOut = button('minus', 'Zoom out', () => earth.zoom(-options.zoomStep));
const reset = button('target', 'Reset view', () => { earth.resetZoom(); earth.frame(play.frame()); });
const stage = h('div', { id: 'stage' },
  h('canvas', { id: 'sky', 'aria-hidden': 'true' }),
  h('canvas', { id: 'world', 'aria-label': 'Relay and monitor locations' }), trails, leaders, focus,
  h('div', { class: 'signal' }, status, clock),
  h('div', { class: 'tools', role: 'group', 'aria-label': 'View controls' }, sound, projection, traces, settings),
  h('div', { class: 'zoom' }, zoomIn, reset, zoomOut),
  h('div', { class: 'coordinates' }, h('span', { id: 'position' }), h('span', { id: 'ratio' })),
  h('div', { class: 'legend' }, h('i'), 'Relay', h('i'), 'Monitor', icon('satellite'), 'Unlocated'));
const controls = h('div', { class: 'transport', role: 'group', 'aria-label': 'Scene playback' },
  button('prev', 'Previous scene', () => play.skip(-1)), pause, button('next', 'Next scene', () => play.skip(1)));
const order: Scene[] = ['overview', ...kinds];
const short: Record<Scene, string> = {
  overview: 'Stats', checks: 'Operator', sweep: 'Monitor', init: 'New', update: 'Updates', version: 'Versions',
};
const buttons = order.map(kind => {
  const name = kind === 'overview' ? 'Overview' : scenes[kind].name;
  const b = button(kind, name, () => play.go(kind));
  const count = h('small');
  const progress = h('i');
  b.dataset.kind = kind;
  b.append(h('span', {}, name), h('span', { class: 'short' }, short[kind]), count, progress);
  return { kind, b, count, progress };
});
const deck = h('div', { class: 'deck', role: 'group', 'aria-label': 'Scenes' }, controls, ...buttons.map(item => item.b));
app.append(stage, deck, drawer.sheet);

const audio = new WatchAudio();
const stars = shootingStars(trails);
const panel = details(focus, leaders);
let options = defaults;
let play: Playback;
let earth: ReturnType<typeof createEarth>;
let closed = false;
let enabled = false;
let dirty = false;
let geography = -1;
let lastMapRefresh = 0;
let message = '';
let lastScene: Scene = 'overview';
let unsubscribe: (() => void) | undefined;

function makeEarth() {
  earth?.destroy();
  earth = createEarth({
    root: stage,
    points: play.data.relays().flatMap(r => r.geo ? [r.geo] : []),
    monitors: play.data.markers().map(marker),
    onSelect: row => play.select(play.panel?.rows.findIndex(r => r === row) ?? -1),
    onSatellite: i => { play.satellite(i); earth.prefer(i); },
  });
  geography = play.data.geography;
  lastMapRefresh = performance.now();
  earth.configure(options);
  earth.setAnimation(play.trace);
  earth.frame(play.frame());
}

function render(reset: boolean) {
  if (reset && play.kind === 'overview' && geography !== play.data.geography) makeEarth();
  earth.setAnimation(play.trace);
  earth.frame(play.frame(), reset);
  app.style.setProperty('--scene', scenes[play.kind].color);
  panel.update(play, message, connect);
  label(projection, play.flat ? 'map' : 'globe', play.flat ? 'Show globe' : 'Show map');
  label(traces, play.trace, play.trace === 'fibre' ? 'Use projectile traces' : 'Use fibre traces');
  stage.dataset.projection = play.flat ? 'map' : 'globe';
  stage.dataset.traces = play.trace;
  if (lastScene !== play.kind) audio.cue(play.kind);
  else if (play.chosen && !drawer.sheet.open) audio.pulseMs(play.chosen.ms);
  lastScene = play.kind;
  syncPlayback();
  badges();
}

function badges() {
  for (const { kind, b, count } of buttons) {
    const n = kind === 'overview' ? 0 : play.director.count(kind);
    count.textContent = n ? fmt(n) : '';
    b.dataset.pending = String(n > 0);
    b.setAttribute('aria-pressed', String(play.kind === kind));
  }
}

function syncPlayback() {
  label(pause, play.playing ? 'pause' : 'play', play.playing ? 'Pause playback' : 'Resume playback');
  stars.pause(!play.playing || drawer.sheet.open);
}

function togglePlayback() {
  play.playing = !play.playing;
  syncPlayback();
}

async function toggleSound() {
  if (enabled) {
    audio.disable();
    enabled = false;
  } else {
    enabled = await audio.enable();
    if (enabled) audio.cue('select');
  }
  label(sound, enabled ? 'sound' : 'mute', enabled ? 'Mute sound' : 'Enable sound');
}

function signal(state: string, text: string) {
  status.textContent = state;
  message = text;
  if (play.kind === 'overview') panel.update(play, text, connect);
  if (state !== 'Connecting') document.documentElement.dataset.ready = 'true';
}

function connect() {
  unsubscribe?.();
  stars.clear();
  function show(data: Network) {
    const playing = play?.playing ?? true;
    play = new Playback(data, options, render);
    play.playing = playing;
    makeEarth();
    render(true);
  }
  show(new Network([], 0, 0));
  if (!has('relay')) {
    signal('Unavailable', 'Enable relay access in the shell to see the network.');
    return;
  }
  signal('Connecting', 'Collecting monitor reports…');
  unsubscribe = listen(options, data => {
    show(data);
    for (const e of data.recent) if (e.kind === 'init') stars.push(e.relay.url);
    if (data.hasReports) signal('Live', '');
    else signal('Listening', 'Waiting for monitor reports.');
  }, raw => {
    const before = play.director.count('init');
    const event = play.data.push(raw);
    if (event) {
      if (message) signal('Live', '');
      if (event.kind === 'init' && play.director.count('init') > before) stars.push(event.relay.url);
      play.record();
      dirty = true;
    }
  }, () => signal('Offline', 'No response from the relay.'));
}

drawer.sheet.addEventListener('close', syncPlayback);
drawer.sheet.addEventListener('toggle', syncPlayback);
drawer.update(options);
let stopTheme: (() => void) | undefined;
void followTheme().then(stop => { if (closed) stop(); else stopTheme = stop; });
const prefs = preferences(next => {
  const previous = options;
  options = next;
  drawer.update(options);
  stars.configure(next);
  audio.configure(next);
  if (previous.indexer !== next.indexer || previous.monitors.join() !== next.monitors.join() ||
      previous.lookbackMinutes !== next.lookbackMinutes || previous.responseSeconds !== next.responseSeconds) connect();
  else {
    earth.configure(next);
    play.configure(next);
  }
});
connect();
void restoreZoom().then(changed => { if (changed && !closed) makeEarth(); });
const closeKeys = shortcuts([
  ['play', 'Pause or resume', 'Space', togglePlayback],
  ['previous', 'Previous scene', 'ArrowLeft', () => play.skip(-1)],
  ['next', 'Next scene', 'ArrowRight', () => play.skip(1)],
  ['sound', 'Toggle sound', 'm', () => sound.click()],
  ['projection', 'Switch projection', 'g', () => projection.click()],
  ['traces', 'Switch traces', 't', () => traces.click()],
  ['reset', 'Reset view', 'r', () => reset.click()],
  ['zoom-in', 'Zoom in', '=', () => zoomIn.click()],
  ['zoom-out', 'Zoom out', '-', () => zoomOut.click()],
  ['preferences', 'Preferences', 'p', () => settings.click()],
  ...buttons.map(({ kind, b }, index) => [kind, scenes[kind].name, String(index), () => b.click()] as const),
], drawer.sheet);

let last = performance.now();
let lastUpdate = 0;
let second = 0;
function draw(now: number) {
  request = requestAnimationFrame(draw);
  const timed = play.playing && play.trace === 'fibre' && (play.kind === 'checks' || play.kind === 'sweep');
  if (!timed && now - last < 31) return;
  const delta = Math.min(now - last, 1000);
  const dt = Math.min(delta / 1000, 0.1);
  last = now;
  const tick = Math.floor(Date.now() / 1000);
  if (tick !== second) {
    second = tick;
    clock.textContent = new Date(tick * 1000).toISOString().slice(11, 19) + ' UTC';
    panel.time(play, tick);
  }
  if (dirty && now - lastUpdate > 300) {
    lastUpdate = now;
    dirty = false;
    play.refresh();
    badges();
    panel.update(play, message, connect);
  }
  if (!drawer.sheet.open && !document.hidden) {
    if (!play.panel && geography !== play.data.geography && now - lastMapRefresh >= 2500) makeEarth();
    play.tick(delta / 1000);
    if (play.playing) stars.draw(dt);
    earth.draw(dt, play.playing, delta);
    buttons[order.indexOf(play.kind)].progress.style.transform = 'scaleX(' + Math.min(play.progress, 1) + ')';
  }
}
let request = requestAnimationFrame(draw);
window.addEventListener('pagehide', () => {
  closed = true;
  cancelAnimationFrame(request);
  unsubscribe?.();
  stopTheme?.();
  closeKeys();
  panel.clear();
  prefs.close();
  stars.clear();
  audio.destroy();
  earth.destroy();
}, { once: true });

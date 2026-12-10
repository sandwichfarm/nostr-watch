// Report globe: live NIP-66 reports (30166 and 1066) from geo monitors flash
// where the relay is (its 30166 `g`) and fade over the cooldown. The monitors
// it listens to default to every active geo monitor (kit/activity.ts: inactive
// ones are not offered at all); a picked selection, the globe
// controls and the panel state are remembered (NAP-STORAGE). Another napplet
// can send `napplet:report-globe/open?monitors=<hex>,<hex>`.

import { boot } from '../kit/app.ts';
import { loadDeltas, loadMonitors, loadObservations, NoOutbox, subscribeReports, type Report } from '../kit/data.ts';
import { loadActivity } from '../kit/activity.ts';
import { h } from '../kit/dom.ts';
import { npubOf, who } from '../kit/identity.ts';
import { indexerEditor, startIndexers } from '../kit/indexers.ts';
import { decodeGeohash, type LonLat } from '../kit/geo.ts';
import { createGlobe, GLOBE_PARAMS, type Globe } from '../kit/globe/index.ts';
import { bindParams } from '../kit/globe/params.ts';
import { link, listParam, onOpen } from '../kit/links.ts';
import { shortUrl, type Monitor } from '../kit/nip66.ts';
import { loadPrefs, savePrefs } from '../kit/prefs.ts';
import { colours, onColours } from '../kit/theme.ts';
import { networkPicker, spacer } from '../kit/toolbar.ts';
import { choose, cleanIncoming, effective, onIncoming, toggle, type Choice, type Selection } from './src/selection.ts';
import './src/style.css';

const NAME = 'report-globe';
const PREFS = 'report-globe';
const FEED_ROWS = 9;

const app = await boot();
const prefs = await loadPrefs(PREFS, { picked: false, monitors: [] as string[], network: '', panel: '', paused: false });
let selection: Selection = { picked: prefs.picked, monitors: prefs.monitors };
const remember = () => savePrefs(PREFS, { ...selection, network: prefs.network, panel: prefs.panel, paused: prefs.paused }, 0);

// ---- globe and overlays
const stage = h('div', { class: 'globe-stage' });
app.body.prepend(stage);
let target: Globe | undefined;
// one NAP-CONFIG schema: the globe controls and the indexer relays
const indexers = await startIndexers({ config: false });
const params = await bindParams(`${PREFS}.globe`, GLOBE_PARAMS.filter((d) => d.key !== 'flight' && d.key !== 'animation'), (values) => target?.setParams(values), indexers.config);
const globe: Globe = createGlobe(stage, params.values);
target = globe;
globe.setPaused(prefs.paused);

const monitorList = h('div', { class: 'rg-mons', 'data-testid': 'monitors' });
const monitorHead = h('div', { class: 'sec' }, 'monitors');
const panel = h(
  'div',
  { class: 'overlay rg-panel', 'data-testid': 'panel', id: 'rg-panel' },
  h('div', { class: 'sec' }, 'globe'),
  params.panel,
  monitorHead,
  monitorList,
  h(
    'div',
    { class: 'rg-mons-acts' },
    h('button', { type: 'button', class: 'btn', onclick: () => setSelection({ picked: false, monitors: [] }) }, 'all'),
    h('button', { type: 'button', class: 'btn', onclick: () => setSelection({ picked: true, monitors: [] }) }, 'none'),
  ),
  indexerEditor(indexers),
);
const feed = h('div', { class: 'overlay rg-feed', 'data-testid': 'feed', 'aria-live': 'off' });
app.body.append(panel, feed);

// ---- toolbar
const pause = h('button', { type: 'button', class: 'btn pri', 'data-testid': 'pause' });
const showPause = () => {
  pause.textContent = prefs.paused ? '▶' : '❚❚';
  pause.title = prefs.paused ? 'Resume rotation' : 'Pause rotation';
  pause.setAttribute('aria-pressed', String(prefs.paused));
};
pause.addEventListener('click', () => {
  prefs.paused = !prefs.paused;
  globe.setPaused(prefs.paused);
  showPause();
  remember();
});
showPause();
const monCount = h('b', { 'data-testid': 'monitor-count' }, '…');
const monButton = h('button', { type: 'button', class: 'in mons', title: 'Monitors', 'aria-controls': 'rg-panel' }, h('span', { class: 'dot' }), h('span', { class: 'label' }, 'monitors'), monCount);
const network = networkPicker(prefs.network, (value) => {
  prefs.network = value;
  remember();
  paintFixed();
});
network.el.classList.add('hide-compact');
const rate = h('span', { class: 'count hide-compact', 'data-testid': 'rate' });
const gear = h('button', { type: 'button', class: 'btn', title: 'Controls', 'aria-controls': 'rg-panel', 'data-testid': 'controls' }, '⚙');
app.toolbar.append(pause, monButton, network.el, spacer(), rate, gear);

const panelOpen = () => (prefs.panel === '' ? app.root.clientWidth >= 640 : prefs.panel === 'open');
const showPanel = () => {
  const open = panelOpen();
  panel.hidden = !open;
  gear.setAttribute('aria-expanded', String(open));
  monButton.setAttribute('aria-expanded', String(open));
};
const togglePanel = () => {
  prefs.panel = panelOpen() ? 'closed' : 'open';
  showPanel();
  remember();
};
gear.addEventListener('click', togglePanel);
monButton.addEventListener('click', togglePanel);
showPanel();

// ---- data
let monitors: Monitor[] = [];
/** Active monitors with a place: the ones offered and listened to. */
let geo: string[] = [];
/** Where each relay is (its 30166 `g`), and its network. */
const relays = new Map<string, { at: LonLat; network: string }>();
const bad = () => getComputedStyle(document.documentElement).getPropertyValue('--bad').trim() || '#ff4d6d';

function dim(): string {
  const { primary, background } = colours();
  const rgb = (hex: string) => {
    const full = hex.length === 4 ? [...hex.slice(1)].map((c) => c + c).join('') : hex.slice(1);
    return [0, 2, 4].map((i) => parseInt(full.slice(i, i + 2), 16));
  };
  const [a, b] = [rgb(primary), rgb(background)];
  return `#${a.map((v, i) => Math.round(v * 0.4 + b[i] * 0.6).toString(16).padStart(2, '0')).join('')}`;
}

const shown = (network: string) => prefs.network === '' || prefs.network === network;

/** Every known relay location, faint, so the globe is never bare between reports. */
function paintFixed(): void {
  const color = dim();
  globe.setPoints([...relays].filter(([, r]) => shown(r.network)).map(([url, r]) => ({ id: url, at: r.at, color, size: 2 })));
}
onColours(() => paintFixed());

function paintMonitors(): void {
  const on = new Set(effective(selection, geo));
  globe.setBeacons(monitors.filter((m) => on.has(m.pubkey)).flatMap((m) => {
    const at = decodeGeohash(m.geohash);
    return at ? [{ id: m.pubkey, at }] : [];
  }));
  monCount.textContent = String(on.size);
  monitorHead.textContent = `monitors (${on.size} of ${geo.length} active with geo)`;
  const offered = new Set(geo);
  monitorList.replaceChildren(
    ...monitors
      .filter((m) => offered.has(m.pubkey))
      .map((m) => {
        const box = h('input', { type: 'checkbox', 'data-monitor': m.pubkey, 'aria-label': `Monitor ${m.pubkey}` });
        box.checked = on.has(m.pubkey);
        box.addEventListener('change', () => setSelection(toggle(selection, geo, m.pubkey, box.checked)));
        return h('label', { title: npubOf(m.pubkey) }, box, h('span', { class: 'k' }, who(m.pubkey)), h('span', { class: 'muted' }, m.country ?? m.city ?? ''));
      }),
  );
}

// ---- reports
const times: number[] = [];
function showRate(): void {
  const cutoff = Date.now() - 60_000;
  while (times.length && times[0] < cutoff) times.shift();
  rate.textContent = `${times.length} report${times.length === 1 ? "" : "s"}/min`;
}
function tickRate(): void {
  showRate();
  setTimeout(tickRate, 5000);
}

function feedRow(url: string, up: boolean, rtt: number | null): void {
  const row = h(
    'div',
    { 'data-relay': url },
    h('span', { class: `dot${up ? '' : ' off'}` }),
    link(NAME, 'relay', { url }, shortUrl(url), { title: `Open ${url} in relay` }),
    h('span', { class: 'muted' }, up ? (rtt === null ? 'up' : `${rtt}ms`) : 'down'),
  );
  feed.prepend(row);
  while (feed.childElementCount > FEED_ROWS) feed.lastElementChild!.remove();
}

/** One report: flash it at the relay and put it at the top of the feed. */
function report(url: string, up: boolean, rtt: number | null, born?: number): void {
  const where = relays.get(url);
  if (where && !shown(where.network)) return;
  if (where) globe.flash({ id: `${url}-${performance.now()}`, at: where.at, color: up ? 'primary' : bad(), born });
  feedRow(url, up, rtt);
}

function live(r: Report): void {
  times.push(Date.now());
  showRate();
  if (r.observation) {
    const o = r.observation;
    const at = decodeGeohash(o.geohash);
    if (at && !relays.has(o.url)) {
      relays.set(o.url, { at, network: o.network });
      paintFixed();
    }
    report(o.url, true, o.rtt.open);
  } else if (r.delta) report(r.delta.url, r.delta.up, r.delta.open);
}

let unsubscribe: (() => void) | null = null;
function listen(): void {
  unsubscribe?.();
  unsubscribe = null;
  const on = effective(selection, geo);
  if (on.length === 0) {
    app.status('No monitors selected: pick some in ⚙.');
    return;
  }
  app.status('');
  try {
    unsubscribe = subscribeReports({ monitors: on }, live, (reason) => {
      if (reason) app.status(`The report stream closed: ${reason}`, 'error');
    });
  } catch (error) {
    app.status(error instanceof NoOutbox ? error.message : `Could not listen for reports: ${String(error)}`, 'error');
  }
}

function setSelection(next: Selection): void {
  selection = next;
  remember();
  paintMonitors();
  listen();
}

// ---- an incoming monitor list
let prompt: HTMLElement | null = null;
function ask(incoming: string[], sender: string): void {
  prompt?.remove();
  const current = effective(selection, geo);
  const union = new Set([...current, ...incoming]).size;
  const pick = (choice: Choice) => {
    prompt?.remove();
    prompt = null;
    if (choice !== 'ignore') setSelection(choose({ picked: true, monitors: current }, incoming, choice));
  };
  const byKey = new Map(monitors.map((m) => [m.pubkey, m]));
  const from = sender && sender.length <= 24 ? sender : 'A napplet';
  prompt = h(
    'div',
    { class: 'prompt', 'data-testid': 'prompt', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Monitors sent here' },
    h(
      'div',
      { class: 'card' },
      h('div', { class: 'pri' }, `${from} sent ${incoming.length} monitor${incoming.length === 1 ? '' : 's'}`),
      h('div', { class: 'muted', style: 'margin-top:6px' }, `You already picked ${current.length} monitor${current.length === 1 ? '' : 's'} here.`),
      h(
        'div',
        { class: 'list' },
        ...incoming.slice(0, 6).map((m) => h('div', { title: npubOf(m) }, '· ', who(m), ' ', h('span', { class: 'muted' }, byKey.get(m)?.country ?? ''))),
        incoming.length > 6 ? h('div', { class: 'muted' }, `+${incoming.length - 6} more`) : null,
      ),
      h(
        'div',
        { class: 'acts' },
        h('button', { type: 'button', class: 'btn pri', 'data-choice': 'replace', onclick: () => pick('replace') }, 'Enable these monitors'),
        h('button', { type: 'button', class: 'btn', 'data-choice': 'add', onclick: () => pick('add') }, `Add to current selection (${union})`),
        h('button', { type: 'button', class: 'btn', 'data-choice': 'ignore', onclick: () => pick('ignore') }, 'Ignore'),
      ),
    ),
  );
  app.body.append(prompt);
  prompt.querySelector<HTMLButtonElement>('[data-choice="replace"]')?.focus();
}

// ---- first paint: monitors, where relays are, the latest reports; then live
// assigned before onOpen: the shell may hand over an intent that arrived
// during boot as soon as the handler is registered
const loaded = (async () => {
  app.status('Reading monitors…');
  try {
    monitors = (await loadMonitors()).items;
    const located = monitors.filter((m) => m.geohash);
    if (located.length === 0) {
      paintMonitors();
      app.status('No monitor publishes a location (g tag), so there is nothing to place.');
      return;
    }
    app.status('Reading relay locations…');
    const all = located.map((m) => m.pubkey);
    const [observations, deltas] = await Promise.all([
      loadObservations({ monitors: all }),
      loadDeltas({ monitors: all, limit: 200 }).catch(() => ({ items: [], incomplete: true })),
    ]);
    const active = await loadActivity(located, [...observations.items, ...deltas.items]);
    geo = all.filter((pubkey) => active.has(pubkey));
    paintMonitors();
    const newest = [...observations.items].sort((a, b) => a.seen - b.seen);
    for (const o of newest) {
      const at = decodeGeohash(o.geohash);
      if (at) relays.set(o.url, { at, network: o.network });
    }
    paintFixed();
    // replay the most recent reports from the selected monitors, staggered over
    // the cooldown, so the globe opens with something fading
    const on = new Set(effective(selection, geo));
    const life = Number(params.values.cooldown) * 1000;
    const recent = [
      ...newest.filter((o) => on.has(o.monitor)).map((o) => ({ url: o.url, up: true, rtt: o.rtt.open, seen: o.seen })),
      ...deltas.items.filter((d) => on.has(d.monitor)).map((d) => ({ url: d.url, up: d.up, rtt: d.open, seen: d.seen })),
    ]
      .sort((a, b) => a.seen - b.seen)
      .slice(-60);
    const now = performance.now();
    recent.forEach((r, i) => report(r.url, r.up, r.rtt, now - life * (1 - (i + 1) / recent.length) * 0.9));
    listen();
    if (relays.size === 0) app.status('The monitors placed no relays yet.');
  } catch (error) {
    app.status(error instanceof NoOutbox ? error.message : `Could not read monitor data: ${String(error)}`, 'error');
  }
})();

// ---- an incoming list (handled once the monitors are known)
onOpen(NAME, async ({ params: p, sender }) => {
  await loaded;
  const incoming = cleanIncoming(listParam(p.monitors), geo);
  if (listParam(p.monitors).length > 0 && incoming.length === 0) {
    app.status('The monitors sent here are inactive or publish no location, so they cannot be shown.');
    return;
  }
  const { prompt: asking, next } = onIncoming(selection, incoming);
  if (asking) ask(incoming, sender);
  else if (next !== selection) setSelection(next);
});

await loaded;
tickRate();
app.ready();

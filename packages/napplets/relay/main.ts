// relay: one relay's vitals from the NIP-66 monitors (NAP-OUTBOX). It links
// nowhere; it accepts `napplet:relay/open?url=` and, until a url arrives,
// offers a picker over the relays the monitors report. The last relay shown
// is remembered (NAP-STORAGE).

import { boot } from '../kit/app.ts';
import { loadDeltas, loadMonitors, loadObservations, NoOutbox } from '../kit/data.ts';
import { h } from '../kit/dom.ts';
import { indexerButton, startIndexers } from '../kit/indexers.ts';
import { onOpen } from '../kit/links.ts';
import { foldRelays, normalizeUrl, shortUrl, type Delta, type Monitor, type Relay } from '../kit/nip66.ts';
import { loadPrefs, savePrefs } from '../kit/prefs.ts';
import { count } from '../kit/toolbar.ts';
import './styles.css';
import { asRelayUrl, pickable, rttSeries } from './src/vitals.ts';
import { vitals } from './src/view.ts';

const app = await boot();
const indexers = await startIndexers();
const prefs = await loadPrefs('relay', { url: '' });

const dot = h('span', { class: 'dot stale', 'data-testid': 'dot' });
const input = h('input', { class: 'in grow', type: 'text', list: 'relays', placeholder: 'wss://… pick or type a relay', 'aria-label': 'relay url', spellcheck: 'false', autocomplete: 'off', 'data-testid': 'url' });
const options = h('datalist', { id: 'relays' });
const monitorCount = count();
monitorCount.classList.add('hide-tiny');
app.toolbar.append(dot, input, options, monitorCount, indexerButton(indexers, app.root));

let relays = new Map<string, Relay>();
let monitors: Monitor[] = [];
let loaded = false;
let current = '';
let shown = 0;

function choose(url: string): void {
  const normal = normalizeUrl(url);
  if (!normal) return;
  current = normal;
  input.value = normal;
  savePrefs('relay', { url: normal });
  void show(normal);
}

function picker(): void {
  dot.className = 'dot stale';
  monitorCount.textContent = loaded ? `${relays.size} relays` : '';
  const list = h('div', { class: 'picks', 'data-testid': 'picks' });
  for (const r of pickable([...relays.values()]).slice(0, 200)) {
    list.append(h('button', { class: 'pick', type: 'button', title: r.url, onclick: () => choose(r.url) }, h('span', { class: 'u' }, shortUrl(r.url)), h('span', { class: 'muted' }, `${r.observations.length}`)));
  }
  app.body.replaceChildren(list);
  app.status(loaded ? 'Pick a relay, or type its url above.' : 'Loading relays…');
}

async function show(url: string): Promise<void> {
  const ticket = ++shown;
  const relay = relays.get(url) ?? null;
  monitorCount.textContent = relay ? `${relay.observations.length} monitor${relay.observations.length === 1 ? '' : 's'}` : '';
  if (!loaded) return;
  if (!relay) {
    dot.className = 'dot off';
    app.body.replaceChildren();
    app.status(`No monitor reports ${shortUrl(url)}.`);
    return;
  }
  dot.className = relay.open === null ? 'dot off' : 'dot';
  let deltas: Delta[] = [];
  try {
    deltas = (await loadDeltas({ url, limit: 500 })).items;
  } catch {
    // the series falls back to the monitors' reports
  }
  if (ticket !== shown) return;
  app.body.replaceChildren(vitals(relay, monitors, rttSeries(url, deltas, relay)));
  app.status('');
}

input.addEventListener('change', () => {
  const url = asRelayUrl(input.value);
  if (url) choose(url);
  else if (!input.value.trim()) {
    current = '';
    savePrefs('relay', { url: '' });
    picker();
  }
});

onOpen('relay', ({ params }) => {
  const url = params.url ? asRelayUrl(params.url) : null;
  if (url) choose(url);
});

if (prefs.url) {
  current = prefs.url;
  input.value = prefs.url;
}
picker();
try {
  const [observed, announced] = await Promise.all([loadObservations(), loadMonitors().catch(() => ({ items: [] as Monitor[], incomplete: true }))]);
  relays = new Map(foldRelays(observed.items).map((r) => [r.url, r]));
  monitors = announced.items;
  loaded = true;
  for (const r of pickable([...relays.values()])) options.append(h('option', { value: r.url }));
  if (current) await show(current);
  else picker();
} catch (error) {
  app.status(error instanceof NoOutbox ? error.message : `Could not read monitor data: ${String(error)}`, 'error');
}
app.ready();

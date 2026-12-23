import { common, resource } from '@napplet/sdk';
import { fmt, h } from '../../kit/dom.ts';
import { has } from '../../kit/domains.ts';
import { identicon } from '../../kit/identity.ts';
import { profileFromCommon, type Profile } from '../../kit/profiles.ts';
import { diff, fieldName, networkName, scenes, type Panel } from '../../../../apps/web/src/watch/presentation.ts';
import { relativeAge } from '../../../../apps/web/src/watch/relative-time.ts';
import { button, icon } from './controls.ts';
import type { Playback } from './playback.ts';

function stats(...values: [string, string | number][]) {
  return h('div', { class: 'stats' }, ...values.map(([label, value]) =>
    h('div', {}, h('strong', {}, value), h('span', { class: 'sub' }, label))));
}

// Only resolve the person on screen. An asynchronous reply must never
// replace the next group's avatar or leave a temporary image behind.
function identities() {
  const cache = new Map<string, Profile | null>();
  let url: string | undefined;
  let request: AbortController | undefined;
  function clear() {
    request?.abort();
    if (url) URL.revokeObjectURL(url);
    url = undefined;
  }
  async function enrich(key: string, title: HTMLElement) {
    if (!has('common')) return;
    const { signal } = request = new AbortController();
    try {
      if (!cache.has(key)) {
        const profile = profileFromCommon(key, await common.getProfile(key));
        if (signal.aborted) return;
        if (cache.size >= 128) cache.delete(cache.keys().next().value!);
        cache.set(key, profile);
      }
      const person = cache.get(key);
      if (person?.name) {
        title.lastElementChild!.textContent = person.name;
        title.title = person.name;
        title.style.setProperty('--chars', String(person.name.length));
      }
      if (!person?.picture || !has('resource')) return;
      const blob = await resource.bytes(person.picture, { signal });
      if (signal.aborted || !/^image\/(png|jpeg|gif|webp|avif)$/i.test(blob.type) || blob.size > 2_000_000) return;
      url = URL.createObjectURL(blob);
      const photo = h('img', { alt: '', class: 'who-av', src: url });
      photo.onload = () => { if (!signal.aborted) title.firstElementChild!.replaceWith(photo); };
    } catch { /* The identicon and monitor city or short key are sufficient. */ }
  }
  return { clear, enrich };
}

function overview(play: Playback) {
  const { relays, checks, monitors, median, networks } = play.data.overview();
  const bars = h('div', { class: 'networks' });
  for (const [network, count] of networks.slice(0, 5)) {
    const gauge = h('i');
    gauge.style.width = 100 * count / relays + '%';
    bars.append(h('div', {}, h('span', {}, networkName(network)), h('div', {}, gauge), fmt(count)));
  }
  return [
    h('div', { class: 'headline' }, h('b', {}, fmt(relays)), h('span', {}, 'relays observed')),
    stats(['Checks', fmt(checks)], ['Monitors', fmt(monitors)], ['Median open', fmt(median, ' ms')]), bars,
  ];
}

function titleFor(p: Panel) {
  switch (p.kind) {
    case 'checks': return ['Relay operator', p.operator];
    case 'sweep': return ['Reporting monitor', p.monitor!.name];
    case 'init': return ['First reports', fmt(p.relays) + (p.relays === 1 ? ' new relay' : ' new relays')];
    case 'update': return ['Changed since last check', fmt(p.relays) + (p.relays === 1 ? ' relay' : ' relays')];
    case 'version': return [p.family, p.version];
  }
}

function callout(play: Playback) {
  const row = play.chosen!;
  const changes = row.event.changes ?? [];
  const card = h('div', { class: row.geo ? 'changes located' : 'changes' }, h('b', { title: row.url }, row.name));
  for (const change of changes.slice(0, 2)) {
    const { before, after } = diff(change);
    card.append(h('div', {}, h('span', { class: 'sub' }, fieldName[change.field]),
      before && h('del', { title: before }, before), after && h('strong', { title: after }, after)));
  }
  return card;
}

export function details(root: HTMLElement, leaders: HTMLElement) {
  const identity = identities();
  const age = h('time');
  let last: Panel | undefined;
  let page = -1;
  let pager: HTMLElement;
  let rows: HTMLButtonElement[] = [];

  function time(play: Playback, now: number) {
    if (play.chosen) age.textContent = relativeAge(play.chosen.event.at, now);
  }
  function update(play: Playback, message: string, retry: () => void) {
    const p = play.panel;
    const start = Math.floor(play.cursor / 5) * 5;
    const scene = scenes[play.kind];
    if (!p || p !== last || page !== start) {
      identity.clear();
      last = p;
      page = start;
      root.dataset.scene = play.kind;
      const kicker = h('div', { class: 'kicker' }, icon(play.kind), scene.name,
        p?.replay && p.rows.length ? h('small', {}, 'Replay') : scene.tag && h('small', {}, scene.tag));
      root.replaceChildren(kicker);
      leaders.replaceChildren();
      if (!p) {
        if (message) root.append(h('div', { class: 'waiting' }, message,
          message === 'No response from the relay.' && h('button', { onclick: retry }, 'Retry')));
        else root.append(...overview(play));
        return;
      }
      if (!p.rows.length) {
        root.append(h('div', { class: 'waiting' }, scenes[p.kind].waiting));
        return;
      }
      const [role, name] = titleFor(p);
      const group = p.kind === 'checks' || p.kind === 'sweep';
      const key = group && /^[a-f0-9]{64}$/.test(p.key) ? p.key : '';
      const title = h('div', { class: 'person', title: name }, key && identicon(key), h('span', {}, name));
      title.style.setProperty('--chars', String(name.length || 1));
      if (key) void identity.enrich(key, title);
      root.append(h('div', { class: 'subject' }, h('div', { class: 'sub' }, role), title));
      if (group)
        root.append(stats(['Checks', fmt(p.events.length)], p.monitor ? ['Operators', fmt(p.operators)] : ['Monitors', fmt(p.monitors)], ['Relays', fmt(p.relays)]));
      else if (p.kind === 'version')
        root.append(stats(['On version', fmt(p.relays)], ['Family', fmt(p.total)], ['Share', fmt(p.percent, '%')]));
      const value = p.kind === 'checks' ? 'Median open' : p.kind === 'sweep' ? 'Open' : p.kind === 'update' ? 'Change' : 'Location';
      const list = h('div', { class: 'rows' }, h('div', { class: 'columns sub' }, 'Relay', age, value));
      rows = p.rows.slice(start, start + 5).map((row, i) => {
        const change = row.event.changes?.[0];
        const shown = group ? fmt(row.ms, ' ms') : change ? fieldName[change.field] : row.place;
        return h('button', { class: 'row', title: row.url, onclick: () => play.select(start + i) },
          row.geo ? h('span', { class: 'code' }, row.cc ?? '··') : icon('satellite'),
          h('span', { class: 'url' }, row.name), h('span', { class: 'value' }, shown));
      });
      list.append(...rows);
      root.append(list);
      if (group) {
        const subject = p.monitor ? 'monitor' : 'operator';
        pager = h('span');
        root.append(h('div', { class: 'pager' },
          button('left', 'Previous ' + subject, () => play.page(-1)),
          button('right', 'Next ' + subject, () => play.page(1)), pager));
      }
    }
    if (!p.rows.length) return;
    if (p.kind === 'checks' || p.kind === 'sweep') {
      const index = play.groups.indexOf(p.key);
      pager.parentElement!.hidden = play.groups.length < 2 || index < 0;
      pager.textContent = (p.monitor ? 'Monitor ' : 'Operator ') + fmt(index + 1) + ' / ' + fmt(play.groups.length);
    }
    rows.forEach((row, i) => row.setAttribute('aria-current', String(start + i === play.cursor)));
    time(play, Math.floor(Date.now() / 1000));
    if (p.kind === 'update') {
      leaders.replaceChildren(callout(play));
      root.querySelector('.changes')?.remove();
      root.append(callout(play));
    }
  }
  return { update, time, clear: identity.clear };
}

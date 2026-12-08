// How a monitor looks wherever it appears: an avatar (its photo, or a 5×5
// identicon) and its name (from its kind 0, or the short npub), in a colour
// derived from the pubkey. The hue is fixed per pubkey; the lightness follows
// the scheme (identity.css), so a theme change recolours every name at once.
//
// `who(hex)` returns an element that updates in place when the profile or the
// photo arrives. Elements carry `data-who=<hex>`; one listener on the profile
// store finds the connected ones, so a table that re-renders rows leaks nothing.

import { npubEncode } from 'nostr-tools/nip19';
import { h, s } from './dom.ts';
import { onProfiles, photoURL, profileOf, wantProfiles } from './profiles.ts';
import './identity.css';

const HEX = /^[0-9a-f]{64}$/;

/** A hue (0–359) from the first 8 bytes of a hex pubkey. */
export function hueOf(hex: string): number {
  let hue = 0;
  for (let i = 0; i < 8; i++) hue = (hue * 31 + (parseInt(hex.slice(i * 2, i * 2 + 2), 16) || 0)) % 360;
  return hue;
}

/** The name colour for `hex` in a scheme (dark: hsl(h 85% 66%), light: hsl(h 70% 32%)). */
export function nameColour(hex: string, scheme: 'dark' | 'light' = currentScheme()): string {
  const hue = hueOf(hex);
  return scheme === 'light' ? `hsl(${hue} 70% 32%)` : `hsl(${hue} 85% 66%)`;
}

function currentScheme(): 'dark' | 'light' {
  return typeof document !== 'undefined' && document.documentElement.dataset.scheme === 'light' ? 'light' : 'dark';
}

/** The identicon's lit cells, `[col, row]`, 5×5, mirrored left to right. */
export function identiconCells(hex: string): [number, number][] {
  const cells: [number, number][] = [];
  for (let i = 0; i < 15; i++) {
    if (parseInt(hex[i + 8] ?? '0', 16) % 2 === 0) continue;
    const col = Math.floor(i / 5);
    const row = i % 5;
    cells.push([col, row]);
    if (col !== 4 - col) cells.push([4 - col, row]);
  }
  return cells;
}

/** A 5×5 mirrored SVG identicon; its colour comes from the enclosing `.who` (or `--who-h` on itself). */
export function identicon(hex: string): SVGSVGElement {
  const svg = s('svg', { class: 'who-av who-icon', viewBox: '0 0 5 5', 'aria-hidden': 'true', style: `--who-h:${hueOf(hex)}` });
  svg.append(s('rect', { class: 'bg', width: 5, height: 5 }));
  for (const [col, row] of identiconCells(hex)) svg.append(s('rect', { class: 'on', x: col, y: row, width: 1, height: 1 }));
  return svg;
}

const npubs = new Map<string, string>();
/** The full npub of a hex pubkey (the hex back if it isn't one). */
export function npubOf(hex: string): string {
  let value = npubs.get(hex);
  if (!value) {
    try {
      value = npubEncode(hex);
    } catch {
      value = hex;
    }
    npubs.set(hex, value);
  }
  return value;
}

/** `npub1abcdef…wxyz` */
export function shortNpub(hex: string): string {
  const n = npubOf(hex);
  return n.length > 20 ? `${n.slice(0, 11)}…${n.slice(-4)}` : n;
}

/** The profile name, or the short npub. */
export function displayName(hex: string): string {
  return profileOf(hex)?.name ?? shortNpub(hex);
}

/** Text to filter a monitor by: its name, npub and hex. */
export function searchText(hex: string): string {
  return `${profileOf(hex)?.name ?? ''} ${npubOf(hex)} ${hex}`;
}

export interface WhoOptions {
  /** Avatar size: `sm` (16px, default) or `lg` (40px, a header). */
  size?: 'sm' | 'lg';
  /** Show the full npub when there is no name (otherwise the short one). */
  full?: boolean;
}

/** A monitor's avatar and coloured name, kept up to date. */
export function who(hex: string, options: WhoOptions = {}): HTMLElement {
  const el = h('span', { class: `who${options.size === 'lg' ? ' lg' : ''}`, 'data-who': hex, style: `--who-h:${hueOf(hex)}` });
  if (options.full) el.dataset.full = 'true';
  el.append(identicon(hex), h('span', { class: 'who-name' }));
  refresh(el);
  if (HEX.test(hex)) wantProfiles([hex]);
  return el;
}

function refresh(el: HTMLElement): void {
  const hex = el.dataset.who ?? '';
  const profile = profileOf(hex);
  const name = el.querySelector<HTMLElement>('.who-name')!;
  name.textContent = profile?.name ?? (el.dataset.full ? npubOf(hex) : shortNpub(hex));
  el.dataset.named = String(!!profile?.name);
  el.title = profile?.name ? `${profile.name}\n${npubOf(hex)}` : npubOf(hex);
  const picture = profile?.picture ?? null;
  if (el.dataset.picture === (picture ?? '')) return;
  el.dataset.picture = picture ?? '';
  if (!picture) {
    setAvatar(el, identicon(hex));
    return;
  }
  void photoURL(picture).then((url) => {
    if (!url || el.dataset.picture !== picture) return;
    const img = h('img', { class: 'who-av who-photo', alt: '', src: url, draggable: 'false' });
    img.addEventListener('error', () => {
      if (img.isConnected) setAvatar(el, identicon(hex));
    });
    setAvatar(el, img);
  });
}

function setAvatar(el: HTMLElement, avatar: Element): void {
  el.querySelector('.who-av')?.replaceWith(avatar);
}

onProfiles((pubkeys) => {
  if (typeof document === 'undefined') return;
  for (const hex of pubkeys) for (const el of document.querySelectorAll<HTMLElement>(`[data-who="${hex}"]`)) refresh(el);
});

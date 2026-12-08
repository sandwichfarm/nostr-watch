// The nostr.watch look (phosphor on black), or the shell's (NAP-THEME, merged,
// napplet/naps master @ 005a70f).
//
// Without `theme` a napplet wears the house palette, dark or light by the
// user's colour scheme. With it, the shell's background, text and primary
// replace those; every other token is derived from them in CSS (base.css).
// Colours are validated as hex before use: a theme with one bad colour is
// ignored whole.

import { themeGet, themeOnChanged, type Theme } from '@napplet/sdk';
import { has } from './domains.ts';

export interface Colours {
  background: string;
  text: string;
  primary: string;
}

export const HOUSE_DARK: Colours = { background: '#05090b', text: '#c9f5d9', primary: '#39ff88' };
export const HOUSE_LIGHT: Colours = { background: '#f3f6f2', text: '#10241a', primary: '#0a8a45' };

const HEX = /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i;

/** The theme's colours if every one is a hex colour, else null. */
export function coloursOf(theme: unknown): Colours | null {
  const colours = (theme as { colors?: Record<string, unknown> } | null)?.colors;
  if (!colours) return null;
  const { background, text, primary } = colours;
  for (const value of [background, text, primary]) if (typeof value !== 'string' || !HEX.test(value)) return null;
  return { background, text, primary } as Colours;
}

/** Relative luminance of a hex colour, 0 (black) to 1 (white). */
export function luminance(hex: string): number {
  const full = hex.length === 4 ? `#${[...hex.slice(1)].map((c) => c + c).join('')}` : hex;
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(full.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

type Listener = (colours: Colours) => void;
const listeners = new Set<Listener>();
let current: Colours = HOUSE_DARK;

/** The colours on the page now. */
export function colours(): Colours {
  return current;
}

/** Called with the colours now and on every change (a globe repaints its materials). */
export function onColours(listener: Listener): () => void {
  listeners.add(listener);
  listener(current);
  return () => listeners.delete(listener);
}

/** Put `colours` on the page's root. */
export function apply(next: Colours, root: HTMLElement = document.documentElement): void {
  current = next;
  root.style.setProperty('--bg', next.background);
  root.style.setProperty('--fg', next.text);
  root.style.setProperty('--primary', next.primary);
  const dark = luminance(next.background) < 0.4;
  root.dataset.scheme = dark ? 'dark' : 'light';
  root.style.colorScheme = dark ? 'dark' : 'light';
  for (const listener of listeners) listener(next);
}

/** Wear the shell's theme when it offers one, the house's otherwise. Returns a function that stops following. */
export async function followTheme(root: HTMLElement = document.documentElement): Promise<() => void> {
  const media = globalThis.matchMedia?.('(prefers-color-scheme: light)');
  const house = () => (media?.matches ? HOUSE_LIGHT : HOUSE_DARK);
  apply(house(), root);
  if (!has('theme')) {
    const change = () => apply(house(), root);
    media?.addEventListener('change', change);
    return () => media?.removeEventListener('change', change);
  }
  const take = (theme: Theme | unknown) => {
    const next = coloursOf(theme);
    if (next) apply(next, root);
  };
  const subscription = themeOnChanged(take);
  try {
    take(await themeGet());
  } catch {
    // no active theme: the house palette stays
  }
  return () => subscription.close();
}

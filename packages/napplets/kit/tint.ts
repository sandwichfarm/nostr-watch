// A relay's own colour, the one nostr.watch sets its name in (apps/web src/domain/pastel.ts
// › relayTintColor): FNV-1a over the URL's UTF-8 bytes seeds mulberry32; the first draw is
// the hue, the second a jitter on saturation and lightness. Light text on dark, dark on light.

function fnv1a(bytes: Uint8Array): number {
  let hash = 0x811c9dc5;
  for (const byte of bytes) hash = Math.imul(hash ^ byte, 0x01000193);
  return hash >>> 0;
}

function mulberry32(seed: number): () => number {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Hue (0–359) and jitter (0–1) for a relay URL. */
export function relayTint(url: string): { h: number; j: number } {
  const rand = mulberry32(fnv1a(new TextEncoder().encode(url)));
  const h = Math.floor(rand() * 360);
  return { h, j: rand() };
}

/** The same colour as #rrggbb (a canvas or WebGL takes no hsl()). */
export function relayHex(url: string, scheme: 'dark' | 'light'): string {
  const [h, s, l] = relayColour(url, scheme).match(/[\d.]+/g)!.map(Number);
  const a = (s / 100) * Math.min(l / 100, 1 - l / 100);
  const channel = (n: number) => {
    const k = (n + h / 30) % 12;
    return Math.round(255 * (l / 100 - a * Math.max(-1, Math.min(k - 3, 9 - k, 1)))).toString(16).padStart(2, '0');
  };
  return `#${channel(0)}${channel(8)}${channel(4)}`;
}

/** The relay's colour as CSS, readable on the surface in either scheme. */
export function relayColour(url: string, scheme: 'dark' | 'light'): string {
  const { h, j } = relayTint(url);
  return scheme === 'light' ? `hsl(${h} ${48 + j * 6}% ${26 + j * 2}%)` : `hsl(${h} ${55 + j * 15}% ${70 + j * 6}%)`;
}

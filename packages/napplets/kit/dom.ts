// A tiny element builder. Text is always set as text: monitor and relay data
// never becomes markup.

type Child = Node | string | number | null | undefined | false;
type Attrs = Record<string, string | number | boolean | null | undefined | EventListener>;

export function h<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Attrs = {}, ...children: Child[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs)) {
    if (value === null || value === undefined || value === false) continue;
    if (key.startsWith('on') && typeof value === 'function') el.addEventListener(key.slice(2).toLowerCase(), value as EventListener);
    else if (key === 'class') el.className = String(value);
    else if (key === 'text') el.textContent = String(value);
    else if (key === 'style') el.setAttribute('style', String(value));
    else el.setAttribute(key, value === true ? '' : String(value));
  }
  append(el, ...children);
  return el;
}

export function append(el: Element, ...children: Child[]): void {
  for (const child of children) {
    if (child === null || child === undefined || child === false) continue;
    el.append(typeof child === 'string' || typeof child === 'number' ? document.createTextNode(String(child)) : child);
  }
}

export const SVG_NS = 'http://www.w3.org/2000/svg';
export function s<K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string | number | null | undefined> = {}, ...children: (Node | string | null | undefined)[]): SVGElementTagNameMap[K] {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [key, value] of Object.entries(attrs)) if (value !== null && value !== undefined) el.setAttribute(key, String(value));
  for (const child of children) if (child !== null && child !== undefined) el.append(typeof child === 'string' ? document.createTextNode(child) : child);
  return el;
}

/** 1234 → 1,234; null → — */
export function fmt(value: number | null | undefined, unit = ''): string {
  return value === null || value === undefined || !Number.isFinite(value) ? '—' : `${Math.round(value).toLocaleString('en-US')}${unit}`;
}

export function pct(part: number, whole: number, digits = 0): string {
  return whole === 0 ? '—' : `${((part / whole) * 100).toFixed(digits)}%`;
}

/** npub1abcdef…wxyz for a hex pubkey (display only; the full key is in the title). */
export function shortKey(hex: string): string {
  return `${hex.slice(0, 8)}…${hex.slice(-4)}`;
}

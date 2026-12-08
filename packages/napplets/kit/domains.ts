// Which NAP domains the shell gives this napplet.
//
// NIP-5D (web projection): domain `X` is available when `window.napplet.X` is
// present, injected before the napplet's scripts run. Every domain is optional
// to a shell, so a napplet asks before it uses one and says plainly what it
// can't do without it.

type Napplet = Record<string, unknown>;

function napplet(): Napplet | undefined {
  const value = (globalThis as { napplet?: unknown }).napplet;
  return value !== null && typeof value === 'object' ? (value as Napplet) : undefined;
}

/** Whether the shell exposes `domain` to this napplet. */
export function has(domain: string): boolean {
  const value = napplet()?.[domain];
  return value !== null && typeof value === 'object';
}

/** The domains of `wanted` the shell doesn't expose. */
export function missing(wanted: readonly string[]): string[] {
  return wanted.filter((domain) => !has(domain));
}
